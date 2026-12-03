/**
 * Shared Project session / Global database access for the main process — M08-B16,
 * single-ownership completed in M08-F02.
 *
 * The handlers must operate on THE project the user opened. A ProjectSessionService
 * keeps its open-project state per INSTANCE, so every handler module that needs the
 * active project has to talk to the SAME instance. This module is the canonical owner
 * of that single instance: the Project handlers, World Map handlers, and (as of F02)
 * the asset / character / story / database-entry handlers all resolve their project DB
 * through getSharedProjectSession(). It likewise owns the lazily created Global
 * database client used by the World Map and Database Entry handlers.
 */

import { app } from 'electron';
import { ProjectSessionService } from '@hairuibo/project-core';
import {
  DatabaseClientFactory,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
  type DatabaseClient,
} from '@hairuibo/database';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import { getGeneralLibrary, inGeneralScope } from './general-library';

let sharedSession: ProjectSessionService | null = null;
let globalFactory: DatabaseClientFactory | null = null;
let globalInitializer: ((db: ReturnType<DatabaseClient['getDb']>) => void) | null = null;

/**
 * Registers the step that runs once, right after the Global database is created and migrated (the
 * canonical FACS seed). The Database Entry handlers own it: this accessor stays free of the
 * database-entry domain so every handler module can import it cheaply.
 */
export function setGlobalDatabaseInitializer(
  initializer: ((db: ReturnType<DatabaseClient['getDb']>) => void) | null,
): void {
  globalInitializer = initializer;
}

let routedSession: ProjectSessionService | null = null;

/**
 * The one ProjectSessionService shared by the Project and World Map handlers. While a request for the 通用角色库
 * is being answered (see general-library.ts) its three read accessors answer from that store; in every other
 * situation this is the real session, untouched.
 */
export function getSharedProjectSession(): ProjectSessionService {
  if (sharedSession === null) {
    sharedSession = new ProjectSessionService();
  }
  if (routedSession === null) {
    const real = sharedSession;
    routedSession = new Proxy(real, {
      get(target, property) {
        if (inGeneralScope()) {
          if (property === 'getDb') return () => getGeneralLibrary().db;
          if (property === 'getCurrentContext') return () => getGeneralLibrary().context;
          if (property === 'getCurrentProjectId')
            return () => getGeneralLibrary().context.projectId;
        }
        const value: unknown = Reflect.get(target, property, target);
        return typeof value === 'function' ? (value as () => unknown).bind(target) : value;
      },
    });
  }
  return routedSession;
}

/** The active project (id + session id, read-only flag and root), or null when none is open. */
export function getActiveProjectRef(): {
  projectId: string;
  sessionId: string;
  readOnly: boolean;
  projectRoot: string;
} | null {
  const context = getSharedProjectSession().getCurrentContext();
  return context === null
    ? null
    : {
        projectId: context.projectId,
        sessionId: context.sessionId,
        readOnly: context.readOnly,
        projectRoot: context.projectRoot,
      };
}

type AppScope = (typeof DATABASE_SCOPES)['GLOBAL' | 'APP_REGISTRY'];
const databases = new Map<AppScope, Promise<ReturnType<DatabaseClient['getDb']>>>();

function getAppScopedDatabase(scope: AppScope): Promise<ReturnType<DatabaseClient['getDb']>> {
  const existing = databases.get(scope);
  if (existing) return existing;
  const factory = globalFactory ??= new DatabaseClientFactory({ userDataPath: app.getPath('userData') });
  const ready = factory.createClient(scope).then((client) => {
    const db = client.getDb();
    const result = new MigrationRunner().run(db, getMigrationsForScope(scope));
    if (result.errors.length > 0) {
      throw new HairuiboError(DB_ERROR_CODES.MIGRATION_FAILED,
        `Failed to migrate ${scope} database: ${result.errors[0]?.message ?? 'unknown error'}`,
        { scope, errors: result.errors });
    }
    if (scope === DATABASE_SCOPES.GLOBAL) globalInitializer?.(db);
    return db;
  }).catch(async (error: unknown) => {
    try {
      await factory.removeClient(scope);
    } finally {
      databases.delete(scope);
    }
    throw error;
  });
  databases.set(scope, ready);
  return ready;
}

/** The Global database (database.db), created on first use. */
export async function getGlobalDatabase(): Promise<ReturnType<DatabaseClient['getDb']>> {
  return getAppScopedDatabase(DATABASE_SCOPES.GLOBAL);
}

/** The App Registry database (app-registry.db), created on first use. */
export async function getRegistryDatabase(): Promise<ReturnType<DatabaseClient['getDb']>> {
  return getAppScopedDatabase(DATABASE_SCOPES.APP_REGISTRY);
}
