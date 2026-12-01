import * as path from 'node:path';
import { type Blame, parseLinePorcelain } from '../core/blame';
import { GitNotFoundError, runGit } from './gitProcess';

/** Where git runs for one file: the executable and the repository root holding the file. */
export interface GitContext {
  readonly gitPath: string;
  readonly repoRoot: string;
}

const HASH = /^[0-9a-f]{4,64}$/;

function checkHash(hash: string): string {
  // Never let a value that could look like an option reach git's command line.
  if (!HASH.test(hash)) throw new Error(`not a commit hash: ${hash}`);
  return hash;
}

/** Path of `file` relative to the repository root, with forward slashes, as git prints paths. */
export function repoRelative(repoRoot: string, file: string): string {
  return path.relative(repoRoot, file).split(path.sep).join('/');
}

/**
 * `git blame --line-porcelain` of `file`. With `contents`, git blames that text instead of the file
 * on disk (`--contents -`), so that the lines match an editor holding unsaved changes.
 */
export async function blameFile(ctx: GitContext, file: string, contents?: string): Promise<Blame> {
  const args = ['blame', '--line-porcelain'];
  if (contents !== undefined) args.push('--contents', '-');
  args.push('--', repoRelative(ctx.repoRoot, file));
  const output = await runGit(ctx.gitPath, args, {
    cwd: ctx.repoRoot,
    ...(contents !== undefined ? { stdin: contents } : {}),
  });
  return parseLinePorcelain(output);
}

/** The full message, exactly as `git show -s --format=%B <hash>` prints it, minus trailing newlines. */
export async function commitMessage(ctx: GitContext, hash: string): Promise<string> {
  const output = await runGit(ctx.gitPath, ['show', '-s', '--format=%B', checkHash(hash), '--'], {
    cwd: ctx.repoRoot,
  });
  return output.replace(/\n+$/, '');
}

/** The file as it was in a commit, for the diff view. */
export function fileAtCommit(ctx: GitContext, hash: string, repoPath: string): Promise<string> {
  return runGit(ctx.gitPath, ['show', `${checkHash(hash)}:${repoPath}`], { cwd: ctx.repoRoot });
}

/** True when git tracks `file` (it is in the index). */
export async function isTracked(ctx: GitContext, file: string): Promise<boolean> {
  // --literal-pathspecs: a file named `*.py` means that file, not a pattern.
  const args = ['--literal-pathspecs', 'ls-files', '--', repoRelative(ctx.repoRoot, file)];
  const output = await runGit(ctx.gitPath, args, {
    cwd: ctx.repoRoot,
  });
  return output.trim() !== '';
}

/** Root of the repository holding `directory`, or undefined when it is not in one. */
export async function findRepoRoot(gitPath: string, directory: string): Promise<string | undefined> {
  try {
    const output = await runGit(gitPath, ['rev-parse', '--show-toplevel'], { cwd: directory });
    const root = output.trim();
    return root === '' ? undefined : path.resolve(root);
  } catch (error) {
    if (error instanceof GitNotFoundError) throw error;
    return undefined;
  }
}
