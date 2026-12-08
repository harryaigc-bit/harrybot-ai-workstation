import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';
export const PRE_M14_WORK_LINK_MIGRATION: MigrationDefinition = {
  id: 'pre_m14_g11_work_link',
  scope: DATABASE_SCOPES.PROJECT,
  description: 'Pre-M14 G-11: 作品 category lock and bound character collection',
  up: `
    CREATE TABLE t_work_link (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      story_id TEXT NOT NULL UNIQUE REFERENCES t_story(id) ON DELETE CASCADE,
      category TEXT NOT NULL CHECK (category IN ('MOVIE', 'SHORT_DRAMA')),
      collection_id TEXT UNIQUE REFERENCES t_character_collection(id) ON DELETE SET NULL,
      locked_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX idx_work_link_project ON t_work_link(project_id);
    CREATE TRIGGER trg_work_link_story_title
    AFTER UPDATE OF title ON t_story
    WHEN NEW.title IS NOT OLD.title
    BEGIN
      UPDATE t_character_collection
      SET name = NEW.title, updated_at = datetime('now')
      WHERE id = (SELECT collection_id FROM t_work_link WHERE story_id = NEW.id)
        AND name <> NEW.title;
    END;
    CREATE TRIGGER trg_work_link_collection_name
    AFTER UPDATE OF name ON t_character_collection
    WHEN NEW.name IS NOT OLD.name
    BEGIN
      UPDATE t_story
      SET title = NEW.name, updated_at = datetime('now')
      WHERE id IN (SELECT story_id FROM t_work_link WHERE collection_id = NEW.id)
        AND title <> NEW.name;
    END;
  `,
};
