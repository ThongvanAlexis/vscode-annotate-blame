import * as path from 'node:path';
import * as vscode from 'vscode';
import { type CommitInfo, shortHash } from '../core/blame';
import { fileAtCommit, type GitContext } from '../git/gitCommands';

export const DIFF_SCHEME = 'annotate-blame';

/** What a `annotate-blame:` document holds: a file as it was in a commit, or nothing. */
interface RevisionQuery {
  readonly gitPath: string;
  readonly repoRoot: string;
  /** Empty for the left side of a commit that added the file. */
  readonly hash: string;
}

/** The URI of `repoPath` at `hash`; the path keeps the file name, so VS Code picks the language. */
export function revisionUri(git: GitContext, hash: string, repoPath: string): vscode.Uri {
  const query: RevisionQuery = { gitPath: git.gitPath, repoRoot: git.repoRoot, hash };
  return vscode.Uri.from({ scheme: DIFF_SCHEME, path: `/${repoPath}`, query: JSON.stringify(query) });
}

/** Serves `annotate-blame:` documents by asking git for the file at that commit. */
export class RevisionContentProvider implements vscode.TextDocumentContentProvider {
  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    const query = JSON.parse(uri.query) as RevisionQuery;
    if (query.hash === '') return '';
    return fileAtCommit(query, query.hash, uri.path.slice(1));
  }
}

/**
 * Opens the changes this commit made to the file: the file in the commit before (`previous` in the
 * blame, under its name there) against the file in the commit. Empty on the left when the commit
 * added the file.
 */
export async function showCommitDiff(git: GitContext, commit: CommitInfo): Promise<void> {
  const right = revisionUri(git, commit.hash, commit.path);
  const left = commit.previous
    ? revisionUri(git, commit.previous.hash, commit.previous.path)
    : revisionUri(git, '', commit.path);
  const title = `${path.posix.basename(commit.path)} (${shortHash(commit.hash)})`;
  await vscode.commands.executeCommand('vscode.diff', left, right, title, { preview: true });
}
