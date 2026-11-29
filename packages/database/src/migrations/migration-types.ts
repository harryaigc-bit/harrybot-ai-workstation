/**
 * Migration type definitions.
 *
 * Migrations are SQL-based and run at runtime (not via Prisma CLI).
 * This ensures Electron packaged apps can migrate databases without
 * depending on the development machine's Prisma installation.
 */

import type { DatabaseScope } from '../contexts/database-scope';

/** A single migration definition */
export interface MigrationDefinition {
  /** Unique migration ID (e.g., '001') */
  readonly id: string;
  /** Human-readable description */
  readonly description: string;
  /** The scope this migration applies to */
  readonly scope: DatabaseScope;
  /** SQL to apply (UP) */
  readonly up: string;
  /** SQL to rollback (DOWN) */
  readonly down: string;
}

/** Record of an applied migration in the database */
export interface MigrationRecord {
  readonly id: string;
  readonly description: string;
  readonly appliedAt: string;
}

/** Result of a migration run */
export interface MigrationResult {
  readonly applied: readonly MigrationDefinition[];
  readonly skipped: readonly MigrationDefinition[];
  readonly errors: readonly MigrationError[];
}

/** A migration error */
export interface MigrationError {
  readonly migrationId: string;
  readonly message: string;
}
