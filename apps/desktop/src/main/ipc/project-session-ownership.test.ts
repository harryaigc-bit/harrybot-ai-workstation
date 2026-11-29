/**
 * ProjectSessionService single-ownership integration test — M08-F02
 *
 * Regression test for the session-split defect: the asset / character / story /
 * database-entry handler modules used to lazily `new ProjectSessionService()` in
 * their OWN private context, while project open/close/switch only acted on the
 * shared instance in project-session-access.ts. In the real Electron app that meant
 * opening a project made the Project/WorldMap handlers see it, but every other
 * project-scoped module kept talking to a session that was never opened (its
 * getDb() threw PROJECT_NOT_OPEN).
 *
 * This test registers the FULL handler set (as main.ts does), opens a project
 * through the canonical project:open handler, and then proves that every
 * project-scoped module resolves THE SAME single ProjectSessionService instance and
 * THE SAME opened database.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// Shared, hoisted state the module factories can write to.
const h = vi.hoisted(() => ({
  /** Every ProjectSessionService instance constructed during the test. */
  instances: [] as any[],
  /** The database the (single) opened session exposes. */
  openDb: null as any,
  /** The real error-codes module (captured after resetModules so identity matches). */
  ec: null as any,
}));

const handlerMap = new Map<string, (...args: any[]) => any>();

function requireHandler(channel: string): (...args: any[]) => any {
  const handler = handlerMap.get(channel);
  if (!handler) throw new Error(`Expected a registered IPC handler for ${channel}`);
  return handler;
}

const APP_SENDER = vi.hoisted(() => ({ id: 'app-window' }));

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: any[]) => any) => {
      handlerMap.set(channel, handler);
    },
    removeHandler: (channel: string) => {
      handlerMap.delete(channel);
    },
    on: vi.fn(),
  },
  // G-01b: the application's own window is the only trusted sender of legacy channels.
  BrowserWindow: {
    getAllWindows: () => [{ isDestroyed: () => false, webContents: APP_SENDER }],
  },
  app: {
    getVersion: vi.fn().mockReturnValue('0.0.0'),
    getPath: vi.fn().mockReturnValue('/mock/userData'),
    on: vi.fn(),
  },
}));

/**
 * A stateful ProjectSessionService mock that models the real lifecycle: each
 * constructed instance starts CLOSED; getDb() throws until open() ran ON THAT
 * INSTANCE. A private (split) session therefore throws even after the shared one
 * was opened — exactly reproducing the defect.
 */
vi.mock('@hairuibo/project-core', () => {
  const ProjectSessionService = vi.fn().mockImplementation(() => {
    let openDb: any = null;
    const inst: any = {
      open: vi.fn(async (request: any) => {
        openDb = { __databaseForProject: request.projectId };
        h.openDb = openDb;
        return {
          context: {
            projectId: request.projectId,
            projectRoot: request.projectRoot,
            sessionId: `sess-${request.projectId}`,
            projectDbPath: `${request.projectRoot}/project.db`,
            projectFormatVersion: 1,
            readOnly: Boolean(request.readOnly),
          },
          project: { id: request.projectId, name: 'P', type: 'novel' },
        };
      }),
      switch: vi.fn(async (request: any) => inst.open(request)),
      close: vi.fn(async () => {
        openDb = null;
      }),
      getDb: vi.fn(() => {
        if (!openDb) {
          // Throw the REAL HairuiboError so the IPC serializer maps it to PROJECT_NOT_OPEN
          // (h.ec is captured in beforeEach from the same module registry the handlers use).
          throw new h.ec.HairuiboError(
            h.ec.PROJECT_ERROR_CODES.PROJECT_NOT_OPEN,
            'Project session is not open',
          );
        }
        return openDb;
      }),
      getCurrentContext: vi.fn(() => (openDb ? { projectId: 'p1', sessionId: 'sess-p1' } : null)),
      getCurrentProjectId: vi.fn(() => (openDb ? 'p1' : null)),
    };
    h.instances.push(inst);
    return inst;
  });

  const emptyService = () => vi.fn().mockImplementation(() => ({}));

  return {
    ProjectSessionService,
    ProjectService: emptyService(),
    ProjectRegistryService: vi.fn().mockImplementation(() => ({
      registerProject: vi.fn(),
      updateRecentMetadata: vi.fn(),
      listRecentProjects: vi.fn(() => []),
      resolveProjectRoot: vi.fn(() => null),
      removeRegistration: vi.fn(),
      batchHealthCheck: vi.fn(() => new Map()),
    })),
    ProjectHealthService: emptyService(),
    ProjectRebindService: emptyService(),
    ProjectRelocateService: emptyService(),
    ProjectDuplicateService: vi
      .fn()
      .mockImplementation(() => ({ registerCloneContributor: vi.fn() })),
    ProjectBackupService: vi
      .fn()
      .mockImplementation(() => ({ registerBackupContributor: vi.fn() })),
    ProjectRestoreService: vi
      .fn()
      .mockImplementation(() => ({ registerRestoreContributor: vi.fn() })),
    ProjectExportService: vi
      .fn()
      .mockImplementation(() => ({ registerExportContributor: vi.fn() })),
    ProjectImportService: vi
      .fn()
      .mockImplementation(() => ({ registerImportContributor: vi.fn() })),
  };
});

