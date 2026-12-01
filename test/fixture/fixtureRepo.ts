/**
 * Builds a small git repository with a known history, for the unit and integration tests.
 * Authors, dates and messages are fixed so that the expected blame is known in advance.
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

export interface FixtureCommit {
  readonly author: string;
  readonly mail: string;
  /** ISO 8601 with offset, given to git as the author and committer date. */
  readonly date: string;
  /** The message exactly as stored (`--cleanup=verbatim`). */
  readonly message: string;
  /** Full content of each file after this commit. */
  readonly files: Readonly<Record<string, string>>;
}

export const ALICE = { author: 'Alice Example', mail: 'alice@example.com' };
export const BOB = { author: 'Bob Example-Longname The Third', mail: 'bob@example.com' };

/** Markdown would turn this into a list, italics and bold, and join the lines; we must not. */
export const MARKDOWN_LOOKING_MESSAGE = [
  'Add the app',
  '',
  '* not a list item',
  '_not italic_ and **not bold**',
  '# not a heading, not a comment',
  '\ttab-indented line',
  'line one',
  'line two right below',
  '',
  '',
  'after two blank lines: <b>not html</b> & `not code`',
].join('\n');

export const APP = 'src/app.py';
export const SPACED = 'src/file with spaces.py';

const v1 = ['import os', '', '', 'def main():', '    print(os.name)', ''].join('\n');
const v2 = [
  'import os',
  '',
  '# comment written by Bob',
  'def main():',
  '    print(os.name)',
  '    return 0',
  '',
].join('\n');
const v3 = [
  'import os',
  'import sys',
  '',
  '# comment written by Bob',
  'def main():',
  '    print(os.name)',
  '    return 0',
  '',
].join('\n');

export const COMMITS: readonly FixtureCommit[] = [
  { ...ALICE, date: '2024-03-01T12:00:00+01:00', message: MARKDOWN_LOOKING_MESSAGE, files: { [APP]: v1 } },
  {
    ...BOB,
    date: '2024-03-15T12:00:00-05:00',
    message: 'Comment and return code\n\nSecond paragraph.',
    files: { [APP]: v2, [SPACED]: 'x = 1\n' },
  },
  { ...ALICE, date: '2024-04-02T12:00:00+02:00', message: 'Import sys', files: { [APP]: v3 } },
];

/**
 * Expected author of each line of src/app.py after the last commit (0-based line → index in COMMITS).
 */
export const APP_BLAME: readonly number[] = [0, 2, 0, 1, 0, 0, 1];

export interface FixtureRepo {
  readonly root: string;
  /** Full hash of each commit of COMMITS, in order. */
  readonly hashes: readonly string[];
}

/** Creates the repository in `root` (emptied first). */
export function createFixtureRepo(root: string, gitPath = 'git'): FixtureRepo {
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
  const git = (args: string[], env: Record<string, string> = {}): string =>
    execFileSync(gitPath, ['-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', ...args], {
      cwd: root,
      env: { ...process.env, ...env },
      encoding: 'utf8',
    });
  git(['init', '-q']);
  const hashes: string[] = [];
  for (const commit of COMMITS) {
    for (const [file, content] of Object.entries(commit.files)) {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), content);
      git(['add', '--', file]);
    }
    const messageFile = path.join(root, '.git', 'FIXTURE_MSG');
    fs.writeFileSync(messageFile, commit.message);
    git(['commit', '-q', '--cleanup=verbatim', '-F', messageFile], {
      GIT_AUTHOR_NAME: commit.author,
      GIT_AUTHOR_EMAIL: commit.mail,
      GIT_AUTHOR_DATE: commit.date,
      GIT_COMMITTER_NAME: commit.author,
      GIT_COMMITTER_EMAIL: commit.mail,
      GIT_COMMITTER_DATE: commit.date,
    });
    hashes.push(git(['rev-parse', 'HEAD']).trim());
  }
  fs.writeFileSync(path.join(root, 'untracked.py'), 'print("not in git")\n');
  return { root, hashes };
}
