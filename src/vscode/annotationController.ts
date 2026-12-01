import * as vscode from 'vscode';
import { type Blame, type CommitInfo, isUncommitted } from '../core/blame';
import { applyLineEdits } from '../core/lineEdits';
import { marginLabels } from '../core/marginText';
import { blameFile } from '../git/gitCommands';
import type { FileGit } from './gitLocator';
import type { Settings } from './settings';

/** Wait after the last keystroke before asking git again. */
const REFRESH_DELAY_MS = 600;
const NBSP = '\u00a0';

interface Annotation {
  readonly document: vscode.TextDocument;
  readonly git: FileGit;
  /** Commit of each line, kept in step with edits between two blames. */
  lines: string[];
  commits: ReadonlyMap<string, CommitInfo>;
  highlighted: string | undefined;
  refreshTimer: ReturnType<typeof setTimeout> | undefined;
  /** Bumped on each refresh so that a slow, outdated blame is dropped. */
  generation: number;
  readonly listeners: vscode.Disposable[];
}

/**
 * Keeps the blame margin of every annotated document: draws it in each visible editor of the
 * document, follows edits, asks git again after a pause, and highlights the lines of one commit.
 * An annotation belongs to one document; other documents are never touched.
 */
export class AnnotationController implements vscode.Disposable {
  private readonly annotations = new Map<string, Annotation>();
  private marginType: vscode.TextEditorDecorationType;
  private readonly highlightType: vscode.TextEditorDecorationType;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly changed = new vscode.EventEmitter<vscode.TextDocument>();
  /** Fires when a document gets or loses its annotation. */
  readonly onDidChangeAnnotation = this.changed.event;

  constructor(
    private settings: Settings,
    private readonly log: (message: string) => void,
  ) {
    this.marginType = createMarginType(settings.margin.width);
    this.highlightType = vscode.window.createTextEditorDecorationType({
      isWholeLine: true,
      backgroundColor: new vscode.ThemeColor('blameAnnotate.highlightBackground'),
      overviewRulerColor: new vscode.ThemeColor('blameAnnotate.highlightOverviewRuler'),
      overviewRulerLane: vscode.OverviewRulerLane.Center,
    });
    this.disposables.push(
      this.changed,
      vscode.window.onDidChangeVisibleTextEditors((editors) => {
        for (const editor of editors) {
          const annotation = this.annotations.get(key(editor.document));
          if (annotation) this.renderEditor(editor, annotation);
        }
      }),
      vscode.workspace.onDidChangeTextDocument((event) => this.onEdit(event)),
      vscode.workspace.onDidSaveTextDocument((document) => this.scheduleRefresh(document, 0)),
      vscode.workspace.onDidCloseTextDocument((document) => this.remove(document)),
    );
  }

  isAnnotated(document: vscode.TextDocument): boolean {
    return this.annotations.has(key(document));
  }

  /** The commit of a line of an annotated document. */
  commitAt(document: vscode.TextDocument, line: number): CommitInfo | undefined {
    const annotation = this.annotations.get(key(document));
    const hash = annotation?.lines[line];
    if (annotation === undefined || hash === undefined) return undefined;
    return annotation.commits.get(hash) ?? uncommittedCommit(hash);
  }

  gitOf(document: vscode.TextDocument): FileGit | undefined {
    return this.annotations.get(key(document))?.git;
  }

  /** Blames the document and shows the margin. Throws git errors to the caller. */
  async annotate(document: vscode.TextDocument, git: FileGit): Promise<void> {
    const blame = await blameDocument(git, document);
    const existing = this.annotations.get(key(document));
    if (existing) {
      this.apply(existing, blame);
      return;
    }
    const annotation: Annotation = {
      document,
      git,
      lines: [...blame.lines],
      commits: blame.commits,
      highlighted: undefined,
      refreshTimer: undefined,
      generation: 0,
      listeners: [],
    };
    // A commit, checkout or stash changes the blame without touching the document.
    if (git.repository) {
      annotation.listeners.push(git.repository.state.onDidChange(() => this.scheduleRefresh(document, REFRESH_DELAY_MS)));
    }
    this.annotations.set(key(document), annotation);
    this.render(annotation);
    this.changed.fire(document);
  }

  /** Removes the margin and the highlight of the document. */
  remove(document: vscode.TextDocument): void {
    const annotation = this.annotations.get(key(document));
    if (!annotation) return;
    clearTimeout(annotation.refreshTimer);
    annotation.listeners.forEach((l) => l.dispose());
    this.annotations.delete(key(document));
    for (const editor of editorsOf(document)) {
      editor.setDecorations(this.marginType, []);
      editor.setDecorations(this.highlightType, []);
    }
    this.changed.fire(document);
  }

  /** Highlights every line of commit `hash` (undefined: no highlight). */
  highlight(document: vscode.TextDocument, hash: string | undefined): void {
    const annotation = this.annotations.get(key(document));
    if (!annotation || annotation.highlighted === hash) return;
    annotation.highlighted = hash;
    for (const editor of editorsOf(document)) this.renderHighlight(editor, annotation);
  }

  highlightedCommit(document: vscode.TextDocument): string | undefined {
    return this.annotations.get(key(document))?.highlighted;
  }

