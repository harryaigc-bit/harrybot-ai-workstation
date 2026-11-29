#!/usr/bin/env node
/* eslint-disable */
/**
 * ensure-native-abi.cjs — start-up guard for the dual-ABI better-sqlite3 binary.
 *
 *   node scripts/native/ensure-native-abi.cjs electron   # before running the app (dev:electron / dev)
 *
 * The binary is built for ONE runtime at a time (Node for tests, Electron for the app; see
 * switch-native-abi.cjs). After a test run the binary is the Node one and the app cannot open any database:
 * every start-up then shows the generic "数据库连接失败". This guard compares the ABI embedded in the binary with
 * the ABI of the requested runtime and runs the existing switch only when they differ. It never touches user
 * data. Exit code 1 (with a clear message) when the switch is needed but cannot be done.
 */
'use strict';

const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..', '..');
const desktopDir = path.join(root, 'apps', 'desktop');
const mode = process.argv[2];
if (mode !== 'electron' && mode !== 'node') {
  console.error('[native] expected one argument: "electron" or "node"');
  process.exit(2);
}

function addonPath() {
  const pkg = require.resolve('better-sqlite3/package.json', { paths: [desktopDir] });
  return path.join(fs.realpathSync(path.dirname(pkg)), 'build', 'Release', 'better_sqlite3.node');
}

function embeddedAbi(file) {
  const match = /node_register_module_v(\d+)/.exec(fs.readFileSync(file).toString('latin1'));
  return match ? Number(match[1]) : null;
}

function runtimeAbi() {
  if (mode === 'node') return Number(process.versions.modules);
  const electron = require(require.resolve('electron', { paths: [desktopDir] }));
  const result = spawnSync(electron, ['-e', 'console.log(process.versions.modules)'], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
  });
  const value = Number(String(result.stdout).trim());
  if (!Number.isFinite(value)) {
    console.error('[native] could not read the Electron ABI:', result.stderr || result.error);
    process.exit(1);
  }
  return value;
}

const file = addonPath();
const have = embeddedAbi(file);
const want = runtimeAbi();
if (have === want) {
  console.log(`[native] better-sqlite3 is built for ${mode} (ABI ${want}).`);
  process.exit(0);
}
console.log(
  `[native] better-sqlite3 has ABI ${have}, ${mode} needs ${want}: switching (pnpm native:${mode}).`,
);
const res = spawnSync(process.execPath, [path.join(__dirname, 'switch-native-abi.cjs'), mode], {
  stdio: 'inherit',
});
if (res.status !== 0) {
  console.error(
    `[native] the switch failed. Run \`pnpm native:${mode}\` manually (it downloads the prebuilt binary).`,
  );
  process.exit(1);
}
