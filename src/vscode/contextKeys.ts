import * as vscode from 'vscode';
import type { AnnotationController } from './annotationController';
import type { GitLocator } from './gitLocator';

/** True when the active editor shows a file tracked by git and not annotated yet. */
export const CAN_ANNOTATE = 'blameAnnotate.canAnnotate';
/** True when the active editor is annotated. */
export const ACTIVE = 'blameAnnotate.active';

/** Keeps the two context keys used by the menus and the Escape key in step with the active editor. */
export class ContextKeys implements vscode.Disposable {
  private generation = 0;
  private readonly disposables: vscode.Disposable[];

  constructor(
    private readonly controller: AnnotationController,
    private readonly locator: GitLocator,
  ) {
    this.disposables = [
      vscode.window.onDidChangeActiveTextEditor(() => void this.update()),
      controller.onDidChangeAnnotation(() => void this.update()),
      vscode.workspace.onDidSaveTextDocument(() => void this.update()),
    ];
    void this.update();
  }

  async update(): Promise<void> {
    const generation = ++this.generation;
    const document = vscode.window.activeTextEditor?.document;
    const active = document !== undefined && this.controller.isAnnotated(document);
    await vscode.commands.executeCommand('setContext', ACTIVE, active);
    const canAnnotate = document !== undefined && !active && (await this.locator.isTracked(document.uri));
    // A newer update started while git was answering: its answer wins.
    if (generation === this.generation) await vscode.commands.executeCommand('setContext', CAN_ANNOTATE, canAnnotate);
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
  }
}
