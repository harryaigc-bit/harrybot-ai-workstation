import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';

/**
 * Pre-M14 G-11: the 作品 link (writing desk U2 / 作品 header).
 *
 * A 作品 is a Story of the Project (PortfolioWork is a Story id plus a kind). It starts without a
 * category; the first choice of 电影 / 短剧 locks it, creates a character-library collection with the
 * same name and adds the matching 作品集 work. This table records that binding once:
 *
 *   story  ──(1:1)──  locked category  ──(1:1)──  character collection
 *
 * The 作品集 side needs no row of its own: its work id IS the story id (production state).
 *
 * Names stay in sync in both directions inside the database, whichever code path renames: renaming
 * the story renames the bound collection and renaming the bound collection renames the story. The
 * portfolio shows the story title, so it follows automatically.
 *
 * Backward compatibility: one new table and two triggers, no existing column, constraint or row
 * changes; nothing is backfilled. The table is named `t_work_link` on purpose: the sealed M05 / M06
 * down-migration checks look at the `t_character%` and `t_story%` families.
 *
 * Integrity: deleting the story removes the link row only; deleting the collection keeps the
 * link with `collection_id` NULL (the 作品 keeps its category).
 */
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
  down: `
    DROP TRIGGER IF EXISTS trg_work_link_collection_name;
    DROP TRIGGER IF EXISTS trg_work_link_story_title;
    DROP TABLE IF EXISTS t_work_link;
  `,
};
