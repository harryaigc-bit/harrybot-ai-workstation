import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';

/**
 * M14: 数据库 › 作品集. The entries a 作品 owns in the professional libraries (表情库 作品集表情, 场景库 / 服装库 / 道具库 /
 * 声音库 / 动作库 / 镜头库 / 光影库 entries of that work). The 作品 is the Story the 写作台, 作品集 and 角色库 already share
 * (`work_id` IS the story id), so one work container serves all four modules.
 *
 * The rows live in the Project database next to the Story they belong to and go with it (cascading foreign keys on the
 * project and on the story). The category is a name path (the same names the 数据库 shows in its category tree) and is
 * not a foreign key: the tree is made of the delivered package's categories and the user's own ones in the Global
 * database. Fields are a JSON object of short texts whose labels the 数据库 UI knows per library. Nothing existing
 * changes and nothing is backfilled.
 */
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
  down: `
    DROP TABLE IF EXISTS t_work_entry;
  `,
};
