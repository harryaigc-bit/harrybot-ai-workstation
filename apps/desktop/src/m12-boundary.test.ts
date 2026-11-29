/**
 * M12 process-boundary and language checks over the actual source files.
 * Renderer = UI only; Main = files, dialogs, ComfyUI communication and package verification;
 * Preload = narrow typed bridge only.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { MIRROR_WEB_PREFERENCES } from './main/comfyui/comfy-security';

const src = resolve(__dirname);
function files(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const full = join(directory, name);
    if (statSync(full).isDirectory()) return files(full);
    return /\.(ts|tsx)$/u.test(name) && !/\.test\.tsx?$/u.test(name) ? [full] : [];
  });
}
const read = (path: string): string => readFileSync(path, 'utf8');
const imports = (text: string): string[] =>
  [...text.matchAll(/(?:from|import)\s+'([^']+)'/gu)].map((match) => match[1] as string);

const rendererFiles = [
  ...files(join(src, 'renderer/comfyui')),
  ...files(join(src, 'renderer/comfy-overlay')),
];
const mainFiles = files(join(src, 'main/comfyui')).filter((path) => !path.includes('testing'));

describe('M12 renderer boundary', () => {
  it('renderer code never reaches files, Node, Electron, the database or package verification', () => {
    expect(rendererFiles.length).toBeGreaterThanOrEqual(3);
    const forbidden =
      /^(?:node:|fs$|path$|electron$|better-sqlite3|@hairuibo\/(?:workflow-production|database|project-core|asset-core))/u;
    for (const path of rendererFiles) {
      const text = read(path);
      for (const specifier of imports(text)) expect(specifier, path).not.toMatch(forbidden);
      expect(text, path).not.toMatch(
        /\brequire\(|process\.env|JSON\.parse|loadGraphData|readFile/u,
      );
    }
  });

  it('the overlay preload exposes only overlay channels through contextBridge', () => {
    const text = read(join(src, 'preload/comfy-overlay.ts'));
    expect(imports(text).sort()).toEqual([
      '@hairuibo/ipc-contracts',
      '@hairuibo/ipc-contracts',
      '@hairuibo/workflow-domain',
      'electron',
    ]);
    expect(text).toContain("contextBridge.exposeInMainWorld('hairuiboComfyOverlay'");
    expect(text).not.toMatch(/exposeInMainWorld\([^)]*ipcRenderer\b/u);
  });

  it('the remote ComfyUI mirror gets no preload and no Node', () => {
    expect(MIRROR_WEB_PREFERENCES).not.toHaveProperty('preload');
    expect(MIRROR_WEB_PREFERENCES.nodeIntegration).toBe(false);
    expect(MIRROR_WEB_PREFERENCES.sandbox).toBe(true);
    expect(MIRROR_WEB_PREFERENCES.contextIsolation).toBe(true);
  });

  it('dialogs live only in Main handlers and file reads only in Main import modules', () => {
    for (const path of mainFiles) {
      const text = read(path);
      if (/\bdialog\.showOpenDialog\b/u.test(text)) expect(path).toMatch(/comfy-handlers\.ts$/u);
      if (/node:fs/u.test(text)) expect(path).toMatch(/comfy-(package|import-service)\.ts$/u);
    }
  });
});

describe('M12 user-visible language', () => {
  it('all JSX text and accessible strings in the ComfyUI page are Simplified Chinese', () => {
    const source = read(join(src, 'renderer/comfyui/ComfyUiPage.tsx'));
    // JSX starts at the address form; everything above is hooks and logic.
    const page = source.slice(source.indexOf('const addressForm = ('));
    const jsxText = [...page.matchAll(/>\s*([^<>{}\n][^<>{}]*?)\s*</gu)]
      .map((match) => (match[1] as string).trim())
      // Fragments between JSX expressions such as `) : (` or `return (` are code, not text.
      .filter((text) => /\p{L}/u.test(text.replace(/\breturn\b/gu, '')));
    const attributes = [...page.matchAll(/(?:placeholder|aria-label|title)="([^"]+)"/gu)].map(
      (match) => match[1] as string,
    );
    expect(jsxText.length).toBeGreaterThanOrEqual(8);
    expect(attributes).toContain('例如 127.0.0.1:8188');
    for (const text of [...jsxText, ...attributes])
      expect(/\p{Script=Han}/u.test(text), text).toBe(true);
  });

  it('every overlay and Main message catalog entry is Chinese', async () => {
    const domain = await import('@hairuibo/workflow-domain');
    const model = await import('./renderer/comfy-overlay/overlay-model');
    const texts = [
      ...Object.values(domain.COMFY_IMPORT_MESSAGES),
      ...Object.values(domain.COMFY_CONNECTION_MESSAGES),
      ...model.importRows().flatMap((item) => [item.title, item.hint]),
    ];
    for (const text of texts) expect(/\p{Script=Han}/u.test(text), text).toBe(true);
    const main = mainFiles.map(read).join('\n');
    const thrown = [...main.matchAll(/(?:Error|endpointError)\(\s*'([^']+)'/gu)].map(
      (match) => match[1] as string,
    );
    for (const text of thrown.filter((item) => !/^[A-Z_]+$/u.test(item) && !/^mirror /u.test(item)))
      expect(/\p{Script=Han}/u.test(text), text).toBe(true);
  });
});
