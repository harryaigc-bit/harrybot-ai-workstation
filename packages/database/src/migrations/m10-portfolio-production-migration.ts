import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';

/** New business owner only. Workspace state gets its own later additive migration. */
export const M10_PORTFOLIO_PRODUCTION_MIGRATION: MigrationDefinition = {
  id: 'm10_a02_portfolio_production',
  description: 'M10-A02: Project-owned portfolio production binding snapshots',
  scope: DATABASE_SCOPES.PROJECT,
  up: `
    CREATE TABLE t_portfolio_production (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL UNIQUE,
      revision INTEGER NOT NULL CHECK (revision >= 1),
      production_schema TEXT NOT NULL,
      production_json TEXT NOT NULL CHECK (json_valid(production_json)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
    );
  `,
  down: 'DROP TABLE IF EXISTS t_portfolio_production;',
};
