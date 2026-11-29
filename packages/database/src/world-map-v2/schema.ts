import type { Database } from 'better-sqlite3';
import { MigrationRunner } from '../migrations/migration-runner';
import type { MigrationDefinition } from '../migrations/migration-types';

/** Opt-in only: production migration registries deliberately remain unchanged. */
export const WORLD_MAP_V2_MIGRATION: MigrationDefinition = {
  id: 'wmv2_001_document_history',
  description: 'Immutable WorldMap V2 document history',
  scope: 'project',
  up: `
    CREATE TABLE wmv2_storage_owner (singleton INTEGER PRIMARY KEY CHECK(singleton=1), token TEXT NOT NULL);
    INSERT INTO wmv2_storage_owner VALUES (1, lower(hex(randomblob(32))));
    CREATE TABLE wmv2_heads (scope TEXT PRIMARY KEY, revision INTEGER NOT NULL CHECK(revision >= 0));
    CREATE TABLE wmv2_revisions (
      scope TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision > 0),
      parent_revision INTEGER NOT NULL, operation_id TEXT NOT NULL,
      request_hash TEXT NOT NULL, content_hash TEXT NOT NULL,
      manifest TEXT NOT NULL, created_at TEXT NOT NULL,
      PRIMARY KEY(scope, revision), UNIQUE(scope, operation_id)
    );
    CREATE TRIGGER wmv2_revision_no_update BEFORE UPDATE ON wmv2_revisions
      BEGIN SELECT RAISE(ABORT, 'Immutable WorldMap V2 history'); END;
    CREATE TRIGGER wmv2_revision_no_delete BEFORE DELETE ON wmv2_revisions
      BEGIN SELECT RAISE(ABORT, 'Immutable WorldMap V2 history'); END;
  `,
  // History is intentionally not destructively rolled back by a generic installer.
  down: `SELECT RAISE(ABORT, 'WorldMap V2 history requires explicit archival');`,
};

export function installWorldMapV2Schema(db: Database): void {
  const result = new MigrationRunner().run(db, [WORLD_MAP_V2_MIGRATION]);
  const error = result.errors[0];
  if (error) throw new Error(error.message);
}
