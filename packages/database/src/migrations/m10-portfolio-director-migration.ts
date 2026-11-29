import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';
export const M10_PORTFOLIO_DIRECTOR_MIGRATION: MigrationDefinition = {
  id: 'm10_a07_portfolio_director',
  scope: DATABASE_SCOPES.PROJECT,
  description: 'M10-A07: Immutable scoped accepted Director result revisions',
  up: `CREATE TABLE t_portfolio_director_revision (
    id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
    work_id TEXT NOT NULL,
    division_id TEXT NOT NULL,
    segment_id TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision>=1),
    fingerprint TEXT NOT NULL,
    revision_json TEXT NOT NULL CHECK (json_valid(revision_json)),
    UNIQUE(project_id,segment_id,revision)
  );`,
  down: 'DROP TABLE IF EXISTS t_portfolio_director_revision;',
};
