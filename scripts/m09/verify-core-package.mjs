import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const test = fileURLToPath(
  new URL('../../packages/prompt-engine/tests/core-install.test.mjs', import.meta.url),
);
const result = spawnSync(
  process.execPath,
  ['--import', './packages/prompt-engine/node_modules/tsx/dist/loader.mjs', '--test', test],
  {
    cwd: root,
    stdio: 'inherit',
    windowsHide: true,
  },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
