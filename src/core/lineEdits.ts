import { UNCOMMITTED_HASH } from './blame';

/** One edit of a document, in the shape of VS Code's TextDocumentContentChangeEvent. */
export interface LineEdit {
  /** First line touched by the edit (0-based). */
  readonly startLine: number;
  /** Last line touched by the edit, before the edit. */
  readonly endLine: number;
  /** Inserted text. */
  readonly text: string;
}

/**
 * Moves the commit of each line along with an edit, so the margin stays in step with the code until
 * git blames the new text. Every line the edit touches or creates becomes uncommitted.
 * Edits are applied in order, each one on the result of the previous one, like VS Code does.
 */
export function applyLineEdits(lines: readonly string[], edits: readonly LineEdit[]): string[] {
  const result = [...lines];
  for (const edit of edits) {
    const newLineCount = edit.text.split('\n').length;
    const removed = Math.max(0, edit.endLine - edit.startLine + 1);
    // Lines past the end of the blame (the empty last line) have no commit to keep.
    while (result.length < edit.startLine) result.push(UNCOMMITTED_HASH);
    result.splice(edit.startLine, removed, ...new Array<string>(newLineCount).fill(UNCOMMITTED_HASH));
  }
  return result;
}
