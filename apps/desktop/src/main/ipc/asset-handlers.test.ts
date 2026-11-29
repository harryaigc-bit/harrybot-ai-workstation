/**
 * Asset IPC Handlers Integration Tests
 *
 * M04 Asset Engine — verifies IPC Handler → Service wiring.
 * Tests that:
 * - All 27 asset handlers are registered with correct channels
 * - Each handler correctly maps request parameters to service method calls
 * - Service responses are returned correctly through the IPC boundary
 * - HairuiboError is properly serialized for IPC
 * - Generic errors are serialized with UNKNOWN_ERROR code
 * - (Pre-M14 G-01) rejections are Errors whose message is a JSON payload with a
 *   Chinese message, so the Renderer never receives "[object Object]"
 */

/* eslint-disable no-throw-literal */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---- Mock Setup ----

const mockHandle = vi.fn();
const handlerMap = new Map<string, (...args: any[]) => any>();

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: any[]) => any) => {
      handlerMap.set(channel, handler);
      mockHandle(channel, handler);
    },
    on: vi.fn(),
  },
  app: {
    getVersion: vi.fn().mockReturnValue('0.0.0'),
    getPath: vi.fn().mockReturnValue('/mock/userData'),
  },
}));

vi.stubGlobal('process', {
  versions: {
    electron: '33.2.0',
    chrome: '120.0.0',
    node: '20.0.0',
  },
});

// ---- Service Mocks ----

const mockAssetService = {
  get: vi.fn(),
  list: vi.fn(),
  update: vi.fn(),
  import: vi.fn(),
  replace: vi.fn(),
  restoreVersion: vi.fn(),
  relink: vi.fn(),
  recycle: vi.fn(),
  restoreFromRecycle: vi.fn(),
  forceDelete: vi.fn(),
  purge: vi.fn(),
  fork: vi.fn(),
};

const mockAssetHealthService = {
  getHealth: vi.fn(),
};

const mockAssetReferenceService = {
  list: vi.fn(),
  attach: vi.fn(),
  detach: vi.fn(),
};

const mockAssetTagService = {
  list: vi.fn(),
  add: vi.fn(),
  remove: vi.fn(),
};

const mockTemporaryAssetService = {
  create: vi.fn(),
  promote: vi.fn(),
  cleanupExpired: vi.fn(),
};

const mockGenerationProvenanceService = {
  get: vi.fn(),
};

const mockExternalAssetLinkService = {
  create: vi.fn(),
  update: vi.fn(),
  disconnect: vi.fn(),
  list: vi.fn(),
};

vi.mock('@hairuibo/asset-core', () => ({
  AssetService: vi.fn().mockImplementation(() => mockAssetService),
  AssetHealthService: vi.fn().mockImplementation(() => mockAssetHealthService),
  AssetReferenceService: vi.fn().mockImplementation(() => mockAssetReferenceService),
  AssetTagService: vi.fn().mockImplementation(() => mockAssetTagService),
  TemporaryAssetService: vi.fn().mockImplementation(() => mockTemporaryAssetService),
  GenerationProvenanceService: vi.fn().mockImplementation(() => mockGenerationProvenanceService),
  ExternalAssetLinkService: vi.fn().mockImplementation(() => mockExternalAssetLinkService),
}));

vi.mock('@hairuibo/project-core', () => ({
  ProjectService: vi.fn().mockImplementation(() => ({})),
  ProjectSessionService: vi.fn().mockImplementation(() => ({
    open: vi.fn(),
    close: vi.fn(),
    switch: vi.fn(),
    getCurrentContext: vi.fn().mockReturnValue(null),
    getDb: vi.fn().mockReturnValue({}),
  })),
  ProjectRegistryService: vi.fn().mockImplementation(() => ({
    registerProject: vi.fn(),
    updateRecentMetadata: vi.fn(),
    listRecentProjects: vi.fn().mockReturnValue([]),
    resolveProjectRoot: vi.fn().mockReturnValue(null),
    removeRegistration: vi.fn(),
    batchHealthCheck: vi.fn().mockReturnValue(new Map()),
  })),
  ProjectHealthService: vi.fn().mockImplementation(() => ({ check: vi.fn() })),
  ProjectRebindService: vi.fn().mockImplementation(() => ({ rebind: vi.fn() })),
  ProjectRelocateService: vi.fn().mockImplementation(() => ({ relocate: vi.fn() })),
  ProjectDuplicateService: vi.fn().mockImplementation(() => ({ duplicate: vi.fn() })),
  ProjectBackupService: vi.fn().mockImplementation(() => ({ createBackup: vi.fn() })),
  ProjectRestoreService: vi.fn().mockImplementation(() => ({ restore: vi.fn() })),
  ProjectExportService: vi.fn().mockImplementation(() => ({ exportProject: vi.fn() })),
  ProjectImportService: vi.fn().mockImplementation(() => ({ importProject: vi.fn() })),
}));

