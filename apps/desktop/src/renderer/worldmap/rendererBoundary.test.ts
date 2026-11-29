/**
 * Renderer boundary scan of the WorldMap V2 UI (successor of the V1 M08-B16 scan).
 *
 * The editor may only talk to the main process through the typed `hairuiboAPI.worldMapV2` bridge
 * (`editor/host.ts`) — plus the one read-only work list of the database page. It never reaches for a
 * database driver, raw IPC, the file system, a path, a Node module, the network or `eval`. The engine
 * packages (world-map-core, shared-types) are allowed here: the V2 engine runs in the renderer by design.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ROOT = __dirname;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === 'testing' ? [] : walk(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

const FILES = walk(ROOT).map((full) => ({
  name: relative(ROOT, full).split(sep).join('/'),
  text: readFileSync(full, 'utf8'),
}));

/** Strip comments so documentation that names a forbidden thing is not a violation. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('WorldMap V2 renderer boundary', () => {
  it('scans the UI sources', () => {
    expect(FILES.length).toBeGreaterThanOrEqual(30);
    expect(FILES.map((f) => f.name)).toContain('editor/WorldEditor.ts');
    expect(FILES.map((f) => f.name)).toContain('EditorView.tsx');
    expect(FILES.map((f) => f.name)).toContain('editor/host.ts');
  });

  const FORBIDDEN: ReadonlyArray<readonly [label: string, pattern: RegExp]> = [
    ['a database driver', /better-sqlite3|sql\.js|sqlite/i],
    ['the database package', /@hairuibo\/database(?!-entry)/],
    ['electron / ipcRenderer', /\belectron\b|ipcRenderer/],
    [
      'a Node module',
      /from\s+['"](node:)?(fs|path|os|child_process|crypto|net|http|https)['"]|require\(/,
    ],
    ['network access', /\bfetch\(|XMLHttpRequest|WebSocket/],
    ['a hard-coded IPC channel string', /(?<!R<)['"`]hairuibo:/],
    ['raw invoke()', /\.invoke\(/],
    ['SQL text', /\b(SELECT|INSERT INTO|UPDATE|DELETE FROM|CREATE TABLE)\b\s/],
    ['eval / Function constructor', /\beval\(|new Function\(/],
  ];

  for (const [label, pattern] of FORBIDDEN) {
    it(`no UI source uses ${label}`, () => {
      const hits = FILES.filter((f) => pattern.test(code(f.text))).map((f) => f.name);
      expect(hits).toEqual([]);
    });
  }

  it('window.hairuiboAPI is reached in exactly two places (the V2 bridge and the database page work list)', () => {
    const hits = FILES.filter((f) => /hairuiboAPI/.test(code(f.text)))
      .map((f) => f.name)
      .sort();
    expect(hits).toEqual(['WorldMapDbPage.tsx', 'editor/host.ts']);
  });

  it('files are read through File.arrayBuffer and never through a path', () => {
    const offenders = FILES.filter((f) => {
      const source = code(f.text);
      // A terrain brush receives a path of world points.
      const fileAccess =
        f.name === 'creative-api.ts'
          ? source.replace('editor(request).ops.api.brush(request.path, request.settings)', '')
          : source;
      return /\.path\b|webkitRelativePath|file:\/\//.test(fileAccess);
    }).map((f) => f.name);
    expect(offenders).toEqual([]);
    const readers = FILES.filter((f) => /\.arrayBuffer\(\)/.test(code(f.text))).map((f) => f.name);
    expect(readers.length).toBeGreaterThan(0);
  });

  it('browser persistence is only a remembered convenience (the selected work), never map data', () => {
    const users = FILES.filter((f) =>
      /localStorage|sessionStorage|indexedDB|document\.cookie/.test(code(f.text)),
    ).map((f) => f.name);
    expect(users).toEqual(['WorldMapDbPage.tsx']);
  });

  it('the editor classes are free of React (plain, Node-testable state holders)', () => {
    for (const f of FILES.filter((x) => x.name.startsWith('editor/')))
      expect(code(f.text), f.name).not.toMatch(/from\s+['"]react['"]/);
  });

  it('no prototype-only control exists in the UI', () => {
    const hits = FILES.filter((f) => /DEMO-|演示：|模拟：/.test(code(f.text))).map((f) => f.name);
    expect(hits).toEqual([]);
  });
});
