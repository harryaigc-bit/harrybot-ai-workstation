/**
 * 通用角色库 — main process side (M14). See packages/ipc-contracts/src/general-library.ts for the product model.
 *
 * The general library is a second, always-writable "project" database next to the Global database
 * (`<app data>/general-library/project.db`, the schema of a 作品). Handlers do not know about it: they ask
 * `getSharedProjectSession()` for the open project's database. While a request that names the reserved id
 * GENERAL_LIBRARY_PROJECT_ID is being answered (an AsyncLocalStorage scope entered at the IPC boundary), that
 * accessor answers from the general store instead — so every character and asset channel works on it unchanged.
 * The scope only exists around such a request; every other request, and every other module, sees the open 作品
 * exactly as before. Nothing here is ever registered as a project, so it cannot show up in the 作品 lists.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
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

/** Where the general library lives (the application sets `<userData>/general-library`; tests set a temp folder). */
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
  // the Character Engine's tables point at a t_project row: the general library owns exactly one
  db.prepare(
    `INSERT OR IGNORE INTO t_project (id, name, type, storage_path)
     VALUES (?, '通用角色库', 'CUSTOM', ?)`,
  ).run(GENERAL_LIBRARY_PROJECT_ID, root);
  cleanLegacyGeneralLibraryIfNeeded(db, root);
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

/** The general library (created and migrated on first use). */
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

/** True while the current request is being answered from the general library. */
export function inGeneralScope(): boolean {
  return scope.getStore() === true;
}

/** Runs `answer` with the general library standing in for the open project. */
export function runInGeneralScope<T>(answer: () => T): T {
  return scope.run(true, answer);
}

/** True for a request that must be answered from the general library (its id, and a channel it serves). */
export function isGeneralRequest(channel: string, request: unknown): boolean {
  if (channel === 'hairuibo:character:ip-cross-project-appearances') return false;
  return (
    isGeneralLibraryChannel(channel) &&
    typeof request === 'object' &&
    request !== null &&
    (request as Record<string, unknown>)['projectId'] === GENERAL_LIBRARY_PROJECT_ID
  );
}