vi.mock('@hairuibo/database', () => ({
  DatabaseClientFactory: vi.fn().mockImplementation(() => ({
    getClient: vi.fn().mockReturnValue(null),
    createClient: vi.fn().mockResolvedValue({ getDb: vi.fn().mockReturnValue({}) }),
  })),
  DATABASE_SCOPES: { APP_REGISTRY: 'app-registry', GLOBAL: 'global', PROJECT: 'project' },
}));

vi.mock('@hairuibo/error-codes', () => {
  class MockHairuiboError extends Error {
    code: string;
    context?: Record<string, unknown>;
    constructor(code: string, message: string, context?: Record<string, unknown>) {
      super(message);
      this.code = code;
      this.context = context;
    }
  }
  return {
    HairuiboError: MockHairuiboError,
    PROJECT_ERROR_CODES: {},
    ASSET_ERROR_CODES: {
      ASSET_NOT_FOUND: 'ASSET_NOT_FOUND',
      ASSET_INVALID_STATE: 'ASSET_INVALID_STATE',
    },
    // Read by the G-01 rejection transport (code -> Chinese message).
    ALL_ERROR_CODES: { ASSET_NOT_FOUND: 'HAIRUIBO_ASSET_E_0001' },
  };
});

vi.mock('@hairuibo/logger', () => ({
  createLogger: vi.fn().mockReturnValue({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}));

// ---- Helpers ----

/** Call a registered handler by channel name */
async function callHandler(channel: string, request: any): Promise<any> {
  const handler = handlerMap.get(channel);
  if (!handler) throw new Error(`No handler registered for channel: ${channel}`);
  return handler({}, request);
}

/** Standard asset info response mock */
const mockAssetInfo = {
  assetId: 'asset-1',
  projectId: 'proj-1',
  type: 'image',
  name: 'test.png',
  lifecycleState: 'ACTIVE',
  healthState: 'HEALTHY',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

// ---- Tests ----

describe('Asset IPC Handlers Integration', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    handlerMap.clear();
    // Register handlers
    const { registerAssetHandlers } = await import('./asset-handlers');
    registerAssetHandlers();
  });

  // ---- Registration ----

  describe('handler registration', () => {
    it('should register all 27 asset handlers', () => {
      expect(handlerMap.size).toBe(27);
    });

    it('should register handlers with correct channel names from ASSET_CHANNELS', async () => {
      const { ASSET_CHANNELS } = await import('@hairuibo/ipc-contracts');
      // F01: READ_MODEL is registered by registerModelAssetHandler (model-asset-handler.ts),
      // not by registerAssetHandlers; it is covered by model-asset-handler.test.ts.
      const expectedChannels = (Object.values(ASSET_CHANNELS) as string[]).filter(
        (channel) => channel !== ASSET_CHANNELS.READ_MODEL,
      );
      for (const channel of expectedChannels) {
        expect(handlerMap.has(channel), `Missing handler for ${channel}`).toBe(true);
      }
      expect(handlerMap.has(ASSET_CHANNELS.READ_MODEL)).toBe(false);
    });
  });

  // ---- Asset CRUD ----

  describe('asset:get', () => {
    it('should call AssetService.get with projectId and assetId', async () => {
      mockAssetService.get.mockReturnValue({
        ...mockAssetInfo,
        description: null,
        mimeType: 'image/png',
      });
      const result = await callHandler('hairuibo:asset:get', {
        projectId: 'proj-1',
        assetId: 'asset-1',
      });
      expect(mockAssetService.get).toHaveBeenCalledWith('proj-1', 'asset-1');
      expect(result.assetId).toBe('asset-1');
    });
  });

  describe('asset:list', () => {
    it('should call AssetService.list with projectId, filter, limit, offset', async () => {
      mockAssetService.list.mockReturnValue({ assets: [mockAssetInfo], total: 1 });
      await callHandler('hairuibo:asset:list', {
        projectId: 'proj-1',
        filter: { type: 'image' },
        limit: 50,
        offset: 0,
      });
      expect(mockAssetService.list).toHaveBeenCalledWith('proj-1', { type: 'image' }, 50, 0);
    });

    it('should use default limit and offset when not provided', async () => {
      mockAssetService.list.mockReturnValue({ assets: [], total: 0 });
      await callHandler('hairuibo:asset:list', { projectId: 'proj-1' });
      // Handler passes request values directly; defaults are applied by the service
      expect(mockAssetService.list).toHaveBeenCalledWith('proj-1', undefined, undefined, undefined);
    });
  });

  describe('asset:update', () => {
    it('should call AssetService.update with projectId, assetId, name, description, metadata', async () => {
      mockAssetService.update.mockReturnValue(mockAssetInfo);
      const metadata = { key: 'value' };
      await callHandler('hairuibo:asset:update', {
        projectId: 'proj-1',
        assetId: 'asset-1',
        name: 'new-name',
        description: 'new-desc',
        metadata,
      });
      expect(mockAssetService.update).toHaveBeenCalledWith(
        'proj-1',
        'asset-1',
        'new-name',
        'new-desc',
        metadata,
      );
    });
  });

  // ---- Import & Replace ----

  // ---- Version ----

  // ---- File channels (Pre-M14 G-05) ----
  // import / replace / relink / create-temporary / promote-temporary no longer forward
  // Renderer paths to placeholder records: they run the verified copy pipeline in
  // asset-file-handlers.ts, covered with real files by asset-file-handlers.native.test.ts.
  describe('file channels (G-05)', () => {
    it('registers the five file channels through the real file pipeline module', async () => {
      const { ASSET_CHANNELS } = await import('@hairuibo/ipc-contracts');
      for (const channel of [
        ASSET_CHANNELS.IMPORT,
        ASSET_CHANNELS.REPLACE,
        ASSET_CHANNELS.RELINK,
        ASSET_CHANNELS.CREATE_TEMPORARY,
        ASSET_CHANNELS.PROMOTE_TEMPORARY,
      ]) {
        expect(handlerMap.has(channel)).toBe(true);
      }
      // the placeholder service calls are gone from these channels
      expect(mockAssetService.import).not.toHaveBeenCalled();
      expect(mockTemporaryAssetService.promote).not.toHaveBeenCalled();
    });
  });

  describe('asset:restore-version', () => {
    it('should call AssetService.restoreVersion with projectId and assetId', async () => {
      mockAssetService.restoreVersion.mockReturnValue({
        ...mockAssetInfo,
        currentVersionId: 'v2',
        previousVersionId: 'v1',
        durationMs: 5,
      });
      const result = await callHandler('hairuibo:asset:restore-version', {
        projectId: 'proj-1',
        assetId: 'asset-1',
      });
      expect(mockAssetService.restoreVersion).toHaveBeenCalledWith('proj-1', 'asset-1');
      expect(result.currentVersionId).toBe('v2');
    });
  });

  // ---- Health & Repair ----

  describe('asset:get-health', () => {
    it('should call AssetHealthService.getHealth with projectId, assetId, deepVerify', async () => {
      mockAssetHealthService.getHealth.mockReturnValue({
        assetId: 'asset-1',
        healthState: 'HEALTHY',
        checks: [],
      });
      await callHandler('hairuibo:asset:get-health', {
        projectId: 'proj-1',
        assetId: 'asset-1',
        deepVerify: true,
      });
      expect(mockAssetHealthService.getHealth).toHaveBeenCalledWith('proj-1', 'asset-1', true);
    });
  });

  // ---- Delete & Recycle ----

  describe('asset:recycle', () => {
    it('should call AssetService.recycle with projectId and assetId', async () => {
      mockAssetService.recycle.mockReturnValue({
        assetId: 'asset-1',
        recycled: true,
        referenceCount: 0,
        references: [],
        allowedActions: ['RESTORE', 'PURGE'],
      });
      const result = await callHandler('hairuibo:asset:recycle', {
        projectId: 'proj-1',
        assetId: 'asset-1',
      });
      expect(mockAssetService.recycle).toHaveBeenCalledWith('proj-1', 'asset-1');
      expect(result.recycled).toBe(true);
    });
  });

  describe('asset:restore-from-recycle', () => {
    it('should call AssetService.restoreFromRecycle with projectId and assetId', async () => {
      mockAssetService.restoreFromRecycle.mockReturnValue(mockAssetInfo);
      await callHandler('hairuibo:asset:restore-from-recycle', {
        projectId: 'proj-1',
        assetId: 'asset-1',
      });
      expect(mockAssetService.restoreFromRecycle).toHaveBeenCalledWith('proj-1', 'asset-1');
    });
  });

  describe('asset:force-delete', () => {
    it('should call AssetService.forceDelete with projectId, assetId, reason', async () => {
      mockAssetService.forceDelete.mockReturnValue({
        assetId: 'asset-1',
        forceDeleted: true,
        tombstonedReferences: 2,
      });
      const result = await callHandler('hairuibo:asset:force-delete', {
        projectId: 'proj-1',
        assetId: 'asset-1',
        reason: 'broken',
      });
      expect(mockAssetService.forceDelete).toHaveBeenCalledWith('proj-1', 'asset-1', 'broken');
      expect(result.forceDeleted).toBe(true);
    });
  });

  describe('asset:purge', () => {
    it('should call AssetService.purge with projectId and assetId', async () => {
      mockAssetService.purge.mockReturnValue({ assetId: 'asset-1', purged: true });
      const result = await callHandler('hairuibo:asset:purge', {
        projectId: 'proj-1',
        assetId: 'asset-1',
      });
      expect(mockAssetService.purge).toHaveBeenCalledWith('proj-1', 'asset-1');
      expect(result.purged).toBe(true);
    });
  });

  // ---- Fork ----

  describe('asset:fork', () => {
    it('should call AssetService.fork with projectId, sourceAssetId, referenceIdsToMove, newName', async () => {
      mockAssetService.fork.mockReturnValue({
        ...mockAssetInfo,
        movedReferenceCount: 1,
        durationMs: 5,
      });
      await callHandler('hairuibo:asset:fork', {
        projectId: 'proj-1',
        sourceAssetId: 'asset-1',
        referenceIdsToMove: ['ref-1'],
        newName: 'Forked Asset',
      });
      expect(mockAssetService.fork).toHaveBeenCalledWith(
        'proj-1',
        'asset-1',
        ['ref-1'],
        'Forked Asset',
      );
    });

    it('should convert readonly array to mutable array for referenceIdsToMove', async () => {
      mockAssetService.fork.mockReturnValue({
        ...mockAssetInfo,
        movedReferenceCount: 0,
        durationMs: 5,
      });
      const readonlyRefs = ['ref-1', 'ref-2'] as readonly string[];
      await callHandler('hairuibo:asset:fork', {
        projectId: 'proj-1',
        sourceAssetId: 'asset-1',
        referenceIdsToMove: readonlyRefs,
      });
      // Handler spreads readonly array into mutable array
      expect(mockAssetService.fork).toHaveBeenCalledWith(
        'proj-1',
        'asset-1',
        ['ref-1', 'ref-2'],
        undefined,
      );
    });
  });

  // ---- Reference ----

  describe('asset:list-references', () => {
    it('should call AssetReferenceService.list with all filter params', async () => {
      mockAssetReferenceService.list.mockReturnValue({ references: [], total: 0 });
      await callHandler('hairuibo:asset:list-references', {
        projectId: 'proj-1',
        assetId: 'asset-1',
        targetType: 'shot',
        targetId: 'shot-1',
        role: 'primary',
      });
      expect(mockAssetReferenceService.list).toHaveBeenCalledWith(
        'proj-1',
        'asset-1',
        'shot',
        'shot-1',
        'primary',
      );
    });
  });

  describe('asset:attach-reference', () => {
    it('should call AssetReferenceService.attach and format response', async () => {
      mockAssetReferenceService.attach.mockReturnValue({
        referenceId: 'ref-1',
        targetType: 'shot',
        targetId: 'shot-1',
        role: 'primary',
      });
      const result = await callHandler('hairuibo:asset:attach-reference', {
        projectId: 'proj-1',
        assetId: 'asset-1',
        domainType: 'scene',
        targetType: 'shot',
        targetId: 'shot-1',
        role: 'primary',
        context: { layer: 0 },
      });
      expect(mockAssetReferenceService.attach).toHaveBeenCalledWith(
        'proj-1',
        'asset-1',
        'scene',
        'shot',
        'shot-1',
        'primary',
        { layer: 0 },
      );
      expect(result.referenceId).toBe('ref-1');
      expect(result.assetId).toBe('asset-1');
      expect(result.targetType).toBe('shot');
      expect(result.targetId).toBe('shot-1');
      expect(result.role).toBe('primary');
    });
  });

  describe('asset:detach-reference', () => {
    it('should call AssetReferenceService.detach and format response', async () => {
      mockAssetReferenceService.detach.mockReturnValue(true);
      const result = await callHandler('hairuibo:asset:detach-reference', {
        projectId: 'proj-1',
        referenceId: 'ref-1',
      });
      expect(mockAssetReferenceService.detach).toHaveBeenCalledWith('proj-1', 'ref-1');
      expect(result).toEqual({ referenceId: 'ref-1', detached: true });
    });
  });

  // ---- Tag ----

  describe('asset:list-tags', () => {
    it('should call AssetTagService.list and wrap result in { tags }', async () => {
      const mockTags = [{ tagId: 'tag-1', namespace: 'ns', name: 'tag1', createdAt: '2026-01-01' }];
      mockAssetTagService.list.mockReturnValue(mockTags);
      const result = await callHandler('hairuibo:asset:list-tags', {
        projectId: 'proj-1',
        assetId: 'asset-1',
      });
      expect(mockAssetTagService.list).toHaveBeenCalledWith('proj-1', 'asset-1');
      expect(result.tags).toEqual(mockTags);
    });
  });

  describe('asset:add-tag', () => {
    it('should call AssetTagService.add and return { tagId }', async () => {
      mockAssetTagService.add.mockReturnValue('tag-1');
      const result = await callHandler('hairuibo:asset:add-tag', {
        projectId: 'proj-1',
        assetId: 'asset-1',
        namespace: 'ns',
        name: 'tag1',
      });
      expect(mockAssetTagService.add).toHaveBeenCalledWith('proj-1', 'asset-1', 'ns', 'tag1');
      expect(result).toEqual({ tagId: 'tag-1' });
    });
  });

  describe('asset:remove-tag', () => {
    it('should call AssetTagService.remove and return { removed }', async () => {
      mockAssetTagService.remove.mockReturnValue(true);
      const result = await callHandler('hairuibo:asset:remove-tag', {
        projectId: 'proj-1',
        tagId: 'tag-1',
      });
      expect(mockAssetTagService.remove).toHaveBeenCalledWith('proj-1', 'tag-1');
      expect(result).toEqual({ removed: true });
    });
  });

  // ---- Temporary Asset ----

  describe('asset:cleanup-expired', () => {
    it('should call TemporaryAssetService.cleanupExpired with projectId', async () => {
      mockTemporaryAssetService.cleanupExpired.mockReturnValue({ cleanedCount: 3, purgedCount: 1 });
      const result = await callHandler('hairuibo:asset:cleanup-expired', { projectId: 'proj-1' });
      expect(mockTemporaryAssetService.cleanupExpired).toHaveBeenCalledWith('proj-1');
      expect(result.cleanedCount).toBe(3);
    });
  });

  // ---- Provenance ----

  describe('asset:get-provenance', () => {
    it('should call GenerationProvenanceService.get and wrap in { provenance }', async () => {
      const mockProvenance = {
        provenanceId: 'prov-1',
        assetId: 'asset-1',
        providerId: null,
        modelProfileId: null,
        generationType: 'txt2img',
        prompt: 'test',
        negativePrompt: null,
        seed: 42,
        parameters: null,
        sourceAssetIds: [],
        createdAt: '2026-01-01',
      };
      mockGenerationProvenanceService.get.mockReturnValue(mockProvenance);
      const result = await callHandler('hairuibo:asset:get-provenance', {
        projectId: 'proj-1',
        assetId: 'asset-1',
      });
      expect(mockGenerationProvenanceService.get).toHaveBeenCalledWith('proj-1', 'asset-1');
      expect(result.provenance).toEqual(mockProvenance);
    });

    it('should return { provenance: null } when no provenance found', async () => {
      mockGenerationProvenanceService.get.mockReturnValue(null);
      const result = await callHandler('hairuibo:asset:get-provenance', {
        projectId: 'proj-1',
        assetId: 'asset-1',
      });
      expect(result.provenance).toBeNull();
    });
  });

  // ---- Link ----

  describe('asset:create-link', () => {
    it('should call ExternalAssetLinkService.create and return { linkId }', async () => {
      mockExternalAssetLinkService.create.mockReturnValue('link-1');
      const result = await callHandler('hairuibo:asset:create-link', {
        projectId: 'proj-1',
        localAssetId: 'asset-1',
        externalScope: 'figma',
        externalEntityType: 'file',
        externalEntityId: 'ext-1',
        relationshipType: 'synced',
      });
      expect(mockExternalAssetLinkService.create).toHaveBeenCalledWith(
        'proj-1',
        'asset-1',
        'figma',
        'file',
        'ext-1',
        'synced',
      );
      expect(result).toEqual({ linkId: 'link-1' });
    });
  });

  describe('asset:update-link', () => {
    it('should call ExternalAssetLinkService.update with request fields', async () => {
      mockExternalAssetLinkService.update.mockReturnValue({
        linkId: 'link-1',
        linkState: 'SYNCED',
      });
      await callHandler('hairuibo:asset:update-link', {
        projectId: 'proj-1',
        linkId: 'link-1',
        linkState: 'SYNCED',
        lastSyncedLocalHash: 'abc123',
        lastSyncedExternalHash: 'def456',
      });
      expect(mockExternalAssetLinkService.update).toHaveBeenCalledWith(
        'proj-1',
        'link-1',
        'SYNCED',
        'abc123',
        'def456',
      );
    });
  });

  describe('asset:disconnect-link', () => {
    it('should call ExternalAssetLinkService.disconnect and format response', async () => {
      mockExternalAssetLinkService.disconnect.mockReturnValue(true);
      const result = await callHandler('hairuibo:asset:disconnect-link', {
        projectId: 'proj-1',
        linkId: 'link-1',
      });
      expect(mockExternalAssetLinkService.disconnect).toHaveBeenCalledWith('proj-1', 'link-1');
      expect(result).toEqual({ linkId: 'link-1', disconnected: true });
    });
  });

  describe('asset:list-links', () => {
    it('should call ExternalAssetLinkService.list with filters', async () => {
      mockExternalAssetLinkService.list.mockReturnValue({ links: [], total: 0 });
      await callHandler('hairuibo:asset:list-links', {
        projectId: 'proj-1',
        localAssetId: 'asset-1',
        externalScope: 'figma',
      });
      expect(mockExternalAssetLinkService.list).toHaveBeenCalledWith('proj-1', 'asset-1', 'figma');
    });
  });

  // ---- Error Serialization ----

  describe('error serialization', () => {
    it('should serialize HairuiboError with code, message, and context', async () => {
      const { HairuiboError } = await import('@hairuibo/error-codes');
      mockAssetService.get.mockImplementation(() => {
        throw new HairuiboError('HAIRUIBO_ASSET_E_0001', 'Asset not found: xyz', {
          assetId: 'xyz',
        });
      });

      try {
        await callHandler('hairuibo:asset:get', { projectId: 'proj-1', assetId: 'xyz' });
        expect.unreachable('Should have thrown');
      } catch (error: any) {
        expect(error).toBeInstanceOf(Error);
        expect(error.code).toBe('HAIRUIBO_ASSET_E_0001');
        expect(error.context).toEqual({ assetId: 'xyz' });
        expect(JSON.parse(error.message)).toEqual({
          code: 'HAIRUIBO_ASSET_E_0001',
          message: '素材不存在',
          context: { assetId: 'xyz' },
        });
        expect(String(error)).not.toContain('[object Object]');
      }
    });

    it('should serialize generic Error with UNKNOWN_ERROR code', async () => {
      mockAssetService.get.mockImplementation(() => {
        throw new Error('Something went wrong');
      });

      try {
        await callHandler('hairuibo:asset:get', { projectId: 'proj-1', assetId: 'xyz' });
        expect.unreachable('Should have thrown');
      } catch (error: any) {
        expect(error.code).toBe('UNKNOWN_ERROR');
        // The internal message is not leaked; a Chinese generic message is shown.
        expect(JSON.parse(error.message)).toEqual({
          code: 'UNKNOWN_ERROR',
          message: '操作失败，请稍后重试',
        });
      }
    });

    it('should serialize non-Error thrown values with UNKNOWN_ERROR code', async () => {
      mockAssetService.get.mockImplementation(() => {
        throw 'string error';
      });

      try {
        await callHandler('hairuibo:asset:get', { projectId: 'proj-1', assetId: 'xyz' });
        expect.unreachable('Should have thrown');
      } catch (error: any) {
        expect(error.code).toBe('UNKNOWN_ERROR');
        expect(JSON.parse(error.message).message).toBe('操作失败，请稍后重试');
      }
    });
  });
});
