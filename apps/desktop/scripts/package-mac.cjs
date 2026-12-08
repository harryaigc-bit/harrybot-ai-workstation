#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const electronPackager = require('@electron/packager');

const DESKTOP_DIR = path.resolve(__dirname, '..');
const RELEASE_DIR = path.join(DESKTOP_DIR, 'release');
const BUILDER_CONFIG = path.join(DESKTOP_DIR, 'electron-builder.json');
const BUILDER_CLI = path.join(DESKTOP_DIR, 'node_modules', '.bin', 'electron-builder');
const SUPPORTED_ARCHES = new Set(['arm64', 'x64']);
const APP_NAME = 'Hairuibo';
const BUNDLE_MANIFEST = 'RUNTIME_BUNDLE_MANIFEST.json';
const BUNDLE_ICNS = 'Hairuibote_H_centered_icon.icns';

function parseArgs(argv, hostArch = process.arch) {
  const options = { arch: hostArch };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--arch') options.arch = argv[++index];
    else if (arg === '--out') options.out = argv[++index];
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (!SUPPORTED_ARCHES.has(options.arch))
    throw new Error(`unsupported macOS architecture: ${options.arch} (use arm64 or x64)`);
  if (options.arch !== hostArch)
    throw new Error(
      `build on a native ${options.arch} Mac so Electron and better-sqlite3 use the same architecture (host: ${hostArch})`,
    );
  return options;
}

function buildPackagerOptions(payloadDir, outputDir, arch, version, config) {
  return {
    dir: path.join(payloadDir, 'resources', 'app'),
    out: outputDir,
    name: config.productName,
    platform: 'darwin',
    arch,
    electronVersion: config.electronVersion,
    executableName: config.executableName ?? APP_NAME,
    appBundleId: config.appId,
    appCategoryType: config.mac.category,
    appCopyright: config.copyright,
    appVersion: version,
    buildVersion: version,
    icon: path.resolve(DESKTOP_DIR, config.mac.icon),
    extraResource: [
      path.join(payloadDir, 'resources', 'facs-knowledge'),
      path.join(payloadDir, 'resources', 'luts'),
      path.join(payloadDir, 'resources', 'skills'),
    ],
    asar: false,
    prune: false,
    overwrite: true,
    osxSign: false,
  };
}

function findMacAppBundle(outputDir, packagePaths, appName) {
  const candidates = new Set();
  for (const root of [...new Set([...(packagePaths ?? []), outputDir])]) {
    if (!root || !fs.existsSync(root)) continue;
    if (root.endsWith('.app') && fs.statSync(root).isDirectory()) {
      candidates.add(path.resolve(root));
      continue;
    }
    if (!fs.statSync(root).isDirectory()) continue;
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const candidate = path.join(root, entry.name, `${appName}.app`);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory())
        candidates.add(path.resolve(candidate));
      if (entry.name.endsWith('.app')) candidates.add(path.resolve(path.join(root, entry.name)));
    }
  }
  const matching = [...candidates].filter(
    (candidate) => path.basename(candidate) === `${appName}.app`,
  );
  if (matching.length !== 1)
    throw new Error(
      `expected one ${appName}.app from Electron Packager; found: ${[...candidates].join(', ') || '(none)'}`,
    );
  return matching[0];
}

async function createMacAppBundle(payloadDir, outputDir, appBundleDir, arch, version, config) {
  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(outputDir, { recursive: true });
  const options = buildPackagerOptions(payloadDir, outputDir, arch, version, config);
  console.log('[mac-package] creating the macOS .app bundle');
  const packagePaths = await electronPackager(options);
  const generatedApp = findMacAppBundle(outputDir, packagePaths, config.productName);
  fs.rmSync(appBundleDir, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(appBundleDir), { recursive: true });
  fs.renameSync(generatedApp, appBundleDir);
  return appBundleDir;
}

function verifyMacConfig(config, configPath) {
  if (!config.mac || config.mac.icon !== `resources/icons/${BUNDLE_ICNS}`)
    throw new Error(`macOS icon config is missing or invalid: ${configPath}`);
  for (const target of ['dmg', 'zip']) {
    const targets = config.mac.target ?? [];
    if (!targets.some((entry) => (typeof entry === 'string' ? entry : entry.target) === target))
      throw new Error(`electron-builder macOS target is missing: ${target}`);
  }
  const icon = path.join(DESKTOP_DIR, config.mac.icon);
  if (!fs.existsSync(icon)) throw new Error(`macOS icon is missing: ${icon}`);
}

