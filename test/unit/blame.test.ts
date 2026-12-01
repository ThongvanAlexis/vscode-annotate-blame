import { describe, expect, it } from 'vitest';
import { fullDate, parseLinePorcelain, shortDate, UNCOMMITTED_HASH, unquotePath } from '../../src/core/blame';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);

function block(hash: string, orig: number, final: number, fields: Record<string, string>, content: string): string {
  const keys = Object.entries(fields).map(([k, v]) => (v === '' ? k : `${k} ${v}`));
  return [`${hash} ${orig} ${final} 1`, ...keys, `\t${content}`].join('\n');
}

const alice = {
  author: 'Alice Example',
  'author-mail': '<alice@example.com>',
  'author-time': '1709251200',
  'author-tz': '+0100',
  committer: 'Alice Example',
  'committer-mail': '<alice@example.com>',
  'committer-time': '1709251200',
  'committer-tz': '+0100',
  summary: 'Add the first lines',
  boundary: '',
  filename: 'src/app.py',
};

describe('parseLinePorcelain', () => {
  it('reads one commit per line and shares commit records', () => {
    const output = [
      block(A, 1, 1, alice, 'import os'),
      block(B, 2, 2, { ...alice, author: 'Bob Example', summary: 'Second', previous: `${A} src/old name.py` }, ''),
      block(A, 2, 3, alice, '\tprint(os.name)'),
      '',
    ].join('\n');
    const blame = parseLinePorcelain(output);
    expect(blame.lines).toEqual([A, B, A]);
    expect(blame.commits.size).toBe(2);
    const a = blame.commits.get(A)!;
    expect(a).toMatchObject({ author: 'Alice Example', authorMail: 'alice@example.com', summary: 'Add the first lines' });
    expect(a.path).toBe('src/app.py');
    expect(a.previous).toBeUndefined();
    expect(blame.commits.get(B)!.previous).toEqual({ hash: A, path: 'src/old name.py' });
  });

  it('keeps lines in final order even when blocks come out of order', () => {
    const output = [block(A, 5, 2, alice, 'two'), block(B, 1, 1, alice, 'one')].join('\n');
    expect(parseLinePorcelain(output).lines).toEqual([B, A]);
  });

  it('accepts uncommitted lines and CRLF file content', () => {
    const output = block(UNCOMMITTED_HASH, 1, 1, { ...alice, author: 'Not Committed Yet' }, 'x = 1\r');
    const blame = parseLinePorcelain(output + '\n');
    expect(blame.lines).toEqual([UNCOMMITTED_HASH]);
  });

  it('returns no lines for an empty file', () => {
    expect(parseLinePorcelain('').lines).toEqual([]);
  });

  it('rejects output it does not understand', () => {
    expect(() => parseLinePorcelain('fatal: no such path\n')).toThrow(/unexpected git blame output/);
  });
});

describe('unquotePath', () => {
  it('leaves plain paths alone', () => expect(unquotePath('dir/a b.py')).toBe('dir/a b.py'));
  it('decodes octal UTF-8 bytes and C escapes', () =>
    expect(unquotePath('"caf\\303\\251/\\"q\\".txt"')).toBe('café/"q".txt'));
});

describe('dates', () => {
  // 2024-03-01T00:00:00Z
  const t = 1709251200;
  it('uses the author time zone for the day', () => {
    expect(shortDate({ authorTime: t, authorTz: '+0100' })).toBe('2024-03-01');
    expect(shortDate({ authorTime: t, authorTz: '-0500' })).toBe('2024-02-29');
  });
  it('formats the full date like git --date=iso', () =>
    expect(fullDate({ authorTime: t, authorTz: '-0430' })).toBe('2024-02-29 19:30:00 -0430'));
});
