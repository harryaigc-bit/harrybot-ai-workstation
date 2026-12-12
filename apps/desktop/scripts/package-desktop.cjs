/**
 * Package the desktop app as an unpacked Electron distribution that ships the FACS Knowledge
 * Runtime Integration Bundle inside the app resources.
 *
 *   the shipped runtime bundle  apps/desktop/resources/facs-knowledge/runtime-bundle  (default), or
 *   sealed PACK-v001 (read only, path supplied by the caller with --sealed-pack / env)
 *     -> runtime bundle derived by the existing facs-knowledge-core bundle CLI
 *        (full loader validation: format / schema / content version / sealed-pack identity /
 *         SHA-256 / module integrity / graduation policy)
 *     -> re-validated with the real KnowledgePackLoader
 *     -> copied to   <app>/resources/facs-knowledge/runtime-bundle
 *     -> verified again at the FINAL location (byte-for-byte vs the validated staging copy, and a
 *        full loader load that must be READY, not DEGRADED)
 *
 * This produces the standard unpacked layout consumed by electron-builder.json / NSIS:
 * the Electron runtime, renamed executable
 * (so `app.isPackaged` is true), `resources/app` (no asar, so better-sqlite3's native addon stays
 * a plain file) and `resources/facs-knowledge/runtime-bundle` (read through process.resourcesPath
 * by the Main process).
 *
 * Usage (from the repository root or apps/desktop):
 *   pnpm --filter @hairuibo/desktop package                      (ships the repository's bundle)
 *   HAIRUIBO_FACS_SEALED_PACK_DIR=<sealed pack dir> pnpm --filter @hairuibo/desktop package
 *   node apps/desktop/scripts/package-desktop.cjs [--sealed-pack <dir>] [--out <dir>] [--skip-build]
 *
 * Failure policy: any failed step exits non-zero and removes the partial output, so a
 * "successful" package without a valid knowledge bundle can never exist. Nothing is downloaded by
 * this script (the native rebuild step reuses the existing F01 flow, see rebuild-native-electron).
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const DESKTOP_DIR = path.resolve(__dirname, '..');
const SEALED_PACK_ENV = 'HAIRUIBO_FACS_SEALED_PACK_DIR';
/** Must match apps/desktop/src/main/facs-knowledge/pack-location.ts (packaged branch). */
const BUNDLE_RESOURCE_SEGMENTS = ['facs-knowledge', 'runtime-bundle'];
const BUNDLE_MANIFEST = 'RUNTIME_BUNDLE_MANIFEST.json';
/** The bundle the repository ships (development resource path of pack-location.ts). */
const SHIPPED_BUNDLE_SEGMENTS = ['resources', 'facs-knowledge', 'runtime-bundle'];
const BUNDLED_SKILL_NAME = 'hairuibo-creative-production';
const BUNDLED_SKILL_FILES = [
  'SKILL.md',
  'agents/openai.yaml',
  'references/01-需求与任务拆解.md',
  'references/02-简介大纲剧本.md',
  'references/03-人物表演服装与声音.md',
  'references/04-世界观地图与资料复用.md',
  'references/05-视觉资产与入库验收.md',
  'references/06-分段素材与角色绑定.md',
  'references/07-导演提示词与视频交接.md',
  'references/08-进度验收与恢复.md',
  'references/09-Google-Flow与Omni视频提示词规范.md',
  'references/10-电影台与抖音短剧台.md',
  'references/core-workflow.md',
  'references/core-model.md',
  'references/core-story.md',
  'references/core-space.md',
  'references/core-visual.md',
  'references/core-production.md',
  'references/core-knowledge.md',
  'knowledge/candidates-v0.1.json',
  'knowledge/PROVENANCE.txt',
];
const BUNDLED_LUT_FILES = [
  'neutral-rec709.cube',
  'cinema-teal-orange.cube',
  'warm-film-35mm.cube',
  'noir-high-contrast.cube',
];
const NATIVE_DEPENDENCIES = ['better-sqlite3', 'bindings', 'file-uri-to-path'];
/**
 * The Director Core stays external to the main bundle (vite.config.main.ts) and is loaded with `import()` by the
 * 提示词. It verifies its own release at runtime against metadata/PACKAGE_INVENTORY.json (every listed file, tests
 * included, by SHA-256), so it is shipped verbatim — a partial copy fails every generation.
 */
