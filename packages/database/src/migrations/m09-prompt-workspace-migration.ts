import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';

/** Additive Project-only state; no M08 table or legacy profile is changed/backfilled. */
export const M09_PROMPT_WORKSPACE_MIGRATION: MigrationDefinition = {
  id: 'm09_a10_prompt_workspace',
  description: 'M09-A10: Project-owned immutable Core prompt workspace snapshots',
  scope: DATABASE_SCOPES.PROJECT,
  up: `
    CREATE TABLE t_prompt_workspace (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL UNIQUE,
      creative_profile TEXT CHECK (creative_profile IS NULL OR creative_profile IN ('MOVIE', 'SHORT_DRAMA')),
      revision INTEGER NOT NULL CHECK (revision >= 1),
      workspace_schema TEXT NOT NULL,
      workspace_json TEXT NOT NULL CHECK (json_valid(workspace_json)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
    );
  `,
  down: 'DROP TABLE IF EXISTS t_prompt_workspace;',
};
