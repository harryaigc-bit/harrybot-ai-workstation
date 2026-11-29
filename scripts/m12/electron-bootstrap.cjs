'use strict';
// M12 runtime harness: isolates userData/logs under .tmp/m12; production handlers are untouched.
const { app } = require('electron');
const { resolve, join, sep } = require('node:path');
const { mkdirSync, realpathSync } = require('node:fs');
const root = resolve(__dirname, '../..');
const userData = realpathSync(resolve(process.env.M12_SMOKE_USER_DATA || ''));
const base = realpathSync(join(root, '.tmp/m12/electron-runtime'));
if (!userData.startsWith(base + sep))
  throw new Error('M12 runtime data must stay in the isolated worktree .tmp/m12 folder.');
app.setPath('userData', userData);
for (const name of ['logs', 'crashDumps']) {
  const directory = join(userData, name);
  mkdirSync(directory, { recursive: true });
  app.setPath(name, directory);
}
require(join(root, 'apps/desktop/dist/main/index.cjs'));
