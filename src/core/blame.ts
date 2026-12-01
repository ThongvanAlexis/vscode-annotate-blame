/**
 * Parses the output of `git blame --line-porcelain`. One header block per line of the file:
 *
 *   <40-hex hash> <original line> <final line> [<lines in group>]
 *   author Jane Doe
 *   author-mail <jane@example.com>
 *   author-time 1700000000
 *   author-tz +0100
 *   committer ... (same four keys)
 *   summary First line of the message
 *   previous <hash> <path>        (absent when the commit added the file)
 *   boundary                      (absent unless the commit is a root or a --since boundary)
 *   filename <path>
 *   \t<content of the line>
 */

/** Hash git gives to lines that are not committed yet (changed in the working tree or the editor). */
export const UNCOMMITTED_HASH = '0000000000000000000000000000000000000000';

export interface CommitInfo {
  /** Full hash; UNCOMMITTED_HASH for lines that are not committed. */
  readonly hash: string;
  readonly author: string;
  /** Without the angle brackets. */
  readonly authorMail: string;
  /** Seconds since the epoch. */
  readonly authorTime: number;
  /** Time zone of the author, as git writes it: `+0100`, `-0430`. */
  readonly authorTz: string;
  /** First line of the commit message. */
  readonly summary: string;
  /** Path of the file in this commit, relative to the repository root. */
  readonly path: string;
  /** The commit before this one that touched the file, and the file's path there. */
  readonly previous?: { readonly hash: string; readonly path: string };
}

export interface Blame {
  /** Commit hash of each line, by 0-based line number of the blamed content. */
  readonly lines: readonly string[];
  readonly commits: ReadonlyMap<string, CommitInfo>;
}

export function isUncommitted(hash: string): boolean {
  return hash === UNCOMMITTED_HASH;
}

const HEADER = /^([0-9a-f]{40}|[0-9a-f]{64}) (\d+) (\d+)(?: \d+)?$/;

interface Draft {
  hash: string;
  finalLine: number;
  fields: Map<string, string>;
}

export function parseLinePorcelain(output: string): Blame {
  const lines: string[] = [];
  const commits = new Map<string, CommitInfo>();
  let draft: Draft | undefined;

  for (const raw of output.split('\n')) {
    const line = raw.endsWith('\r') && !raw.startsWith('\t') ? raw.slice(0, -1) : raw;
    if (draft === undefined) {
      if (line === '') continue;
      const m = HEADER.exec(line);
      if (!m) throw new Error(`unexpected git blame output: ${line.slice(0, 80)}`);
      draft = { hash: m[1]!, finalLine: Number(m[3]) - 1, fields: new Map() };
      continue;
    }
    if (line.startsWith('\t')) {
      // The content line closes the block.
      if (!commits.has(draft.hash)) commits.set(draft.hash, toCommit(draft));
      lines[draft.finalLine] = draft.hash;
      draft = undefined;
      continue;
    }
    const space = line.indexOf(' ');
    const key = space < 0 ? line : line.slice(0, space);
    draft.fields.set(key, space < 0 ? '' : line.slice(space + 1));
  }
  if (draft !== undefined) throw new Error('git blame output ended in the middle of a line');

  // `lines` has no holes when git blamed the whole file; fill any just in case.
  for (let i = 0; i < lines.length; i++) lines[i] ??= UNCOMMITTED_HASH;
  return { lines, commits };
}

function toCommit(draft: Draft): CommitInfo {
  const f = draft.fields;
  const previous = f.get('previous');
  const space = previous?.indexOf(' ') ?? -1;
  return {
    hash: draft.hash,
    author: f.get('author') ?? '',
    authorMail: (f.get('author-mail') ?? '').replace(/^<(.*)>$/, '$1'),
    authorTime: Number(f.get('author-time') ?? 0),
    authorTz: f.get('author-tz') ?? '+0000',
    summary: f.get('summary') ?? '',
    path: unquotePath(f.get('filename') ?? ''),
    ...(previous !== undefined && space > 0
      ? { previous: { hash: previous.slice(0, space), path: unquotePath(previous.slice(space + 1)) } }
      : {}),
  };
}

const ESCAPES: Readonly<Record<string, number>> = {
  a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, '\\': 92,
};

/**
 * Git writes a path between double quotes, with C escapes, when it holds control characters, a quote,
 * a backslash or (with core.quotePath, the default) non-ASCII bytes as octal `\303\251`.
 */
export function unquotePath(path: string): string {
  if (!(path.length >= 2 && path.startsWith('"') && path.endsWith('"'))) return path;
  const bytes: number[] = [];
  const body = path.slice(1, -1);
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (c !== '\\') {
      bytes.push(...Buffer.from(c, 'utf8'));
      continue;
    }
    const next = body[i + 1] ?? '';
    const octal = /^[0-7]{3}/.exec(body.slice(i + 1, i + 4));
    if (octal) {
      bytes.push(parseInt(octal[0], 8));
      i += 3;
    } else if (next in ESCAPES) {
      bytes.push(ESCAPES[next]!);
      i += 1;
    } else {
      bytes.push(92);
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

/** `2024-03-01` in the author's own time zone, like `git blame` prints it. */
export function shortDate(commit: Pick<CommitInfo, 'authorTime' | 'authorTz'>): string {
  return localDate(commit).toISOString().slice(0, 10);
}

/** `2024-03-01 14:05:09 +0100`, like `git log --date=iso`. */
export function fullDate(commit: Pick<CommitInfo, 'authorTime' | 'authorTz'>): string {
  const iso = localDate(commit).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} ${commit.authorTz}`;
}

function localDate(commit: Pick<CommitInfo, 'authorTime' | 'authorTz'>): Date {
  const m = /^([+-])(\d\d)(\d\d)$/.exec(commit.authorTz);
  const offset = m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 3600 + Number(m[3]) * 60) : 0;
  return new Date((commit.authorTime + offset) * 1000);
}

export function shortHash(hash: string): string {
  return hash.slice(0, 8);
}
