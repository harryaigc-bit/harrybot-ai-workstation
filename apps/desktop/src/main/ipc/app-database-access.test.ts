/**
 * App-level database accessor regression tests — M08-F06
 *
 * Runtime smoke in the real Electron main process exposed a boot defect:
 * project create failed with HAIRUIBO_DB_E_0003 "No client initialized for scope:
 * app-registry". The old ProjectIpcContext.getRegistryDb() did
 *
 *   const client = factory.getClient(APP_REGISTRY); // THROWS when not connected
 *   if (!client) { client = await factory.createClient(...); } // unreachable
 *
 * The real DatabaseClientFactory.getClient() THROWS DB_E_0003 for an unconnected
 * scope (it never returns undefined), so the lazy-create branch was dead and the
 * registry/global DBs were never created in the packaged app. The canonical accessors
 * in project-session-access.ts must instead gate on hasClient() and create exactly once.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  createClient: vi.fn(),
  constructorCount: 0,
}));

vi.mock('electron', () => ({
  app: { getPath: vi.fn().mockReturnValue('/mock/userData') },
}));

vi.mock('@hairuibo/project-core', () => ({
  ProjectSessionService: vi.fn().mockImplementation(() => ({})),
}));

/**
 * Models the REAL DatabaseClientFactory semantics:
 * - getClient() THROWS DB_E_0003 for a scope that was never created
 * - hasClient() is the authoritative "do I need to create?" check
 * - createClient() connects exactly one client per scope and throws on a duplicate
 */
vi.mock('@hairuibo/database', async () => {
  const ec = await import('@hairuibo/error-codes');
  const DATABASE_SCOPES = { GLOBAL: 'global', PROJECT: 'project', APP_REGISTRY: 'app-registry' };
  const factory = vi.fn().mockImplementation(() => {
    h.constructorCount += 1;
    const clients = new Map<string, any>();
    return {
      removeClient: async (scope: string) => clients.delete(scope),
      hasClient: (scope: string) => clients.has(scope),
      getClient: (scope: string) => {
        const client = clients.get(scope);
        if (client === undefined) {
          throw new ec.HairuiboError(
            ec.DB_ERROR_CODES.CLIENT_NOT_INITIALIZED,
            `No client initialized for scope: ${scope}`,
            { scope },
          );
        }
        return client;
      },
      createClient: vi.fn(async (scope: string) => {
        h.createClient(scope);
        if (clients.has(scope)) {
          throw new ec.HairuiboError(
            ec.DB_ERROR_CODES.CLIENT_ALREADY_CONNECTED,
            `Client already exists for scope: ${scope}`,
            { scope },
          );
        }
        const db = { __db: scope };
        const client = { getDb: () => db };
        clients.set(scope, client);
        return client;
      }),
    };
  });
  return {
    DatabaseClientFactory: factory,
    DATABASE_SCOPES,
    // App-level clients are migrated at creation; tests only need a successful run.
    MigrationRunner: vi.fn().mockImplementation(() => ({
      run: () => ({ applied: [], skipped: [], errors: [] }),
    })),
    getMigrationsForScope: () => [],
  };
});

describe('App-level database accessors (F06 registry/global lazy init)', () => {
  beforeEach(async () => {
    h.createClient.mockClear();
    h.constructorCount = 0;
    vi.resetModules();
  });

  it('creates the AppRegistry DB on first use via hasClient (no DB_E_0003) and reuses it', async () => {
    const access = await import('./project-session-access');

    // First call must create the client even though getClient() would throw beforehand.
    const db1 = await access.getRegistryDatabase();
    expect(db1).toEqual({ __db: 'app-registry' });
    expect(h.createClient).toHaveBeenCalledWith('app-registry');
    expect(h.createClient).toHaveBeenCalledTimes(1);

    // Second call reuses the connected client (createClient not called again).
    const db2 = await access.getRegistryDatabase();
    expect(db2).toBe(db1);
    expect(h.createClient).toHaveBeenCalledTimes(1);
  });

  it('creates the Global DB on first use and shares a single factory with the registry', async () => {
    const access = await import('./project-session-access');

    const globalDb = await access.getGlobalDatabase();
    expect(globalDb).toEqual({ __db: 'global' });
    const registryDb = await access.getRegistryDatabase();
    expect(registryDb).toEqual({ __db: 'app-registry' });

    expect(h.createClient).toHaveBeenCalledTimes(2);
    expect(h.createClient).toHaveBeenCalledWith('global');
    expect(h.createClient).toHaveBeenCalledWith('app-registry');
    // One canonical factory owns BOTH app-level scopes (single ownership, F02/F07).
    expect(h.constructorCount).toBe(1);
  });
  it('shares a failed initialisation across concurrent readers and retries with a fresh client', async () => {
    const access = await import('./project-session-access');
    const seed = vi.fn().mockImplementationOnce(() => { throw new Error('seed failed'); });
    access.setGlobalDatabaseInitializer(seed);
    const results = await Promise.allSettled([access.getGlobalDatabase(), access.getGlobalDatabase()]);
    expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected']);
    expect(seed).toHaveBeenCalledTimes(1);
    expect(await access.getGlobalDatabase()).toEqual({ __db: 'global' });
    expect(h.createClient).toHaveBeenCalledTimes(2);
    expect(seed).toHaveBeenCalledTimes(2);
  });
});
