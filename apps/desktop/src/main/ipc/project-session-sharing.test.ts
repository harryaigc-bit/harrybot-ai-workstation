/**
 * F01 Head Preview — shared Project session regression test.
 *
 * Before F01 the Asset IPC context lazily created its own ProjectSessionService, so Asset
 * handlers could never see the project opened through the Project handlers. The fix passes
 * the Project handlers' session into the Asset and read-model handlers. These tests pin that
 * wiring without changing the Project session lifecycle.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const handlerMap = new Map<string, (...args: unknown[]) => unknown>();
const APP_SENDER = vi.hoisted(() => ({ id: 'app-window' }));

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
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

interface FakeSession {
  getCurrentContext: ReturnType<typeof vi.fn>;
  getDb: ReturnType<typeof vi.fn>;
  open: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  switch: ReturnType<typeof vi.fn>;
}

const sessions: FakeSession[] = [];
const projectDb = { name: 'project-db' };
const assetServiceDbs: unknown[] = [];
const assetGet = vi.fn();

vi.mock('@hairuibo/project-core', () => {
  const service = (): Record<string, unknown> => ({});
  return {
    ProjectSessionService: vi.fn().mockImplementation(() => {
      const session: FakeSession = {
        getCurrentContext: vi.fn().mockReturnValue(null),
        getDb: vi.fn().mockReturnValue(projectDb),
        open: vi.fn(),
        close: vi.fn(),
        switch: vi.fn(),
      };
      sessions.push(session);
      return session;
    }),
    ProjectService: vi.fn().mockImplementation(service),
    ProjectRegistryService: vi.fn().mockImplementation(service),
    ProjectHealthService: vi.fn().mockImplementation(service),
    ProjectRebindService: vi.fn().mockImplementation(service),
    ProjectRelocateService: vi.fn().mockImplementation(service),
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

vi.mock('@hairuibo/asset-core', () => {
  const service = (): Record<string, unknown> => ({});
  return {
    AssetService: vi.fn().mockImplementation((db: unknown) => {
      assetServiceDbs.push(db);
      return { get: assetGet };
    }),
    AssetHealthService: vi.fn().mockImplementation(service),
    AssetReferenceService: vi.fn().mockImplementation(service),
    AssetTagService: vi.fn().mockImplementation(service),
    TemporaryAssetService: vi.fn().mockImplementation(service),
    GenerationProvenanceService: vi.fn().mockImplementation(service),
    ExternalAssetLinkService: vi.fn().mockImplementation(service),
    registerAssetContributors: vi.fn(),
  };
});

vi.mock('@hairuibo/character-core', () => ({ registerCharacterContributors: vi.fn() }));
vi.mock('@hairuibo/story-engine', () => ({ registerStoryContributors: vi.fn() }));
vi.mock('@hairuibo/location-core', () => ({ registerLocationContributors: vi.fn() }));
vi.mock('@hairuibo/screenplay-engine', () => ({ registerScreenplayContributors: vi.fn() }));
vi.mock('@hairuibo/database', () => ({
  DatabaseClientFactory: vi.fn().mockImplementation(() => ({
    getClient: vi.fn().mockReturnValue(null),
    createClient: vi.fn().mockResolvedValue({ getDb: vi.fn().mockReturnValue({}) }),
  })),
  DATABASE_SCOPES: { APP_REGISTRY: 'app-registry', GLOBAL: 'global', PROJECT: 'project' },
}));

// Unrelated domains are out of scope for this regression test.
vi.mock('./character-handlers', () => ({ registerCharacterHandlers: vi.fn() }));
// M14 domains are out of scope for this regression test as well.
vi.mock('./world-map-handlers', () => ({ registerWorldMapHandlers: () => vi.fn() }));
vi.mock('./prompt-handlers', () => ({ registerPromptHandlers: () => vi.fn() }));
vi.mock('./portfolio-handlers', () => ({ registerPortfolioHandlers: () => vi.fn() }));
vi.mock('./workflow-handlers', () => ({ registerWorkflowHandlers: () => vi.fn() }));
vi.mock('./settings-handlers', () => ({ registerSettingsHandlers: () => vi.fn() }));
vi.mock('./screenplay-handlers', () => ({ registerScreenplayHandlers: () => vi.fn() }));
vi.mock('./character-relation-handlers', () => ({
  registerCharacterRelationHandlers: () => vi.fn(),
}));
vi.mock('./story-profile-handlers', () => ({ registerStoryProfileHandlers: () => vi.fn() }));
vi.mock('./work-handlers', () => ({ registerWorkHandlers: () => vi.fn() }));
vi.mock('./writing-handlers', () => ({ registerWritingHandlers: () => vi.fn() }));
vi.mock('./workspace-handlers', () => ({ registerWorkspaceHandlers: () => vi.fn() }));
vi.mock('./asset-version-bytes-handlers', () => ({
  registerAssetVersionBytesHandlers: () => vi.fn(),
}));
vi.mock('./library-handlers', () => ({ registerLibraryHandlers: () => vi.fn() }));
vi.mock('./story-handlers', () => ({ registerStoryHandlers: vi.fn() }));
vi.mock('./database-entry-handlers', () => ({ registerDatabaseEntryHandlers: vi.fn() }));
vi.mock('./facs-knowledge-handlers', () => ({ registerFacsKnowledgeHandlers: vi.fn() }));
vi.mock('./expression-authoring-handlers', () => ({
  registerExpressionAuthoringHandlers: vi.fn(),
}));

const ASSET_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const CONTEXT = {
  projectId: 'project-1',
  projectRoot: '/projects/one',
  projectDbPath: '/projects/one/project.db',
  openedAt: '2026-09-29T00:00:00.000Z',
  projectFormatVersion: 1,
  sessionId: 'session-1',
  readOnly: false,
};

async function invoke(channel: string, request?: unknown): Promise<unknown> {
  const handler = handlerMap.get(channel);
  if (!handler) {
    throw new Error(`Handler not registered: ${channel}`);
  }
  return handler({ sender: APP_SENDER }, request);
}

describe('Project session shared with Asset handlers', () => {
  beforeEach(() => {
    vi.resetModules();
    handlerMap.clear();
    sessions.length = 0;
    assetServiceDbs.length = 0;
    assetGet.mockReset();
  });

  it('creates exactly one ProjectSessionService for Project, Asset and read-model handlers', async () => {
    const { registerIpcHandlers } = await import('./handlers');
    registerIpcHandlers();

    expect(handlerMap.has('hairuibo:project:get-current-context')).toBe(true);
    expect(handlerMap.has('hairuibo:asset:get')).toBe(true);
    expect(handlerMap.has('hairuibo:asset:read-model')).toBe(true);

    // M14 legacy boundary: a request naming a project needs that project to be open on THE session.
    sessions[0]!.getCurrentContext.mockReturnValue(CONTEXT);
    await invoke('hairuibo:project:get-current-context');
    assetGet.mockReturnValue({ assetId: ASSET_ID });
    await invoke('hairuibo:asset:get', { projectId: CONTEXT.projectId, assetId: ASSET_ID });
    await invoke('hairuibo:asset:read-model', { assetId: ASSET_ID });

    expect(sessions).toHaveLength(1);
  });

  it('lets Asset handlers use the project opened through the Project session', async () => {
    const { registerIpcHandlers } = await import('./handlers');
    registerIpcHandlers();
    const [session] = sessions;
    session!.getCurrentContext.mockReturnValue(CONTEXT);

    // Existing Project handler behavior is unchanged.
    expect(await invoke('hairuibo:project:get-current-project-id')).toBe(CONTEXT.projectId);
    expect(await invoke('hairuibo:project:get-current-context')).toEqual(CONTEXT);

    // Asset CRUD reads the DB of that same session.
    assetGet.mockReturnValue({ assetId: ASSET_ID });
    await invoke('hairuibo:asset:get', { projectId: CONTEXT.projectId, assetId: ASSET_ID });
    expect(assetServiceDbs).toEqual([projectDb]);
    expect(session!.getDb).toHaveBeenCalled();

    // read-model resolves the Asset in the current project of that same session.
    assetGet.mockReturnValue({
      storagePath: 'assets/head.txt',
      lifecycleState: 'ACTIVE',
      deletedAt: null,
    });
    const result = await invoke('hairuibo:asset:read-model', { assetId: ASSET_ID });
    expect(result).toEqual({ status: 'unsupported-asset' });
    expect(assetGet).toHaveBeenLastCalledWith(CONTEXT.projectId, ASSET_ID);
  });

  it('reports missing-asset for read-model while no project is open', async () => {
    const { registerIpcHandlers } = await import('./handlers');
    registerIpcHandlers();
    expect(await invoke('hairuibo:asset:read-model', { assetId: ASSET_ID })).toEqual({
      status: 'missing-asset',
    });
    expect(assetGet).not.toHaveBeenCalled();
  });
});
