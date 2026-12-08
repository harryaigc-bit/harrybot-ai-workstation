import type { Database } from 'better-sqlite3';
import { DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import type {
  MigrationDefinition,
  MigrationResult,
  MigrationError,
  MigrationRecord,
} from './migration-types';
const CREATE_MIGRATIONS_TABLE = `
CREATE TABLE IF NOT EXISTS _migrations (
  id          TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  applied_at  TEXT NOT NULL
);
`;
function isMigrationApplied(db: Database, migrationId: string): boolean {
  const row = db.prepare('SELECT id FROM _migrations WHERE id = ?').get(migrationId) as
    { id: string } | undefined;
  return row !== undefined;
}
function recordMigration(db: Database, migration: MigrationDefinition): void {
  db.prepare('INSERT INTO _migrations (id, description, applied_at) VALUES (?, ?, ?)').run(
    migration.id,
    migration.description,
    new Date().toISOString(),
  );
}
function removeMigrationRecord(db: Database, migrationId: string): void {
  db.prepare('DELETE FROM _migrations WHERE id = ?').run(migrationId);
}
export interface MigrationRunnerOptions {
  readonly logger?: ILogger;
}
export class MigrationRunner {
  private readonly logger?: ILogger;
  constructor(options?: MigrationRunnerOptions) {
    this.logger = options?.logger;
  }
  run(db: Database, migrations: readonly MigrationDefinition[]): MigrationResult {
    const applied: MigrationDefinition[] = [];
    const skipped: MigrationDefinition[] = [];
    const errors: MigrationError[] = [];
    db.exec(CREATE_MIGRATIONS_TABLE);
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
        break;
      }
    }
    return { applied, skipped, errors };
  }
  rollback(db: Database, migrations: readonly MigrationDefinition[]): boolean {
    db.exec(CREATE_MIGRATIONS_TABLE);
    const lastRecord = db
      .prepare(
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
        if (migration.down) db.exec(migration.down);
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
  getAppliedMigrations(db: Database): MigrationRecord[] {
    db.exec(CREATE_MIGRATIONS_TABLE);
    return db
      .prepare(
        'SELECT id, description, applied_at as appliedAt FROM _migrations ORDER BY applied_at ASC, rowid ASC',
      )
      .all() as MigrationRecord[];
  }
}
