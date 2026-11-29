/**
 * Project-close resource lifecycle — M08-CLEAN C05 (RED→GREEN).
 *
 * Closing a project must release per-session RUNTIME state owned outside the
 * ProjectSessionService — today the cached WorldMapAppService (edit-session registries,
 * undo history, staged imports, listeners). These tests pin two things:
 *   1. the project:close IPC handler fans out to registered project-close hooks;
 *   2. the World Map handler registers such a hook so its cached service is disposed on
 *      close and a later call for a reopened session builds a fresh service.
 *
 * @vitest-environment node
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const handlerMap = new Map<string, (...args: unknown[]) => unknown>();

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
      handlerMap.set(channel, handler);
    },
    on: vi.fn(),
  },
  app: {
    getPath: vi.fn().mockReturnValue('/mock/userData'),
    getVersion: vi.fn().mockReturnValue('0.0.0'),
    on: vi.fn(),
  },
}));

const closeMock = vi.fn().mockResolvedValue(undefined);

vi.mock('@hairuibo/project-core', () => ({
  ProjectService: vi.fn().mockImplementation(() => ({})),
  ProjectSessionService: vi.fn().mockImplementation(() => ({
    open: vi.fn(),
    close: closeMock,
    switch: vi.fn(),
    getCurrentContext: vi.fn().mockReturnValue(null),
    getDb: vi.fn(),
  })),
  ProjectRegistryService: vi.fn().mockImplementation(() => ({
    updateRecentMetadata: vi.fn(),
  })),
  ProjectHealthService: vi.fn().mockImplementation(() => ({})),
  ProjectRebindService: vi.fn().mockImplementation(() => ({})),
  ProjectRelocateService: vi.fn().mockImplementation(() => ({})),
  ProjectDuplicateService: vi
    .fn()
    .mockImplementation(() => ({ registerCloneContributor: vi.fn() })),
  ProjectBackupService: vi.fn().mockImplementation(() => ({ registerBackupContributor: vi.fn() })),
  ProjectRestoreService: vi
    .fn()
    .mockImplementation(() => ({ registerRestoreContributor: vi.fn() })),
  ProjectExportService: vi.fn().mockImplementation(() => ({ registerExportContributor: vi.fn() })),
  ProjectImportService: vi.fn().mockImplementation(() => ({ registerImportContributor: vi.fn() })),
}));

vi.mock('@hairuibo/database', () => ({
  WorldMapAppService: vi.fn(),
  DatabaseClientFactory: vi.fn(),
  DatabaseClient: class {},
  MigrationRunner: vi.fn(),
  getMigrationsForScope: vi.fn().mockReturnValue([]),
  DATABASE_SCOPES: { GLOBAL: 'GLOBAL', PROJECT: 'PROJECT', APP_REGISTRY: 'APP_REGISTRY' },
}));

vi.mock('@hairuibo/database-entry-core', () => ({
  PlaceLocationCopyService: class {},
}));

vi.mock('@hairuibo/asset-core', () => ({ registerAssetContributors: vi.fn() }));
vi.mock('@hairuibo/character-core', () => ({ registerCharacterContributors: vi.fn() }));
vi.mock('@hairuibo/story-engine', () => ({ registerStoryContributors: vi.fn() }));
vi.mock('@hairuibo/screenplay-engine', () => ({ registerScreenplayContributors: vi.fn() }));
vi.mock('@hairuibo/location-core', () => ({ registerLocationContributors: vi.fn() }));

import { PROJECT_CHANNELS, WORLD_MAP_CHANNELS } from '@hairuibo/ipc-contracts';
import { registerProjectHandlers } from './project-handlers';
import { registerProjectCloseHook, notifyProjectClosed } from './project-close-hooks';
import { registerWorldMapHandlers, type WorldMapIpcDeps } from './world-map-handlers';

describe('project:close resource lifecycle', () => {
  beforeEach(() => {
    handlerMap.clear();
    closeMock.mockClear();
  });

  it('closing the project notifies every registered project-close hook exactly once', async () => {
    registerProjectHandlers();
    const hook = vi.fn();
    const unsubscribe = registerProjectCloseHook(hook);

    const closeHandler = handlerMap.get(PROJECT_CHANNELS.CLOSE);
    expect(closeHandler).toBeDefined();
    await closeHandler!({}, {});

    expect(closeMock).toHaveBeenCalledTimes(1);
    expect(hook).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('a throwing close hook does not break the close response or other hooks', async () => {
    registerProjectHandlers();
    const bad = vi.fn().mockImplementation(() => {
      throw new Error('dispose exploded');
    });
    const good = vi.fn();
    const offBad = registerProjectCloseHook(bad);
    const offGood = registerProjectCloseHook(good);

    const closeHandler = handlerMap.get(PROJECT_CHANNELS.CLOSE)!;
    await expect(closeHandler({}, {})).resolves.toBeUndefined();
    expect(bad).toHaveBeenCalledTimes(1);
    expect(good).toHaveBeenCalledTimes(1);
    offBad();
    offGood();
  });
});

describe('World Map runtime disposal on project close', () => {
  const ACTIVE = { projectId: 'proj-1', sessionId: 'session-1' };

  function makeApp() {
    return { dispose: vi.fn(), listWorldMaps: vi.fn().mockReturnValue([]) };
  }

  function setupWorldMap() {
    handlerMap.clear();
    const app = makeApp();
    const createApp = vi.fn().mockReturnValue(app);
    const deps: WorldMapIpcDeps = {
      getActiveProject: () => ACTIVE,
      getProjectDb: () => ({ id: 'db' }) as never,
      getGlobalDb: vi.fn(),
      createApp,
      isTrustedSender: () => true,
    };
    const teardown = registerWorldMapHandlers(deps);
    const call = (channel: string, request: unknown) =>
      handlerMap.get(channel)!({}, request) as Promise<unknown>;
    return { app, createApp, deps, teardown, call };
  }

  it('disposes the cached WorldMapAppService when the project is closed', async () => {
    const h = setupWorldMap();
    await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_LIST, { projectId: 'proj-1' });
    expect(h.createApp).toHaveBeenCalledTimes(1);
    expect(h.app.dispose).not.toHaveBeenCalled();

    notifyProjectClosed();

    expect(h.app.dispose).toHaveBeenCalledTimes(1);
    h.teardown();
  });

  it('reopening after close builds a clean service (no stale cached instance)', async () => {
    const h = setupWorldMap();
    await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_LIST, { projectId: 'proj-1' });
    expect(h.createApp).toHaveBeenCalledTimes(1);

    notifyProjectClosed(); // user closed the project

    // Reopen the SAME project/session: the cache was cleared, so a fresh service is built.
    await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_LIST, { projectId: 'proj-1' });
    expect(h.createApp).toHaveBeenCalledTimes(2);
    expect(h.app.dispose).toHaveBeenCalledTimes(1);
    h.teardown();
  });
});
