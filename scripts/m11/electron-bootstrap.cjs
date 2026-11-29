'use strict';
// Changes only isolated test userData/log locations; production handlers/dialogs are untouched.
const { app } = require('electron');
const { resolve, join, sep } = require('node:path');
const { mkdirSync, realpathSync } = require('node:fs');
const root = resolve(__dirname, '../..');
const userData = realpathSync(resolve(process.env.M11_SMOKE_USER_DATA || ''));
const base = realpathSync(join(root, '.tmp/m11/electron-runtime'));
if (!userData.startsWith(base + sep))
  throw new Error('M11 fixture must stay in isolated D-drive worktree.');
app.setPath('userData', userData);
for (const name of ['logs', 'crashDumps']) {
  const directory = join(userData, name);
  mkdirSync(directory, { recursive: true });
  app.setPath(name, directory);
}
app.disableHardwareAcceleration();
require(join(root, 'apps/desktop/dist/main/index.cjs'));
