import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';
export const M14_WORK_LIBRARY_ENTRY_MIGRATION: MigrationDefinition = {
  id: 'm14_work_library_entry',
  scope: DATABASE_SCOPES.PROJECT,
  description: 'M14: 作品集 entries of the 数据库 libraries (work-scoped entries)',
  up: `
    CREATE TABLE t_work_entry (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      work_id TEXT NOT NULL REFERENCES t_story(id) ON DELETE CASCADE,
      library_key TEXT NOT NULL CHECK (library_key IN
        ('ACTION','EXPRESSION','SCENE','SHOT','LIGHTING','COSTUME','PROP','SOUND','IDIOM','DIALOGUE')),
      category_path TEXT NOT NULL DEFAULT '[]',
      name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
      description TEXT CHECK (description IS NULL OR length(description) <= 2000),
      fields_json TEXT NOT NULL DEFAULT '{}',
      tags_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX idx_work_entry_work ON t_work_entry(project_id, work_id, library_key);
  `,
};
