import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';

export const M17_GEMINI_CREATIVE_RUN_MIGRATION: MigrationDefinition = {
  id: 'm17_gemini_creative_run',
  scope: DATABASE_SCOPES.PROJECT,
  description: 'Persist Gemini web creative jobs and their scene checkpoints',
  up: `
    CREATE TABLE IF NOT EXISTS t_gemini_creative_run (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      state_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_gemini_creative_run_project
      ON t_gemini_creative_run(project_id, updated_at);
  `,
  down: 'DROP TABLE IF EXISTS t_gemini_creative_run;',
};
