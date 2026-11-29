'use strict';
// M14 runtime smoke: isolates userData/logs under .tmp/m14/electron-runtime; production handlers are untouched.
const { app } = require('electron');
const { resolve, join, sep } = require('node:path');
const { mkdirSync, realpathSync } = require('node:fs');
const root = resolve(__dirname, '../..');
const userData = realpathSync(resolve(process.env.M14_RUNTIME_USER_DATA || ''));
const base = realpathSync(join(root, '.tmp/m14/electron-runtime'));
if (!userData.startsWith(base + sep))
  throw new Error('M14 runtime data must stay in the isolated worktree .tmp/m14 folder.');
app.setPath('userData', userData);
for (const name of ['logs', 'crashDumps']) {
  const directory = join(userData, name);
  mkdirSync(directory, { recursive: true });
  app.setPath(name, directory);
}
// The bootstrap is the Electron entry, so app.getAppPath() would be scripts/m14; the app resolves its
// resources (the packaged FACS head) from the application directory, exactly as with `electron apps/desktop`.
app.setAppPath(join(root, 'apps/desktop'));
require(join(root, 'apps/desktop/dist/main/index.cjs'));
