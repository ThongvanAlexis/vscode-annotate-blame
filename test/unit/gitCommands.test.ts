import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { shortDate, UNCOMMITTED_HASH } from '../../src/core/blame';
import {
  blameFile,
  commitMessage,
  fileAtCommit,
  findRepoRoot,
  type GitContext,
  isTracked,
} from '../../src/git/gitCommands';
import { GitCommandError, GitNotFoundError, runGit } from '../../src/git/gitProcess';
import {
  APP,
  APP_BLAME,
  COMMITS,
  createFixtureRepo,
  type FixtureRepo,
  MARKDOWN_LOOKING_MESSAGE,
  SPACED,
} from '../fixture/fixtureRepo';

let parent: string;
let repo: FixtureRepo;
let ctx: GitContext;

beforeAll(() => {
  // A space in the path, like `C:\Users\Some Name\...`.
  parent = fs.mkdtempSync(path.join(os.tmpdir(), 'blame annotate '));
  repo = createFixtureRepo(path.join(parent, 'repo dir'));
  ctx = { gitPath: 'git', repoRoot: repo.root };
});

afterAll(() => fs.rmSync(parent, { recursive: true, force: true }));

describe('blameFile', () => {
  it('matches the known history line by line', async () => {
    const blame = await blameFile(ctx, path.join(repo.root, APP));
    expect(blame.lines).toEqual(APP_BLAME.map((i) => repo.hashes[i]));
    const bob = blame.commits.get(repo.hashes[1]!)!;
    expect(bob.author).toBe(COMMITS[1]!.author);
    expect(shortDate(bob)).toBe('2024-03-15');
    expect(bob.previous?.hash).toBe(repo.hashes[0]);
  });

  it('agrees with git blame on the command line', async () => {
    const cli = execFileSync('git', ['blame', '--porcelain', '--', APP], { cwd: repo.root, encoding: 'utf8' });
    const hashes = [...cli.matchAll(/^([0-9a-f]{40}) \d+ \d+/gm)].map((m) => m[1]);
    expect((await blameFile(ctx, path.join(repo.root, APP))).lines).toEqual(hashes);
  });

  it('handles spaces in the file name', async () => {
    const blame = await blameFile(ctx, path.join(repo.root, SPACED));
    expect(blame.lines).toEqual([repo.hashes[1]]);
  });

  it('blames unsaved editor text with --contents', async () => {
    const original = fs.readFileSync(path.join(repo.root, APP), 'utf8').split('\n');
    original.splice(1, 0, 'import json  # typed, not saved');
    const blame = await blameFile(ctx, path.join(repo.root, APP), original.join('\n'));
    expect(blame.lines[0]).toBe(repo.hashes[0]);
    expect(blame.lines[1]).toBe(UNCOMMITTED_HASH);
    expect(blame.lines[2]).toBe(repo.hashes[2]);
    expect(blame.lines).toHaveLength(APP_BLAME.length + 1);
  });

  it('reports an untracked file as a git error', async () => {
    await expect(blameFile(ctx, path.join(repo.root, 'untracked.py'))).rejects.toBeInstanceOf(GitCommandError);
  });
});

describe('commitMessage', () => {
  it('returns the message byte for byte', async () => {
    expect(await commitMessage(ctx, repo.hashes[0]!)).toBe(MARKDOWN_LOOKING_MESSAGE);
  });

  it('is what git show -s --format=%B prints, minus the final newlines', async () => {
    const cli = execFileSync('git', ['show', '-s', '--format=%B', repo.hashes[1]!], {
      cwd: repo.root,
      encoding: 'utf8',
    });
    expect(await commitMessage(ctx, repo.hashes[1]!)).toBe(cli.replace(/\n+$/, ''));
  });

  it('refuses anything that is not a hash', async () => {
    await expect(commitMessage(ctx, '--output=x')).rejects.toThrow(/not a commit hash/);
  });
});

describe('repository queries', () => {
  it('tells tracked from untracked files', async () => {
    expect(await isTracked(ctx, path.join(repo.root, APP))).toBe(true);
    expect(await isTracked(ctx, path.join(repo.root, 'untracked.py'))).toBe(false);
  });

  it('finds the repository root from a sub-folder', async () => {
    expect(await findRepoRoot('git', path.join(repo.root, 'src'))).toBe(path.resolve(repo.root));
    expect(await findRepoRoot('git', parent)).toBeUndefined();
  });

  it('reads a file as it was in a commit', async () => {
    expect(await fileAtCommit(ctx, repo.hashes[0]!, APP)).toBe(COMMITS[0]!.files[APP]);
  });

  it('says when git cannot be started', async () => {
    await expect(runGit('git-that-does-not-exist', ['--version'], { cwd: parent })).rejects.toBeInstanceOf(
      GitNotFoundError,
    );
  });
});
