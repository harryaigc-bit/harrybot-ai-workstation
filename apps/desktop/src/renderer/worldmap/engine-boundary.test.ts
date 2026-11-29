/**
 * Boundary of the WorldMap V2 renderer engine and honesty of the controls that cannot work yet.
 *
 * Successor of the retired V1 3D-host boundary scan: the engine that runs in the renderer
 * (`renderer/world-map-v2`) is pure computation over typed data. It never reaches the bridge, a database,
 * a path, a Node module, the network or `eval`; only `worldmap/editor/host.ts` (and the database page's
 * read-only work list) touches `hairuiboAPI`. The rules are also proven to detect what they claim.
 * The second half checks that every control the control atlas marks DISABLED really is disabled in the
 * source and says why, so unsupported capabilities are never presented as working.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

const RENDERER = resolve(__dirname, '..');
const ENGINE = join(RENDERER, 'world-map-v2');
const UI = __dirname;

function walk(dir: string, skip: readonly string[] = []): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return skip.includes(name) ? [] : walk(full, skip);
    return /\.(ts|tsx)$/.test(name) && !/\.(test|test-support)\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

/** Strip comments so documentation that names a forbidden thing is not a violation. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const RULES: ReadonlyArray<readonly [label: string, pattern: RegExp]> = [
  ['the application bridge', /hairuiboAPI/],
  ['electron / ipcRenderer', /\belectron\b|ipcRenderer/],
  ['a database driver or package', /better-sqlite3|sql\.js|@hairuibo\/database(?!-entry)/],
  ['a Node module', /from\s+['"](node:)?(fs|path|os|child_process|net|http|https)['"]|require\(/],
  ['network access', /\bfetch\(|XMLHttpRequest|WebSocket/],
  ['a hard-coded IPC channel string', /['"`]hairuibo:/],
  ['eval / Function constructor', /\beval\(|new Function\(/],
  ['browser persistence of map data', /localStorage|sessionStorage|indexedDB|document\.cookie/],
];

function violations(source: string): string[] {
  const text = code(source);
  return RULES.filter(([, pattern]) => pattern.test(text)).map(([label]) => label);
}

describe('the renderer engine boundary', () => {
  const files = walk(ENGINE, ['dev']).map((full) => ({
    name: relative(ENGINE, full).split(sep).join('/'),
    text: readFileSync(full, 'utf8'),
  }));

  it('scans the engine sources', () => {
    expect(files.length).toBeGreaterThanOrEqual(60);
    expect(files.map((f) => f.name)).toContain('unified-world-session.ts');
    expect(files.map((f) => f.name)).toContain('unified-viewport.ts');
  });

  /**
   * The engine candidate's standalone workbench harness keeps a pointer to its last temporary draft in
   * localStorage. It is mounted only by the harness page (`dev/`), never by the production UI (checked
   * below), so it is the one named exception.
   */
  const HARNESS_ONLY: Readonly<Record<string, readonly string[]>> = {
    'paged-workbench.ts': ['browser persistence of map data'],
  };

  it('has no violation in any engine source (the harness-only exceptions are named)', () => {
    const offenders = files
      .map((f) => ({
        file: f.name,
        hits: violations(f.text).filter((hit) => !(HARNESS_ONLY[f.name] ?? []).includes(hit)),
      }))
      .filter((entry) => entry.hits.length > 0);
    expect(offenders).toEqual([]);
  });

  it('the harness-only modules are never imported by the production UI', () => {
    const users = walk(RENDERER, ['testing', 'dev'])
      .filter((full) => !full.startsWith(ENGINE))
      .concat(walk(ENGINE, ['dev']).filter((full) => !/paged-workbench\.ts$/.test(full)))
      .filter((full) => /paged-workbench['"]/.test(code(readFileSync(full, 'utf8'))))
      .map((full) => relative(RENDERER, full));
    expect(users).toEqual([]);
  });

  it('the engine is reached from the editor, never the other way round', () => {
    const importsEditor = files.filter((f) => /from\s+['"]\.\.\/worldmap\//.test(code(f.text)));
    expect(importsEditor.map((f) => f.name)).toEqual([]);
  });

  it('the retired V1 map UI components are gone (only the V1 services, stores and view models remain)', () => {
    for (const dir of ['world-map', 'world-map-3d-host', 'world-map-spatial'])
      expect(
        readdirSync(join(RENDERER, dir)).filter((name) => /\.tsx$/.test(name)),
        dir,
      ).toEqual([]);
    const retired = [
      'WorldMapPage',
      'WorldMapView',
      'MapCanvas',
      'WorldMap3DPreview',
      'SpatialEditor',
    ];
    const importers = walk(RENDERER, ['world-map-v2', 'testing'])
      .filter((full) =>
        retired.some((name) =>
          new RegExp(String.raw`from\s+['"][^'"]*${name}['"]`).test(
            code(readFileSync(full, 'utf8')),
          ),
        ),
      )
      .map((full) => relative(RENDERER, full));
    expect(importers).toEqual([]);
  });

  describe('the rules detect what they claim to (injected violations)', () => {
    const injected: ReadonlyArray<readonly [string, string]> = [
      ['the application bridge', 'const v = window.hairuiboAPI.worldMapV2;'],
      ['electron / ipcRenderer', "import { ipcRenderer } from 'electron';"],
      ['a database driver or package', "import Database from 'better-sqlite3';"],
      ['a Node module', "import { readFileSync } from 'node:fs';"],
      ['network access', "await fetch('https://example.test/map');"],
      ['a hard-coded IPC channel string', "invoke('hairuibo:wmv2:status');"],
      ['eval / Function constructor', 'eval(source);'],
      ['browser persistence of map data', "localStorage.setItem('map', json);"],
    ];
    for (const [label, source] of injected)
      it(`flags ${label}`, () => expect(violations(source)).toContain(label));

    it('allows what the engine legitimately uses', () => {
      const legitimate = [
        "import { AsyncPagedTerrain } from '@hairuibo/world-map-core';",
        "import { Scene } from 'three';",
        '// window.hairuiboAPI is only named in a comment',
        'const worker = new Worker(new URL("./terrain.worker.ts", import.meta.url));',
      ].join('\n');
      expect(violations(legitimate)).toEqual([]);
    });
  });
});

describe('unsupported capabilities are disabled and say why', () => {
  const mapping = JSON.parse(
    readFileSync(
      resolve(__dirname, '../../../../../docs/worldmap-v2/ui-to-api-mapping.json'),
      'utf8',
    ),
  ) as {
    atlas: { id: string; status: string }[];
    added: { id: string; status: string }[];
  };
  const disabled = [...mapping.atlas, ...mapping.added]
    .filter((row) => row.status === 'DISABLED')
    .map((row) => row.id);
  const sources = walk(UI, ['testing', 'editor']).map((full) => readFileSync(full, 'utf8'));

  it('the atlas lists the unsupported controls', () => {
    expect(disabled.sort()).toEqual(
      ['CRE-GEN-NL', 'CRE-GEN-RIVERS', 'GEN-LIVE', 'GEN-SCOPE-NEW', 'SAVE-CONFLICT-COPY'].sort(),
    );
  });

  it.each(disabled)('%s is disabled in the source and carries a reason', (id) => {
    const source = sources.find((text) => text.includes(`data-wm-ctl="${id}"`));
    expect(source, `${id} must exist in the UI`).toBeDefined();
    const at = source!.indexOf(`data-wm-ctl="${id}"`);
    // the element's own attributes: from the previous tag opening to the end of its attribute list
    const open = source!.lastIndexOf('<', at);
    const close = source!.indexOf('>', source!.indexOf('title=', at) >= 0 ? at : at);
    const element = source!.slice(open, Math.max(close, at) + 400);
    expect(element, `${id} is disabled`).toMatch(/\bdisabled\b/);
    expect(element, `${id} says why`).toMatch(/title=|aria-describedby|wm-hint|UNAVAILABLE/);
  });

  it('live generation is never presented as available: the status says NOT_CONFIGURED and no success path exists', () => {
    const generate = sources.find((text) => text.includes('data-wm-ctl="GEN-LIVE"'))!;
    expect(generate).toContain('GENERATION_UNAVAILABLE.live');
    expect(generate).not.toMatch(/live:\s*['"]READY['"]/);
  });
});
