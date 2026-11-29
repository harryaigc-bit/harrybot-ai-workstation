import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';

/**
 * Pre-M14 DEC-03: device-local UI workspace state, per Work.
 *
 * The current tab, scroll positions and collapsed panels of the Writing Desk are presentation
 * preferences of THIS device, not story facts. They therefore live in the application registry
 * (next to the other per-user, per-device data) and never in a Project database: they are not
 * copied by a project clone, not part of an export or backup, not read by the Director context.
 *
 * Backward compatibility: one new table, nothing else changes. Rows are keyed by
 * (scope, project, story); `scope` is a closed list so another page can be added by a later
 * migration without changing this one.
 */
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
  down: `
    DROP TABLE IF EXISTS t_workspace_state;
  `,
};
