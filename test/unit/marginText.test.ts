import { describe, expect, it } from 'vitest';
import { type Blame, type CommitInfo, UNCOMMITTED_HASH } from '../../src/core/blame';
import { fit, marginLabels, type MarginOptions } from '../../src/core/marginText';

const commit = (hash: string, author: string, day: number): CommitInfo => ({
  hash,
  author,
  authorMail: '',
  // 2024-03-<day> 12:00 UTC
  authorTime: Date.UTC(2024, 2, day, 12) / 1000,
  authorTz: '+0000',
  summary: '',
  path: 'a.py',
});

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const blame: Blame = {
  lines: [A, A, B, UNCOMMITTED_HASH, UNCOMMITTED_HASH, A],
  commits: new Map([
    [A, commit(A, 'Alice Example', 1)],
    [B, commit(B, 'Bartholomew Very-Long Surname', 15)],
  ]),
};
const options: MarginOptions = { width: 24, showDate: true, everyLine: true };
const texts = (o: Partial<MarginOptions> = {}, lineCount = 7): string[] =>
  marginLabels(blame, lineCount, { ...options, ...o }).map((l) => l.text);

describe('marginLabels', () => {
  it('gives every line the same width, author left and date right', () => {
    expect(texts()).toEqual([
      'Alice Example 2024-03-01',
      'Alice Example 2024-03-01',
      'Bartholomew…  2024-03-15',
      'Not committed           ',
      'Not committed           ',
      'Alice Example 2024-03-01',
      '                        ',
    ]);
  });

  it('can label only the first line of each block', () => {
    expect(texts({ everyLine: false })).toEqual([
      'Alice Example 2024-03-01',
      '                        ',
      'Bartholomew…  2024-03-15',
      'Not committed           ',
      '                        ',
      'Alice Example 2024-03-01',
      '                        ',
    ]);
  });

  it('drops the date when asked or when it does not fit', () => {
    expect(texts({ showDate: false, width: 10 })[0]).toBe('Alice Exa…');
    expect(texts({ width: 12 })[0]).toBe('Alice Examp…');
  });

  it('marks uncommitted lines', () => {
    const labels = marginLabels(blame, 6, options);
    expect(labels.map((l) => l.uncommitted)).toEqual([false, false, false, true, true, false]);
  });
});

describe('fit', () => {
  it('counts code points, not UTF-16 units', () => expect(fit('Zoë 😀 Doe', 6)).toBe('Zoë 😀…'));
  it('flattens whitespace in names', () => expect(fit(' A\tB ', 4)).toBe('A B '));
});
