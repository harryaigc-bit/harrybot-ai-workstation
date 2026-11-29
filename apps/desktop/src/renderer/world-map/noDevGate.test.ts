/**
 * CR-06c-B6: the temporary developer gate is gone. Main's capability is the only thing that can offer the
 * read-only 3D preview. This scan fails if a build flag, URL / storage switch or shortcut for it comes back
 * into the shipped renderer sources, the Vite configs or the HTML entry.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

const DESKTOP = resolve(__dirname, '../../..');
const RENDERER = join(DESKTOP, 'src/renderer');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === 'testing' ? [] : walk(full);
    return /\.(ts|tsx|html|css)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}
const shipped = [
  ...walk(RENDERER),
  ...readdirSync(DESKTOP)
    .filter((n) => /^vite\.config.*\.ts$/.test(n))
    .map((n) => join(DESKTOP, n)),
].map((full) => ({
  name: relative(DESKTOP, full).split(sep).join('/'),
  text: readFileSync(full, 'utf8'),
}));
/** Strip comments so documentation that names a removed thing is not a violation. */
const code = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('no developer gate for the 3D preview remains', () => {
  it('scans the shipped renderer sources and Vite configs', () => {
    expect(shipped.length).toBeGreaterThan(50);
    expect(shipped.map((f) => f.name)).toContain('src/renderer/worldmap/WorldMapProvider.tsx');
  });

  it('no build flag, env access or define for the preview exists', () => {
    const hits = shipped
      .filter((f) => /HAIRUIBO_WM3D|WM3D_PREVIEW/.test(code(f.text)))
      .map((f) => f.name);
    expect(hits).toEqual([]);
  });

  it('the world-map UI reads no env at all (the capability is its only switch)', () => {
    const hits = shipped
      .filter((f) => f.name.startsWith('src/renderer/world-map'))
      .filter((f) => /import\.meta\.env|process\.env/.test(code(f.text)))
      .map((f) => f.name);
    expect(hits).toEqual([]);
  });

  it('no URL, storage or global-hook switch is wired to the preview', () => {
    const files = shipped
      .filter((f) => /^src\/renderer\/world-map(-3d-host)?\//.test(f.name))
      .map((f) => ({ name: f.name, text: code(f.text) }));
    const bypass =
      /location\.(search|hash|href)|URLSearchParams|(local|session)Storage|globalThis\.__|window\.__/;
    expect(files.filter((f) => bypass.test(f.text)).map((f) => f.name)).toEqual([]);
  });
});
