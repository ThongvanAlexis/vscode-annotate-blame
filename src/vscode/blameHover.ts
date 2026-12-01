import * as vscode from 'vscode';
import { type CommitInfo, isUncommitted, shortDate, shortHash } from '../core/blame';
import type { AnnotationController } from './annotationController';
import type { Settings } from './settings';

export const SHOW_COMMIT_COMMAND = 'blameAnnotate.showCommit';

/**
 * VS Code has no mouse-over event for lines or decorations. A hover provider is the closest thing:
 * VS Code asks it about the position under the mouse once the mouse has rested for
 * `editor.hover.delay` on text. Resting anywhere on a line, code or margin, highlights every line of
 * that line's commit. The margin sits before the first character, so resting on it asks about
 * column 0: only there does the hover show the commit, to stay out of the way while reading code.
 */
export class BlameHoverProvider implements vscode.HoverProvider {
  constructor(
    private readonly controller: AnnotationController,
    private readonly settings: () => Settings,
  ) {}

  provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
    if (!this.controller.isAnnotated(document)) return undefined;
    const commit = this.controller.commitAt(document, position.line);
    this.controller.highlight(document, commit?.hash);
    if (!commit || position.character !== 0 || !this.settings().hoverTooltip) return undefined;
    return new vscode.Hover(tooltip(commit, document.uri, position.line), new vscode.Range(position, position));
  }
}

/** Short hash, author, date and first line of the message, as plain text, plus a link to the popup. */
function tooltip(commit: CommitInfo, uri: vscode.Uri, line: number): vscode.MarkdownString {
  const md = new vscode.MarkdownString(undefined, false);
  if (isUncommitted(commit.hash)) {
    md.appendText('Not committed');
    return md;
  }
  // appendText escapes Markdown: names and messages are shown as written.
  md.appendText(`${shortHash(commit.hash)}  ${commit.author}  ${shortDate(commit)}\n${commit.summary}`);
  const args = encodeURIComponent(JSON.stringify([uri.toString(), line]));
  md.appendMarkdown(`\n\n[Show commit message](command:${SHOW_COMMIT_COMMAND}?${args})`);
  md.isTrusted = { enabledCommands: [SHOW_COMMIT_COMMAND] };
  return md;
}
