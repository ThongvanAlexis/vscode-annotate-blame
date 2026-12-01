import * as path from 'node:path';
import * as vscode from 'vscode';
import { findRepoRoot, type GitContext, isTracked } from '../git/gitCommands';

/** The part of the built-in Git extension's API (`vscode.git`, version 1) used here. */
interface GitExtension {
  readonly enabled: boolean;
  getAPI(version: 1): GitApi;
}

interface GitApi {
  readonly state: 'uninitialized' | 'initialized';
  readonly onDidChangeState: vscode.Event<'uninitialized' | 'initialized'>;
  readonly git: { readonly path: string };
  getRepository(uri: vscode.Uri): GitRepository | null;
}

export interface GitRepository {
  readonly rootUri: vscode.Uri;
  readonly state: { readonly onDidChange: vscode.Event<void> };
}

export interface FileGit extends GitContext {
  /** The built-in Git extension's repository, when it has opened this repository. */
  readonly repository?: GitRepository;
}

const API_WAIT_MS = 5000;

/**
 * Finds git and the repository of a file through the built-in Git extension, so that the same git
 * executable and the same repository (multi-root workspaces, nested repositories) are used. Falls
 * back to `git` on the PATH and `git rev-parse` when that extension is disabled or has not opened
 * the repository.
 */
export class GitLocator {
  private api: Promise<GitApi | undefined> | undefined;

  private getApi(): Promise<GitApi | undefined> {
    this.api ??= (async () => {
      try {
        const extension = vscode.extensions.getExtension<GitExtension>('vscode.git');
        if (!extension) return undefined;
        const exports = extension.isActive ? extension.exports : await extension.activate();
        if (!exports.enabled) return undefined;
        const api = exports.getAPI(1);
        if (api.state !== 'initialized') {
          await new Promise<void>((resolve) => {
            const timer = setTimeout(done, API_WAIT_MS);
            const listener = api.onDidChangeState((state) => state === 'initialized' && done());
            function done(): void {
              clearTimeout(timer);
              listener.dispose();
              resolve();
            }
          });
        }
        return api;
      } catch {
        return undefined;
      }
    })();
    return this.api;
  }

  /** git and the repository of `uri`, or undefined when the file is in no repository. */
  async locate(uri: vscode.Uri): Promise<FileGit | undefined> {
    if (uri.scheme !== 'file') return undefined;
    const api = await this.getApi();
    const gitPath = api?.git.path || 'git';
    const repository = api?.getRepository(uri) ?? undefined;
    if (repository) return { gitPath, repoRoot: repository.rootUri.fsPath, repository };
    const repoRoot = await findRepoRoot(gitPath, path.dirname(uri.fsPath));
    return repoRoot === undefined ? undefined : { gitPath, repoRoot };
  }

  /** True when `uri` is a file that git tracks. Never throws. */
  async isTracked(uri: vscode.Uri): Promise<boolean> {
    try {
      const git = await this.locate(uri);
      return git !== undefined && (await isTracked(git, uri.fsPath));
    } catch {
      return false;
    }
  }
}
