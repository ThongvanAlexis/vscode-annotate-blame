import { type Blame, isUncommitted, shortDate } from './blame';

export interface MarginOptions {
  /** Width of the margin in characters, author and date included. */
  readonly width: number;
  readonly showDate: boolean;
  /** Label every line, or only the first line of each run of lines from the same commit. */
  readonly everyLine: boolean;
}

export const NOT_COMMITTED = 'Not committed';
export const MIN_WIDTH = 4;
export const MAX_WIDTH = 80;
const DATE_LENGTH = 'YYYY-MM-DD'.length;

export interface MarginLabel {
  /** Exactly `width` characters (code points), padded with spaces. */
  readonly text: string;
  readonly uncommitted: boolean;
}

/**
 * The text of the margin for each of the `lineCount` lines of the editor. Lines that the blame does
 * not cover (the empty line after the final newline) get a blank label, so that the code stays aligned.
 */
export function marginLabels(blame: Blame, lineCount: number, options: MarginOptions): MarginLabel[] {
  const width = clampWidth(options.width);
  const blank = ' '.repeat(width);
  const labels: MarginLabel[] = [];
  for (let i = 0; i < lineCount; i++) {
    const hash = blame.lines[i];
    const commit = hash === undefined ? undefined : blame.commits.get(hash);
    if (hash === undefined) {
      labels.push({ text: blank, uncommitted: false });
      continue;
    }
    const uncommitted = isUncommitted(hash) || commit === undefined;
    const firstOfBlock = i === 0 || blame.lines[i - 1] !== hash;
    if (!options.everyLine && !firstOfBlock) {
      labels.push({ text: blank, uncommitted });
      continue;
    }
    const text = uncommitted
      ? fit(NOT_COMMITTED, width)
      : authorAndDate(commit.author, options.showDate ? shortDate(commit) : undefined, width);
    labels.push({ text, uncommitted });
  }
  return labels;
}

export function clampWidth(width: number): number {
  if (!Number.isFinite(width)) return MIN_WIDTH;
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(width)));
}

/** `Alice Example   2024-03-01`: author on the left, date on the right; no date when it does not fit. */
function authorAndDate(author: string, date: string | undefined, width: number): string {
  const room = width - DATE_LENGTH - 1;
  if (date === undefined || room < 3) return fit(author, width);
  return fit(author, room) + ' ' + date;
}

/** `text` cut with an ellipsis or padded with spaces to exactly `width` code points. */
export function fit(text: string, width: number): string {
  let chars = Array.from(text.replace(/\s+/g, ' ').trim());
  if (chars.length > width) chars = [...Array.from(chars.slice(0, width - 1).join('').trimEnd()), '…'];
  return chars.join('') + ' '.repeat(width - chars.length);
}
