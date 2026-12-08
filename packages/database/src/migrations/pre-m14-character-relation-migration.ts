import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';
export const PRE_M14_CHARACTER_RELATION_MIGRATION: MigrationDefinition = {
  id: 'pre_m14_g08_character_relation',
  scope: DATABASE_SCOPES.PROJECT,
  description: 'Pre-M14 G-08: directed character relationships (label + tone) owned by the Project',
  up: `
    CREATE TABLE t_char_relation (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      from_character_id TEXT NOT NULL REFERENCES t_character(id) ON DELETE CASCADE,
      to_character_id TEXT NOT NULL REFERENCES t_character(id) ON DELETE CASCADE,
      label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 40),
      tone TEXT NOT NULL DEFAULT 'NEUTRAL' CHECK (tone IN ('POSITIVE', 'NEGATIVE', 'NEUTRAL')),
      note TEXT CHECK (note IS NULL OR length(note) <= 500),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      CHECK (from_character_id <> to_character_id),
      UNIQUE (from_character_id, to_character_id, label)
    );
    CREATE INDEX idx_char_relation_project ON t_char_relation(project_id);
    CREATE INDEX idx_char_relation_from ON t_char_relation(from_character_id);
    CREATE INDEX idx_char_relation_to ON t_char_relation(to_character_id);
  `,
};
