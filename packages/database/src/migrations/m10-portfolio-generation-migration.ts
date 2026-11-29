import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';
export const M10_PORTFOLIO_GENERATION_MIGRATION: MigrationDefinition = {
  id: 'm10_a08_portfolio_generation',
  scope: DATABASE_SCOPES.PROJECT,
  description: 'M10-A08: Immutable Core generation handoffs and capability snapshots',
  up: `CREATE TABLE t_portfolio_generation_plan (
    id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
    work_id TEXT NOT NULL,
    division_id TEXT NOT NULL,
    segment_id TEXT NOT NULL,
    shot_id TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    plan_json TEXT NOT NULL CHECK (json_valid(plan_json))
  );`,
  down: 'DROP TABLE IF EXISTS t_portfolio_generation_plan;',
};
