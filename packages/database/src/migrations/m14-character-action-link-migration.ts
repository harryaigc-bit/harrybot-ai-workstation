import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';
export const M14_CHARACTER_ACTION_LINK_MIGRATION: MigrationDefinition = {
  id: 'm14_c03_character_action_link',
  scope: DATABASE_SCOPES.PROJECT,
  description: 'M14 C-1: 角色库 动作联动 (action snapshots used by a character state)',
  up: `
    CREATE TABLE t_char_action_link (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      state_id TEXT NOT NULL REFERENCES t_character_state(id) ON DELETE CASCADE,
      action_id TEXT NOT NULL CHECK (length(action_id) BETWEEN 1 AND 100),
      action_name TEXT NOT NULL CHECK (length(action_name) BETWEEN 1 AND 200),
      category TEXT CHECK (category IS NULL OR length(category) <= 100),
      body_region TEXT CHECK (body_region IS NULL OR length(body_region) <= 100),
      prompt_description TEXT CHECK (prompt_description IS NULL OR length(prompt_description) <= 1000),
      created_at TEXT NOT NULL,
      UNIQUE (state_id, action_id)
    );
    CREATE INDEX idx_char_action_link_state ON t_char_action_link(state_id);
    CREATE INDEX idx_char_action_link_project ON t_char_action_link(project_id);
  `,
};
