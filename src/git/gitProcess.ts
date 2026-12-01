import { spawn } from 'node:child_process';

/** git could not be started at all (not installed, wrong path). */
export class GitNotFoundError extends Error {
  constructor(readonly gitPath: string) {
    super(`git was not found (${gitPath})`);
  }
}

/** git ran and exited with an error. `stderr` holds its message. */
export class GitCommandError extends Error {
  constructor(
    readonly args: readonly string[],
    readonly exitCode: number | null,
    readonly stderr: string,
  ) {
    super(stderr.trim() || `git ${args[0] ?? ''} exited with code ${exitCode}`);
  }
}

export interface GitRunOptions {
  readonly cwd: string;
  /** Written to git's standard input (for `blame --contents -`). */
  readonly stdin?: string;
  readonly timeoutMs?: number;
}

/**
 * Runs git with an argument array, never through a shell, so paths with spaces or quotes need no
 * escaping. Resolves with standard output decoded as UTF-8.
 */
export function runGit(gitPath: string, args: readonly string[], options: GitRunOptions): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(gitPath, [...args], {
      cwd: options.cwd,
      windowsHide: true,
      shell: false,
      // No pager, no prompt for credentials, no locks taken just to read.
      env: { ...process.env, GIT_PAGER: 'cat', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' },
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let settled = false;
    const finish = (error: Error | undefined, value?: string): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value ?? '');
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(new GitCommandError(args, null, `git ${args[0] ?? ''} took longer than ${options.timeoutMs} ms`));
    }, options.timeoutMs ?? 30000);

    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    child.on('error', (error: NodeJS.ErrnoException) =>
      finish(error.code === 'ENOENT' ? new GitNotFoundError(gitPath) : error),
    );
    child.on('close', (code) => {
      if (code === 0) finish(undefined, Buffer.concat(out).toString('utf8'));
      else finish(new GitCommandError(args, code, Buffer.concat(err).toString('utf8')));
    });
    // git may exit before reading everything (bad path): ignore the broken pipe, `close` reports it.
    child.stdin.on('error', () => undefined);
    child.stdin.end(options.stdin ?? '');
  });
}
