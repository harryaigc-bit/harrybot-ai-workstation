import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';

export const M10_PORTFOLIO_WORKSPACE_MIGRATION: MigrationDefinition = {
  id: 'm10_a03_portfolio_workspace',
  scope: DATABASE_SCOPES.PROJECT,
  description: 'M10-A03: Separate portfolio navigation and business edit drafts',
  up: `
    CREATE TABLE t_portfolio_workspace (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      context_key TEXT NOT NULL,
      revision INTEGER NOT NULL CHECK (revision >= 1),
      workspace_json TEXT NOT NULL CHECK (json_valid(workspace_json)),
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, context_key)
    );
    CREATE TABLE t_portfolio_draft (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      segment_id TEXT NOT NULL,
      revision INTEGER NOT NULL CHECK (revision >= 1),
      draft_json TEXT NOT NULL CHECK (json_valid(draft_json)),
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, segment_id)
    );
  `,
  down: 'DROP TABLE IF EXISTS t_portfolio_draft; DROP TABLE IF EXISTS t_portfolio_workspace;',
};
