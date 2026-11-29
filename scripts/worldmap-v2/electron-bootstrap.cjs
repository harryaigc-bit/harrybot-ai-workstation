'use strict';
// WorldMap V2 runtime checks: isolates userData/logs under .tmp/worldmap-v2/runtime; production handlers are untouched.
const { app } = require('electron');
const { resolve, join, sep } = require('node:path');
const { mkdirSync, realpathSync } = require('node:fs');
const root = resolve(__dirname, '../..');
const userData = realpathSync(resolve(process.env.WORLDMAP_RUNTIME_USER_DATA || ''));
const base = realpathSync(join(root, '.tmp/worldmap-v2/runtime'));
if (!userData.startsWith(base + sep))
  throw new Error(
    'WorldMap runtime data must stay in the isolated .tmp/worldmap-v2/runtime folder.',
  );
app.setPath('userData', userData);
for (const name of ['logs', 'crashDumps']) {
  const directory = join(userData, name);
  mkdirSync(directory, { recursive: true });
  app.setPath(name, directory);
}
require(join(root, 'apps/desktop/dist/main/index.cjs'));
