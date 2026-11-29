/**
 * GLOBAL database (database.db) production initialization:
 *
 *   open → MigrationRunner(GLOBAL) → schema ready → Canonical FACS version/seed check
 *
 * Migration failure throws (a half-migrated database must not be served).
 * A canonical seed failure does not throw: the schema is usable, so the
 * failure is returned as a diagnosable status for the caller to log.
 */

import type Database from 'better-sqlite3';
import { DATABASE_SCOPES, MigrationRunner, getMigrationsForScope } from '@hairuibo/database';
import { DB_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import { readCanonicalFacsStatus, seedCanonicalFacsPackage } from './canonical-facs-seed';
import type { CanonicalFACSSeedResult } from './canonical-facs-types';
import { PRODUCTION_CANONICAL_FACS_PACKAGE } from './production-dataset';

export type CanonicalFacsInitStatus =
  | { readonly status: 'NO_VERIFIED_DATASET'; readonly installedVersion: number | null }
  | { readonly status: 'SEEDED'; readonly result: CanonicalFACSSeedResult }
  | {
      readonly status: 'SEED_FAILED';
      readonly code: string;
      readonly message: string;
      readonly context?: Record<string, unknown>;
    };

export interface GlobalDatabaseInitResult {
  readonly appliedMigrations: readonly string[];
  readonly canonicalFacs: CanonicalFacsInitStatus;
}

export interface GlobalDatabaseInitOptions {
  /** Defaults to PRODUCTION_CANONICAL_FACS_PACKAGE. TEST_ONLY packages are always refused here. */
  readonly canonicalPackage?: unknown;
}

export function initializeGlobalDatabase(
  db: Database.Database,
  options: GlobalDatabaseInitOptions = {},
): GlobalDatabaseInitResult {
  const migration = new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.GLOBAL));
  if (migration.errors.length > 0) {
    throw new HairuiboError(
      DB_ERROR_CODES.MIGRATION_FAILED,
      `GLOBAL database migration failed: ${migration.errors.map((e) => `${e.migrationId}: ${e.message}`).join('; ')}`,
      { errors: migration.errors },
    );
  }
  const appliedMigrations = migration.applied.map((m) => m.id);

  const canonicalPackage =
    options.canonicalPackage === undefined
      ? PRODUCTION_CANONICAL_FACS_PACKAGE
      : options.canonicalPackage;
  if (canonicalPackage === null) {
    return {
      appliedMigrations,
      canonicalFacs: {
        status: 'NO_VERIFIED_DATASET',
        installedVersion: readCanonicalFacsStatus(db).installedVersion,
      },
    };
  }

  try {
    const result = seedCanonicalFacsPackage(db, canonicalPackage, { allowTestOnly: false });
    return { appliedMigrations, canonicalFacs: { status: 'SEEDED', result } };
  } catch (error) {
    return {
      appliedMigrations,
      canonicalFacs: {
        status: 'SEED_FAILED',
        code: error instanceof HairuiboError ? error.code : 'UNKNOWN_ERROR',
        message: error instanceof Error ? error.message : String(error),
        context: error instanceof HairuiboError ? error.context : undefined,
      },
    };
  }
}
