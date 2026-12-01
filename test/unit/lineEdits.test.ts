import { describe, expect, it } from 'vitest';
import { UNCOMMITTED_HASH as U } from '../../src/core/blame';
import { applyLineEdits } from '../../src/core/lineEdits';

const lines = ['a', 'b', 'c', 'd'];

describe('applyLineEdits', () => {
  it('marks a line typed in as uncommitted, the others keep their commit', () => {
    expect(applyLineEdits(lines, [{ startLine: 1, endLine: 1, text: 'x' }])).toEqual(['a', U, 'c', 'd']);
  });

  it('inserts uncommitted lines and shifts the following ones', () => {
    expect(applyLineEdits(lines, [{ startLine: 1, endLine: 1, text: '\nnew\n' }])).toEqual(['a', U, U, U, 'c', 'd']);
  });

  it('removes deleted lines', () => {
    expect(applyLineEdits(lines, [{ startLine: 0, endLine: 2, text: '' }])).toEqual([U, 'd']);
  });

  it('applies several edits one after the other', () => {
    const edits = [
      { startLine: 3, endLine: 3, text: 'x' },
      { startLine: 0, endLine: 1, text: '' },
    ];
    expect(applyLineEdits(lines, edits)).toEqual([U, 'c', U]);
  });

  it('accepts an edit on the empty line after the last blamed line', () => {
    expect(applyLineEdits(lines, [{ startLine: 4, endLine: 4, text: 'tail' }])).toEqual([...lines, U]);
  });
});
