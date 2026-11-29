import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';
export const M10_PORTFOLIO_CHARACTER_MIGRATION: MigrationDefinition = {
  id: 'm10_a05_portfolio_character',
  scope: DATABASE_SCOPES.PROJECT,
  description: 'M10-A05: Immutable narrow work character snapshot revisions',
  up: `CREATE TABLE t_portfolio_character_snapshot (
    id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
    work_id TEXT NOT NULL,
    character_id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version>=1),
    snapshot_json TEXT NOT NULL CHECK (json_valid(snapshot_json)),
    UNIQUE(project_id,work_id,character_id,version)
  );`,
  down: 'DROP TABLE IF EXISTS t_portfolio_character_snapshot;',
};
