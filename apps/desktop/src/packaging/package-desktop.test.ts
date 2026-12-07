/**
 * Packaging pipeline tests (scripts/package-desktop.cjs): explicit-input and failure policy,
 * tree / layout verification, and agreement with the Main-process packaged lookup path.
 * The full build + packaged-Electron acceptance is run by the package command and the packaged
 * smoke; these tests keep the decision logic stable and fast.
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CF01_PRODUCTION_SHA256 } from '@hairuibo/ipc-contracts';
import { resolveFacsKnowledgeBundleDirectory } from '../main/facs-knowledge/pack-location';
import {
  CONTRACT_DOMAINS_WITHOUT_IMPLEMENTATION,
  compareWithContract,
  domainOf,
} from '../ipc-contract-test-support';

interface PackagingModule {
  PackagingError: new (message: string) => Error;
  SEALED_PACK_ENV: string;
  BUNDLE_RESOURCE_SEGMENTS: readonly string[];
  resolveInputs(input: {
    argv: string[];
    env: Record<string, string | undefined>;
    desktopDir?: string;
    platform?: string;
  }): {
    sealedPackDir: string | null;
    shippedBundleDir: string | null;
    outDir: string;
    skipBuild: boolean;
  };
  compareTrees(expected: string, actual: string): string[];
  checkPackagedLayout(outDir: string, options?: { platform?: string; nodeAbi?: string }): string[];
  copyProductionHead(source: string, target: string): void;
  prepareElectronNative(addon: string, electron: string, rebuild: () => void): boolean;
  resolveWindowsPnpm(configured?: string, launcher?: string): { program: string; prefix: string[] };
}
interface LinuxPackagingModule {
  buildBuilderArgs(prepackagedDir: string, artifactDir: string): string[];
}

const scriptPath = fileURLToPath(new URL('../../scripts/package-desktop.cjs', import.meta.url));
const packaging = createRequire(import.meta.url)(scriptPath) as PackagingModule;
const linuxPackageScriptPath = fileURLToPath(
  new URL('../../scripts/package-linux.cjs', import.meta.url),
);
const linuxPackaging = createRequire(import.meta.url)(
  linuxPackageScriptPath,
) as LinuxPackagingModule;

describe('packaging with a running Electron review', () => {
  const electron = createRequire(import.meta.url)('electron') as string;
  const probe = spawnSync(electron, ['-e', 'console.log(process.versions.modules)'], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '' },
    encoding: 'utf8',
  });
  const abi = Number(probe.stdout.trim());

  it('reuses a matching native binary without rebuilding or changing its bytes', () => {
    expect(probe.status).toBe(0);
    expect(abi).toBeGreaterThan(0);
    const addon = join(tempDir(), 'matching.node');
    writeFileSync(addon, `node_register_module_v${abi}`);
    const before = readFileSync(addon);
    expect(
      packaging.prepareElectronNative(addon, electron, () => {
        throw new Error('A running review holds this binary open');
      }),
    ).toBe(false);
    expect(readFileSync(addon)).toEqual(before);
  });

  it('rebuilds an incompatible binary and checks the resulting Electron ABI', () => {
    const addon = join(tempDir(), 'incompatible.node');
    writeFileSync(addon, 'node_register_module_v1');
    let rebuilds = 0;
    expect(
      packaging.prepareElectronNative(addon, electron, () => {
        rebuilds++;
        writeFileSync(addon, `node_register_module_v${abi}`);
      }),
    ).toBe(true);
    expect(rebuilds).toBe(1);
  });

  it('rejects a rebuild that leaves the wrong binary in place', () => {
    const addon = join(tempDir(), 'wrong.node');
    writeFileSync(addon, 'node_register_module_v1');
    expect(() => packaging.prepareElectronNative(addon, electron, () => {})).toThrow(
      'native rebuild did not produce the Electron ABI',
    );
  });

  it('refuses to guess an ABI when the Electron runtime cannot be probed', () => {
    const addon = join(tempDir(), 'unknown.node');
    writeFileSync(addon, `node_register_module_v${abi}`);
    expect(() =>
      packaging.prepareElectronNative(addon, join(tempDir(), 'missing.exe'), () => {
        throw new Error('Must not rebuild without a verified target');
      }),
    ).toThrow('cannot read the Electron ABI');
  });
});

describe('production head packaging integrity', () => {
  it('packages the same current revision that Main and Renderer accept', () => {
    const source = fileURLToPath(new URL('../../resources/facs-head', import.meta.url));
    const target = tempDir();
    packaging.copyProductionHead(source, target);
    const bytes = readFileSync(join(target, 'CF01_FACS_ART_HEAD_Production.glb'));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(CF01_PRODUCTION_SHA256);
    expect(readFileSync(join(target, 'correctives.json'))).toEqual(
      readFileSync(join(source, 'correctives.json')),
    );
  });
  it('rejects unverified replacement bytes', () => {
    const source = tempDir();
    put(source, 'CF01_FACS_ART_HEAD_Production.glb', 'unverified');
    expect(() => packaging.copyProductionHead(source, tempDir())).toThrow(
      'production head hash mismatch',
    );
  });
});

const made: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pkg-test-'));
  made.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function put(root: string, rel: string, content = 'x'): void {
  const target = join(root, ...rel.split('/'));
  mkdirSync(join(target, '..'), { recursive: true });
  writeFileSync(target, content);
}

describe('Windows packaging pnpm resolution', () => {
  it('accepts the native executable reported by the package manager', () => {
    const root = tempDir();
    put(root, 'bin/pnpm.exe');
    const executable = join(root, 'bin', 'pnpm.exe');
    expect(packaging.resolveWindowsPnpm(executable)).toEqual({ program: executable, prefix: [] });
  });

  it('finds the launcher installed next to the GitHub Actions .bin shim', () => {
    const root = tempDir();
    put(root, 'node_modules/.bin/pnpm.cmd');
    put(root, 'node_modules/pnpm/bin/pnpm.cjs');
    const shim = join(root, 'node_modules', '.bin', 'pnpm.cmd');
    const script = join(root, 'node_modules', 'pnpm', 'bin', 'pnpm.cjs');
    expect(packaging.resolveWindowsPnpm(undefined, shim)).toEqual({ program: process.execPath, prefix: [script] });
  });
});

function fakeSealedPack(): string {
  const dir = tempDir();
  put(dir, 'PACK_MANIFEST.json', '{}');
  return dir;
}

const TEST_BUNDLED_SKILL_FILES = [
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

/** A complete packaged layout on a synthetic tree. */
function fakePackage(options: { addonAbi?: number; platform?: string } = {}): string {
  const out = tempDir();
  put(out, 'Hairuibo.exe');
  put(out, 'chrome_100_percent.pak');
  put(out, 'chrome_200_percent.pak');
  if (options.platform === 'linux') {
    put(out, 'Hairuibo');
    for (const rel of [
      'chrome-sandbox',
      'chrome_crashpad_handler',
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
      put(out, rel);
  }
  if (options.platform === 'darwin') {
    put(out, 'Hairuibo');
    put(out, 'resources/app/resources/icons/Hairuibote_H_centered_icon.icns');
  }
  put(out, 'resources/app/package.json', '{}');
  put(out, 'resources/app/LICENSE', 'MIT License');
  put(out, 'resources/app/dist/main/index.cjs');
  put(out, 'resources/app/dist/main/agent-stdio.cjs');
  put(out, 'resources/app/dist/main/world-map-v2-worker.cjs');
  put(out, 'resources/app/dist/preload/index.cjs');
  put(out, 'resources/app/dist/renderer/index.html');
  put(out, 'resources/app/resources/facs-head/CF01_FACS_ART_HEAD_Production.glb');
  put(out, 'resources/app/resources/facs-head/correctives.json');
  put(out, 'resources/app/resources/icons/Hairuibote_H_centered_icon.ico');
  put(out, 'resources/app/resources/icons/hairuibo-window-256.png');
  for (const rel of TEST_BUNDLED_SKILL_FILES) {
    if (options.platform === 'linux' || options.platform === 'darwin')
      put(out, `resources/app/resources/skills/hairuibo-creative-production/${rel}`, '# skill');
    put(out, `resources/skills/hairuibo-creative-production/${rel}`, '# skill');
  }
  for (const lut of [
    'neutral-rec709.cube',
    'cinema-teal-orange.cube',
    'warm-film-35mm.cube',
    'noir-high-contrast.cube',
  ]) {
    if (options.platform === 'linux' || options.platform === 'darwin')
      put(out, `resources/app/resources/luts/${lut}`, 'LUT_3D_SIZE 17\n');
    put(out, `resources/luts/${lut}`, 'LUT_3D_SIZE 17\n');
  }
  for (const dep of ['better-sqlite3', 'bindings', 'file-uri-to-path'])
    put(out, `resources/app/node_modules/${dep}/package.json`, '{}');
  put(out, 'resources/app/node_modules/@prompt-skills/h3-prompt-director/package.json', '{}');
  put(
    out,
    'resources/app/node_modules/@prompt-skills/h3-prompt-director/metadata/PACKAGE_INVENTORY.json',
    '{}',
  );
  put(
    out,
    'resources/app/node_modules/better-sqlite3/build/Release/better_sqlite3.node',
    `xx node_register_module_v${options.addonAbi ?? 130} xx`,
  );
  put(out, 'resources/facs-knowledge/runtime-bundle/RUNTIME_BUNDLE_MANIFEST.json', '{}');
  return out;
}

describe('explicit inputs and failure policy', () => {
  it('without a sealed pack the bundle the repository ships is used; without either it fails (no download)', () => {
    const desktop = tempDir();
    expect(() => packaging.resolveInputs({ argv: [], env: {}, desktopDir: desktop })).toThrow(
      /no FACS knowledge bundle/,
    );
    put(desktop, 'resources/facs-knowledge/runtime-bundle/RUNTIME_BUNDLE_MANIFEST.json', '{}');
    const inputs = packaging.resolveInputs({ argv: [], env: {}, desktopDir: desktop });
    expect(inputs.sealedPackDir).toBeNull();
    expect(inputs.shippedBundleDir).toBe(
      join(desktop, 'resources', 'facs-knowledge', 'runtime-bundle'),
    );
  });

  it('fails when the sealed pack directory is not a pack', () => {
    const empty = tempDir();
    expect(() => packaging.resolveInputs({ argv: ['--sealed-pack', empty], env: {} })).toThrow(
      /PACK_MANIFEST\.json/,
    );
  });

  it('accepts the pack through the environment or the CLI argument; rejects unknown arguments', () => {
    const pack = fakeSealedPack();
    const viaEnv = packaging.resolveInputs({
      argv: [],
      env: { [packaging.SEALED_PACK_ENV]: pack },
    });
    const viaArg = packaging.resolveInputs({
      argv: ['--sealed-pack', pack, '--skip-build'],
      env: {},
    });
    expect(viaEnv.sealedPackDir).toBe(viaArg.sealedPackDir);
    expect(viaEnv.skipBuild).toBe(false);
    expect(viaArg.skipBuild).toBe(true);
    expect(() => packaging.resolveInputs({ argv: ['--nope'], env: {} })).toThrow(
      /unknown argument/,
    );
  });

  it('refuses an output directory inside the sealed pack', () => {
    const pack = fakeSealedPack();
    expect(() =>
      packaging.resolveInputs({
        argv: ['--sealed-pack', pack, '--out', join(pack, 'out')],
        env: {},
      }),
    ).toThrow(/inside the sealed pack/);
  });

  it('the real command exits non-zero with an explicit message when the given pack is not a pack', () => {
    const env = { ...process.env };
    delete env[packaging.SEALED_PACK_ENV];
    const run = spawnSync(process.execPath, [scriptPath, '--sealed-pack', tempDir()], {
      env,
      encoding: 'utf8',
    });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('sealed pack directory has no PACK_MANIFEST.json');
  });

  it('contains no hard-coded developer path', () => {
    const source = spawnSync(
      process.execPath,
      [
        '-e',
        `process.stdout.write(require('fs').readFileSync(${JSON.stringify(scriptPath)},'utf8'))`,
      ],
      {
        encoding: 'utf8',
      },
    ).stdout;
    expect(source).not.toMatch(/[A-Za-z]:[\\/]hairuibo|hairuibo-3d-assets/i);
  });
});

describe('packaged resource location agrees with the Main runtime', () => {
  it('ships the bundle exactly where the packaged Main lookup reads it', () => {
    const resources = join('R', 'resources');
    const mainPath = resolveFacsKnowledgeBundleDirectory({
      isPackaged: true,
      resourcesPath: resources,
      appPath: join(resources, 'app'),
      env: { HAIRUIBO_FACS_KNOWLEDGE_BUNDLE_DIR: 'ignored' },
    });
    expect(mainPath).toBe(join(resources, ...packaging.BUNDLE_RESOURCE_SEGMENTS));
  });
});

describe('tree and layout verification', () => {
  it('compareTrees reports missing, differing and unexpected files, and nothing when identical', () => {
    const a = tempDir();
    const b = tempDir();
    put(a, 'one.json', 'same');
    put(b, 'one.json', 'same');
    expect(packaging.compareTrees(a, b)).toEqual([]);
    put(a, 'only-a.json', 'a');
    put(a, 'diff.json', 'left');
    put(b, 'diff.json', 'right');
    put(b, 'only-b.json', 'b');
    expect(packaging.compareTrees(a, b).sort()).toEqual([
      'differs: diff.json',
      'missing: only-a.json',
      'unexpected: only-b.json',
    ]);
  });

  it('accepts a complete packaged layout', () => {
    expect(
      packaging.checkPackagedLayout(fakePackage(), { platform: 'win32', nodeAbi: '137' }),
    ).toEqual([]);
  });

  it('accepts a complete Linux Electron runtime and its required Chromium resources', () => {
    expect(
      packaging.checkPackagedLayout(fakePackage({ platform: 'linux' }), {
        platform: 'linux',
        nodeAbi: '137',
      }),
    ).toEqual([]);
  });

  it('rejects Linux packages missing the sandbox, Chinese locale, or world-map worker', () => {
    const out = fakePackage({ platform: 'linux' });
    rmSync(join(out, 'chrome-sandbox'));
    rmSync(join(out, 'locales', 'zh-CN.pak'));
    rmSync(join(out, 'resources', 'app', 'dist', 'main', 'world-map-v2-worker.cjs'));
    expect(packaging.checkPackagedLayout(out, { platform: 'linux', nodeAbi: '137' })).toEqual([
      'missing: chrome-sandbox',
      'missing: locales/zh-CN.pak',
      'missing: resources/app/dist/main/world-map-v2-worker.cjs',
    ]);
  });

  it('accepts a macOS package only when the ICNS app icon is present', () => {
    const out = fakePackage({ platform: 'darwin' });
    expect(packaging.checkPackagedLayout(out, { platform: 'darwin', nodeAbi: '137' })).toEqual([]);
    rmSync(join(out, 'resources', 'app', 'resources', 'icons', 'Hairuibote_H_centered_icon.icns'));
    expect(packaging.checkPackagedLayout(out, { platform: 'darwin', nodeAbi: '137' })).toContain(
      'missing: resources/app/resources/icons/Hairuibote_H_centered_icon.icns',
    );
  });

  it('rejects an Electron runtime missing the display resource packs', () => {
    const out = fakePackage();
    rmSync(join(out, 'chrome_100_percent.pak'));
    rmSync(join(out, 'chrome_200_percent.pak'));
    expect(packaging.checkPackagedLayout(out, { platform: 'win32', nodeAbi: '137' })).toEqual([
      'missing: chrome_100_percent.pak',
      'missing: chrome_200_percent.pak',
    ]);
  });

  it('rejects a package without the runtime bundle (no "successful" package without knowledge)', () => {
    const out = fakePackage();
    rmSync(join(out, 'resources', 'facs-knowledge'), { recursive: true });
    expect(packaging.checkPackagedLayout(out, { platform: 'win32', nodeAbi: '137' })).toEqual([
      'missing: resources/facs-knowledge/runtime-bundle/RUNTIME_BUNDLE_MANIFEST.json',
    ]);
  });

  it('rejects a package without the Director Core (the 提示词 cannot load it)', () => {
    const out = fakePackage();
    rmSync(join(out, 'resources', 'app', 'node_modules', '@prompt-skills'), { recursive: true });
    expect(packaging.checkPackagedLayout(out, { platform: 'win32', nodeAbi: '137' })).toEqual([
      'missing: resources/app/node_modules/@prompt-skills/h3-prompt-director/package.json',
      'missing: resources/app/node_modules/@prompt-skills/h3-prompt-director/metadata/PACKAGE_INVENTORY.json',
    ]);
  });

  it('rejects a package missing the bundled hairuibo-creative-production Skill files', () => {
    const out = fakePackage();
    rmSync(
      join(
        out,
        'resources',
        'skills',
        'hairuibo-creative-production',
        'references',
        '09-Google-Flow与Omni视频提示词规范.md',
      ),
    );
    rmSync(
      join(
        out,
        'resources',
        'skills',
        'hairuibo-creative-production',
        'references',
        '10-电影台与抖音短剧台.md',
      ),
    );
    rmSync(
      join(
        out,
        'resources',
        'skills',
        'hairuibo-creative-production',
        'SKILL.md',
      ),
    );
    const problems = packaging.checkPackagedLayout(out, { platform: 'win32', nodeAbi: '137' });
    expect(problems).toContain(
      'missing: resources/skills/hairuibo-creative-production/SKILL.md',
    );
    expect(problems).toContain(
      'missing: resources/skills/hairuibo-creative-production/references/09-Google-Flow与Omni视频提示词规范.md',
    );
    expect(problems).toContain(
      'missing: resources/skills/hairuibo-creative-production/references/10-电影台与抖音短剧台.md',
    );
  });

  it('rejects a second creative Skill entry in a Windows package', () => {
    const out = fakePackage();
    const duplicate = 'resources/app/resources/skills/hairuibo-creative-production/SKILL.md';
    put(out, duplicate, '# Legacy entry');
    expect(packaging.checkPackagedLayout(out, { platform: 'win32', nodeAbi: '137' })).toEqual([
      `duplicate creative Skill: ${duplicate}`,
    ]);
  });

  it('rejects a native addon built for Node instead of Electron', () => {
    const out = fakePackage({ addonAbi: 137 });
    expect(packaging.checkPackagedLayout(out, { platform: 'win32', nodeAbi: '137' })).toContain(
      'better_sqlite3.node is built for Node, not Electron',
    );
  });

  it('rejects the Electron default app and research / dev locations inside the package', () => {
    const out = fakePackage();
    put(out, 'resources/default_app.asar');
    put(out, 'resources/facs-knowledge/runtime-bundle/.tmp/leftover.json');
    put(out, 'resources/facs-knowledge/production-safe-pack/x.json');
    const problems = packaging.checkPackagedLayout(out, { platform: 'win32', nodeAbi: '137' });
    expect(problems).toContain('default_app.asar still present');
    expect(problems.some((p) => p.startsWith('forbidden path in package: '))).toBe(true);
    expect(problems.filter((p) => p.startsWith('forbidden path in package: '))).toHaveLength(2);
  });
});

describe('Linux release configuration', () => {
  const config = JSON.parse(
    readFileSync(new URL('../../electron-builder.json', import.meta.url), 'utf8'),
  ) as {
    win: { target: Array<{ target: string; arch: string[] }> };
    linux: {
      target: Array<{ target: string; arch: string[] }>;
      icon: string;
      maintainer: string;
      artifactName: string;
    };
    deb: { packageName: string };
  };

  it('adds Linux x64 AppImage/deb targets without changing the Windows NSIS target', () => {
    expect(config.linux.target).toEqual([
      { target: 'AppImage', arch: ['x64'] },
      { target: 'deb', arch: ['x64'] },
    ]);
    expect(config.linux.maintainer).toBe(
      'Harrybot <352884052+harryaigc-bit@users.noreply.github.com>',
    );
    expect(config.deb.packageName).toBe('harrybot-ai-workstation');
    expect(config.linux.artifactName).toBe('Harrybot-AI-Workstation-${version}-${arch}.${ext}');
    expect(config.win.target).toEqual([{ target: 'nsis', arch: ['x64'] }]);
  });

  it('provides the Linux PNG icon and builds locally without publishing', () => {
    const appPackage = JSON.parse(
      readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
    ) as { author: { email: string }; homepage: string };
    expect(appPackage.author.email).toBe('352884052+harryaigc-bit@users.noreply.github.com');
    expect(appPackage.homepage).toBe('https://github.com/harryaigc-bit/harrybot-ai-workstation');
    const icon = readFileSync(new URL('../../resources/icons/linux/256x256.png', import.meta.url));
    expect(icon.readUInt32BE(16)).toBe(256);
    expect(icon.readUInt32BE(20)).toBe(256);
    const args = linuxPackaging.buildBuilderArgs('/tmp/prepackaged', '/tmp/linux-artifacts');
    expect(args).toEqual(
      expect.arrayContaining([
        '--prepackaged',
        '/tmp/prepackaged',
        '--linux',
        'AppImage',
        'deb',
        '--x64',
        '--publish',
        'never',
      ]),
    );
    expect(args).toContain('-c.directories.output=/tmp/linux-artifacts');
  });
});

describe('contract comparison helper', () => {
  const contract = ['hairuibo:a:one', 'hairuibo:a:two', 'hairuibo:script:x'];

  it('passes when every implemented channel is present and exempt domains are untouched', () => {
    expect(compareWithContract(contract, ['hairuibo:a:one', 'hairuibo:a:two'])).toEqual({
      missing: [],
      undeclared: [],
      inExemptDomain: [],
      staleExemptions: ['aiwriting'],
      duplicates: [],
    });
  });

  it('detects missing, undeclared, duplicate and exempt-domain channels', () => {
    const result = compareWithContract(contract, [
      'hairuibo:a:one',
      'hairuibo:a:one',
      'hairuibo:b:rogue',
      'hairuibo:script:x',
    ]);
    expect(result.missing).toEqual(['hairuibo:a:two']);
    expect(result.undeclared).toEqual(['hairuibo:b:rogue']);
    expect(result.duplicates).toEqual(['hairuibo:a:one']);
    expect(result.inExemptDomain).toEqual(['hairuibo:script:x']);
  });

  it('the exemption list names real contract domains', () => {
    expect(domainOf('hairuibo:script:x')).toBe('script');
    expect(CONTRACT_DOMAINS_WITHOUT_IMPLEMENTATION).toEqual(['script', 'aiwriting']);
  });
});