const DIRECTOR_CORE = '@prompt-skills/h3-prompt-director';
const DIRECTOR_CORE_INVENTORY = 'metadata/PACKAGE_INVENTORY.json';
const PRODUCTION_HEAD_HASHES = {
  'CF01_FACS_ART_HEAD_Production.glb':
    '4df0f5f8cab6012e7472817b03d614fac1a5fd3ffb83f53aa6ba4d81e1f0b5bb',
  'correctives.json': 'b6b7ea9075139c6cb71235d32ff770da9590ef44a449cf97643fd7526f5233c5',
};

function copyProductionHead(source, target) {
  fs.mkdirSync(target, { recursive: true });
  for (const [file, expected] of Object.entries(PRODUCTION_HEAD_HASHES)) {
    if (sha256(path.join(source, file)) !== expected)
      throw new PackagingError(`production head hash mismatch: ${file}`);
    fs.copyFileSync(path.join(source, file), path.join(target, file));
    if (sha256(path.join(target, file)) !== expected)
      throw new PackagingError(`packaged head hash mismatch: ${file}`);
  }
}

class PackagingError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PackagingError';
  }
}

// ---------------------------------------------------------------- pure helpers (unit-tested)

function parseArgs(argv) {
  const args = { skipBuild: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--skip-build') args.skipBuild = true;
    else if (arg === '--sealed-pack') args.sealedPack = argv[++i];
    else if (arg === '--out') args.out = argv[++i];
    else throw new PackagingError(`unknown argument: ${arg}`);
  }
  return args;
}

function assertSupportedPlatform(platform) {
  if (platform !== 'win32' && platform !== 'linux') {
    throw new PackagingError(
      'Unsupported platform: Harrybot AI Workstation only supports win32 and linux.',
    );
  }
}

/**
 * Resolve and check the inputs. The knowledge bundle comes from the sealed pack when the caller supplies
 * one, otherwise from the bundle the repository ships (`resources/facs-knowledge/runtime-bundle`). Either
 * way it is validated by the real loader before and after it is copied. No download.
 */
function resolveInputs({ argv, env, desktopDir = DESKTOP_DIR, platform = process.platform }) {
  assertSupportedPlatform(platform);
  const args = parseArgs(argv);
  const outDir = path.resolve(
    args.out ?? path.join(desktopDir, 'release', `hairuibo-desktop-${platform}-${process.arch}`),
  );
  const sealedPackInput = args.sealedPack ?? env[SEALED_PACK_ENV];
  if (!sealedPackInput) {
    const shippedBundleDir = path.join(desktopDir, ...SHIPPED_BUNDLE_SEGMENTS);
    if (!fs.existsSync(path.join(shippedBundleDir, BUNDLE_MANIFEST))) {
      throw new PackagingError(
        `no FACS knowledge bundle: the shipped runtime bundle is missing and no sealed PACK-v001 directory was provided (use --sealed-pack <dir> or ${SEALED_PACK_ENV})`,
      );
    }
    return { sealedPackDir: null, shippedBundleDir, outDir, skipBuild: args.skipBuild };
  }
  const sealedPackDir = path.resolve(sealedPackInput);
  if (!fs.existsSync(path.join(sealedPackDir, 'PACK_MANIFEST.json'))) {
    throw new PackagingError('sealed pack directory has no PACK_MANIFEST.json');
  }
  const rel = path.relative(sealedPackDir, outDir);
  // Different drive => path.relative returns an absolute path, which is outside by definition.
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
    throw new PackagingError('refusing: output directory must not be inside the sealed pack');
  }
  return { sealedPackDir, shippedBundleDir: null, outDir, skipBuild: args.skipBuild };
}

function listFilesRecursive(dir) {
  const out = [];
  const walk = (current, prefix) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) walk(path.join(current, entry.name), rel);
      else out.push(rel);
    }
  };
  walk(dir, '');
  return out.sort();
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

