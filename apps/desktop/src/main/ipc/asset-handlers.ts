/**
 * Asset IPC Handlers
 *
 * M04 Asset Engine — registers all hairuibo:asset:* IPC handlers.
 * Bridges the Renderer process to Asset Core services.
 *
 * Architecture:
 * - Each handler gets the project DB from the current session
 * - Services are instantiated per-request with the current DB
 * - Errors are serialized for IPC boundary crossing
 * - The five file channels (import, replace, relink, create/promote temporary) live in
 *   asset-file-handlers.ts: real verified copies, native dialog, sender / read-only checks.
 */

import { legacyIpcMain as ipcMain } from './legacy-ipc-boundary';
import { ASSET_CHANNELS, toIpcRejection } from '@hairuibo/ipc-contracts';
import type {
  AssetGetRequest,
  AssetListRequest,
  AssetUpdateRequest,
  AssetRestoreVersionRequest,
  AssetGetHealthRequest,
  AssetRecycleRequest,
  AssetRestoreFromRecycleRequest,
  AssetForceDeleteRequest,
  AssetPurgeRequest,
  AssetForkRequest,
  AssetListReferencesRequest,
  AssetAttachReferenceRequest,
  AssetDetachReferenceRequest,
  AssetListTagsRequest,
  AssetAddTagRequest,
  AssetRemoveTagRequest,
  AssetCleanupExpiredRequest,
  AssetGetProvenanceRequest,
  AssetCreateLinkRequest,
  AssetUpdateLinkRequest,
  AssetDisconnectLinkRequest,
  AssetListLinksRequest,
} from '@hairuibo/ipc-contracts';
import {
  AssetService,
  AssetHealthService,
  AssetReferenceService,
  AssetTagService,
  TemporaryAssetService,
  GenerationProvenanceService,
  ExternalAssetLinkService,
} from '@hairuibo/asset-core';
import { ProjectSessionService } from '@hairuibo/project-core';
import { getSharedProjectSession } from './project-session-access';
import { registerAssetFileHandlers } from './asset-file-handlers';

// ---- Context ----

/**
 * Holds DB access for Asset IPC handlers. The session is the single shared
 * main-process instance owned by project-session-access.ts, so asset handlers see
 * the same project the user opened/closed via the Project handlers (no private
 * ProjectSessionService duplicate).
 */
class AssetIpcContext {
  get sessionService(): ProjectSessionService {
    return getSharedProjectSession();
  }

  /** Get the current project database */
  getProjectDb(): ReturnType<ProjectSessionService['getDb']> {
    return this.sessionService.getDb();
  }
}

/** Singleton context for asset IPC handlers */
const ctx = new AssetIpcContext();

// ---- Handler Registration ----

/**
 * Register all asset:* IPC handlers.
 * Called once during app initialization by registerIpcHandlers().
 */
