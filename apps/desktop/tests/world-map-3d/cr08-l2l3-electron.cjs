'use strict';
// TEST_ONLY bootstrap for the CR-08 L2/L3 finalization E2E (glTF companion files in packages, durable
// backup file of an overwritten map). Starts the ACTUAL built Main (dist/main/index.cjs) with its registered
// handlers and Preload, and the ACTUAL renderer in dist/renderer. Only userData is redirected into the
// task-owned .tmp directory.
const { app } = require('electron');
const { resolve, join, sep } = require('node:path');
const { mkdirSync, realpathSync } = require('node:fs');
const root = resolve(__dirname, '../../../..');
const base = realpathSync(join(root, '.tmp/cr08-l2l3-e2e'));
const userData = realpathSync(process.env.CR08L2L3_USER_DATA || '');
if (!userData.startsWith(base + sep))
  throw new Error('TEST_ONLY userData must remain in .tmp/cr08-l2l3-e2e');
app.setPath('userData', userData);
for (const name of ['logs', 'crashDumps']) {
  const path = join(userData, name);
  mkdirSync(path, { recursive: true });
  app.setPath(name, path);
}
require(join(root, 'apps/desktop/dist/main/index.cjs'));