/** Byte-for-byte comparison of two directory trees; returns human-readable differences. */
function compareTrees(expectedDir, actualDir) {
  const expected = listFilesRecursive(expectedDir);
  const actual = new Set(listFilesRecursive(actualDir));
  const problems = [];
  for (const rel of expected) {
    if (!actual.has(rel)) problems.push(`missing: ${rel}`);
    else if (sha256(path.join(expectedDir, rel)) !== sha256(path.join(actualDir, rel)))
      problems.push(`differs: ${rel}`);
    actual.delete(rel);
  }
  for (const rel of actual) problems.push(`unexpected: ${rel}`);
  return problems;
}

/** Native addon ABI (NODE_MODULE_VERSION) embedded in a .node binary, or null. */
function nativeAddonAbi(file) {
  const match = /node_register_module_v(\d+)/.exec(fs.readFileSync(file).toString('latin1'));
  return match ? Number(match[1]) : null;
}

/** Reuse the correct binary: rebuilding a loaded Windows addon fails with EBUSY. */
function prepareElectronNative(addon, electron, rebuild) {
  const probe = spawnSync(electron, ['-e', 'console.log(process.versions.modules)'], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '' },
    encoding: 'utf8',
  });
  const abi = Number(String(probe.stdout ?? '').trim());
  if (probe.status !== 0 || !Number.isInteger(abi) || abi <= 0)
    throw new PackagingError('cannot read the Electron ABI');
  if (fs.existsSync(addon) && nativeAddonAbi(addon) === abi) return false;
  rebuild();
  if (!fs.existsSync(addon) || nativeAddonAbi(addon) !== abi)
    throw new PackagingError('native rebuild did not produce the Electron ABI');
  return true;
}

/** Layout every packaged app must have; returns the list of problems (empty = ok). */
function checkPackagedLayout(
  outDir,
  { platform = process.platform, nodeAbi = process.versions.modules } = {},
) {
  assertSupportedPlatform(platform);
  const problems = [];
  const need = (rel) => {
    if (!fs.existsSync(path.join(outDir, ...rel.split('/')))) problems.push(`missing: ${rel}`);
  };
  need(platform === 'win32' ? 'Hairuibo.exe' : 'Hairuibo');
  if (platform === 'win32') {
    need('chrome_100_percent.pak');
    need('chrome_200_percent.pak');
  } else if (platform === 'linux') {
    for (const rel of [
      'chrome-sandbox',
      'chrome_crashpad_handler',
      'chrome_100_percent.pak',
      'chrome_200_percent.pak',
      'icudtl.dat',
      'libEGL.so',
      'libGLESv2.so',
      'libffmpeg.so',
      'libvulkan.so.1',
      'locales/en-US.pak',
      'locales/zh-CN.pak',
      'resources.pak',
      'snapshot_blob.bin',
      'v8_context_snapshot.bin',
      'vk_swiftshader_icd.json',
    ])
      need(rel);
  }
  need('resources/app/package.json');
  need('resources/app/LICENSE');
  need('resources/app/dist/main/index.cjs');
  need('resources/app/dist/main/agent-stdio.cjs');
  need('resources/app/dist/main/doubao-cli.cjs');
  need('resources/app/dist/main/world-map-v2-worker.cjs');
  need('resources/app/dist/preload/index.cjs');
  need('resources/app/dist/renderer/index.html');
  need('resources/app/resources/facs-head/CF01_FACS_ART_HEAD_Production.glb');
  need('resources/app/resources/facs-head/correctives.json');
  need('resources/app/resources/icons/Hairuibote_H_centered_icon.ico');
  need('resources/app/resources/icons/hairuibo-window-256.png');
  for (const rel of BUNDLED_SKILL_FILES) {
    if (platform !== 'win32') need(`resources/app/resources/skills/${BUNDLED_SKILL_NAME}/${rel}`);
    need(`resources/skills/${BUNDLED_SKILL_NAME}/${rel}`);
  }
  for (const lut of BUNDLED_LUT_FILES) {
    if (platform !== 'win32') need(`resources/app/resources/luts/${lut}`);
    need(`resources/luts/${lut}`);
  }
  const legacySkill = `resources/app/resources/skills/${BUNDLED_SKILL_NAME}/SKILL.md`;
  if (platform === 'win32' && fs.existsSync(path.join(outDir, legacySkill)))
    problems.push(`duplicate creative Skill: ${legacySkill}`);
  for (const dep of NATIVE_DEPENDENCIES) need(`resources/app/node_modules/${dep}/package.json`);
  need(`resources/app/node_modules/${DIRECTOR_CORE}/package.json`);
  need(`resources/app/node_modules/${DIRECTOR_CORE}/${DIRECTOR_CORE_INVENTORY}`);
  need(`resources/${BUNDLE_RESOURCE_SEGMENTS.join('/')}/${BUNDLE_MANIFEST}`);
  const addon = path.join(
    outDir,
    'resources',
    'app',
    'node_modules',
    'better-sqlite3',
    'build',
    'Release',
    'better_sqlite3.node',
  );
  if (!fs.existsSync(addon)) problems.push('missing: better_sqlite3.node');
  else if (String(nativeAddonAbi(addon)) === String(nodeAbi))
    problems.push('better_sqlite3.node is built for Node, not Electron');
  // The Electron default app must not shadow the packaged app.
  if (fs.existsSync(path.join(outDir, 'resources', 'default_app.asar')))
    problems.push('default_app.asar still present');
  // Research / development locations must never be inside the package.
  for (const rel of listFilesRecursive(path.join(outDir, 'resources'))) {
    if (/(^|\/)(\.tmp|research|production-safe-pack)(\/|$)/i.test(rel))
      problems.push(`forbidden path in package: ${rel}`);
  }
  return problems;
}

