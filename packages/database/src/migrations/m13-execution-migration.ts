import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';
export const M13_EXECUTION_MIGRATION: MigrationDefinition = {
  id: 'm13_a02_execution',
  scope: DATABASE_SCOPES.PROJECT,
  description:
    'M13-A02: Generation execution tasks, recorded status transitions and generated result assets',
  up: `CREATE TABLE t_execution_task (
    id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('CREATED','VALIDATING','READY','RUNNING','PROCESSING_OUTPUT','COMPLETED','FAILED','CANCELLED')),
    generation_segment_id TEXT NOT NULL,
    workflow_package_id TEXT NOT NULL,
    retry_of_task_id TEXT REFERENCES t_execution_task(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision > 0),
    task_json TEXT NOT NULL CHECK (json_valid(task_json))
  );
  CREATE INDEX idx_execution_task_project ON t_execution_task(project_id, created_at);
  CREATE INDEX idx_execution_task_status ON t_execution_task(project_id, status);
  CREATE TABLE t_execution_transition (
    id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
    task_id TEXT NOT NULL REFERENCES t_execution_task(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL CHECK (seq > 0),
    from_status TEXT,
    to_status TEXT NOT NULL,
    at TEXT NOT NULL,
    note TEXT,
    failure_json TEXT CHECK (failure_json IS NULL OR json_valid(failure_json)),
    UNIQUE (task_id, seq)
  );
  CREATE TABLE t_execution_result (
    id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
    task_id TEXT NOT NULL REFERENCES t_execution_task(id) ON DELETE CASCADE,
    asset_id TEXT NOT NULL,
    asset_version_id TEXT NOT NULL,
    output_key TEXT NOT NULL,
    created_at TEXT NOT NULL,
    result_json TEXT NOT NULL CHECK (json_valid(result_json)),
    UNIQUE (task_id, output_key)
  );
  CREATE INDEX idx_execution_result_task ON t_execution_result(task_id);`,
  down: 'DROP TABLE IF EXISTS t_execution_result; DROP TABLE IF EXISTS t_execution_transition; DROP TABLE IF EXISTS t_execution_task;',
};
