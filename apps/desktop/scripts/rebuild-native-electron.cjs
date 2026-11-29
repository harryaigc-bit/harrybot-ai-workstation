/**
 * Rebuild native addons of the desktop main process for the installed Electron ABI.
 *
 * better-sqlite3 installs a prebuilt binary for the Node.js running pnpm (e.g. Node 24,
 * NODE_MODULE_VERSION 137). The Electron main process needs a binary for Electron's own ABI
 * (Electron 33 → 130). This script re-runs the package's install step (prebuild-install, with
 * node-gyp fallback) targeting Electron. To return to the Node.js ABI for Node-only tooling,
 * run `pnpm rebuild better-sqlite3` from this package.
 *
 * Usage: pnpm --filter @hairuibo/desktop rebuild:native
 */

const { execSync } = require('node:child_process');
const { join } = require('node:path');

const electronVersion = require('electron/package.json').version;
const env = {
  ...process.env,
  npm_config_runtime: 'electron',
  npm_config_target: electronVersion,
  npm_config_disturl: 'https://electronjs.org/headers',
  npm_config_arch: process.arch,
  npm_config_target_arch: process.arch,
};

console.log(`[rebuild:native] better-sqlite3 -> Electron ${electronVersion} (${process.arch})`);
execSync('pnpm rebuild better-sqlite3', {
  cwd: join(__dirname, '..'),
  env,
  stdio: 'inherit',
});