function verifyMacAppBundle(appBundleDir) {
  if (!appBundleDir.endsWith('.app') || !fs.existsSync(appBundleDir))
    throw new Error(`macOS app bundle was not created: ${appBundleDir}`);
  const resourcesDir = path.join(appBundleDir, 'Contents', 'Resources');
  const hasAppIcon =
    fs.existsSync(resourcesDir) &&
    fs.readdirSync(resourcesDir).some((entry) => path.extname(entry).toLowerCase() === '.icns');
  const required = [
    'Contents/MacOS/Hairuibo',
    'Contents/Resources/app/package.json',
    'Contents/Resources/app/dist/main/index.cjs',
    'Contents/Resources/app/dist/preload/index.cjs',
    'Contents/Resources/app/dist/renderer/index.html',
    `Contents/Resources/app/resources/icons/${BUNDLE_ICNS}`,
    'Contents/Resources/app/node_modules/better-sqlite3/build/Release/better_sqlite3.node',
    `Contents/Resources/facs-knowledge/runtime-bundle/${BUNDLE_MANIFEST}`,
    'Contents/Resources/luts/neutral-rec709.cube',
    'Contents/Resources/luts/cinema-teal-orange.cube',
    'Contents/Resources/luts/noir-high-contrast.cube',
    'Contents/Resources/luts/warm-film-35mm.cube',
    'Contents/Resources/skills/hairuibo-creative-production/SKILL.md',
  ];
  const missing = required.filter(
    (rel) => !fs.existsSync(path.join(appBundleDir, ...rel.split('/'))),
  );
  if (!hasAppIcon) missing.push('Contents/Resources/<application-icon>.icns');
  if (missing.length > 0)
    throw new Error(`macOS .app is missing required files: ${missing.join(', ')}`);
}

function buildBuilderArgs(prepackagedApp, artifactDir, configPath, arch) {
  return [
    '--prepackaged',
    prepackagedApp,
    '--mac',
    'dmg',
    'zip',
    `--${arch}`,
    '--publish',
    'never',
    '--projectDir',
    DESKTOP_DIR,
    '--config',
    configPath,
    `-c.directories.output=${artifactDir}`,
  ];
}

function run(label, command, args, cwd = DESKTOP_DIR) {
  console.log(`[mac-package] ${label}`);
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: false });
  if (result.error) throw new Error(`${label} could not start: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${label} failed (exit ${result.status})`);
}

