export const DATABASE_SCOPES = {
  APP_REGISTRY: 'app-registry',
  GLOBAL: 'global',
  PROJECT: 'project',
} as const;
export type DatabaseScope = (typeof DATABASE_SCOPES)[keyof typeof DATABASE_SCOPES];
export const DATABASE_FILE_NAMES: Record<DatabaseScope, string> = {
  [DATABASE_SCOPES.APP_REGISTRY]: 'app-registry.db',
  [DATABASE_SCOPES.GLOBAL]: 'database.db',
  [DATABASE_SCOPES.PROJECT]: 'project.db',
} as const;
export function getDatabaseFileName(scope: DatabaseScope): string {
  return DATABASE_FILE_NAMES[scope];
}
export function isDatabaseFileName(
  fileName: string,
): fileName is (typeof DATABASE_FILE_NAMES)[DatabaseScope] {
  return Object.values(DATABASE_FILE_NAMES).includes(fileName);
}
