import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';

/**
 * M14 C-2 (owner decision): 电影台 and 短剧台 collections are logically independent.
 *
 * A collection that belongs to a 作品 already has its platform (the 作品's category, recorded in
 * `t_work_link`). A collection created by hand in the 角色库 (添加合集 under 电影台 / 短剧台) had no
 * place to say which platform it belongs to; this table records that once per collection.
 *
 * Backward compatibility: one new table, no existing column, constraint or row changes, nothing is
 * backfilled. A collection with neither a 作品 link nor a row here (every historical collection)
 * is read as belonging to the platform of its project's type (电影项目 → 电影台, 短剧项目 → 短剧台,
 * any other type → 电影台); that default is computed, never written, so nothing is guessed in the
 * database. The table is named `t_char_collection_scope` on purpose: the sealed M05 down-migration
 * checks look at the `t_character%` family.
 *
 * Integrity: one row per collection (cascading foreign key), the platform is MOVIE or SHORT_DRAMA.
 */
export const M14_CHARACTER_COLLECTION_SCOPE_MIGRATION: MigrationDefinition = {
  id: 'm14_c02_character_collection_scope',
  scope: DATABASE_SCOPES.PROJECT,
  description: 'M14 C-2: platform (电影台 / 短剧台) of a hand-made character collection',
  up: `
    CREATE TABLE t_char_collection_scope (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      collection_id TEXT NOT NULL UNIQUE REFERENCES t_character_collection(id) ON DELETE CASCADE,
      platform TEXT NOT NULL CHECK (platform IN ('MOVIE', 'SHORT_DRAMA')),
      created_at TEXT NOT NULL
    );
    CREATE INDEX idx_char_collection_scope_project ON t_char_collection_scope(project_id);
  `,
  down: `
    DROP TABLE IF EXISTS t_char_collection_scope;
  `,
};
