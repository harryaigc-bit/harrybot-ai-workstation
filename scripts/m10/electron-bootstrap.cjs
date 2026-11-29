'use strict';
const { app } = require('electron');
const { resolve, join, sep } = require('node:path');
const { mkdirSync, realpathSync } = require('node:fs');
const root = resolve(__dirname, '../..');
const userData = resolve(process.env.M10_SMOKE_USER_DATA || '');
const base = realpathSync(join(root, '.tmp/m10/electron-runtime'));
if (!realpathSync(userData).startsWith(base + sep))
  throw new Error('M10 fixture outside isolated worktree.');
app.setPath('userData', userData);
for (const name of ['logs', 'crashDumps']) {
  const directory = join(userData, name);
  mkdirSync(directory, { recursive: true });
  app.setPath(name, directory);
}
app.disableHardwareAcceleration();
globalThis.__m10RegisterTestMedia = (config, recorded) =>
  require('./runtime-media-owner.cjs').register(root, config, recorded);
require(join(root, 'apps/desktop/dist/main/index.cjs'));
