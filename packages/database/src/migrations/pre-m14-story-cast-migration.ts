import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';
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
};
