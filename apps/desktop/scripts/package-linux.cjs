#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const DESKTOP_DIR = path.resolve(__dirname, '..');
const RELEASE_DIR = path.join(DESKTOP_DIR, 'release');
const PREPACKAGED_DIR = path.join(RELEASE_DIR, 'linux-unpacked');
const ARTIFACT_DIR = path.join(RELEASE_DIR, 'linux-artifacts');
const BUILDER_CONFIG = path.join(DESKTOP_DIR, 'electron-builder.json');
const BUILDER_CLI = path.join(DESKTOP_DIR, 'node_modules', '.bin', 'electron-builder');

function run(label, command, args) {
  console.log(`[linux-package] ${label}`);
  const result = spawnSync(command, args, {
    cwd: DESKTOP_DIR,
    stdio: 'inherit',
    shell: false,
  });
  if (result.error) throw new Error(`${label} could not start: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${label} failed (exit ${result.status})`);
}

function buildBuilderArgs(prepackagedDir, artifactDir) {
  return [
    '--prepackaged',
    prepackagedDir,
    '--linux',
    'AppImage',
    'deb',
    '--x64',
    '--publish',
    'never',
    '--projectDir',
    DESKTOP_DIR,
    '--config',
    BUILDER_CONFIG,
    `-c.directories.output=${artifactDir}`,
  ];
}

function verifyConfig() {
  const config = JSON.parse(fs.readFileSync(BUILDER_CONFIG, 'utf8'));
  const targets = (config.linux?.target ?? []).map((entry) =>
    typeof entry === 'string' ? entry : entry.target,
  );
  for (const target of ['AppImage', 'deb']) {
    if (!targets.includes(target))
      throw new Error(`electron-builder Linux target is missing: ${target}`);
  }
  const packageName = config.deb?.packageName;
  if (
    typeof packageName !== 'string' ||
    packageName.length > 64 ||
    !/^[a-z0-9][a-z0-9+.-]+$/.test(packageName)
  ) {
    throw new Error('Debian packageName must be a valid lowercase Debian package name');
  }
  const icon = path.join(DESKTOP_DIR, config.linux.icon, '256x256.png');
  if (!fs.existsSync(icon)) throw new Error(`Linux icon is missing: ${icon}`);
  return packageName;
}

function verifyArtifacts(expectedDebPackageName) {
  if (!fs.existsSync(ARTIFACT_DIR))
    throw new Error(`artifact directory was not created: ${ARTIFACT_DIR}`);
  const names = fs.readdirSync(ARTIFACT_DIR);
  const appImage = names.find((name) => name.endsWith('.AppImage'));
  const deb = names.find((name) => name.endsWith('.deb'));
  if (!appImage || !deb) {
    throw new Error(
      `expected both AppImage and deb artifacts; found: ${names.join(', ') || '(none)'}`,
    );
  }
  for (const name of [appImage, deb]) {
    const artifact = path.join(ARTIFACT_DIR, name);
    if (fs.statSync(artifact).size === 0) throw new Error(`empty Linux artifact: ${artifact}`);
    console.log(`[linux-package] OK ${artifact}`);
  }
  const debPath = path.join(ARTIFACT_DIR, deb);
  const metadata = spawnSync('dpkg-deb', ['--field', debPath, 'Package'], {
    cwd: DESKTOP_DIR,
    encoding: 'utf8',
    shell: false,
  });
  if (metadata.error)
    throw new Error(`could not inspect Debian package metadata: ${metadata.error.message}`);
  if (metadata.status !== 0)
    throw new Error(`dpkg-deb could not inspect ${debPath}: ${metadata.stderr.trim()}`);
  const actualDebPackageName = metadata.stdout.trim();
  if (actualDebPackageName !== expectedDebPackageName) {
    throw new Error(
      `Debian package name mismatch: expected ${expectedDebPackageName}, found ${actualDebPackageName || '(empty)'}`,
    );
  }
  console.log(`[linux-package] OK Debian Package: ${actualDebPackageName}`);
}

function main() {
  if (process.platform !== 'linux' || process.arch !== 'x64') {
    throw new Error(`build on Linux x64 (current: ${process.platform}/${process.arch})`);
  }
  const debPackageName = verifyConfig();
  fs.rmSync(ARTIFACT_DIR, { recursive: true, force: true });
  run('assemble and verify unpacked Electron app', process.execPath, [
    path.join(__dirname, 'package-desktop.cjs'),
    '--out',
    PREPACKAGED_DIR,
  ]);
  run(
    'build AppImage and Debian package',
    BUILDER_CLI,
    buildBuilderArgs(PREPACKAGED_DIR, ARTIFACT_DIR),
  );
  verifyArtifacts(debPackageName);
}

module.exports = { buildBuilderArgs };

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(
      `[linux-package] FAILED: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
}