// ---------------------------------------------------------------- build steps

function resolveWindowsPnpm(configured, launcher) {
  const execPath = configured && path.isAbsolute(configured) &&
    /^pnpm\.(?:exe|(?:c|m)?js)$/i.test(path.basename(configured)) ? configured : null;
  const launcherDir = launcher ? path.dirname(launcher) : null;
  const packageDirs = launcherDir ? [path.join(launcherDir, 'node_modules', 'pnpm')] : [];
  // pnpm/action-setup puts the Windows shim in node_modules/.bin.
  if (launcherDir && path.basename(launcherDir).toLowerCase() === '.bin')
    packageDirs.push(path.join(path.dirname(launcherDir), 'pnpm'));
  const command = [
    execPath,
    ...packageDirs.flatMap((dir) => [
      path.join(dir, 'pnpm.exe'), path.join(dir, 'bin', 'pnpm.cjs'), path.join(dir, 'bin', 'pnpm.mjs'),
    ]),
    launcherDir && path.join(launcherDir, 'node_modules', 'corepack', 'dist', 'pnpm.js'),
  ].find((candidate) => candidate && fs.existsSync(candidate));
  return command && /\.(?:c|m)?js$/i.test(command)
    ? { program: process.execPath, prefix: [command] }
    : { program: command || 'pnpm.exe', prefix: [] };
}

function run(command, args, options = {}) {
  let program = command;
  let argv = args;
  if (command === 'pnpm' && process.platform === 'win32') {
    const search = spawnSync('where.exe', ['pnpm.cmd'], { encoding: 'utf8', windowsHide: true });
    const launcher = search.stdout?.trim().split(/\r?\n/)[0];
    const resolved = resolveWindowsPnpm(process.env.npm_execpath, launcher);
    program = resolved.program;
    argv = [...resolved.prefix, ...args];
  }
  const result = spawnSync(program, argv, {
    stdio: 'inherit',
    windowsHide: true,
    cwd: options.cwd ?? DESKTOP_DIR,
    env: { ...process.env, ...(options.env ?? {}) },
  });
  if (result.status !== 0) {
    const reason = result.error?.message ?? ('exit ' + result.status);
    throw new PackagingError((options.label ?? command) + ' failed (' + reason + ')');
  }
}

function copyDir(src, dest, filter) {
  fs.cpSync(src, dest, { recursive: true, filter });
}

function resolvePackageDir(name, fromDir) {
  // Real (symlink-resolved) directory of a runtime dependency as seen from `fromDir`.
  const manifest = require.resolve(`${name}/package.json`, { paths: [fromDir] });
  return fs.realpathSync(path.dirname(manifest));
}

