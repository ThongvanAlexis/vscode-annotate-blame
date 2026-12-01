/**
 * Recognises clicks on the margin from selection changes, the only mouse signal VS Code gives to
 * extensions. The margin is drawn before the first character of the line, so a click on it puts the
 * cursor at column 0. A second click within the double-click delay makes VS Code select the word at
 * column 0 (its WordSelect command), which shows up as a second selection change.
 *
 * Known blind spot: when that word selection is empty (empty line, or a line starting with a
 * separator such as `#`, `}` or `"`), VS Code reports no second change and the double-click is not
 * seen. See docs/01-vscode-api.md.
 */

export interface SelectionState {
  readonly startLine: number;
  readonly startCharacter: number;
  readonly endLine: number;
  readonly endCharacter: number;
}

export type ClickResult =
  /** A single click on the margin of `line`. */
  | { readonly kind: 'click'; readonly line: number }
  /** A double-click on the margin of `line`. */
  | { readonly kind: 'double'; readonly line: number }
  /** Any other selection change. */
  | { readonly kind: 'other' };

/** VS Code's default `editor.wordSeparators`. */
export const DEFAULT_WORD_SEPARATORS = '`~!@#$%^&*()-=+[{]}\\|;:\'",.<>/?';

const isEmptyAtStart = (s: SelectionState | undefined, line: number): boolean =>
  s !== undefined && s.startLine === line && s.endLine === line && s.startCharacter === 0 && s.endCharacter === 0;

const isWhitespace = (c: string): boolean => c === ' ' || c === '\t';

/**
 * Where VS Code's word selection ends when the position is column 0 of `text`
 * (`WordOperations.word` with no previous word): the end of the word there, the end of the leading
 * whitespace, or 0 (nothing selected) for an empty line or a line starting with a separator.
 */
export function wordSelectionEndAtStart(text: string, separators: string): number {
  if (text === '') return 0;
  const first = text[0]!;
  if (isWhitespace(first)) {
    let i = 0;
    while (i < text.length && isWhitespace(text[i]!)) i++;
    return i;
  }
  if (separators.includes(first)) return 0;
  let i = 0;
  while (i < text.length && !isWhitespace(text[i]!) && !separators.includes(text[i]!)) i++;
  return i;
}

/**
 * Classifies one selection change.
 *
 * A double-click on the margin is a Mouse change to exactly the word selection at column 0, coming
 * from an empty selection at column 0 of the same line: either the first click put it there, or the
 * cursor already was there and the first click changed nothing.
 *
 * @param previous selection before the change (undefined when unknown)
 * @param next selection after the change
 * @param byMouse the change kind was Mouse
 * @param lineText text of the line where `next` starts
 * @param separators `editor.wordSeparators` of the document
 */
export function classifySelectionChange(
  previous: SelectionState | undefined,
  next: SelectionState,
  byMouse: boolean,
  lineText: string,
  separators: string,
): ClickResult {
  if (!byMouse) return { kind: 'other' };
  const line = next.startLine;
  if (isEmptyAtStart(next, line)) return { kind: 'click', line };
  const wordEnd = wordSelectionEndAtStart(lineText, separators);
  const isWordAtStart =
    next.endLine === line && next.startCharacter === 0 && wordEnd > 0 && next.endCharacter === wordEnd;
  if (isWordAtStart && isEmptyAtStart(previous, line)) return { kind: 'double', line };
  return { kind: 'other' };
}
