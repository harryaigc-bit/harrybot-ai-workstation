import type Database from 'better-sqlite3';
import { remapSeriesBibleRowIds } from '@hairuibo/database';

const frameBindingKeys = [
  'firstFrameAssetId', 'firstFrameVersionId', 'lastFrameAssetId', 'lastFrameVersionId',
] as const;
function remapFrameBindings(value: unknown, remapId: (id: string) => string): void {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const state = value as Record<string, unknown>;
  for (const collection of [state['segments'], state['shots']]) {
    if (!Array.isArray(collection)) continue;
    for (const item of collection) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const binding = item as Record<string, unknown>;
      for (const key of frameBindingKeys) {
        const id = binding[key];
        if (typeof id === 'string') binding[key] = remapId(id);
      }
    }
  }
  if (Array.isArray(state['sceneSnapshots'])) {
    for (const snapshot of state['sceneSnapshots']) remapFrameBindings(snapshot, remapId);
  }
}

export function finalizeProjectRekey(
  db: Database.Database,
  sourceId: string,
  targetId: string,
  remapId: (id: string) => string = (id) => id === sourceId ? targetId : id,
): void {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as {
    name: string;
  }[];
  const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`;
  for (const { name } of tables) {
    if (name === 't_project') continue;
    const columns = db.prepare(`PRAGMA table_info(${quote(name)})`).all() as { name: string }[];
    const fks = db.prepare(`PRAGMA foreign_key_list(${quote(name)})`).all() as {
      table: string;
      from: string;
    }[];
    const ownershipColumns = new Set(
      fks.filter((fk) => fk.table === 't_project').map((fk) => fk.from),
    );
    if (columns.some((column) => column.name === 'project_id')) ownershipColumns.add('project_id');
    for (const column of ownershipColumns) {
      const remaining = db
        .prepare(`SELECT 1 FROM ${quote(name)} WHERE ${quote(column)} = ? LIMIT 1`)
        .get(sourceId);
      if (remaining !== undefined) throw new Error(`Unremapped project owner: ${name}.${column}`);
    }
  }
  if (tables.some(({ name }) => name === 't_portfolio_production')) {
    const row = db.prepare('SELECT production_json FROM t_portfolio_production WHERE project_id = ?')
      .get(targetId) as { production_json: string } | undefined;
    if (row) {
      const state: unknown = JSON.parse(row.production_json);
      remapFrameBindings(state, remapId);
      db.prepare('UPDATE t_portfolio_production SET production_json = ? WHERE project_id = ?')
        .run(JSON.stringify(state), targetId);
    }
  }
  if (tables.some(({ name }) => name === 't_work_series_bible')) {
    const rows = db.prepare('SELECT id, project_id, parts_plan_json, cast_matrix_json, shared_asset_ids_json FROM t_work_series_bible WHERE project_id = ?')
      .all(targetId) as { id: string; project_id: string; parts_plan_json: string; cast_matrix_json: string; shared_asset_ids_json: string }[];
    const update = db.prepare('UPDATE t_work_series_bible SET parts_plan_json = ?, cast_matrix_json = ?, shared_asset_ids_json = ? WHERE id = ?');
    for (const row of rows) {
      const mapped = remapSeriesBibleRowIds(row, remapId);
      update.run(mapped.parts_plan_json, mapped.cast_matrix_json, mapped.shared_asset_ids_json, row.id);
    }
  }
  db.prepare('DELETE FROM t_project WHERE id = ?').run(sourceId);
  if (db.prepare('SELECT 1 FROM t_project WHERE id = ?').get(targetId) === undefined)
    throw new Error('Rekey target project missing');
  if (db.prepare('PRAGMA foreign_key_check').all().length !== 0)
    throw new Error('Foreign key violations after project rekey');
}
