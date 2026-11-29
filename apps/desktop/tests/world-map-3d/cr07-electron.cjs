'use strict';
// TEST_ONLY bootstrap for CR-07 (creative spatial editing). Starts the ACTUAL built Main
// (dist/main/index.cjs) with its registered handlers and Preload, and the ACTUAL renderer in
// dist/renderer. Only userData is redirected into the task-owned .tmp directory.
const { app } = require('electron');
const { resolve, join, sep } = require('node:path');
const { mkdirSync, realpathSync } = require('node:fs');
const root = resolve(__dirname, '../../../..');
const base = realpathSync(join(root, '.tmp/cr07'));
const userData = realpathSync(process.env.CR07_USER_DATA || '');
if (!userData.startsWith(base + sep))
  throw new Error('TEST_ONLY userData must remain in .tmp/cr07');
app.setPath('userData', userData);
for (const name of ['logs', 'crashDumps']) {
  const path = join(userData, name);
  mkdirSync(path, { recursive: true });
  app.setPath(name, path);
}
require(join(root, 'apps/desktop/dist/main/index.cjs'));
