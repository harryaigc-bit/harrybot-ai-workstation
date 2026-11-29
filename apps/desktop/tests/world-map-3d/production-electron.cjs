'use strict';
// TEST_ONLY bootstrap. Execute ACTUAL built Main, unchanged registered handlers/Preload.
const { app } = require('electron');
const { resolve, join, sep } = require('node:path');
const { mkdirSync, realpathSync } = require('node:fs');
const root = resolve(__dirname, '../../../..');
const base = realpathSync(join(root, '.tmp/3d-worldmap/wm-r02b-2b-production-binding'));
const userData = realpathSync(process.env.WM_BINDING_USER_DATA || '');
if (!userData.startsWith(base + sep))
  throw new Error('TEST_ONLY userData must remain inside phase .tmp');
app.setPath('userData', userData);
for (const name of ['logs', 'crashDumps']) {
  const path = join(userData, name);
  mkdirSync(path, { recursive: true });
  app.setPath(name, path);
}
require(join(root, 'apps/desktop/dist/main/index.cjs'));
