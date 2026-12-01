/**
 * Builds the fixture repository, then starts a separate VS Code (temporary profile, other
 * extensions disabled, DevTools port open) on it and runs suite.ts inside it. Uses the VS Code
 * installed on this machine when it can find it, otherwise @vscode/test-electron downloads one into
 * .vscode-test/.
 *
 *   npm run test:integration
 *   VSCODE_EXECUTABLE=<path to Code.exe> npm run test:integration
 *   BLAME_ANNOTATE_CHECK_FILE=<file in any repository> npm run test:integration
 *     also compares the margin of that file with `git blame` on the command line
 */
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as path from 'node:path';
import { runTests } from '@vscode/test-electron';
import { createFixtureRepo } from '../fixture/fixtureRepo';

function installedVSCode(): string | undefined {
  if (process.env['VSCODE_EXECUTABLE']) return process.env['VSCODE_EXECUTABLE'];
  const candidates =
    process.platform === 'win32'
      ? [path.join(process.env['LOCALAPPDATA'] ?? '', 'Programs', 'Microsoft VS Code', 'Code.exe')]
      : process.platform === 'darwin'
        ? ['/Applications/Visual Studio Code.app/Contents/MacOS/Electron']
        : ['/usr/share/code/code'];
  return candidates.find((p) => fs.existsSync(p));
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => (typeof address === 'object' && address ? resolve(address.port) : reject(new Error('no port'))));
    });
  });
}

/** Settings of the throwaway profile: dialogs and menus drawn by VS Code, so the tests can read them. */
const TEST_SETTINGS = {
  'window.dialogStyle': 'custom',
  'window.menuStyle': 'custom',
  'window.titleBarStyle': 'custom',
  'workbench.startupEditor': 'none',
  'workbench.tips.enabled': false,
  'editor.hover.delay': 300,
  'editor.minimap.enabled': false,
  'git.autoRepositoryDetection': true,
  'security.workspace.trust.enabled': false,
};

async function main(): Promise<void> {
  const root = path.resolve(__dirname, '..');
  const profile = path.join(root, '.vscode-test');
  // A space in the path, like a Windows user folder with a space in its name.
  const repo = createFixtureRepo(path.join(profile, 'fixture repo'));
  const userData = path.join(profile, 'user-data');
  fs.mkdirSync(path.join(userData, 'User'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'User', 'settings.json'), JSON.stringify(TEST_SETTINGS, null, 2));
  const port = await freePort();
  const executable = installedVSCode();
  const code = await runTests({
    ...(executable ? { vscodeExecutablePath: executable } : {}),
    extensionDevelopmentPath: root,
    extensionTestsPath: path.join(root, 'dist-test', 'suite.js'),
    extensionTestsEnv: {
      BLAME_ANNOTATE_CDP_PORT: String(port),
      BLAME_ANNOTATE_FIXTURE_HASHES: repo.hashes.join(','),
      BLAME_ANNOTATE_SCREENSHOTS: path.join(profile, 'screenshots'),
      ...(process.env['BLAME_ANNOTATE_CHECK_FILE']
        ? { BLAME_ANNOTATE_CHECK_FILE: process.env['BLAME_ANNOTATE_CHECK_FILE'] }
        : {}),
    },
    launchArgs: [
      repo.root,
      '--disable-extensions',
      `--user-data-dir=${userData}`,
      `--extensions-dir=${path.join(profile, 'extensions')}`,
      `--remote-debugging-port=${port}`,
      '--skip-welcome',
      '--skip-release-notes',
      '--disable-workspace-trust',
      '--new-window',
    ],
  });
  process.exit(code);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
