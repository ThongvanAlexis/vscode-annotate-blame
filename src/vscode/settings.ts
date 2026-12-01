import * as vscode from 'vscode';
import type { MarginOptions } from '../core/marginText';

export interface Settings {
  readonly margin: MarginOptions;
  /** Show hash, author, date and summary when the mouse rests on the margin. */
  readonly hoverTooltip: boolean;
}

export const SECTION = 'blameAnnotate';

export function readSettings(): Settings {
  const c = vscode.workspace.getConfiguration(SECTION);
  return {
    margin: {
      width: c.get<number>('width', 26),
      showDate: c.get<boolean>('showDate', true),
      everyLine: c.get<boolean>('labelEveryLine', true),
    },
    hoverTooltip: c.get<boolean>('hoverTooltip', true),
  };
}