function verifyArtifacts(artifactDir, version, arch) {
  if (!fs.existsSync(artifactDir))
    throw new Error(`artifact directory was not created: ${artifactDir}`);
  const names = fs.readdirSync(artifactDir);
  const expectedPrefix = `Harrybot-AI-Workstation-${version}-${arch}.`;
  const dmg = names.find((name) => name.startsWith(expectedPrefix) && name.endsWith('.dmg'));
  const zip = names.find((name) => name.startsWith(expectedPrefix) && name.endsWith('.zip'));
  if (!dmg || !zip)
    throw new Error(`expected DMG and ZIP for ${arch}; found: ${names.join(', ') || '(none)'}`);
  for (const name of [dmg, zip]) {
    const artifact = path.join(artifactDir, name);
    if (fs.statSync(artifact).size === 0) throw new Error(`empty macOS artifact: ${artifact}`);
    console.log(`[mac-package] OK ${artifact}`);
  }
  const verification = spawnSync('hdiutil', ['verify', path.join(artifactDir, dmg)], {
    cwd: DESKTOP_DIR,
    encoding: 'utf8',
    shell: false,
  });
  if (verification.error) throw new Error(`could not verify DMG: ${verification.error.message}`);
  if (verification.status !== 0)
    throw new Error(`hdiutil rejected ${dmg}: ${String(verification.stderr).trim()}`);
  console.log(`[mac-package] OK DMG image integrity: ${dmg}`);

  const listing = spawnSync('unzip', ['-Z1', path.join(artifactDir, zip)], {
    cwd: DESKTOP_DIR,
    encoding: 'utf8',
    shell: false,
  });
  if (listing.error) throw new Error(`could not inspect ZIP: ${listing.error.message}`);
  if (listing.status !== 0) throw new Error(`could not list ${zip}: ${listing.stderr.trim()}`);
  const entries = listing.stdout.split(/\r?\n/u);
  for (const pattern of [
    /\.app\/Contents\/MacOS\/Hairuibo$/u,
    /\.app\/Contents\/Resources\/[^/]+\.icns$/u,
    /\.app\/Contents\/Resources\/app\/dist\/main\/index\.cjs$/u,
    /\.app\/Contents\/Resources\/app\/node_modules\/better-sqlite3\/build\/Release\/better_sqlite3\.node$/u,
    /\.app\/Contents\/Resources\/facs-knowledge\/runtime-bundle\/RUNTIME_BUNDLE_MANIFEST\.json$/u,
    /\.app\/Contents\/Resources\/luts\/neutral-rec709\.cube$/u,
    /\.app\/Contents\/Resources\/luts\/cinema-teal-orange\.cube$/u,
    /\.app\/Contents\/Resources\/luts\/noir-high-contrast\.cube$/u,
    /\.app\/Contents\/Resources\/luts\/warm-film-35mm\.cube$/u,
    /\.app\/Contents\/Resources\/skills\/hairuibo-creative-production\/SKILL\.md$/u,
  ]) {
    if (!entries.some((entry) => pattern.test(entry)))
      throw new Error(`macOS ZIP is missing a required app file (${pattern})`);
  }
  console.log(`[mac-package] OK ZIP .app layout and native SQLite module: ${zip}`);
}

async function main() {
  if (process.platform !== 'darwin')
    throw new Error(`build on macOS (current: ${process.platform}/${process.arch})`);
  const options = parseArgs(process.argv.slice(2));
  const { arch } = options;
  const payloadDir = path.join(RELEASE_DIR, `mac-${arch}-payload`);
  const packagerOutputDir = path.join(RELEASE_DIR, `.packager-${arch}`);
  const appBundleDir = path.join(
    RELEASE_DIR,
    `mac-${arch}-app`,
    `${JSON.parse(fs.readFileSync(BUILDER_CONFIG, 'utf8')).productName}.app`,
  );
  const artifactDir = path.resolve(options.out ?? path.join(RELEASE_DIR, `mac-artifacts-${arch}`));
  const configPath = path.join(RELEASE_DIR, `electron-builder-mac-${arch}.json`);
  const config = JSON.parse(fs.readFileSync(BUILDER_CONFIG, 'utf8'));
  verifyMacConfig(config, BUILDER_CONFIG);
  // Review builds stay unsigned; no release or upload is performed by this workflow.
  config.mac.identity = null;
  fs.mkdirSync(RELEASE_DIR, { recursive: true });
  fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
  try {
    fs.rmSync(artifactDir, { recursive: true, force: true });
    run('assemble macOS app payload', process.execPath, [
      path.join(__dirname, 'package-desktop.cjs'),
      '--out',
      payloadDir,
    ]);
    const version = JSON.parse(
      fs.readFileSync(path.join(DESKTOP_DIR, 'package.json'), 'utf8'),
    ).version;
    await createMacAppBundle(payloadDir, packagerOutputDir, appBundleDir, arch, version, config);
    verifyMacAppBundle(appBundleDir);
    run(
      `build DMG and ZIP (${arch}, unsigned)`,
      BUILDER_CLI,
      buildBuilderArgs(appBundleDir, artifactDir, configPath, arch),
    );
    verifyArtifacts(artifactDir, version, arch);
  } finally {
    fs.rmSync(configPath, { force: true });
    fs.rmSync(packagerOutputDir, { recursive: true, force: true });
  }
}

module.exports = {
  SUPPORTED_ARCHES,
  parseArgs,
  buildPackagerOptions,
  findMacAppBundle,
  verifyMacConfig,
  verifyMacAppBundle,
  buildBuilderArgs,
  verifyArtifacts,
};

if (require.main === module) {
  main().catch((error) => {
    console.error(
      `[mac-package] FAILED: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  });
}
