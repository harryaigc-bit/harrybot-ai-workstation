import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';

/**
 * Pre-M14 G-11: the story's cast (writing desk 人物 tab).
 *
 * The approved writing desk lists, per story, the characters taken from the character library and
 * lets the author write each one's 故事定位 and 在故事中的目标. That is a story-side fact about a
 * (story, character) pair, not part of the character profile, so it is stored once, owned by the
 * Project, and the library character stays the single source of its name and 身份标签.
 *
 * Backward compatibility: one new table, no existing column, constraint or row changes. The table
 * is named `t_cast_member` on purpose: the sealed M05 / M06 down-migration checks look at the
 * `t_character%` and `t_story%` families.
 *
 * Integrity: the story and the character belong to the same Project (checked by the service, and
 * both foreign keys cascade, so deleting a character or a story removes only its cast rows). A
 * character is cast once per story.
 */
export const PRE_M14_STORY_CAST_MIGRATION: MigrationDefinition = {
  id: 'pre_m14_g11_story_cast',
  scope: DATABASE_SCOPES.PROJECT,
  description: 'Pre-M14 G-11: story cast (故事定位 / 在故事中的目标) owned by the Project',
  up: `
    CREATE TABLE t_cast_member (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      story_id TEXT NOT NULL REFERENCES t_story(id) ON DELETE CASCADE,
      character_id TEXT NOT NULL REFERENCES t_character(id) ON DELETE CASCADE,
      positioning TEXT CHECK (positioning IS NULL OR length(positioning) <= 2000),
      goal TEXT CHECK (goal IS NULL OR length(goal) <= 2000),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (story_id, character_id)
    );
    CREATE INDEX idx_cast_member_project ON t_cast_member(project_id);
    CREATE INDEX idx_cast_member_story ON t_cast_member(story_id);
    CREATE INDEX idx_cast_member_character ON t_cast_member(character_id);
  `,
  down: `
    DROP TABLE IF EXISTS t_cast_member;
  `,
};
