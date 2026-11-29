/**
 * Migration Runner
 *
 * Executes SQL migrations at runtime.
 * Tracks applied migrations in a _migrations table.
 * Idempotent: skips already-applied migrations.
 */

import type { Database } from 'better-sqlite3';
import { DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import type {
  MigrationDefinition,
  MigrationResult,
  MigrationError,
  MigrationRecord,
} from './migration-types';

/** Create the migrations tracking table */
const CREATE_MIGRATIONS_TABLE = `
CREATE TABLE IF NOT EXISTS _migrations (
  id          TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  applied_at  TEXT NOT NULL
);
`;

/** Check if a migration has been applied */
function isMigrationApplied(db: Database, migrationId: string): boolean {
  const row = db.prepare('SELECT id FROM _migrations WHERE id = ?').get(migrationId) as
    { id: string } | undefined;
  return row !== undefined;
}

/** Record a migration as applied */
function recordMigration(db: Database, migration: MigrationDefinition): void {
  db.prepare('INSERT INTO _migrations (id, description, applied_at) VALUES (?, ?, ?)').run(
    migration.id,
    migration.description,
    new Date().toISOString(),
  );
}

/** Remove a migration record (for rollback) */
function removeMigrationRecord(db: Database, migrationId: string): void {
  db.prepare('DELETE FROM _migrations WHERE id = ?').run(migrationId);
}

/** Options for the migration runner */
export interface MigrationRunnerOptions {
  /** Logger instance */
  readonly logger?: ILogger;
}

/** Runs migrations against a better-sqlite3 database */
export class MigrationRunner {
  private readonly logger?: ILogger;

  constructor(options?: MigrationRunnerOptions) {
    this.logger = options?.logger;
  }

  /**
   * Run pending migrations against the given database.
   * Creates the _migrations table if it doesn't exist.
   * Skips already-applied migrations.
   */
  run(db: Database, migrations: readonly MigrationDefinition[]): MigrationResult {
    const applied: MigrationDefinition[] = [];
    const skipped: MigrationDefinition[] = [];
    const errors: MigrationError[] = [];

    // Ensure migrations table exists
    db.exec(CREATE_MIGRATIONS_TABLE);

    // Sort migrations by ID (ASCII order for deterministic cross-platform behavior)
    const sorted = [...migrations].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

    for (const migration of sorted) {
      if (isMigrationApplied(db, migration.id)) {
        this.logger?.debug('Migration already applied, skipping', { migrationId: migration.id });
        skipped.push(migration);
        continue;
      }

      this.logger?.info('Applying migration', {
        migrationId: migration.id,
        description: migration.description,
      });

      try {
        // Run migration in a transaction
        const runMigration = db.transaction(() => {
          db.exec(migration.up);
          recordMigration(db, migration);
        });
        runMigration();

        applied.push(migration);
        this.logger?.info('Migration applied successfully', { migrationId: migration.id });
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger?.error('Migration failed', DB_ERROR_CODES.MIGRATION_FAILED, {
          migrationId: migration.id,
          error: message,
        });
        errors.push({ migrationId: migration.id, message });
        // Stop on first error
        break;
      }
    }

    return { applied, skipped, errors };
  }

  /**
   * Rollback the last applied migration.
   * Returns true if rollback succeeded.
   */
  rollback(db: Database, migrations: readonly MigrationDefinition[]): boolean {
    db.exec(CREATE_MIGRATIONS_TABLE);

    // Get the last applied migration
    const lastRecord = db
      .prepare(
        // applied_at has millisecond resolution: migrations applied back to back can tie, so insertion
        // order (rowid) decides which one was applied last
        'SELECT id, description, applied_at FROM _migrations ORDER BY applied_at DESC, rowid DESC LIMIT 1',
      )
      .get() as MigrationRecord | undefined;

    if (lastRecord === undefined) {
      this.logger?.debug('No migrations to rollback');
      return false;
    }

    const migration = migrations.find((m) => m.id === lastRecord.id);
    if (migration === undefined) {
      this.logger?.error(
        'Migration definition not found for rollback',
        DB_ERROR_CODES.MIGRATION_NOT_FOUND,
        { migrationId: lastRecord.id },
      );
      return false;
    }

    this.logger?.info('Rolling back migration', {
      migrationId: migration.id,
      description: migration.description,
    });

    try {
      const rollbackMigration = db.transaction(() => {
        db.exec(migration.down);
        removeMigrationRecord(db, migration.id);
      });
      rollbackMigration();
      this.logger?.info('Migration rolled back successfully', { migrationId: migration.id });
      return true;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger?.error('Migration rollback failed', DB_ERROR_CODES.MIGRATION_FAILED, {
        migrationId: migration.id,
        error: message,
      });
      return false;
    }
  }

  /** Get all applied migration records */
  getAppliedMigrations(db: Database): MigrationRecord[] {
    db.exec(CREATE_MIGRATIONS_TABLE);
    return db
      .prepare(
        'SELECT id, description, applied_at as appliedAt FROM _migrations ORDER BY applied_at ASC, rowid ASC',
      )
      .all() as MigrationRecord[];
  }
}
