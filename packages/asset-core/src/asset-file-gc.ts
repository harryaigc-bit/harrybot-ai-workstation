import { realpathSync, statSync, unlinkSync } from 'node:fs';
import { resolve, relative, isAbsolute } from 'node:path';
import type Database from 'better-sqlite3';
import { ASSET_OBJECTS_DIR } from './asset-file-ingest';
type StorageRow = { storage_path: string };
function isFileBusy(error: unknown): boolean {
  return ['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '');
}
export function assetStoragePaths(db: Database.Database, assetId: string): string[] {
  const rows = db
    .prepare(
      'SELECT storage_path FROM t_asset WHERE id = ? UNION SELECT storage_path FROM t_asset_version WHERE asset_id = ?',
    )
    .all(assetId, assetId) as StorageRow[];
  return rows.map((row) => row.storage_path);
}
export function removeUnusedAssetFiles(db: Database.Database, root: string, paths: string[]): void {
  if (paths.length === 0) return;
  const project = realpathSync(root);
  const owned = [resolve(project, ASSET_OBJECTS_DIR), resolve(project, 'assets', 'generated')];
  const pending = new Set<string>();
  const key = (path: string): string => (process.platform === 'win32' ? path.toLowerCase() : path);
  for (const path of paths) {
    const file = resolve(project, path);
    if (!owned.some((directory) => {
      const rel = relative(directory, file);
      return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
    })) continue;
    try {
      if (key(realpathSync(file)) === key(file) && statSync(file).isFile()) pending.add(key(file));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && !isFileBusy(error)) throw error;
    }
  }
  if (!pending.size) return;
  db.transaction(() => {
    const retained = db
      .prepare(
        "SELECT storage_path FROM t_asset WHERE lifecycle_state != 'PURGED' UNION SELECT storage_path FROM t_asset_version",
      )
      .iterate() as Iterable<StorageRow>;
    for (const row of retained) {
      const file = resolve(project, row.storage_path);
      pending.delete(key(file));
      try {
        pending.delete(key(realpathSync(file)));
      } catch (error) {
        if (isFileBusy(error)) return;
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      if (!pending.size) break;
    }
    for (const file of pending) {
      try {
        if (key(realpathSync(file)) === key(file)) unlinkSync(file);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && !isFileBusy(error)) throw error;
      }
    }
  }).immediate();
}
