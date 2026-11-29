import type Database from 'better-sqlite3';

/** Never delete the original parent while an unhandled owner still references it. */
export function finalizeProjectRekey(
  db: Database.Database,
  sourceId: string,
  targetId: string,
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
  db.prepare('DELETE FROM t_project WHERE id = ?').run(sourceId);
  if (db.prepare('SELECT 1 FROM t_project WHERE id = ?').get(targetId) === undefined)
    throw new Error('Rekey target project missing');
  if (db.prepare('PRAGMA foreign_key_check').all().length !== 0)
    throw new Error('Foreign key violations after project rekey');
}
