/**
 * Native dual-ABI rebuild toolchain contract — M08-CLEAN C04 guard.
 *
 * better-sqlite3 ships one native .node that matches exactly one ABI. This repo runs it in
 * two runtimes:
 *   - Node/Vitest  -> Node ABI (Node 22 -> 127), provisioned by a normal pnpm install
 *   - Electron app -> Electron ABI (Electron 33 -> 130), provisioned on demand
 *
 * A reproducible, on-demand switch (scripts/native/switch-native-abi.cjs, exposed as
 * `pnpm native:electron` / `pnpm native:node`) replaces the manual prebuild-install steps
 * used during F06. There is intentionally NO postinstall that rebuilds for Electron, which
 * would clobber the Node binary the test suite needs.
 *
 * This test locks the toolchain wiring statically (it never downloads a binary). The actual
 * Electron-ABI load is verified by the F06/C08 Electron runtime smoke, which cannot run in
 * Vitest.
 *
 * @vitest-environment node
 */

import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, parse, resolve } from 'node:path';

/** Walk up from this file until we find the workspace-root package.json. */
function findWorkspaceRoot(start: string): string {
  let dir = start;
  for (let i = 0; i < 10; i += 1) {
    const candidate = join(dir, 'package.json');
    if (existsSync(candidate)) {
      const pkg = JSON.parse(readFileSync(candidate, 'utf8')) as { name?: string };
      if (pkg.name === 'hairuibot-ai-workstation') return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`Could not locate workspace root from ${start}`);
}

const here = parse(__filename).dir;
const root = findWorkspaceRoot(here);
const desktopDir = join(root, 'apps', 'desktop');
const requireFromDesktop = createRequire(join(desktopDir, 'package.json'));
const requireFromRoot = createRequire(join(root, 'package.json'));

describe('Native dual-ABI rebuild toolchain (C04)', () => {
  it('exposes native:electron / native:node scripts that call the switch helper', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
    };
    expect(pkg.scripts?.['native:electron']).toContain(
      'scripts/native/switch-native-abi.cjs electron',
    );
    expect(pkg.scripts?.['native:node']).toContain('scripts/native/switch-native-abi.cjs node');
  });

  it('declares prebuild-install as a root devDependency (no reliance on a transitive bin)', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      devDependencies?: Record<string, string>;
    };
    expect(pkg.devDependencies?.['prebuild-install']).toBeTruthy();
    // Must resolve from the root.
    expect(() => requireFromRoot.resolve('prebuild-install/bin.js')).not.toThrow();
  });

  it('the switch helper covers both runtimes and forces replacement of the current .node', () => {
    const helper = join(root, 'scripts', 'native', 'switch-native-abi.cjs');
    expect(existsSync(helper)).toBe(true);
    const text = readFileSync(helper, 'utf8');
    expect(text).toMatch(/['"]electron['"]/);
    expect(text).toMatch(/['"]node['"]/);
    expect(text).toMatch(/--runtime/);
    expect(text).toMatch(/--force/);
    // It must derive the Electron target from the installed electron package, not hard-code it.
    expect(text).toMatch(/electron\/package\.json/);
  });

  it('resolves a concrete installed Electron version (the Electron ABI target source)', () => {
    const electronPkgPath = requireFromDesktop.resolve('electron/package.json');
    const electronPkg = JSON.parse(readFileSync(electronPkgPath, 'utf8')) as { version?: string };
    expect(electronPkg.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('locates the real better-sqlite3 package directory and its native binary', () => {
    const bsqPkg = requireFromDesktop.resolve('better-sqlite3/package.json');
    const bsqDir = realpathSync(dirname(bsqPkg));
    expect(existsSync(resolve(bsqDir, 'build', 'Release', 'better_sqlite3.node'))).toBe(true);
  });
});
