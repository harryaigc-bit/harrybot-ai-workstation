/**
 * Database Scope Definitions
 *
 * Three separate SQLite databases, each with a distinct purpose.
 * They MUST NEVER be merged into a single file.
 */

/** The three database scopes in the system */
export const DATABASE_SCOPES = {
  /** Software-level configuration: project registry, app settings, path config */
  APP_REGISTRY: 'app-registry',
  /** Global business data: characters, prompts, assets, etc. */
  GLOBAL: 'global',
  /** Per-project data: project-specific entities */
  PROJECT: 'project',
} as const;

/** Database scope type */
export type DatabaseScope = (typeof DATABASE_SCOPES)[keyof typeof DATABASE_SCOPES];

/** Database file names */
export const DATABASE_FILE_NAMES: Record<DatabaseScope, string> = {
  [DATABASE_SCOPES.APP_REGISTRY]: 'app-registry.db',
  [DATABASE_SCOPES.GLOBAL]: 'database.db',
  [DATABASE_SCOPES.PROJECT]: 'project.db',
} as const;

/** Get the database file name for a scope */
export function getDatabaseFileName(scope: DatabaseScope): string {
  return DATABASE_FILE_NAMES[scope];
}

/** Check if a file name matches a known database scope */
export function isDatabaseFileName(
  fileName: string,
): fileName is (typeof DATABASE_FILE_NAMES)[DatabaseScope] {
  return Object.values(DATABASE_FILE_NAMES).includes(fileName);
}