/**
 * Real directory of an installed package found by walking up `node_modules` from `fromDir` — for packages whose
 * `exports` do not expose `package.json` (require.resolve cannot reach it).
 */
function findPackageRoot(name, fromDir) {
  for (let dir = path.resolve(fromDir); ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', ...name.split('/'));
    if (fs.existsSync(path.join(candidate, 'package.json'))) return fs.realpathSync(candidate);
    if (path.dirname(dir) === dir) throw new PackagingError(`dependency not installed: ${name}`);
  }
}

/** The Director Core's own release check on a copy of it (the same check the app runs before planning). */
function verifyDirectorCore(dir, label) {
  console.log(`[package] Director Core release check (${label})`);
  const tools = pathToFileURL(path.join(dir, 'scripts', 'release-tools.mjs')).href;
  const script = `import(${JSON.stringify(tools)}).then((m) => m.verifyRelease(${JSON.stringify(dir)})).then((r) => console.log('[package] Director Core: ' + r.fileCount + ' files verified'))`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    stdio: 'inherit',
  });
  if (result.status !== 0)
    throw new PackagingError(`Director Core release check failed (${label})`);
}

/** Copy filter: the runtime files of better-sqlite3 only (no sources, sqlite amalgamation or build intermediates). */
function betterSqliteFilter(root) {
  const keep = new Set([
    '',
    'package.json',
    'lib',
    'build',
    'build/Release',
    'build/Release/better_sqlite3.node',
  ]);
  return (src) => {
    const rel = path.relative(root, src).split(path.sep).join('/');
    return keep.has(rel) || rel.startsWith('lib/');
  };
}

function validateBundle(dir, label) {
  console.log(`[package] loader validation (${label})`);
  run(
    'pnpm',
    [
      '--filter',
      '@hairuibo/facs-knowledge-core',
      'exec',
      'tsx',
      path.join(__dirname, 'validate-runtime-bundle.ts'),
      dir,
    ],
    { label: `runtime bundle validation (${label})` },
  );
}

const APP_ICON = path.join(DESKTOP_DIR, 'resources', 'icons', 'Hairuibote_H_centered_icon.ico');

/** Embeds the approved H emblem and the application's version strings into the packaged executable. */
function brandWindowsExecutable(exePath, version) {
  if (!fs.existsSync(APP_ICON)) throw new PackagingError('missing application icon: ' + APP_ICON);
  const result = spawnSync(
    process.execPath,
    [path.join(__dirname, 'brand-exe.mjs'), exePath, APP_ICON, version],
    { stdio: 'inherit' },
  );
  if (result.status !== 0)
    throw new PackagingError(`executable branding failed (exit ${result.status})`);
}

/**
 * Creates `<shortcutDir>/哈睿波特 AI 工作站.lnk` (default: next to the executable) whose target is the packaged
 * executable and whose icon is the executable's own icon (the H emblem). `shortcutDir` can be the user's
 * Desktop folder; nothing is created there unless the caller passes it.
 */
function createShortcut(outDir, exeName, shortcutDir = outDir) {
  const exe = path.join(outDir, exeName);
  const link = path.join(shortcutDir, 'Hairuibo.lnk');
  const script = [
    '$shell = New-Object -ComObject WScript.Shell',
    `$link = $shell.CreateShortcut('${link.replace(/'/g, "''")}')`,
    `$link.TargetPath = '${exe.replace(/'/g, "''")}'`,
    `$link.WorkingDirectory = '${outDir.replace(/'/g, "''")}'`,
    `$link.IconLocation = '${exe.replace(/'/g, "''")},0'`,
    "$link.Description = 'Harrybot AI Workstation'",
    '$link.Save()',
  ].join('; ');
  const result = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    { stdio: 'inherit' },
  );
  if (result.status !== 0 || !fs.existsSync(link))
    throw new PackagingError('could not create the shortcut');
}

