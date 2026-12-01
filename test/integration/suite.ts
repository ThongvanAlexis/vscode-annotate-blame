/**
 * Runs inside a real VS Code (see runTest.ts), on the fixture repository. Drives the window with
 * mouse and key events through the DevTools protocol (cdp.ts) and reads back what is drawn.
 */
import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { parseLinePorcelain, shortDate } from '../../src/core/blame';
import type { BlameAnnotateApi } from '../../src/extension';
import { APP, APP_BLAME, COMMITS, MARKDOWN_LOOKING_MESSAGE, SPACED } from '../fixture/fixtureRepo';
import { Cdp, type Point } from './cdp';

type Check = [name: string, body: () => Promise<void>];

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const NBSP = /\u00a0/g;

async function waitFor<T>(what: string, probe: () => T | undefined | false | Promise<T | undefined | false>, timeoutMs = 5000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const value = await probe();
    if (value !== undefined && value !== false) return value;
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${what}`);
    await sleep(50);
  }
}

/** One visible line of the active editor as drawn: margin text and where things are on screen. */
interface DrawnLine {
  /** 1-based, from the line numbers. */
  readonly number: number;
  /** Margin text with spaces, or null when the line has no margin. */
  readonly margin: string | null;
  readonly marginPoint: Point | null;
  /** Left edge of the first character of code, or null for an empty line. */
  readonly codeLeft: number | null;
  readonly codePoint: Point | null;
  /** Middle of the line number. */
  readonly numberPoint: Point;
}

const READ_LINES = `(() => {
  const editor = document.querySelector('.editor-group-container.active .monaco-editor');
  if (!editor) return [];
  const viewLines = [...editor.querySelectorAll('.view-lines .view-line')];
  return [...editor.querySelectorAll('.margin-view-overlays .line-numbers')].map((ln) => {
    const top = ln.getBoundingClientRect().top;
    const line = viewLines.find((v) => Math.abs(v.getBoundingClientRect().top - top) < 1);
    const spans = line ? [...line.querySelectorAll('span')] : [];
    const withBefore = (s) => { const c = getComputedStyle(s, '::before').content; return c && c !== 'none' && c !== 'normal'; };
    const deco = spans.find(withBefore);
    const text = spans.find((s) => !withBefore(s) && s.children.length === 0 && s.textContent.trim() !== '');
    const r = deco ? deco.getBoundingClientRect() : null;
    const t = text ? text.getBoundingClientRect() : null;
    const n = ln.getBoundingClientRect();
    let margin = null;
    if (deco) margin = JSON.parse(getComputedStyle(deco, '::before').content);
    return {
      number: Number(ln.textContent),
      margin,
      marginPoint: r ? { x: r.left + 12, y: r.top + r.height / 2 } : null,
      codeLeft: t ? t.left : null,
      codePoint: t ? { x: t.left + Math.min(t.width / 2, 20), y: t.top + t.height / 2 } : null,
      numberPoint: { x: n.left + n.width / 2, y: n.top + n.height / 2 },
    };
  });
})()`;

// VS Code draws context menus inside a shadow root.
const READ_MENU = `(() => {
  const roots = [document];
  const walk = (root) => { for (const el of root.querySelectorAll('*')) if (el.shadowRoot) { roots.push(el.shadowRoot); walk(el.shadowRoot); } };
  walk(document);
  return roots.flatMap((root) => [...root.querySelectorAll('.monaco-menu .action-item .action-label')])
    .map((a) => { const r = a.getBoundingClientRect(); return { label: a.textContent.trim(), x: r.left + r.width / 2, y: r.top + r.height / 2, visible: r.width > 0 }; })
    .filter((a) => a.visible);
})()`;

interface Shown {
  readonly title: string;
  readonly message: string;
  readonly buttons: readonly vscode.MessageItem[];
}

export async function run(): Promise<void> {
  const extension = vscode.extensions.getExtension<BlameAnnotateApi>('ThongvanAlexis.annotate-blame');
  assert.ok(extension, 'extension not loaded');
  const api = await extension.activate();
  const hashes = (process.env['BLAME_ANNOTATE_FIXTURE_HASHES'] ?? '').split(',');
  const screenshots = process.env['BLAME_ANNOTATE_SCREENSHOTS'] ?? '';
  fs.mkdirSync(screenshots, { recursive: true });
  const root = vscode.workspace.workspaceFolders![0]!.uri;
  const cdp = await Cdp.connect(Number(process.env['BLAME_ANNOTATE_CDP_PORT']), 'fixture repo');
  // VS Code refuses to show dialogs during extension tests: record what the popup would show.
  const shown: Shown[] = [];
  api.popup.present = async (title, message, buttons) => {
    shown.push({ title, message, buttons });
    return undefined;
  };
  const nextPopup = async (count: number): Promise<Shown | undefined> => {
    await sleep(1000);
    return shown.length > count ? shown[shown.length - 1] : undefined;
  };

  const open = async (relative: string): Promise<vscode.TextEditor> => {
    const editor = await vscode.window.showTextDocument(vscode.Uri.joinPath(root, relative), { preview: false });
    await sleep(300);
    return editor;
  };
  const lines = (): Promise<DrawnLine[]> => cdp.evaluate<DrawnLine[]>(READ_LINES);
  const drawn = async (number: number): Promise<DrawnLine> =>
    waitFor(`line ${number} on screen`, async () => (await lines()).find((l) => l.number === number));
  const menu = async (): Promise<{ label: string; x: number; y: number }[]> =>
    waitFor('context menu', async () => {
      const items = await cdp.evaluate<{ label: string; x: number; y: number }[]>(READ_MENU);
      return items.length > 0 ? items : undefined;
    });
  /** Picks a context menu entry: points at it (VS Code highlights it), then presses Enter. */
  const choose = async (item: Point): Promise<void> => {
    await cdp.move(item);
    await sleep(200);
    await cdp.key('Enter');
  };
  const shot = (name: string): Promise<void> => cdp.screenshot(path.join(screenshots, `${name}.png`));
  const restMouseOn = async (point: Point | null): Promise<void> => {
    assert.ok(point, 'nothing to point at');
    // Move a little first: VS Code only starts a hover on a real mouse move.
    await cdp.move({ x: point.x + 3, y: point.y });
    await cdp.move(point);
  };
  const annotateApp = async (): Promise<vscode.TextEditor> => {
    const editor = await open(APP);
    await vscode.commands.executeCommand('blameAnnotate.annotate');
    await waitFor('annotation', () => api.controller.isAnnotated(editor.document));
    await waitFor('margin drawn', async () => (await drawn(1)).margin !== null);
    return editor;
  };
  const expectedLabel = (line: number): { author: string; date: string } => {
    const commit = COMMITS[APP_BLAME[line]!]!;
    const date = shortDate({ authorTime: Date.parse(commit.date) / 1000, authorTz: commit.date.slice(-6).replace(':', '') });
    return { author: commit.author, date };
  };

  const checks: Check[] = [
    [
      'the margin shows the author and date of every line, the code stays aligned',
      async () => {
        await annotateApp();
        await cdp.move({ x: 5, y: 5 });
        await shot('01-annotated');
        const all = (await lines()).filter((l) => l.number <= APP_BLAME.length);
        assert.equal(all.length, APP_BLAME.length);
        for (const l of all) {
          const { author, date } = expectedLabel(l.number - 1);
          const margin = l.margin!.replace(NBSP, ' ');
          assert.ok(margin.endsWith(date), `line ${l.number}: ${margin}`);
          assert.ok(author.startsWith(margin.slice(0, 8)), `line ${l.number}: ${margin} is not ${author}`);
        }
        // Lines 1, 2, 4 and 5 start at column 0: their code must start at the same x, past the margin.
        const lefts = new Set([1, 2, 4, 5].map((n) => all[n - 1]!.codeLeft));
        assert.equal(lefts.size, 1, `code starts at ${[...lefts].join(', ')}`);
        assert.ok(all[0]!.codeLeft! > all[0]!.marginPoint!.x + 100, 'the code is not pushed right by the margin');
      },
    ],
    [
      "the mouse resting on code highlights every line of that line's commit, with no hover",
      async () => {
        const document = vscode.window.activeTextEditor!.document;
        await restMouseOn((await drawn(7)).codePoint); // line 7: Bob's return
        await waitFor('highlight of Bob', () => api.controller.highlightedCommit(document) === hashes[1]);
        await sleep(400);
        await shot('02-hover-code-bob');
        const blameHover = await cdp.evaluate<boolean>(
          `[...document.querySelectorAll('.monaco-hover')].some((h) => h.getBoundingClientRect().width > 0 && h.innerText.includes('Show commit message'))`,
        );
        assert.equal(blameHover, false, 'the blame hover must stay off the code');
        await restMouseOn((await drawn(5)).codePoint); // line 5: Alice's def main
        await waitFor('highlight moves', () => api.controller.highlightedCommit(document) === hashes[0]);
      },
    ],
    [
      'the mouse resting on a name highlights its commit too',
      async () => {
        const document = vscode.window.activeTextEditor!.document;
        await restMouseOn((await drawn(4)).marginPoint); // line 4: Bob's comment
        await waitFor('highlight of Bob', () => api.controller.highlightedCommit(document) === hashes[1]);
        await restMouseOn((await drawn(2)).marginPoint); // line 2: Alice's last commit
        await waitFor('highlight moves', () => api.controller.highlightedCommit(document) === hashes[2]);
      },
    ],
    [
      'fallback: the link in the hover opens the popup, the hover text is plain',
      async () => {
        const count = shown.length;
        const hash = hashes[1]!.slice(0, 8);
        await restMouseOn((await drawn(4)).marginPoint);
        const hover = await waitFor('hover of line 4 with a link', () =>
          cdp
            .evaluate<{ text: string; link: Point } | null>(
              `(() => {
                const a = [...document.querySelectorAll('.monaco-hover a')].find((x) =>
                  x.textContent === 'Show commit message' && x.getBoundingClientRect().width > 0 &&
                  x.closest('.monaco-hover').innerText.includes('${hash}'));
                if (!a) return null;
                const r = a.getBoundingClientRect();
                return { text: a.closest('.monaco-hover').innerText.replace(/\u00a0/g, ' '), link: { x: r.left + r.width / 2, y: r.top + r.height / 2 } };
              })()`,
            )
            .then((h) => h ?? undefined),
        );
        assert.ok(hover.text.includes(`${hash}  ${COMMITS[1]!.author}  2024-03-15`), hover.text);
        assert.ok(hover.text.includes('Comment and return code'), hover.text);
        await cdp.click(hover.link);
        const popup = await nextPopup(count);
        assert.ok(popup?.title.includes(COMMITS[1]!.author), 'no popup from the hover link');
      },
    ],
    [
      'double-click on a name opens the popup with the message as written',
      async () => {
        const count = shown.length;
        await cdp.click((await drawn(1)).marginPoint!, 2);
        const popup = await nextPopup(count);
        assert.ok(popup, 'no popup');
        assert.equal(popup.message, MARKDOWN_LOOKING_MESSAGE);
        assert.ok(popup.title.startsWith(hashes[0]!.slice(0, 8)), popup.title);
        assert.ok(popup.title.includes(COMMITS[0]!.author), popup.title);
        assert.ok(popup.title.includes('2024-03-01'), popup.title);
        // Close instead of the Cancel that VS Code adds when no button closes the dialog.
        assert.deepEqual(
          popup.buttons.map((b) => b.title),
          ['Copy Hash', 'Copy Message', 'View Diff', 'Close'],
        );
        assert.equal(popup.buttons.at(-1)?.isCloseAffordance, true);
        const selection = vscode.window.activeTextEditor!.selection;
        assert.ok(selection.isEmpty && selection.start.character === 0, 'the word selection is undone');
      },
    ],
    [
      'double-click on the name of an indented line opens the popup',
      async () => {
        const count = shown.length;
        await cdp.click((await drawn(6)).marginPoint!, 2);
        const popup = await nextPopup(count);
        assert.ok(popup?.title.includes(COMMITS[0]!.author), 'no popup');
      },
    ],
    [
      'a double-click on the code itself opens nothing',
      async () => {
        const count = shown.length;
        await cdp.click((await drawn(1)).codePoint!, 2);
        assert.equal(await nextPopup(count), undefined);
      },
    ],
    [
      'known limit: double-click on an empty line or a line starting with # opens nothing',
      async () => {
        // VS Code's word selection is empty there, so the second click changes nothing and reports
        // nothing. Kept as a check so that a VS Code change in either direction gets noticed.
        for (const number of [3, 4]) {
          const count = shown.length;
          await cdp.click((await drawn(number)).marginPoint!, 2);
          assert.equal(await nextPopup(count), undefined, `line ${number}`);
        }
      },
    ],
    [
      'fallback: right click on such a line, Show Commit Message',
      async () => {
        const count = shown.length;
        await cdp.click((await drawn(4)).marginPoint!, 1, 'right');
        const show = (await menu()).find((i) => i.label === 'Show Commit Message');
        assert.ok(show);
        await choose(show);
        const popup = await nextPopup(count);
        assert.ok(popup?.title.includes(COMMITS[1]!.author), 'no popup for line 4');
      },
    ],
    [
      'fallback: right click on the line number, Show Commit Message',
      async () => {
        const count = shown.length;
        await cdp.click((await drawn(3)).numberPoint, 1, 'right');
        const items = await menu();
        await shot('04-line-number-menu');
        const show = items.find((i) => i.label === 'Show Commit Message');
        assert.ok(show, items.map((i) => i.label).join(', '));
        await choose(show);
        const popup = await nextPopup(count);
        assert.ok(popup?.title.includes(COMMITS[0]!.author), 'no popup for line 3');
      },
    ],
    [
      'View Diff in the popup opens the change of that commit to the file',
      async () => {
        const document = vscode.window.activeTextEditor!.document;
        api.popup.present = async (title, message, buttons) => {
          shown.push({ title, message, buttons });
          return buttons.find((b) => b.title === 'View Diff');
        };
        try {
          await vscode.commands.executeCommand('blameAnnotate.showCommit', document.uri.toString(), 3);
          const input = await waitFor('diff editor', () => {
            const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
            return tab?.input instanceof vscode.TabInputTextDiff ? tab.input : undefined;
          });
          const text = async (uri: vscode.Uri): Promise<string> => (await vscode.workspace.openTextDocument(uri)).getText();
          // Line 4 comes from Bob's commit: before it, Alice's first version; after it, Bob's.
          assert.equal(await text(input.original), COMMITS[0]!.files[APP]);
          assert.equal(await text(input.modified), COMMITS[1]!.files[APP]);
          await shot('05-diff');
          await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
          await open(APP);
        } finally {
          api.popup.present = async (title, message, buttons) => {
            shown.push({ title, message, buttons });
            return undefined;
          };
        }
      },
    ],
    [
      'right click on the margin offers Disable Annotate, which removes the margin',
      async () => {
        const editor = vscode.window.activeTextEditor!;
        await cdp.click((await drawn(2)).marginPoint!, 1, 'right');
        const items = await menu();
        await shot('04-context-menu');
        const labels = items.map((i) => i.label);
        assert.ok(labels.includes('Show Commit Message'), labels.join(', '));
        assert.ok(!labels.includes('Annotate with Git Blame'), labels.join(', '));
        const disable = items.find((i) => i.label === 'Disable Annotate');
        assert.ok(disable, labels.join(', '));
        await choose(disable);
        await waitFor('annotation removed', () => !api.controller.isAnnotated(editor.document));
        await waitFor('margin gone', async () => (await drawn(1)).margin === null);
      },
    ],
    [
      'right click offers Annotate with Git Blame on a tracked file',
      async () => {
        const editor = vscode.window.activeTextEditor!;
        await cdp.click((await drawn(2)).codePoint!, 1, 'right');
        const items = await menu();
        const annotate = items.find((i) => i.label === 'Annotate with Git Blame');
        assert.ok(annotate, items.map((i) => i.label).join(', '));
        await choose(annotate);
        await waitFor('annotation', () => api.controller.isAnnotated(editor.document));
      },
    ],
    [
      'Escape removes the margin',
      async () => {
        const editor = vscode.window.activeTextEditor!;
        // Escape first closes notifications, hovers and other widgets; none must be open here.
        await vscode.commands.executeCommand('notifications.clearAll');
        await cdp.move({ x: 5, y: 5 });
        await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');
        editor.selection = new vscode.Selection(1, 0, 1, 0);
        await sleep(200);
        await cdp.key('Escape');
        await waitFor('annotation removed', () => !api.controller.isAnnotated(editor.document));
      },
    ],
    [
      'an edited line reads "Not committed" and the other lines keep their place',
      async () => {
        const editor = await annotateApp();
        const before = await lines();
        await editor.edit((b) => b.insert(new vscode.Position(3, 0), 'x = 1  '));
        await waitFor('label of the edited line', async () => (await drawn(4)).margin?.replace(NBSP, ' ').startsWith('Not committed'));
        await shot('06-edited');
        const after = await lines();
        for (const l of after.filter((x) => x.number !== 4 && x.number <= APP_BLAME.length)) {
          const old = before.find((b) => b.number === l.number)!;
          assert.equal(l.margin, old.margin, `line ${l.number}`);
          assert.equal(l.codeLeft, old.codeLeft, `line ${l.number} moved`);
        }
        await vscode.commands.executeCommand('undo');
        await waitFor('blame again after undo', async () => (await drawn(4)).margin?.replace(NBSP, ' ').startsWith('Bob'), 5000);
        await vscode.commands.executeCommand('blameAnnotate.disable');
      },
    ],
    [
      'other files are not annotated; untracked files offer nothing',
      async () => {
        const app = (await annotateApp()).document;
        const spaced = await open(SPACED);
        assert.equal(api.controller.isAnnotated(spaced.document), false);
        assert.equal((await drawn(1)).margin, null);
        const untracked = await open('untracked.py');
        await vscode.commands.executeCommand('blameAnnotate.annotate');
        await sleep(500);
        assert.equal(api.controller.isAnnotated(untracked.document), false);
        assert.equal(api.controller.isAnnotated(app), true);
        api.controller.remove(app);
      },
    ],
  ];

  const extra = process.env['BLAME_ANNOTATE_CHECK_FILE'];
  if (extra) {
    checks.push([
      `every line of ${path.basename(extra)} matches git blame on the command line`,
      async () => {
        const editor = await vscode.window.showTextDocument(vscode.Uri.file(extra));
        await vscode.commands.executeCommand('blameAnnotate.annotate');
        await waitFor('annotation', () => api.controller.isAnnotated(editor.document), 15000);
        const cli = parseLinePorcelain(
          execFileSync('git', ['blame', '--line-porcelain', '--', path.basename(extra)], {
            cwd: path.dirname(extra),
            encoding: 'utf8',
            maxBuffer: 64 * 1024 * 1024,
          }),
        );
        cli.lines.forEach((hash, line) => {
          const expected = cli.commits.get(hash)!;
          const got = api.controller.commitAt(editor.document, line)!;
          assert.equal(got.hash, hash, `line ${line + 1}`);
          assert.equal(got.author, expected.author, `line ${line + 1}`);
          assert.equal(shortDate(got), shortDate(expected), `line ${line + 1}`);
        });
        await shot('07-extra-file');
        console.log(`    ${cli.lines.length} lines checked`);
      },
    ]);
  }

  const failures: string[] = [];
  for (const [name, body] of checks) {
    try {
      await body();
      console.log(`  ok   ${name}`);
    } catch (error) {
      failures.push(name);
      console.log(`  FAIL ${name}\n       ${error instanceof Error ? error.message : String(error)}`);
      await shot(`fail-${failures.length}`).catch(() => undefined);
      await cdp.key('Escape').catch(() => undefined);
    }
  }
  cdp.close();
  if (failures.length > 0) throw new Error(`${failures.length} integration check(s) failed`);
}
