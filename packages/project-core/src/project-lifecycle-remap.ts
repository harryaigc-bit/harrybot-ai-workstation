import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';

type Row = Record<string, unknown>;

/** Owned tables declare their scope and soft references; SQL FKs are read from SQLite. */
export interface ProjectRemapTable {
  readonly table: string;
  readonly parent?: { readonly column: string; readonly table: string };
  readonly references?: Readonly<Record<string, string>>;
  readonly rewrite?: (row: Readonly<Row>, remap: ProjectLifecycleRemap) => Row;
}

/** Exists for one clone/import only; IDs are scoped by the table that owns them. */
export interface ProjectLifecycleRemap {
  readonly sourceProjectId: string;
  readonly targetProjectId: string;
  readonly rows: ReadonlyMap<string, readonly Row[]>;
  id(table: string, value: unknown): unknown;
}

function identifier(value: string): string {
  if (!/^[a-z_][a-z0-9_]*$/i.test(value)) throw new Error(`Invalid remap SQL identifier: ${value}`);
  return `"${value}"`;
}

/** Collect and allocate ALL owners before the first owner rewrites anything. */
export function createProjectLifecycleRemap(
  db: Database.Database,
  sourceProjectId: string,
  targetProjectId: string,
  contributors: readonly { readonly remapTables?: readonly ProjectRemapTable[] }[],
): ProjectLifecycleRemap {
  const descriptors = new Map<string, ProjectRemapTable>();
  for (const contributor of contributors) {
    for (const descriptor of contributor.remapTables ?? []) {
      if (descriptors.has(descriptor.table))
        throw new Error(`Duplicate remap owner for ${descriptor.table}`);
      descriptors.set(descriptor.table, descriptor);
    }
  }
  const rows = new Map<string, readonly Row[]>();
  const maps = new Map<string, Map<string, string>>();
  maps.set('t_project', new Map([[sourceProjectId, targetProjectId]]));
  function collect(table: string, visiting = new Set<string>()): readonly Row[] {
    const cached = rows.get(table);
    if (cached !== undefined) return cached;
    const descriptor = descriptors.get(table);
    if (!descriptor) throw new Error(`No remap owner for parent table ${table}`);
    if (visiting.has(table)) throw new Error(`Cyclic remap scope for ${table}`);
    visiting.add(table);
    if (!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table)) {
      rows.set(table, []);
      return [];
    }
    const columns = db.prepare(`PRAGMA table_info(${identifier(table)})`).all() as Array<{
      name: string;
    }>;
    let owned: Row[];
    if (columns.some((c) => c.name === 'project_id')) {
      owned = db
        .prepare(`SELECT * FROM ${identifier(table)} WHERE project_id=?`)
        .all(sourceProjectId) as Row[];
    } else if (descriptor.parent) {
      const parent = descriptor.parent;
      const parentIds = new Set(collect(parent.table, visiting).map((row) => row['id']));
      owned = (db.prepare(`SELECT * FROM ${identifier(table)}`).all() as Row[]).filter((row) =>
        parentIds.has(row[parent.column]),
      );
    } else {
      throw new Error(`Missing project scope for remap table ${table}`);
    }
    rows.set(table, owned);
    maps.set(table, new Map(owned.map((row) => [String(row['id']), randomUUID()])));
    visiting.delete(table);
    return owned;
  }
  for (const table of descriptors.keys()) collect(table);
  return {
    sourceProjectId,
    targetProjectId,
    rows,
    id: (table, value) =>
      typeof value === 'string' ? (maps.get(table)?.get(value) ?? value) : value,
  };
}

/** Rewrites only this owner's rows. Historical payload/checksum fields are untouched. */
export function remapOwnedProjectEntities(
  db: Database.Database,
  remap: ProjectLifecycleRemap,
  tables: readonly ProjectRemapTable[],
): void {
  const foreignKeys = db.pragma('foreign_keys', { simple: true });
  db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      for (const descriptor of tables) {
        const owned = remap.rows.get(descriptor.table) ?? [];
        if (owned.length === 0) continue;
        const table = identifier(descriptor.table);
        const keys = db.prepare(`PRAGMA foreign_key_list(${table})`).all() as Array<{
          from: string;
          table: string;
          to: string;
        }>;
        const references: Record<string, string> = {};
        for (const key of keys) if (key.to === 'id') references[key.from] = key.table;
        Object.assign(references, descriptor.references);
        for (const original of owned) {
          const row = db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(original['id']) as
            Row | undefined;
          if (!row)
            throw new Error(`Remap lost owned row ${descriptor.table}:${String(original['id'])}`);
          const updates: Row = { id: remap.id(descriptor.table, row['id']) };
          if ('project_id' in row) updates['project_id'] = remap.targetProjectId;
          for (const [column, target] of Object.entries(references)) {
            if (column in row) updates[column] = remap.id(target, row[column]);
          }
          for (const [column, value] of Object.entries(descriptor.rewrite?.(row, remap) ?? {})) {
            if (column in row) updates[column] = value;
          }
          const columns = Object.keys(updates);
          db.prepare(
            `UPDATE ${table} SET ${columns.map((column) => `${identifier(column)}=?`).join(',')} WHERE id=?`,
          ).run(...columns.map((column) => updates[column]), original['id']);
        }
      }
    })();
  } finally {
    db.pragma(`foreign_keys = ${foreignKeys ? 'ON' : 'OFF'}`);
  }
}

/** Typed live JSON object fields only. Text, metadata and immutable snapshots are excluded. */
export function remapJsonReferenceFields(
  value: unknown,
  remap: ProjectLifecycleRemap,
  fields: Readonly<Record<string, string>>,
): unknown {
  if (typeof value !== 'string' || !value) return value;
  const object = JSON.parse(value) as unknown;
  if (!object || typeof object !== 'object' || Array.isArray(object)) return value;
  const record = object as Row;
  let changed = false;
  for (const [field, table] of Object.entries(fields)) {
    if (!(field in record)) continue;
    const mapped = remap.id(table, record[field]);
    if (mapped !== record[field]) {
      record[field] = mapped;
      changed = true;
    }
  }
  return changed ? JSON.stringify(record) : value;
}
