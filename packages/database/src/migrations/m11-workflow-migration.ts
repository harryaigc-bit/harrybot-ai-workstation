import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';
export const M11_WORKFLOW_MIGRATION: MigrationDefinition = {
  id: 'm11_a07_workflow',
  scope: DATABASE_SCOPES.PROJECT,
  description: 'M11-A07: Project-owned workflow templates, immutable revisions and export records',
  up: `CREATE TABLE t_workflow_template (
    id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
    current_version INTEGER NOT NULL CHECK(current_version > 0),
    name TEXT NOT NULL
  );
  CREATE TABLE t_workflow_template_revision (
    id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
    template_id TEXT NOT NULL REFERENCES t_workflow_template(id) ON DELETE CASCADE,
    version INTEGER NOT NULL CHECK(version > 0),
    content_json TEXT NOT NULL CHECK(json_valid(content_json)),
    UNIQUE(template_id, version)
  );
  CREATE TABLE t_workflow_export_record (
    id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    record_json TEXT NOT NULL CHECK(json_valid(record_json))
  );
  CREATE INDEX idx_workflow_records_project ON t_workflow_export_record(project_id, created_at);`,
  down: 'DROP TABLE IF EXISTS t_workflow_export_record; DROP TABLE IF EXISTS t_workflow_template_revision; DROP TABLE IF EXISTS t_workflow_template;',
};
