import * as path from 'node:path';
import * as vscode from 'vscode';
import { GitCommandError, GitNotFoundError } from './git/gitProcess';
import { AnnotationController } from './vscode/annotationController';
import { ContextKeys } from './vscode/contextKeys';
import { GitLocator } from './vscode/gitLocator';
import { MarginHoverProvider } from './vscode/marginHover';
import { readSettings, SECTION } from './vscode/settings';

/** Returned by `activate`; used by the integration tests. */
export interface BlameAnnotateApi {
  readonly controller: AnnotationController;
  readonly contextKeys: ContextKeys;
}

/**
 * What a command receives: nothing (command palette, keybinding), the editor's URI (editor context
 * menu) or `{ lineNumber, uri }` (line number context menu, 1-based).
 */
type CommandTarget = vscode.Uri | { lineNumber?: number; uri?: vscode.Uri } | undefined;

function resolveEditor(target: CommandTarget): vscode.TextEditor | undefined {
  const active = vscode.window.activeTextEditor;
  const uri =
    target instanceof vscode.Uri ? target : target?.uri instanceof vscode.Uri ? target.uri : undefined;
  if (uri === undefined) return active;
  if (active?.document.uri.toString() === uri.toString()) return active;
  return vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === uri.toString());
}

export function activate(context: vscode.ExtensionContext): BlameAnnotateApi {
  const output = vscode.window.createOutputChannel('Annotate with Git Blame', { log: true });
  const log = (message: string): void => output.warn(message);
  let settings = readSettings();
  const locator = new GitLocator();
  const controller = new AnnotationController(settings, log);
  const contextKeys = new ContextKeys(controller, locator);

  async function annotate(target: CommandTarget): Promise<void> {
    const editor = resolveEditor(target);
    if (!editor) return;
    const document = editor.document;
    const name = path.basename(document.uri.fsPath);
    try {
      const git = await locator.locate(document.uri);
      if (!git) {
        void vscode.window.showWarningMessage(`${name} is not in a git repository.`);
        return;
      }
      if (!(await locator.isTracked(document.uri))) {
        void vscode.window.showWarningMessage(`${name} is not tracked by git.`);
        return;
      }
      await controller.annotate(document, git);
    } catch (error) {
      if (error instanceof GitNotFoundError) {
        void vscode.window.showErrorMessage('git was not found. Install Git, or set the git.path setting.');
      } else if (error instanceof GitCommandError) {
        log(`git ${error.args.join(' ')}: ${error.stderr}`);
        void vscode.window.showErrorMessage(`git blame failed for ${name}: ${error.message.split('\n')[0]}`);
      } else {
        log(String(error));
        void vscode.window.showErrorMessage(`Could not annotate ${name}: ${String(error)}`);
      }
    }
  }

  function disable(target: CommandTarget): void {
    const editor = resolveEditor(target);
    if (editor) controller.remove(editor.document);
  }

  context.subscriptions.push(
    output,
    controller,
    contextKeys,
    vscode.languages.registerHoverProvider({ scheme: 'file' }, new MarginHoverProvider(controller, () => settings)),
    vscode.commands.registerCommand('blameAnnotate.annotate', annotate),
    vscode.commands.registerCommand('blameAnnotate.disable', disable),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration(SECTION)) return;
      settings = readSettings();
      controller.updateSettings(settings);
    }),
  );
  return { controller, contextKeys };
}

export function deactivate(): void {}
