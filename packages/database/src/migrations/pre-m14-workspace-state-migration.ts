import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';
export const PRE_M14_WORKSPACE_STATE_MIGRATION: MigrationDefinition = {
  id: 'pre_m14_workspace_state',
  scope: DATABASE_SCOPES.APP_REGISTRY,
  description: 'Pre-M14 DEC-03: device-local Writing Desk workspace state per Work',
  up: `
    CREATE TABLE t_workspace_state (
      scope TEXT NOT NULL CHECK (scope IN ('WRITING')),
      project_id TEXT NOT NULL,
      story_id TEXT NOT NULL,
      state_json TEXT NOT NULL CHECK (length(state_json) <= 4096),
      updated_at TEXT NOT NULL,
      PRIMARY KEY (scope, project_id, story_id)
    );
    CREATE INDEX idx_workspace_state_project ON t_workspace_state(project_id);
  `,
};
