import * as vscode from 'vscode';
import { classifySelectionChange, DEFAULT_WORD_SEPARATORS, type SelectionState } from '../core/clickDetector';
import type { AnnotationController } from './annotationController';

const toState = (s: vscode.Selection): SelectionState => ({
  startLine: s.start.line,
  startCharacter: s.start.character,
  endLine: s.end.line,
  endCharacter: s.end.character,
});

/**
 * Turns selection changes into clicks on the margin (see core/clickDetector.ts): a click highlights
 * the lines of the commit, a double-click opens the commit popup, anything else (the cursor moved)
 * clears the highlight.
 */
export class MarginClicks implements vscode.Disposable {
  private readonly previous = new WeakMap<vscode.TextEditor, SelectionState>();
  /** Selection we set ourselves after a double-click, whose change event is not a user action. */
  private restoring: { editor: vscode.TextEditor; line: number } | undefined;
  private readonly disposables: vscode.Disposable[];

  constructor(
    private readonly controller: AnnotationController,
    private readonly openCommit: (document: vscode.TextDocument, line: number) => void,
  ) {
    const remember = (editor: vscode.TextEditor | undefined): void => {
      if (editor) this.previous.set(editor, toState(editor.selection));
    };
    vscode.window.visibleTextEditors.forEach(remember);
    this.disposables = [
      vscode.window.onDidChangeTextEditorSelection((event) => this.onSelection(event)),
      vscode.window.onDidChangeActiveTextEditor(remember),
      vscode.window.onDidChangeVisibleTextEditors((editors) => editors.forEach(remember)),
    ];
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
  }

  private onSelection(event: vscode.TextEditorSelectionChangeEvent): void {
    const editor = event.textEditor;
    const document = editor.document;
    const next = toState(event.selections[0]!);
    const previous = this.previous.get(editor);
    this.previous.set(editor, next);
    if (!this.controller.isAnnotated(document)) return;

    const restoring = this.restoring;
    if (restoring?.editor === editor) {
      this.restoring = undefined;
      if (next.startLine === restoring.line && next.startCharacter === 0 && next.endCharacter === 0) return;
    }

    const result =
      event.selections.length === 1 && next.startLine < document.lineCount
        ? classifySelectionChange(
            previous,
            next,
            event.kind === vscode.TextEditorSelectionChangeKind.Mouse,
            document.lineAt(next.startLine).text,
            vscode.workspace.getConfiguration('editor', document).get<string>('wordSeparators') ??
              DEFAULT_WORD_SEPARATORS,
          )
        : ({ kind: 'other' } as const);

    switch (result.kind) {
      case 'click':
        this.controller.highlight(document, this.controller.commitAt(document, result.line)?.hash);
        break;
      case 'double': {
        // Undo the word selection made by the double-click: the user clicked a name, not the code.
        this.restoring = { editor, line: result.line };
        editor.selection = new vscode.Selection(result.line, 0, result.line, 0);
        this.controller.highlight(document, this.controller.commitAt(document, result.line)?.hash);
        this.openCommit(document, result.line);
        break;
      }
      case 'other':
        this.controller.highlight(document, undefined);
        break;
    }
  }
}
