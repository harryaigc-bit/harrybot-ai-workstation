import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

interface MacPackagingModule {
  parseArgs(argv: string[], hostArch?: string): { arch: string; out?: string };
  buildPackagerOptions(
    payloadDir: string,
    outputDir: string,
    arch: string,
    version: string,
    config: Record<string, unknown>,
  ): Record<string, unknown>;
  findMacAppBundle(outputDir: string, packagePaths: string[], appName: string): string;
  verifyMacConfig(config: Record<string, unknown>, configPath: string): void;
  verifyMacAppBundle(appBundleDir: string): void;
  buildBuilderArgs(
    prepackagedApp: string,
    artifactDir: string,
    configPath: string,
    arch: string,
  ): string[];
}

const scriptPath = fileURLToPath(new URL('../../scripts/package-mac.cjs', import.meta.url));
const macPackaging = createRequire(import.meta.url)(scriptPath) as MacPackagingModule;
const config = JSON.parse(
  readFileSync(new URL('../../electron-builder.json', import.meta.url), 'utf8'),
) as Record<string, unknown>;

describe('macOS release configuration', () => {
  it('provides DMG and ZIP targets for Apple Silicon and Intel with the ICNS icon', () => {
    const mac = config['mac'] as {
      target: Array<{ target: string; arch: string[] }>;
      icon: string;
      artifactName: string;
    };
    expect(mac.target).toEqual([
      { target: 'dmg', arch: ['arm64', 'x64'] },
      { target: 'zip', arch: ['arm64', 'x64'] },
    ]);
    expect(mac.icon).toBe('resources/icons/Hairuibote_H_centered_icon.icns');
    expect(mac.artifactName).toBe('Harrybot-AI-Workstation-${version}-${arch}.${ext}');
    expect(() => macPackaging.verifyMacConfig(config, 'electron-builder.json')).not.toThrow();
  });

  it('builds only for the native host architecture', () => {
    expect(macPackaging.parseArgs(['--arch', 'arm64'], 'arm64')).toEqual({ arch: 'arm64' });
    expect(() => macPackaging.parseArgs(['--arch', 'arm64'], 'x64')).toThrow(/native arm64 Mac/);
    expect(() => macPackaging.parseArgs(['--arch', 'ia32'], 'ia32')).toThrow(/arm64 or x64/);
  });

  it('creates the .app with the official Packager, custom icon and external runtime resources', () => {
    const desktop = fileURLToPath(new URL('../../', import.meta.url));
    const options = macPackaging.buildPackagerOptions(
      '/tmp/mac-payload',
      '/tmp/mac-packager-output',
      'arm64',
      '0.1.116',
      config,
    );
    expect(options).toMatchObject({
      dir: join('/tmp/mac-payload', 'resources', 'app'),
      out: '/tmp/mac-packager-output',
      name: config['productName'],
      platform: 'darwin',
      arch: 'arm64',
      electronVersion: config['electronVersion'],
      executableName: 'Hairuibo',
      appBundleId: config['appId'],
      appVersion: '0.1.116',
      buildVersion: '0.1.116',
      icon: join(desktop, 'resources/icons/Hairuibote_H_centered_icon.icns'),
      extraResource: [
        join('/tmp/mac-payload', 'resources', 'facs-knowledge'),
        join('/tmp/mac-payload', 'resources', 'luts'),
        join('/tmp/mac-payload', 'resources', 'skills'),
      ],
      asar: false,
      prune: false,
      overwrite: true,
      osxSign: false,
    });
  });

  it('finds the top-level app bundle returned by Electron Packager', () => {
    const root = mkdtempSync(join(tmpdir(), 'mac-packager-test-'));
    try {
      const packageRoot = join(root, 'Hairuibo-darwin-arm64');
      const appBundle = join(packageRoot, 'Test Product.app');
      mkdirSync(join(appBundle, 'Contents', 'MacOS'), { recursive: true });
      expect(macPackaging.findMacAppBundle(root, [packageRoot], 'Test Product')).toBe(appBundle);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('verifies the complete macOS app bundle before creating distributables', () => {
    const root = mkdtempSync(join(tmpdir(), 'mac-app-test-'));
    const appBundle = join(root, 'Test Product.app');
    const files = [
      'Contents/MacOS/Hairuibo',
      'Contents/Resources/app/package.json',
      'Contents/Resources/app/dist/main/index.cjs',
      'Contents/Resources/app/dist/preload/index.cjs',
      'Contents/Resources/app/dist/renderer/index.html',
      'Contents/Resources/app/resources/icons/Hairuibote_H_centered_icon.icns',
      'Contents/Resources/app/node_modules/better-sqlite3/build/Release/better_sqlite3.node',
      'Contents/Resources/facs-knowledge/runtime-bundle/RUNTIME_BUNDLE_MANIFEST.json',
      'Contents/Resources/luts/neutral-rec709.cube',
      'Contents/Resources/skills/hairuibo-creative-production/SKILL.md',
      'Contents/Resources/TestProduct.icns',
    ];
    try {
      for (const rel of files) {
        const file = join(appBundle, ...rel.split('/'));
        mkdirSync(join(file, '..'), { recursive: true });
        writeFileSync(file, 'test');
      }
      expect(() => macPackaging.verifyMacAppBundle(appBundle)).not.toThrow();
      rmSync(join(appBundle, 'Contents', 'MacOS', 'Hairuibo'));
      expect(() => macPackaging.verifyMacAppBundle(appBundle)).toThrow(/missing required files/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('passes the complete .app to Electron Builder and never publishes', () => {
    const args = macPackaging.buildBuilderArgs(
      '/tmp/mac-app/Hairuibo.app',
      '/tmp/mac-artifacts',
      '/tmp/electron-builder.json',
      'arm64',
    );
    expect(args).toEqual(
      expect.arrayContaining([
        '--prepackaged',
        '/tmp/mac-app/Hairuibo.app',
        '--mac',
        'dmg',
        'zip',
        '--arm64',
        '--publish',
        'never',
      ]),
    );
  });
});
