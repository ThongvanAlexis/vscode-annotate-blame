import { describe, expect, it } from 'vitest';
import {
  classifySelectionChange,
  DEFAULT_WORD_SEPARATORS as SEP,
  type SelectionState,
  wordSelectionEndAtStart,
} from '../../src/core/clickDetector';

const at = (line: number, character: number): SelectionState => ({
  startLine: line,
  startCharacter: character,
  endLine: line,
  endCharacter: character,
});
const span = (line: number, start: number, end: number): SelectionState => ({
  startLine: line,
  startCharacter: start,
  endLine: line,
  endCharacter: end,
});

describe('wordSelectionEndAtStart', () => {
  it('ends after the first word', () => expect(wordSelectionEndAtStart('import os', SEP)).toBe(6));
  it('ends after the indentation', () => expect(wordSelectionEndAtStart('    return 0', SEP)).toBe(4));
  it('covers a line of blanks', () => expect(wordSelectionEndAtStart(' \t ', SEP)).toBe(3));
  it('selects nothing on an empty line', () => expect(wordSelectionEndAtStart('', SEP)).toBe(0));
  it('selects nothing before a separator', () => expect(wordSelectionEndAtStart('# note', SEP)).toBe(0));
  it('stops at a separator', () => expect(wordSelectionEndAtStart('main()', SEP)).toBe(4));
});

describe('classifySelectionChange', () => {
  it('sees a click on the margin', () =>
    expect(classifySelectionChange(at(3, 7), at(5, 0), true, 'import os', SEP)).toEqual({ kind: 'click', line: 5 }));

  it('sees the second click of a double-click', () =>
    expect(classifySelectionChange(at(5, 0), span(5, 0, 6), true, 'import os', SEP)).toEqual({
      kind: 'double',
      line: 5,
    }));

  it('sees a double-click on an indented line', () =>
    expect(classifySelectionChange(at(2, 0), span(2, 0, 4), true, '    return 0', SEP)).toEqual({
      kind: 'double',
      line: 2,
    }));

  it('ignores a double-click on the first word of the code (first click was not at column 0)', () =>
    expect(classifySelectionChange(at(5, 3), span(5, 0, 6), true, 'import os', SEP)).toEqual({ kind: 'other' }));

  it('ignores a selection that is not the word at column 0', () =>
    expect(classifySelectionChange(at(5, 0), span(5, 0, 3), true, 'import os', SEP)).toEqual({ kind: 'other' }));

  it('ignores keyboard moves', () =>
    expect(classifySelectionChange(at(5, 3), at(5, 0), false, 'import os', SEP)).toEqual({ kind: 'other' }));

  it('ignores a selection over several lines', () =>
    expect(
      classifySelectionChange(at(5, 0), { startLine: 5, startCharacter: 0, endLine: 6, endCharacter: 6 }, true, 'import os', SEP),
    ).toEqual({ kind: 'other' }));
});
