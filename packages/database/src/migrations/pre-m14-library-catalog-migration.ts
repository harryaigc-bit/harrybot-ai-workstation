import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';
export const LIBRARY_KEYS = [
  'ACTION',
  'EXPRESSION',
  'SCENE',
  'SHOT',
  'LIGHTING',
  'COSTUME',
  'PROP',
  'SOUND',
  'IDIOM',
  'DIALOGUE',
] as const;
const KEY_LIST = LIBRARY_KEYS.map((key) => `'${key}'`).join(', ');
const SYSTEM_CATEGORIES: ReadonlyArray<readonly [string, string, string, number]> = [
  ['sys-shot-size', 'SHOT', '景别', 1],
  ['sys-shot-focal', 'SHOT', '焦段', 2],
  ['sys-shot-move', 'SHOT', '运镜', 3],
  ['sys-shot-composition', 'SHOT', '构图', 4],
  ['sys-shot-purpose', 'SHOT', '镜头目的', 5],
  ['sys-light-scheme', 'LIGHTING', '布光方案', 1],
  ['sys-light-direction', 'LIGHTING', '光位方向', 2],
  ['sys-light-quality', 'LIGHTING', '光质', 3],
  ['sys-light-contrast', 'LIGHTING', '明暗关系', 4],
  ['sys-light-color', 'LIGHTING', '色彩与色温', 5],
  ['sys-light-narrative', 'LIGHTING', '叙事光影', 6],
];
const SEED = SYSTEM_CATEGORIES.map(
  ([id, key, name, order]) =>
    `INSERT INTO t_library_category (id, library_key, parent_id, depth, name, origin, sort_order, created_at, updated_at)
     VALUES ('${id}', '${key}', NULL, 1, '${name}', 'SYSTEM', ${order}, '2026-10-17T00:00:00.000Z', '2026-10-17T00:00:00.000Z');`,
).join('\n    ');
export const PRE_M14_LIBRARY_CATALOG_MIGRATION: MigrationDefinition = {
  id: 'pre_m14_g07_library_catalog',
  scope: DATABASE_SCOPES.GLOBAL,
  description:
    'Pre-M14 G-07: library category tree (<= 3 levels, ten libraries) and entry -> category link',
  up: `
    CREATE TABLE t_library_category (
      id TEXT PRIMARY KEY NOT NULL,
      library_key TEXT NOT NULL CHECK (library_key IN (${KEY_LIST})),
      parent_id TEXT REFERENCES t_library_category(id) ON DELETE RESTRICT,
      depth INTEGER NOT NULL CHECK (depth BETWEEN 1 AND 3),
      name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
      origin TEXT NOT NULL CHECK (origin IN ('SYSTEM', 'USER')),
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      CHECK ((parent_id IS NULL AND depth = 1) OR (parent_id IS NOT NULL AND depth > 1))
    );
    CREATE UNIQUE INDEX idx_library_category_root_name
      ON t_library_category(library_key, name) WHERE parent_id IS NULL;
    CREATE UNIQUE INDEX idx_library_category_child_name
      ON t_library_category(parent_id, name) WHERE parent_id IS NOT NULL;
    CREATE INDEX idx_library_category_library ON t_library_category(library_key, parent_id);
    ALTER TABLE t_database_entry
      ADD COLUMN library_category_id TEXT REFERENCES t_library_category(id) ON DELETE SET NULL;
    CREATE INDEX idx_db_entry_library_category ON t_database_entry(library_category_id);
    ${SEED}
  `,
};
