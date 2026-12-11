import { legacyIpcMain as ipcMain } from './legacy-ipc-boundary';
import { ASSET_CHANNELS, GENERAL_LIBRARY_PROJECT_ID, toIpcRejection } from '@hairuibo/ipc-contracts';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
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
import { getGeneralLibrary } from './general-library';
import { registerAssetFileHandlers } from './asset-file-handlers';
class AssetIpcContext {
  get sessionService(): ProjectSessionService {
    return getSharedProjectSession();
  }
  getProjectDb(): ReturnType<ProjectSessionService['getDb']> {
    return this.sessionService.getDb();
  }
}
const ctx = new AssetIpcContext();
function assertWritableAssetProject(
  context: AssetIpcContext,
  requestProjectId: string,
): ReturnType<ProjectSessionService['getDb']> {
  if (requestProjectId === GENERAL_LIBRARY_PROJECT_ID) {
    return getGeneralLibrary().db;
  }
  const active = context.sessionService.getCurrentContext();
  if (!active) {
    throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_NOT_OPEN, '请先打开目标项目。');
  }
  if (active.projectId !== requestProjectId) {
    throw new HairuiboError(
      PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
      'PROJECT_SESSION_MISMATCH: 当前打开项目与请求项目不一致。',
    );
  }
  if (active.readOnly) {
    throw new HairuiboError(
      PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE,
      '当前项目以只读方式打开，不能修改。',
    );
  }
  return context.getProjectDb();
}
export function registerAssetHandlers(): void {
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
      const db = assertWritableAssetProject(ctx, request.projectId);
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
  registerAssetFileHandlers();
  ipcMain.handle(
    ASSET_CHANNELS.RESTORE_VERSION,
    async (_event, request: AssetRestoreVersionRequest) => {
      try {
        const db = assertWritableAssetProject(ctx, request.projectId);
        const service = new AssetService(db);
        return service.restoreVersion(request.projectId, request.assetId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(ASSET_CHANNELS.GET_HEALTH, async (_event, request: AssetGetHealthRequest) => {
    try {
      const db = ctx.getProjectDb();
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
  ipcMain.handle(ASSET_CHANNELS.RECYCLE, async (_event, request: AssetRecycleRequest) => {
    try {
      const db = assertWritableAssetProject(ctx, request.projectId);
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
        const db = assertWritableAssetProject(ctx, request.projectId);
        const service = new AssetService(db);
        return service.restoreFromRecycle(request.projectId, request.assetId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(ASSET_CHANNELS.FORCE_DELETE, async (_event, request: AssetForceDeleteRequest) => {
    try {
      const db = assertWritableAssetProject(ctx, request.projectId);
      const service = new AssetService(db);
      return service.forceDelete(request.projectId, request.assetId, request.reason);
    } catch (error) {
      throw toIpcRejection(error);
    }
  });
  ipcMain.handle(ASSET_CHANNELS.PURGE, async (_event, request: AssetPurgeRequest) => {
    try {
      const db = assertWritableAssetProject(ctx, request.projectId);
      const service = new AssetService(db);
      return service.purge(request.projectId, request.assetId);
    } catch (error) {
      throw toIpcRejection(error);
    }
  });
  ipcMain.handle(ASSET_CHANNELS.FORK, async (_event, request: AssetForkRequest) => {
    try {
      const db = assertWritableAssetProject(ctx, request.projectId);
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
        const db = assertWritableAssetProject(ctx, request.projectId);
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
        const db = assertWritableAssetProject(ctx, request.projectId);
        const service = new AssetReferenceService(db);
        const detached = service.detach(request.projectId, request.referenceId);
        return { referenceId: request.referenceId, detached };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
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
      const db = assertWritableAssetProject(ctx, request.projectId);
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
      const db = assertWritableAssetProject(ctx, request.projectId);
      const service = new AssetTagService(db);
      const removed = service.remove(request.projectId, request.tagId);
      return { removed };
    } catch (error) {
      throw toIpcRejection(error);
    }
  });
  ipcMain.handle(
    ASSET_CHANNELS.CLEANUP_EXPIRED,
    async (_event, request: AssetCleanupExpiredRequest) => {
      try {
        const db = assertWritableAssetProject(ctx, request.projectId);
        const service = new TemporaryAssetService(db);
        return service.cleanupExpired(request.projectId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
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
  ipcMain.handle(ASSET_CHANNELS.CREATE_LINK, async (_event, request: AssetCreateLinkRequest) => {
    try {
      const db = assertWritableAssetProject(ctx, request.projectId);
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
      const db = assertWritableAssetProject(ctx, request.projectId);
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
        const db = assertWritableAssetProject(ctx, request.projectId);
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