function main() {
  assertSupportedPlatform(process.platform);
  const inputs = resolveInputs({ argv: process.argv.slice(2), env: process.env });
  const { sealedPackDir, shippedBundleDir, outDir } = inputs;
  const stagingDir = path.join(path.dirname(outDir), `.staging-${path.basename(outDir)}`);
  const stagedBundle = path.join(stagingDir, 'runtime-bundle');
  let nativeSwitched = false;

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.rmSync(stagingDir, { recursive: true, force: true });
  fs.mkdirSync(stagingDir, { recursive: true });

  try {
    // 1. Stage + validate the runtime bundle: derived from the sealed pack when one was supplied (the
    //    pack is only read), otherwise the bundle the repository ships. Both go through the real loader.
    if (sealedPackDir !== null) {
      console.log('[package] deriving runtime bundle from the sealed pack');
      run(
        'pnpm',
        [
          '--filter',
          '@hairuibo/facs-knowledge-core',
          'bundle',
          '--',
          '--pack',
          sealedPackDir,
          '--out',
          stagedBundle,
        ],
        { label: 'runtime bundle build' },
      );
    } else {
      console.log('[package] staging the shipped runtime bundle');
      copyDir(shippedBundleDir, stagedBundle);
    }
    validateBundle(stagedBundle, 'staging');

    // 2. Build the app (main / preload / renderer).
    if (!inputs.skipBuild) {
      console.log('[package] building the desktop app');
      run('pnpm', ['--filter', '@hairuibo/desktop', 'build'], { label: 'desktop build' });
    }
    for (const rel of [
      'dist/main/index.cjs',
      'dist/preload/index.cjs',
      'dist/renderer/index.html',
    ]) {
      if (!fs.existsSync(path.join(DESKTOP_DIR, rel)))
        throw new PackagingError(`missing build output: ${rel}`);
    }

    // 3. Only switch the native ABI when needed; a matching addon may be in use by a review window.
    const electronExe = require(require.resolve('electron', { paths: [DESKTOP_DIR] }));
    const addon = path.join(
      resolvePackageDir('better-sqlite3', DESKTOP_DIR),
      'build',
      'Release',
      'better_sqlite3.node',
    );
    const switched = prepareElectronNative(addon, electronExe, () => {
      nativeSwitched = true;
      console.log('[package] better-sqlite3 -> Electron ABI');
      run('pnpm', ['--filter', '@hairuibo/desktop', 'rebuild:native'], { label: 'native rebuild' });
    });
    if (!switched) console.log('[package] reusing verified Electron native ABI');

    // 4. Assemble the distribution.
    console.log('[package] assembling the distribution');
    copyDir(path.dirname(electronExe), outDir);
    const exeName = process.platform === 'win32' ? 'Hairuibo.exe' : 'Hairuibo';
    const electronBinaryName = process.platform === 'win32' ? 'electron.exe' : 'electron';
    fs.renameSync(path.join(outDir, electronBinaryName), path.join(outDir, exeName));
    fs.rmSync(path.join(outDir, 'resources', 'default_app.asar'), { force: true });

    const appDir = path.join(outDir, 'resources', 'app');
    fs.mkdirSync(appDir, { recursive: true });
    fs.copyFileSync(path.join(DESKTOP_DIR, '..', '..', 'LICENSE'), path.join(appDir, 'LICENSE'));
    const desktopPackage = JSON.parse(
      fs.readFileSync(path.join(DESKTOP_DIR, 'package.json'), 'utf8'),
    );
    fs.writeFileSync(
      path.join(appDir, 'package.json'),
      JSON.stringify(
        {
          name: desktopPackage.name,
          version: desktopPackage.version,
          main: desktopPackage.main,
          license: desktopPackage.license,
          private: true,
        },
        null,
        2,
      ),
    );
    copyDir(
      path.join(DESKTOP_DIR, 'dist'),
      path.join(appDir, 'dist'),
      (src) => !src.endsWith('.map'),
    );
    const headSource = path.join(DESKTOP_DIR, 'resources', 'facs-head');
    const headTarget = path.join(appDir, 'resources', 'facs-head');
    copyProductionHead(headSource, headTarget);
    // The application icon (window, taskbar): the approved H emblem, read by the Main process from here.
    copyDir(path.join(DESKTOP_DIR, 'resources', 'icons'), path.join(appDir, 'resources', 'icons'));
    // The creative core replaces the production Skill at its existing packaged entry point.
    const skillSource = path.join(DESKTOP_DIR, 'resources', 'skills');
    if (process.platform !== 'win32') copyDir(skillSource, path.join(appDir, 'resources', 'skills'));
    copyDir(skillSource, path.join(outDir, 'resources', 'skills'));
    const lutSource = path.join(DESKTOP_DIR, 'resources', 'luts');
    if (process.platform !== 'win32') copyDir(lutSource, path.join(appDir, 'resources', 'luts'));
    copyDir(lutSource, path.join(outDir, 'resources', 'luts'));
    const sqliteDir = resolvePackageDir('better-sqlite3', DESKTOP_DIR);
    const bindingsDir = resolvePackageDir('bindings', sqliteDir);
    const fileUriDir = resolvePackageDir('file-uri-to-path', bindingsDir);
    const nodeModules = path.join(appDir, 'node_modules');
    copyDir(sqliteDir, path.join(nodeModules, 'better-sqlite3'), betterSqliteFilter(sqliteDir));
    for (const [dep, from] of [
      ['bindings', bindingsDir],
      ['file-uri-to-path', fileUriDir],
    ]) {
      // Filter on the path RELATIVE to the package (the package itself lives inside a node_modules dir).
      copyDir(
        from,
        path.join(nodeModules, dep),
        (src) => !path.relative(from, src).split(path.sep).includes('node_modules'),
      );
    }
    // The Director Core (external to the bundle, loaded by the 提示词): verbatim, then its own release check.
    const coreDir = findPackageRoot(DIRECTOR_CORE, DESKTOP_DIR);
    const coreTarget = path.join(nodeModules, ...DIRECTOR_CORE.split('/'));
    copyDir(
      coreDir,
      coreTarget,
      (src) => !path.relative(coreDir, src).split(path.sep).includes('node_modules'),
    );
    verifyDirectorCore(coreTarget, 'packaged copy');

    // 4b. Windows: the executable carries the H emblem and its own version strings (not Electron's), and a
    //     shortcut next to it points at it with the same icon.
    if (process.platform === 'win32') {
      brandWindowsExecutable(path.join(outDir, exeName), desktopPackage.version);
      createShortcut(outDir, exeName);
    }

    // 5. Ship the validated runtime bundle inside the resources.
    const finalBundle = path.join(outDir, 'resources', ...BUNDLE_RESOURCE_SEGMENTS);
    copyDir(stagedBundle, finalBundle);

    // 6. Verify at the FINAL location. No step above is trusted without this.
    const copyProblems = compareTrees(stagedBundle, finalBundle);
    if (copyProblems.length > 0) {
      throw new PackagingError(
        `packaged bundle differs from the validated bundle: ${copyProblems.join('; ')}`,
      );
    }
    validateBundle(finalBundle, 'packaged resources');
    const layoutProblems = checkPackagedLayout(outDir);
    if (layoutProblems.length > 0) {
      throw new PackagingError(`package layout invalid: ${layoutProblems.join('; ')}`);
    }
    console.log(
      `[package] OK  ${path.relative(process.cwd(), outDir)}  (bundle: resources/${BUNDLE_RESOURCE_SEGMENTS.join('/')})`,
    );
  } catch (error) {
    fs.rmSync(outDir, { recursive: true, force: true });
    throw error;
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
    if (nativeSwitched) {
      console.log('[package] restoring the Node ABI for better-sqlite3');
      try {
        run('pnpm', ['--filter', '@hairuibo/desktop', 'rebuild', 'better-sqlite3']);
      } catch {
        console.error('[package] WARNING: could not restore the Node ABI');
      }
    }
  }
}

module.exports = {
  PackagingError,
  SEALED_PACK_ENV,
  BUNDLE_RESOURCE_SEGMENTS,
  parseArgs,
  resolveInputs,
  listFilesRecursive,
  compareTrees,
  nativeAddonAbi,
  prepareElectronNative,
  resolveWindowsPnpm,
  checkPackagedLayout,
  createShortcut,
  copyProductionHead,
};

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(`[package] FAILED: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
