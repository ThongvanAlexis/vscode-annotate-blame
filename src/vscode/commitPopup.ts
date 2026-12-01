import * as vscode from 'vscode';
import { type CommitInfo, fullDate, isUncommitted, shortHash } from '../core/blame';
import { commitMessage } from '../git/gitCommands';
import type { AnnotationController } from './annotationController';
import { showCommitDiff } from './commitDiff';

const COPY_HASH = 'Copy Hash';
const COPY_MESSAGE = 'Copy Message';
const VIEW_DIFF = 'View Diff';

/** Shows the popup and resolves with the button pressed, if any. */
export type Present = (title: string, message: string, buttons: readonly string[]) => Thenable<string | undefined>;

/** A modal dialog whose `detail` is the message: VS Code shows it as plain text, line breaks kept. */
const modalDialog: Present = (title, message, buttons) =>
  vscode.window.showInformationMessage(title, { modal: true, detail: message }, ...buttons);

/** The popup opened by a double-click on the margin: hash, author, date, then the whole message. */
export class CommitPopup {
  /** Messages already read from git, by full hash. */
  private readonly messages = new Map<string, string>();
  /** Replaced by the integration tests: VS Code refuses to show dialogs while extension tests run. */
  present: Present = modalDialog;

  constructor(
    private readonly controller: AnnotationController,
    private readonly log: (message: string) => void,
  ) {}

  async show(document: vscode.TextDocument, line: number): Promise<void> {
    const commit = this.controller.commitAt(document, line);
    const git = this.controller.gitOf(document);
    if (!commit || !git) return;
    if (isUncommitted(commit.hash)) {
      await vscode.window.showInformationMessage(`Line ${line + 1} is not committed yet.`);
      return;
    }
    let message = this.messages.get(commit.hash);
    if (message === undefined) {
      try {
        message = await commitMessage(git, commit.hash);
      } catch (error) {
        this.log(`git show failed for ${commit.hash}: ${String(error)}`);
        await vscode.window.showErrorMessage(`Could not read the message of commit ${shortHash(commit.hash)}.`);
        return;
      }
      this.messages.set(commit.hash, message);
    }
    const choice = await this.present(title(commit), message, [COPY_HASH, COPY_MESSAGE, VIEW_DIFF]);
    if (choice === COPY_HASH) await vscode.env.clipboard.writeText(commit.hash);
    if (choice === COPY_MESSAGE) await vscode.env.clipboard.writeText(message);
    if (choice === VIEW_DIFF) await showCommitDiff(git, commit);
  }
}

/** Short hash, author and date, in that order. */
export function title(commit: CommitInfo): string {
  return `${shortHash(commit.hash)}  ·  ${commit.author}  ·  ${fullDate(commit)}`;
}
