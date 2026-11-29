/**
 * M12 persistence boundary: the workstation stores no ComfyUI state (tabs, nodes, queue, history),
 * no endpoint and no ball position. Only ComfyUI itself owns ComfyUI state.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { COMFY_MIRROR_PARTITION, COMFY_OVERLAY_PARTITION } from './main/comfyui/comfy-security';

const src = resolve(__dirname);
function files(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const full = join(directory, name);
    if (statSync(full).isDirectory()) return name === 'testing' ? [] : files(full);
    return /\.(ts|tsx)$/u.test(name) && !/\.test\.tsx?$/u.test(name) ? [full] : [];
  });
}
const m12Sources = [
  ...files(join(src, 'main/comfyui')),
  ...files(join(src, 'renderer/comfyui')),
  ...files(join(src, 'renderer/comfy-overlay')),
  join(src, 'preload/comfyui-api.ts'),
  join(src, 'preload/comfy-overlay.ts'),
];

describe('M12 persistence boundary', () => {
  it('uses only in-memory partitions for the mirror and overlay', () => {
    expect(COMFY_MIRROR_PARTITION.startsWith('persist:')).toBe(false);
    expect(COMFY_OVERLAY_PARTITION.startsWith('persist:')).toBe(false);
  });

  it('writes no workstation storage: no browser storage, DB, settings or files', () => {
    for (const path of m12Sources) {
      const text = readFileSync(path, 'utf8');
      expect(text, path).not.toMatch(
        /localStorage|sessionStorage|indexedDB|better-sqlite3|@hairuibo\/database|electron-store|writeFile|appendFile|mkdir|app\.getPath/u,
      );
    }
  });

  it('keeps the endpoint and connection state in memory only', () => {
    const connection = readFileSync(join(src, 'main/comfyui/comfy-connection.ts'), 'utf8');
    expect(connection).not.toMatch(/import .*from '(?:node:)?fs/u);
    expect(connection).toContain('Never persisted.');
  });
});
