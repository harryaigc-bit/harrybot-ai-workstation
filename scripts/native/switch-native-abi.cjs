#!/usr/bin/env node
/* eslint-disable */
/**
 * switch-native-abi.cjs — reproducible dual-ABI switch for better-sqlite3.
 *
 * The same `better-sqlite3` native binary cannot simultaneously satisfy both runtimes:
 *   - Vitest / Node tooling run on the Node ABI (Node 22 -> ABI 127)
 *   - the packaged/dev Electron app runs on Electron's ABI (Electron 33 -> ABI 130)
 *
 * A normal `pnpm install` provisions the *Node* prebuild (via better-sqlite3's own
 * install script), which keeps the unit-test suite working. This script is an explicit,
 * on-demand switch that never runs automatically (there is intentionally no postinstall
 * that would clobber the Node binary):
 *
 *   pnpm native:node      # restore the Node ABI binary (run tests)
 *   pnpm native:electron  # provision the Electron ABI binary (run/smoke the app)
 *
 * It downloads the matching prebuilt binary through `prebuild-install` (no local C++
 * toolchain required). The Electron target version is read from the installed electron
 * package so the two cannot drift.
 *
 * Usage: node scripts/native/switch-native-abi.cjs <electron|node>
 */
'use strict';

const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..', '..');
const desktopDir = path.join(root, 'apps', 'desktop');

function fail(message) {
  console.error(`[native] ${message}`);
  process.exit(1);
}

const mode = process.argv[2];
if (mode !== 'electron' && mode !== 'node') {
  fail('expected one argument: "electron" or "node"');
}

// Resolve the real better-sqlite3 package directory (pnpm symlinks it into apps/desktop).
let bsqLink = path.join(desktopDir, 'node_modules', 'better-sqlite3');
if (!fs.existsSync(bsqLink)) {
  try {
    bsqLink = require.resolve('better-sqlite3/package.json', { paths: [desktopDir] });
  } catch (e) {
    fail(`cannot locate better-sqlite3 from apps/desktop (${e.message}). Run pnpm install first.`);
  }
}
const bsqPkgPath = fs.existsSync(path.join(bsqLink, 'package.json'))
  ? path.join(bsqLink, 'package.json')
  : bsqLink;
const bsqDir = fs.realpathSync(path.dirname(bsqPkgPath));
const bsqVersion = require(bsqPkgPath).version;

// Locate the prebuild-install CLI (declared as a root devDependency; fall back to the
// copy nested in the pnpm store for resilience).
let prebuildBin;
try {
  prebuildBin = require.resolve('prebuild-install/bin.js', { paths: [root] });
} catch (_) {
  const store = path.join(root, 'node_modules', '.pnpm');
  const hit = fs
    .readdirSync(store)
    .filter((d) => d.startsWith('prebuild-install@'))
    .map((d) => path.join(store, d, 'node_modules', 'prebuild-install', 'bin.js'))
    .find((p) => fs.existsSync(p));
  if (!hit) fail('prebuild-install not found; run pnpm install (it is a root devDependency).');
  prebuildBin = hit;
}

// Always force the download: an existing .node of the *other* ABI is present after a
// switch, and prebuild-install otherwise skips work because a binary already exists.
const args = ['--force'];
if (mode === 'electron') {
  let electronVersion;
  try {
    const electronPkg = require.resolve('electron/package.json', { paths: [desktopDir] });
    electronVersion = require(electronPkg).version;
  } catch (e) {
    fail(`cannot resolve electron version from apps/desktop (${e.message}).`);
  }
  args.push(
    '--runtime',
    'electron',
    '--target',
    electronVersion,
    '--arch',
    process.arch,
    '--platform',
    process.platform,
  );
  console.log(
    `[native] provisioning better-sqlite3@${bsqVersion} for Electron ${electronVersion} (${process.platform}/${process.arch})`,
  );
} else {
  // Default node runtime; prebuild-install selects the ABI for the running Node itself.
  args.push('--runtime', 'node');
  console.log(
    `[native] provisioning better-sqlite3@${bsqVersion} for Node ${process.version} (ABI ${process.versions.modules}, ${process.platform}/${process.arch})`,
  );
}

const res = spawnSync(process.execPath, [prebuildBin, ...args], {
  cwd: bsqDir,
  stdio: 'inherit',
});
if (res.error) fail(`failed to launch prebuild-install: ${res.error.message}`);
if (typeof res.status === 'number' && res.status !== 0) {
  fail(`prebuild-install exited with code ${res.status}`);
}
console.log('[native] done.');
