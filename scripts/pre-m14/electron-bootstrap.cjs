'use strict';
// Pre-M14 runtime smoke: isolates userData/logs under .tmp/pre-m14-impl; production handlers are untouched.
const { app } = require('electron');
const { resolve, join, sep } = require('node:path');
const { mkdirSync, realpathSync } = require('node:fs');
const root = resolve(__dirname, '../..');
// PRE_M14_USER_DATA is the name used by the audit harness (ui-capture.mjs, .tmp/pre-m14).
const userData = realpathSync(
  resolve(process.env.PRE_M14_RUNTIME_USER_DATA || process.env.PRE_M14_USER_DATA || ''),
);
const bases = [
  '.tmp/pre-m14/electron-runtime',
  '.tmp/pre-m14-impl/electron-runtime',
  '.tmp/pre-m14-complete/electron-runtime',
  '.tmp/pre-m14-writing-desk/electron-runtime',
  '.tmp/cr01-integration/electron-runtime',
  '.tmp/pre-m14-integration/electron-runtime',
].flatMap((relative) => {
  try {
    return [realpathSync(join(root, relative))];
  } catch {
    return [];
  }
});
if (!bases.some((base) => userData.startsWith(base + sep)))
  throw new Error('Pre-M14 runtime data must stay in the isolated worktree .tmp folder.');
app.setPath('userData', userData);
for (const name of ['logs', 'crashDumps']) {
  const directory = join(userData, name);
  mkdirSync(directory, { recursive: true });
  app.setPath(name, directory);
}
require(join(root, 'apps/desktop/dist/main/index.cjs'));
