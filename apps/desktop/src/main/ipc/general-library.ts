import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  ensurePerformanceIndexes,
  getMigrationsForScope,
} from '@hairuibo/database';
import { GENERAL_LIBRARY_PROJECT_ID, isGeneralLibraryChannel } from '@hairuibo/ipc-contracts';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { CurrentProjectContext } from '@hairuibo/project-core';
import { cleanLegacyGeneralLibraryIfNeeded } from './general-library-clean';
type Database = ReturnType<DatabaseClient['getDb']>;
interface GeneralLibrary {
  readonly client: DatabaseClient;
  readonly db: Database;
  readonly root: string;
  readonly context: CurrentProjectContext;
}
const scope = new AsyncLocalStorage<true>();
let library: GeneralLibrary | null = null;
let rootProvider: () => string = () => {
  throw new Error('The general library root is not configured.');
};
export function configureGeneralLibraryRoot(provider: () => string): void {
  closeGeneralLibrary();
  rootProvider = provider;
}
function open(): GeneralLibrary {
  const root = rootProvider();
  mkdirSync(root, { recursive: true });
  const client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
  client.connect();
  const db = client.getDb();
  const result = new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT));
  if (result.errors.length > 0) {
    client.disconnect();
    throw new HairuiboError(
      DB_ERROR_CODES.MIGRATION_FAILED,
      '通用角色库无法初始化，请重启应用后再试',
    );
  }
  db.prepare(
    `INSERT OR IGNORE INTO t_project (id, name, type, storage_path)
     VALUES (?, '通用角色库', 'CUSTOM', ?)`,
  ).run(GENERAL_LIBRARY_PROJECT_ID, root);
  ensurePerformanceIndexes(db);
  try {
    cleanLegacyGeneralLibraryIfNeeded(db, root);
  } catch (err) {
    console.warn('[GeneralLibrary] cleanLegacyGeneralLibraryIfNeeded failed:', err);
  }
  const now = new Date().toISOString();
  return {
    client,
    db,
    root,
    context: {
      projectId: GENERAL_LIBRARY_PROJECT_ID,
      projectRoot: root,
      projectDbPath: join(root, 'project.db'),
      openedAt: now,
      projectFormatVersion: 1,
      sessionId: 'general-character-library',
      readOnly: false,
    },
  };
}
export function getGeneralLibrary(): GeneralLibrary {
  if (library === null) library = open();
  return library;
}
export function closeGeneralLibrary(): void {
  if (library === null) return;
  try {
    library.client.disconnect();
  } finally {
    library = null;
  }
}
export function inGeneralScope(): boolean {
  return scope.getStore() === true;
}
export function runInGeneralScope<T>(answer: () => T): T {
  return scope.run(true, answer);
}
export function isGeneralRequest(channel: string, request: unknown): boolean {
  if (channel === 'hairuibo:character:ip-cross-project-appearances') return false;
  return (
    isGeneralLibraryChannel(channel) &&
    typeof request === 'object' &&
    request !== null &&
    (request as Record<string, unknown>)['projectId'] === GENERAL_LIBRARY_PROJECT_ID
  );
}
