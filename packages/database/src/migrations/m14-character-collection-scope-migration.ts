import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';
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
};
