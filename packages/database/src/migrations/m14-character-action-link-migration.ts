import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';

/**
 * M14 C-1 (owner decision, Option B): 角色库 动作联动. The approved page lists the actions of the
 * 数据库 动作库 a character uses, each as an independent copy ("正式使用后，动作会在 Project 中形成独立
 * 副本；Global 动作库更新不会自动覆盖已使用的数据"). One additive table holds those copies:
 * the action's id and the snapshot (name, 大类, body region, prompt description) taken when it was
 * linked.
 *
 * The action library lives in the global database, so `action_id` is a plain reference with no
 * foreign key: a deleted library entry leaves the snapshot readable (the same principle as the
 * expression snapshots). The link belongs to a character state (cascading foreign key), to the
 * project (cascading) and is unique per state and action. The name is not `t_character%` on purpose
 * (sealed M05 down-migration checks). Nothing existing changes and nothing is backfilled.
 */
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
  down: `
    DROP TABLE IF EXISTS t_char_action_link;
  `,
};
