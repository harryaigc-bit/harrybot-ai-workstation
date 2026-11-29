'use strict';
// TEST_ONLY bootstrap for CR-06c (public read-only 3D preview). Starts the ACTUAL built Main (dist/main/index.cjs) with its
// registered handlers and Preload, and the ACTUAL renderer in dist/renderer. Only userData is
// redirected into the task-owned .tmp directory.
const { app } = require('electron');
const { resolve, join, sep } = require('node:path');
const { mkdirSync, realpathSync } = require('node:fs');
const root = resolve(__dirname, '../../../..');
const base = realpathSync(join(root, '.tmp/cr06c-complete'));
const userData = realpathSync(process.env.CR06C_USER_DATA || '');
if (!userData.startsWith(base + sep))
  throw new Error('TEST_ONLY userData must remain in .tmp/cr06c-complete');
app.setPath('userData', userData);
for (const name of ['logs', 'crashDumps']) {
  const path = join(userData, name);
  mkdirSync(path, { recursive: true });
  app.setPath(name, path);
}
// Diagnostics only (CR-08 follow-up): what the Main process saw when a run lost its window. The app starts no crash
// reporter, so a missing crash dump proves nothing; these events tell a crash (render/child process gone) from a normal
// close (window close, quit, exit code 0). The driver prints this file when a run fails.
const { appendFileSync } = require('node:fs');
const lifecycle = join(userData, 'lifecycle.log');
const note = (message) => {
  try {
    appendFileSync(lifecycle, `${Date.now()} ${message}\n`);
  } catch {
    /* diagnostics must never affect the run */
  }
};
app.on('render-process-gone', (_event, _contents, details) =>
  note(`render-process-gone ${JSON.stringify(details)}`),
);
app.on('child-process-gone', (_event, details) =>
  note(`child-process-gone ${JSON.stringify(details)}`),
);
app.on('browser-window-created', (_event, window) => {
  window.on('close', () => note('window close'));
  window.on('closed', () => note('window closed'));
  window.on('unresponsive', () => note('window unresponsive'));
});
app.on('before-quit', () => note('before-quit'));
app.on('window-all-closed', () => note('window-all-closed'));
process.on('exit', (code) => note(`process exit ${code}`));
require(join(root, 'apps/desktop/dist/main/index.cjs'));