/** A constructor whose instances answer ANY method with a no-op vi.fn(). */
function anyServiceClass(): any {
  return vi.fn().mockImplementation(
    () =>
      new Proxy(
        {},
        {
          get(_target, prop) {
            if (typeof prop === 'symbol' || prop === 'then') return undefined;
            return vi.fn();
          },
        },
      ),
  );
}

/** A module namespace mock with a few explicit exports and anyService for the rest. */
function moduleMock(explicit: Record<string, unknown>): any {
  const base: any = { ...explicit };
  return new Proxy(base, {
    get(target, prop) {
      if (typeof prop === 'symbol' || prop === 'then') return target[prop];
      if (!(prop in target)) target[prop] = anyServiceClass();
      return target[prop];
    },
  });
}

vi.mock('@hairuibo/database', () =>
  moduleMock({
    DatabaseClientFactory: vi.fn().mockImplementation(() => ({
      hasClient: vi.fn(() => false),
      getClient: vi.fn(() => null),
      createClient: vi.fn(async () => ({ getDb: () => ({}) })),
    })),
    DATABASE_SCOPES: { GLOBAL: 'global', PROJECT: 'project', APP_REGISTRY: 'app-registry' },
    MigrationRunner: vi.fn().mockImplementation(() => ({
      run: () => ({ applied: [], skipped: [], errors: [] }),
    })),
    getMigrationsForScope: () => [],
  }),
);

// AssetService.get returns the db it was constructed with, so the test can assert
// the asset handler operated on the SAME database the project was opened with.
vi.mock('@hairuibo/asset-core', () =>
  moduleMock({
    AssetService: vi.fn().mockImplementation((db: any) => ({ get: vi.fn(() => db) })),
    registerAssetContributors: vi.fn(),
  }),
);

vi.mock('@hairuibo/character-core', () => moduleMock({ registerCharacterContributors: vi.fn() }));
vi.mock('@hairuibo/story-engine', () => moduleMock({ registerStoryContributors: vi.fn() }));
vi.mock('@hairuibo/screenplay-engine', () => ({ registerScreenplayContributors: vi.fn() }));
vi.mock('@hairuibo/location-core', () => moduleMock({ registerLocationContributors: vi.fn() }));
vi.mock('@hairuibo/database-entry-core', () => moduleMock({}));

import {
  PROJECT_CHANNELS,
  ASSET_CHANNELS,
  CHARACTER_CHANNELS,
  STORY_CHANNELS,
  DATABASE_ENTRY_CHANNELS,
} from '@hairuibo/ipc-contracts';

describe('ProjectSessionService single ownership across IPC modules (F02)', () => {
  beforeEach(async () => {
    handlerMap.clear();
    h.instances.length = 0;
    h.openDb = null;
    vi.resetModules();
    // Capture the real error-codes module from the SAME reset registry the handlers
    // will resolve, so instanceof HairuiboError is identity-correct.
    h.ec = await import('@hairuibo/error-codes');
    const handlers = await import('./handlers');
    handlers.registerIpcHandlers();
    // This suite is about session ownership; it opens a mocked, unregistered root through the
    // legacy path form, which the application's strict path boundary (G-02) refuses by design.
    (await import('./project-path-boundary')).configureProjectPathBoundary({ strict: false });
  });

  it('rejects project-scoped calls with PROJECT_NOT_OPEN before a project is open', async () => {
    const assetGet = requireHandler(ASSET_CHANNELS.GET);
    await expect(
      assetGet({ sender: APP_SENDER }, { projectId: 'p1', assetId: 'a1' }),
    ).rejects.toMatchObject({
      code: h.ec.PROJECT_ERROR_CODES.PROJECT_NOT_OPEN,
    });
  });

  it('opens one project and every project-scoped module shares that single session + database', async () => {
    // --- Open through the canonical project:open handler (as the renderer does) ---
    const open = requireHandler(PROJECT_CHANNELS.OPEN);
    await open({ sender: APP_SENDER }, { projectId: 'p1', projectRoot: '/projects/p1' });

    expect(h.instances.length).toBe(1);
    expect(h.openDb).not.toBeNull();

    // --- Asset module: must read THE opened database, not a private session ---
    const assetGet = requireHandler(ASSET_CHANNELS.GET);
    const dbUsedByAsset = await assetGet(
      { sender: APP_SENDER },
      { projectId: 'p1', assetId: 'a1' },
    );
    expect(dbUsedByAsset).toBe(h.openDb);

    // --- Character module: must resolve on the shared session (no PROJECT_NOT_OPEN) ---
    const characterList = requireHandler(CHARACTER_CHANNELS.COLLECTION_LIST);
    await expect(characterList({ sender: APP_SENDER }, { projectId: 'p1' })).resolves.toBeDefined();

    // --- Story module (STORY_LIST returns the service result directly; the mock
    // yields undefined — what matters is that it resolves on the shared session and
    // does not reject with PROJECT_NOT_OPEN) ---
    const storyList = requireHandler(STORY_CHANNELS.STORY_LIST);
    await expect(storyList({ sender: APP_SENDER }, { projectId: 'p1' })).resolves.toBeUndefined();

    // --- Database-entry module (global + project DB in one handler) ---
    const bind = requireHandler(DATABASE_ENTRY_CHANNELS.DB_ENTRY_BIND_TO_PROJECT);
    await expect(
      bind({ sender: APP_SENDER }, { entryId: 'e1', projectId: 'p1' }),
    ).resolves.toMatchObject({
      bound: true,
    });

    // After every module resolved a project DB, still exactly ONE session exists.
    expect(h.instances.length).toBe(1);
  });
});
