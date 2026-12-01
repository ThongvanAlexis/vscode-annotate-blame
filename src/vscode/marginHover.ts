import * as vscode from 'vscode';
import { type CommitInfo, isUncommitted, shortDate, shortHash } from '../core/blame';
import type { AnnotationController } from './annotationController';
import type { Settings } from './settings';

/**
 * VS Code has no mouse-over event for decorations. A hover provider is the closest thing: VS Code
 * asks it about the position under the mouse once the mouse has rested for `editor.hover.delay`.
 * The margin sits before the first character, so resting on it asks about column 0 of that line.
 * That is the signal used to highlight the lines of the commit; resting anywhere else clears it.
 */
export class MarginHoverProvider implements vscode.HoverProvider {
  constructor(
    private readonly controller: AnnotationController,
    private readonly settings: () => Settings,
  ) {}

  provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
    if (!this.controller.isAnnotated(document)) return undefined;
    const commit = position.character === 0 ? this.controller.commitAt(document, position.line) : undefined;
    this.controller.highlight(document, commit?.hash);
    if (!commit || !this.settings().hoverTooltip) return undefined;
    return new vscode.Hover(tooltip(commit), new vscode.Range(position, position));
  }
}

/** Short hash, author, date and first line of the message, as plain text. */
function tooltip(commit: CommitInfo): vscode.MarkdownString {
  const md = new vscode.MarkdownString(undefined, false);
  if (isUncommitted(commit.hash)) {
    md.appendText('Not committed');
    return md;
  }
  // appendText escapes Markdown: names and messages are shown as written.
  md.appendText(`${shortHash(commit.hash)}  ${commit.author}  ${shortDate(commit)}\n${commit.summary}`);
  return md;
}
