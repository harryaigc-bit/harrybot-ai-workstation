import type { DatabaseScope } from '../contexts/database-scope';
export interface MigrationDefinition {
  readonly id: string;
  readonly description: string;
  readonly scope: DatabaseScope;
  readonly up: string;
  readonly down?: string;
}
export interface MigrationRecord {
  readonly id: string;
  readonly description: string;
  readonly appliedAt: string;
}
export interface MigrationResult {
  readonly applied: readonly MigrationDefinition[];
  readonly skipped: readonly MigrationDefinition[];
  readonly errors: readonly MigrationError[];
}
export interface MigrationError {
  readonly migrationId: string;
  readonly message: string;
}
