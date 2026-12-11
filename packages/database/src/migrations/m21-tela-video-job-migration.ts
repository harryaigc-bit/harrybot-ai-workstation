import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';

export const M21_TELA_VIDEO_JOB_MIGRATION: MigrationDefinition = {
  id: 'm21_tela_video_job',
  scope: DATABASE_SCOPES.PROJECT,
  description: 'M21: Persist Tela video queue and submission receipts in the project',
  up: `
    CREATE TABLE t_tela_video_job (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK (status IN (
        'QUEUED', 'PREPARING', 'EXECUTING', 'COLLECTING', 'SUCCEEDED', 'FAILED', 'CANCELLED'
      )),
      created_at TEXT NOT NULL,
      snapshot TEXT NOT NULL CHECK (json_valid(snapshot))
    );
    CREATE INDEX idx_tela_video_job_project_queue
      ON t_tela_video_job(project_id, status, created_at, id);
  `,
};
