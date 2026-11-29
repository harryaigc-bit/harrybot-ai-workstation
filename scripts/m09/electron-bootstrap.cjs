'use strict';
const { app } = require('electron');
const { resolve, join, sep } = require('node:path');
const { mkdirSync } = require('node:fs');
const root = resolve(__dirname, '../..');
const userData = resolve(process.env.M09_SMOKE_USER_DATA || '');
const base = join(root, '.tmp/m09/electron-runtime');
if (!userData.startsWith(base + sep))
  throw new Error('Runtime userData must be in its own worktree fixture.');
mkdirSync(userData, { recursive: true });
app.setPath('userData', userData);
for (const name of ['logs', 'crashDumps']) {
  const directory = join(userData, name);
  mkdirSync(directory, { recursive: true });
  app.setPath(name, directory);
}
app.disableHardwareAcceleration();
require(join(root, 'apps/desktop/dist/main/index.cjs'));