export function registerAssetHandlers(): void {
  // ---- CRUD ----

  ipcMain.handle(ASSET_CHANNELS.GET, async (_event, request: AssetGetRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new AssetService(db);
      return service.get(request.projectId, request.assetId);
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(ASSET_CHANNELS.LIST, async (_event, request: AssetListRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new AssetService(db);
      return service.list(request.projectId, request.filter, request.limit, request.offset);
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(ASSET_CHANNELS.UPDATE, async (_event, request: AssetUpdateRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new AssetService(db);
      return service.update(
        request.projectId,
        request.assetId,
        request.name,
        request.description,
        request.metadata,
      );
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  // ---- Import / replace / relink: real file pipeline in asset-file-handlers.ts (G-05) ----
  registerAssetFileHandlers();

  // ---- Version ----

  ipcMain.handle(
    ASSET_CHANNELS.RESTORE_VERSION,
    async (_event, request: AssetRestoreVersionRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new AssetService(db);
        return service.restoreVersion(request.projectId, request.assetId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ---- Health & Repair ----

  ipcMain.handle(ASSET_CHANNELS.GET_HEALTH, async (_event, request: AssetGetHealthRequest) => {
    try {
      const db = ctx.getProjectDb();
      // Pre-M14 G-05: project-relative storage paths resolve against the open project root
      const projectRoot = ctx.sessionService.getCurrentContext()?.projectRoot;
      const service = new AssetHealthService(
        db,
        undefined,
        projectRoot !== undefined ? { projectRoot } : {},
      );
      return service.getHealth(request.projectId, request.assetId, request.deepVerify);
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  // ---- Delete & Recycle ----

  ipcMain.handle(ASSET_CHANNELS.RECYCLE, async (_event, request: AssetRecycleRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new AssetService(db);
      return service.recycle(request.projectId, request.assetId);
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(
    ASSET_CHANNELS.RESTORE_FROM_RECYCLE,
    async (_event, request: AssetRestoreFromRecycleRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new AssetService(db);
        return service.restoreFromRecycle(request.projectId, request.assetId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(ASSET_CHANNELS.FORCE_DELETE, async (_event, request: AssetForceDeleteRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new AssetService(db);
      return service.forceDelete(request.projectId, request.assetId, request.reason);
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(ASSET_CHANNELS.PURGE, async (_event, request: AssetPurgeRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new AssetService(db);
      return service.purge(request.projectId, request.assetId);
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  // ---- Fork ----

  ipcMain.handle(ASSET_CHANNELS.FORK, async (_event, request: AssetForkRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new AssetService(db);
      return service.fork(
        request.projectId,
        request.sourceAssetId,
        [...request.referenceIdsToMove],
        request.newName,
      );
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  // ---- Reference ----

  ipcMain.handle(
    ASSET_CHANNELS.LIST_REFERENCES,
    async (_event, request: AssetListReferencesRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new AssetReferenceService(db);
        return service.list(
          request.projectId,
          request.assetId,
          request.targetType,
          request.targetId,
          request.role,
        );
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    ASSET_CHANNELS.ATTACH_REFERENCE,
    async (_event, request: AssetAttachReferenceRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new AssetReferenceService(db);
        const result = service.attach(
          request.projectId,
          request.assetId,
          request.domainType,
          request.targetType,
          request.targetId,
          request.role,
          request.context,
        );
        return {
          referenceId: result.referenceId,
          assetId: request.assetId,
          targetType: result.targetType,
          targetId: result.targetId,
          role: result.role,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    ASSET_CHANNELS.DETACH_REFERENCE,
    async (_event, request: AssetDetachReferenceRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new AssetReferenceService(db);
        const detached = service.detach(request.projectId, request.referenceId);
        return { referenceId: request.referenceId, detached };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ---- Tag ----

  ipcMain.handle(ASSET_CHANNELS.LIST_TAGS, async (_event, request: AssetListTagsRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new AssetTagService(db);
      const tags = service.list(request.projectId, request.assetId);
      return { tags };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(ASSET_CHANNELS.ADD_TAG, async (_event, request: AssetAddTagRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new AssetTagService(db);
      const tagId = service.add(
        request.projectId,
        request.assetId,
        request.namespace,
        request.name,
      );
      return { tagId };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(ASSET_CHANNELS.REMOVE_TAG, async (_event, request: AssetRemoveTagRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new AssetTagService(db);
      const removed = service.remove(request.projectId, request.tagId);
      return { removed };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  // ---- Temporary Asset (create / promote: asset-file-handlers.ts) ----

  ipcMain.handle(
    ASSET_CHANNELS.CLEANUP_EXPIRED,
    async (_event, request: AssetCleanupExpiredRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new TemporaryAssetService(db);
        return service.cleanupExpired(request.projectId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ---- Provenance ----

  ipcMain.handle(
    ASSET_CHANNELS.GET_PROVENANCE,
    async (_event, request: AssetGetProvenanceRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new GenerationProvenanceService(db);
        const provenance = service.get(request.projectId, request.assetId);
        return { provenance };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ---- Link ----

  ipcMain.handle(ASSET_CHANNELS.CREATE_LINK, async (_event, request: AssetCreateLinkRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new ExternalAssetLinkService(db);
      const linkId = service.create(
        request.projectId,
        request.localAssetId,
        request.externalScope,
        request.externalEntityType,
        request.externalEntityId,
        request.relationshipType,
      );
      return { linkId };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(ASSET_CHANNELS.UPDATE_LINK, async (_event, request: AssetUpdateLinkRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new ExternalAssetLinkService(db);
      return service.update(
        request.projectId,
        request.linkId,
        request.linkState,
        request.lastSyncedLocalHash,
        request.lastSyncedExternalHash,
      );
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(
    ASSET_CHANNELS.DISCONNECT_LINK,
    async (_event, request: AssetDisconnectLinkRequest) => {
      try {
        const db = ctx.getProjectDb();
        const service = new ExternalAssetLinkService(db);
        const disconnected = service.disconnect(request.projectId, request.linkId);
        return { linkId: request.linkId, disconnected };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(ASSET_CHANNELS.LIST_LINKS, async (_event, request: AssetListLinksRequest) => {
    try {
      const db = ctx.getProjectDb();
      const service = new ExternalAssetLinkService(db);
      return service.list(request.projectId, request.localAssetId, request.externalScope);
    } catch (error) {
      throw toIpcRejection(error);
    }
  });
}
