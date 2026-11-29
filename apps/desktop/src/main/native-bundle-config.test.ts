/**
 * Native module packaging contract — M08-F06 regression guard.
 *
 * Runtime smoke in the packaged Electron main process exposed two boot-blocking
 * packaging defects:
 *   1. better-sqlite3 was BUNDLED into the main CJS chunk. Rollup cannot resolve its
 *      runtime `require('../build/Release/better_sqlite3.node')`, so the packaged app
 *      threw "Could not dynamically require .../build/better_sqlite3.node"
 *      (HAIRUIBO_DB_E_0001) and no project database could ever be opened.
 *   2. better-sqlite3 was not a declared dependency of the Electron host app, and with
 *      shamefully-hoist=false the externalized module would not resolve at runtime.
 *
 * The native driver must stay an EXTERNAL runtime dependency of the Electron host.
 * This test locks both halves of that contract at the configuration level (the actual
 * native load is verified end-to-end by the F06 Electron runtime smoke, which cannot run
 * inside Vitest).
 *
 * @vitest-environment node
 */

import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, parse } from 'node:path';

/** Walk up from this file until we find the @hairuibo/desktop package.json. */
function findDesktopRoot(start: string): string {
  let dir = start;
  for (let i = 0; i < 8; i += 1) {
    const candidate = join(dir, 'package.json');
    if (existsSync(candidate)) {
      const pkg = JSON.parse(readFileSync(candidate, 'utf8')) as { name?: string };
      if (pkg.name === '@hairuibo/desktop') return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`Could not locate @hairuibo/desktop root from ${start}`);
}

const root = findDesktopRoot(parse(__filename).dir);

describe('Electron main native-module packaging contract (F06)', () => {
  it('declares better-sqlite3 as a runtime dependency of the Electron host', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    expect(pkg.dependencies?.['better-sqlite3']).toBeTruthy();
  });

  it('externalizes better-sqlite3 from the main bundle (never bundles the .node loader)', () => {
    const config = readFileSync(join(root, 'vite.config.main.ts'), 'utf8');
    // The native package must be listed as external (string or RegExp form).
    expect(config).toMatch(/external/i);
    expect(config).toMatch(/better-sqlite3/);
  });

  it('keeps the native driver out of the renderer/preload configs', () => {
    for (const cfg of ['vite.config.preload.ts', 'vite.config.renderer.ts']) {
      const text = readFileSync(join(root, cfg), 'utf8');
      expect(text).not.toMatch(/better-sqlite3/);
    }
  });
});
