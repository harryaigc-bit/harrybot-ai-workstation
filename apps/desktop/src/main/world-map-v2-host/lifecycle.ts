import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const PENDING_DIR = 'world-map-v2-pending';
const MANIFEST = 'manifest.json';
const MAX_MAPS = 512;

export interface PendingMap {
  readonly file: string;
  readonly worldMapId: string;
  readonly workId: string;
  readonly name: string;
  readonly note: string;
  readonly origin: string;
  readonly meta?: { widthMeters: number; heightMeters: number; objectCount: number } | null;
  readonly thumbnail?: string | null;
}

export interface PendingManifest {
  readonly schema: 1;
  readonly maps: readonly PendingMap[];
}

export function readPending(root: string): PendingManifest | null {
  const file = join(root, PENDING_DIR, MANIFEST);
  if (!existsSync(file)) return null;
  const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<PendingManifest>;
  if (parsed.schema !== 1 || !Array.isArray(parsed.maps) || parsed.maps.length > MAX_MAPS)
    throw new Error('世界地图备份清单无效');
  return parsed as PendingManifest;
}

export function markAdopted(root: string, entry: PendingMap): void {
  const manifest = readPending(root);
  if (!manifest) return;
  const maps = manifest.maps.filter((m) => m.file !== entry.file);
  rmSync(join(root, PENDING_DIR, entry.file), { force: true });
  if (maps.length === 0) rmSync(join(root, PENDING_DIR), { recursive: true, force: true });
  else writeFileSync(join(root, PENDING_DIR, MANIFEST), JSON.stringify({ schema: 1, maps }));
}

export function isPendingFile(file: string): boolean {
  return /^maps\/\d+\.wmv2$/.test(file);
}