  updateSettings(settings: Settings): void {
    const widthChanged = settings.margin.width !== this.settings.margin.width;
    this.settings = settings;
    if (widthChanged) {
      for (const annotation of this.annotations.values()) {
        for (const editor of editorsOf(annotation.document)) editor.setDecorations(this.marginType, []);
      }
      this.marginType.dispose();
      this.marginType = createMarginType(settings.margin.width);
    }
    for (const annotation of this.annotations.values()) this.render(annotation);
  }

  dispose(): void {
    for (const annotation of [...this.annotations.values()]) this.remove(annotation.document);
    this.marginType.dispose();
    this.highlightType.dispose();
    this.disposables.forEach((d) => d.dispose());
  }

  private onEdit(event: vscode.TextDocumentChangeEvent): void {
    const annotation = this.annotations.get(key(event.document));
    if (!annotation || event.contentChanges.length === 0) return;
    annotation.lines = applyLineEdits(
      annotation.lines,
      event.contentChanges.map((c) => ({ startLine: c.range.start.line, endLine: c.range.end.line, text: c.text })),
    );
    this.render(annotation);
    this.scheduleRefresh(event.document, REFRESH_DELAY_MS);
  }

  private scheduleRefresh(document: vscode.TextDocument, delay: number): void {
    const annotation = this.annotations.get(key(document));
    if (!annotation) return;
    clearTimeout(annotation.refreshTimer);
    annotation.refreshTimer = setTimeout(() => void this.refresh(annotation), delay);
  }

  private async refresh(annotation: Annotation): Promise<void> {
    const generation = ++annotation.generation;
    const version = annotation.document.version;
    try {
      const blame = await blameDocument(annotation.git, annotation.document);
      const current = this.annotations.get(key(annotation.document));
      // Dropped when the annotation was closed, or when the text changed while git was running
      // (that change already scheduled another refresh).
      if (current !== annotation || generation !== annotation.generation || annotation.document.version !== version) {
        return;
      }
      this.apply(annotation, blame);
    } catch (error) {
      this.log(`git blame failed for ${annotation.document.uri.fsPath}: ${String(error)}`);
    }
  }

  private apply(annotation: Annotation, blame: Blame): void {
    annotation.lines = [...blame.lines];
    annotation.commits = blame.commits;
    if (annotation.highlighted !== undefined && !annotation.lines.includes(annotation.highlighted)) {
      annotation.highlighted = undefined;
    }
    this.render(annotation);
  }

  private render(annotation: Annotation): void {
    for (const editor of editorsOf(annotation.document)) this.renderEditor(editor, annotation);
  }

  private renderEditor(editor: vscode.TextEditor, annotation: Annotation): void {
    const labels = marginLabels(
      { lines: annotation.lines, commits: annotation.commits },
      editor.document.lineCount,
      this.settings.margin,
    );
    const uncommittedColor = new vscode.ThemeColor('blameAnnotate.uncommittedForeground');
    const options = labels.map(
      (label, line): vscode.DecorationOptions => ({
        range: new vscode.Range(line, 0, line, 0),
        renderOptions: {
          before: {
            contentText: label.text.replaceAll(' ', NBSP),
            ...(label.uncommitted ? { color: uncommittedColor } : {}),
          },
        },
      }),
    );
    editor.setDecorations(this.marginType, options);
    this.renderHighlight(editor, annotation);
  }

  private renderHighlight(editor: vscode.TextEditor, annotation: Annotation): void {
    const hash = annotation.highlighted;
    const ranges: vscode.Range[] = [];
    if (hash !== undefined) {
      annotation.lines.forEach((h, line) => {
        if (h === hash && line < editor.document.lineCount) ranges.push(new vscode.Range(line, 0, line, 0));
      });
    }
    editor.setDecorations(this.highlightType, ranges);
  }
}

function key(document: vscode.TextDocument): string {
  return document.uri.toString();
}

function editorsOf(document: vscode.TextDocument): vscode.TextEditor[] {
  return vscode.window.visibleTextEditors.filter((e) => e.document === document);
}

function blameDocument(git: FileGit, document: vscode.TextDocument): Promise<Blame> {
  // Unsaved text is sent to git so that its lines match what the editor shows.
  return blameFile(git, document.uri.fsPath, document.isDirty ? document.getText() : undefined);
}

function uncommittedCommit(hash: string): CommitInfo | undefined {
  if (!isUncommitted(hash)) return undefined;
  return { hash, author: '', authorMail: '', authorTime: 0, authorTz: '+0000', summary: '', path: '' };
}

/**
 * The margin: text drawn before the first character of each line (a `before` decoration), in a
 * box of fixed width so that the code stays aligned. VS Code does not let extensions write text in
 * the real gutter; `gutterIconPath` only takes images.
 */
function createMarginType(width: number): vscode.TextEditorDecorationType {
  return vscode.window.createTextEditorDecorationType({
    before: {
      width: `${width}ch`,
      margin: '0 1ch 0 0',
      color: new vscode.ThemeColor('blameAnnotate.marginForeground'),
      backgroundColor: new vscode.ThemeColor('blameAnnotate.marginBackground'),
    },
    rangeBehavior: vscode.DecorationRangeBehavior.ClosedOpen,
  });
}
