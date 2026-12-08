import { legacyIpcMain as ipcMain } from './legacy-ipc-boundary';
import {
  DATABASE_ENTRY_CHANNELS,
  LOCATION_CHANNELS,
  toIpcRejection,
} from '@hairuibo/ipc-contracts';
import type { DbEntryCreateRequest, DbEntryUpdateRequest, FacsUnitListRequest, ExpressionListRequest, ExpressionCreateRequest, ExpressionUpdateRequest, ExpressionDeleteRequest, FacsExtensionSetDeleteGuardRequest, CharacterExpressionListRequest, CharacterExpressionBindRequest, CharacterExpressionUnbindRequest, CharacterExpressionSetDefaultRequest, CharacterExpressionUpdateReferenceRequest, CharacterExpressionRefreshSyncRequest, ActionListRequest, ActionCreateRequest, ActionUpdateRequest, ActionSequenceCreateRequest, ActionPhaseCreateRequest, DialogueCaseGetByEntryIdRequest, DialogueGetTimelineRequest, GlobalSceneTemplateListRequest, GlobalSceneTemplateCreateRequest, GlobalSceneTemplateUpdateRequest, GlobalSceneTemplateCopyToProjectRequest, DbEntryBindToProjectRequest, DbEntryUnbindFromProjectRequest, DbEntryDeleteGuardRequest, DbEntryCopyToProjectRequest, DbEntryRefreshBindingStateRequest, DbEntryForkBindingRequest, DbEntryUpdateFromSourceRequest, LocationCreateRequest, SceneLocationBindRequest, LocationAssetBindRequest, WorkScopeGetEntryWithAssetRefsRequest, WorkScopeCopyRequest, WorkScopeCompareBindingRequest, WorkScopeListBindingsRequest, SyncResolveStatusRequest, SyncExecuteDecisionRequest } from '@hairuibo/ipc-contracts';
import { DatabaseEntryService, DatabaseEntryAssetService, DatabaseBindingService, SceneTemplateCopyService, FACSExtensionService, CharacterExpressionService, ActionService, ActionSequenceService, DialogueCaseService, WorkScopeBindingService, ExplicitSyncService, initializeGlobalDatabase } from '@hairuibo/database-entry-core';
import type { DatabaseEntrySourceIdentity, WorkScopeRef, BindingStatus } from '@hairuibo/shared-types';
import { ProjectSessionService } from '@hairuibo/project-core';
import { StoryService } from '@hairuibo/story-engine';
import { AssetReferenceService } from '@hairuibo/asset-core';
import { type DatabaseClient, LocationService } from '@hairuibo/database';
import {
  HairuiboError,
  PROJECT_ERROR_CODES,
  DATABASE_ENTRY_ERROR_CODES,
} from '@hairuibo/error-codes';
import {
  getSharedProjectSession,
  getGlobalDatabase,
  setGlobalDatabaseInitializer,
} from './project-session-access';
class DatabaseEntryIpcContext {
  getGlobalDb(): Promise<ReturnType<DatabaseClient['getDb']>> {
    return getGlobalDatabase();
  }
  getProjectDb(): ReturnType<DatabaseClient['getDb']> {
    return getSharedProjectSession().getDb();
  }
  getWritableProjectDb(): ReturnType<DatabaseClient['getDb']> {
    if (getSharedProjectSession().getCurrentContext()?.readOnly)
      throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE, '当前项目以只读方式打开，不能修改');
    return this.getProjectDb();
  }
  get sessionService(): ProjectSessionService {
    return getSharedProjectSession();
  }
}
const ctx = new DatabaseEntryIpcContext();
export function getSharedGlobalDb(): Promise<ReturnType<DatabaseClient['getDb']>> {
  return ctx.getGlobalDb();
}
export function registerDatabaseEntryHandlers(): void {
  setGlobalDatabaseInitializer((db) => {
    const init = initializeGlobalDatabase(db);
    if (init.canonicalFacs.status === 'SEED_FAILED') {
      console.error('[GlobalDatabase] Canonical FACS seed failed:', init.canonicalFacs);
    }
  });
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_CREATE,
    async (_event, request: DbEntryCreateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        if (request.isBuiltIn || request.sourceIdentity === 'OFFICIAL') {
          throw new HairuiboError(DATABASE_ENTRY_ERROR_CODES.DELETE_GUARD_BUILTIN_PROTECTED,
            '普通编辑操作不能创建内置或官方条目。');
        }
        return service.createEntry({
          category: request.category,
          name: request.name,
          description: request.description,
          contentJson: request.contentJson,
          sourceIdentity: request.sourceIdentity as DatabaseEntrySourceIdentity | undefined,
          sourceType: request.sourceType,
          sourceVersion: request.sourceVersion,
          sourceFingerprint: request.sourceFingerprint,
          isBuiltIn: request.isBuiltIn,
          sortOrder: request.sortOrder,
          metadata: request.metadata,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_UPDATE,
    async (_event, request: DbEntryUpdateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        return service.updateEntry(request.id, {
          category: request.category,
          name: request.name,
          description: request.description,
          contentJson: request.contentJson,
          sourceIdentity: (request.sourceIdentity ?? undefined) as
            DatabaseEntrySourceIdentity | undefined,
          sourceType: request.sourceType ?? undefined,
          sourceVersion: request.sourceVersion ?? undefined,
          sourceFingerprint: request.sourceFingerprint ?? undefined,
          isBuiltIn: request.isBuiltIn,
          sortOrder: request.sortOrder,
          metadata: request.metadata ?? undefined,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_UNIT_LIST,
    async (_event, request: FacsUnitListRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        if (request.muscleGroup) {
          return service.getFACSUnitsByMuscleGroup(request.muscleGroup);
        }
        return service.listFACSUnits();
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_LIST,
    async (_event, request: ExpressionListRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        if (request.category) {
          return service.getExpressionsByCategory(request.category);
        }
        return service.listExpressions();
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_CREATE,
    async (_event, request: ExpressionCreateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        return service.createExpression({
          name: request.name,
          description: request.description,
          category: request.category,
          facsCompositionJson: request.facsCompositionJson,
          contentJson: request.contentJson,
          isBuiltIn: request.isBuiltIn,
          sortOrder: request.sortOrder,
          metadata: request.metadata,
          entryId: request.entryId,
          mode: request.mode,
          facialRegion: request.facialRegion,
          emotionContext: request.emotionContext,
          narrativeContext: request.narrativeContext,
          performanceDescription: request.performanceDescription,
          promptDescription: request.promptDescription,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_UPDATE,
    async (_event, request: ExpressionUpdateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        return service.updateExpression(request.id, {
          name: request.name,
          description: request.description,
          category: request.category,
          facsCompositionJson: request.facsCompositionJson,
          contentJson: request.contentJson,
          isBuiltIn: request.isBuiltIn,
          sortOrder: request.sortOrder,
          metadata: request.metadata,
          mode: request.mode,
          facialRegion: request.facialRegion,
          emotionContext: request.emotionContext,
          narrativeContext: request.narrativeContext,
          performanceDescription: request.performanceDescription,
          promptDescription: request.promptDescription,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_DELETE,
    async (_event, request: ExpressionDeleteRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        service.softDeleteExpression(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_LIST, async () => {
    try {
      const db = await ctx.getGlobalDb();
      const service = new FACSExtensionService(db);
      return service.listExtensionSets();
    } catch (error) {
      throw toIpcRejection(error);
    }
  });
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_DELETE_GUARD,
    async (_event, request: FacsExtensionSetDeleteGuardRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new FACSExtensionService(db);
        return service.deleteGuard(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_LIST,
    async (_event, request: CharacterExpressionListRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new CharacterExpressionService(db);
        return service.listCharacterExpressions(request.characterId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_BIND,
    async (_event, request: CharacterExpressionBindRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new CharacterExpressionService(db);
        return service.bindExpression({
          characterId: request.characterId,
          expressionId: request.expressionId,
          referenceRole: request.referenceRole as
            'DEFAULT' | 'EMOTION' | 'PERFORMANCE' | 'SCENE_CONTEXT' | 'CUSTOM',
          isDefault: request.isDefault,
          priority: request.priority,
          notes: request.notes,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_UNBIND,
    async (_event, request: CharacterExpressionUnbindRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new CharacterExpressionService(db);
        service.unbindExpression(request.referenceId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_SET_DEFAULT,
    async (_event, request: CharacterExpressionSetDefaultRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new CharacterExpressionService(db);
        return service.setDefaultExpression(request.characterId, request.referenceId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_UPDATE_REFERENCE,
    async (_event, request: CharacterExpressionUpdateReferenceRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new CharacterExpressionService(db);
        return service.updateReference(request.id, {
          referenceRole: request.referenceRole as
            'DEFAULT' | 'EMOTION' | 'PERFORMANCE' | 'SCENE_CONTEXT' | 'CUSTOM' | undefined,
          isDefault: request.isDefault,
          priority: request.priority,
          notes: request.notes,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_REFRESH_SYNC,
    async (_event, request: CharacterExpressionRefreshSyncRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new CharacterExpressionService(db);
        return service.refreshSyncState(request.referenceId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_LIST,
    async (_event, request: ActionListRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionService(db);
        if (request.category) {
          return service.findByMode(request.category);
        }
        if (request.bodyRegion) {
          return service.findByBodyPart(request.bodyRegion);
        }
        return service.listActions();
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_CREATE,
    async (_event, request: ActionCreateRequest) => {
      try {
        if (request.isBuiltIn) {
          throw new HairuiboError(
            DATABASE_ENTRY_ERROR_CODES.DELETE_GUARD_BUILTIN_PROTECTED,
            '普通编辑操作不能创建内置或官方条目。',
          );
        }
        const db = await ctx.getGlobalDb();
        const service = new ActionService(db);
        return service.createAction({
          name: request.name,
          description: request.description,
          category: request.category,
          bodyRegion: request.bodyRegion,
          contentJson: request.contentJson,
          isBuiltIn: request.isBuiltIn,
          sortOrder: request.sortOrder,
          metadata: request.metadata,
          entryId: request.entryId,
          mode: request.mode as 'SINGLE' | 'SEQUENCE' | undefined,
          bodyParts: request.bodyParts ? [...request.bodyParts] : undefined,
          emotionContext: request.emotionContext,
          promptDescription: request.promptDescription,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_UPDATE,
    async (_event, request: ActionUpdateRequest) => {
      try {
        if (request.isBuiltIn) {
          throw new HairuiboError(
            DATABASE_ENTRY_ERROR_CODES.DELETE_GUARD_BUILTIN_PROTECTED,
            '普通编辑操作不能修改内置保护标记。',
          );
        }
        const db = await ctx.getGlobalDb();
        const service = new ActionService(db);
        return service.updateAction(request.id, {
          name: request.name,
          description: request.description,
          category: request.category,
          bodyRegion: request.bodyRegion,
          contentJson: request.contentJson,
          isBuiltIn: request.isBuiltIn,
          sortOrder: request.sortOrder,
          metadata: request.metadata,
          mode: request.mode as 'SINGLE' | 'SEQUENCE' | undefined,
          bodyParts: request.bodyParts ? [...request.bodyParts] : undefined,
          emotionContext: request.emotionContext,
          promptDescription: request.promptDescription,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_SEQUENCE_CREATE,
    async (_event, request: ActionSequenceCreateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        return service.createSequence({
          actionId: request.actionId,
          duration: request.duration,
          description: request.description,
          metadata: request.metadata,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_PHASE_CREATE,
    async (_event, request: ActionPhaseCreateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        return service.createPhase({
          sequenceId: request.sequenceId,
          name: request.name,
          description: request.description,
          orderIndex: request.orderIndex,
          startTime: request.startTime,
          endTime: request.endTime,
          phaseType: request.phaseType,
          metadata: request.metadata,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DIALOGUE_CASE_GET_BY_ENTRY_ID,
    async (_event, request: DialogueCaseGetByEntryIdRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DialogueCaseService(db);
        return service.getDialogueCaseByEntryId(request.entryId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DIALOGUE_GET_TIMELINE,
    async (_event, request: DialogueGetTimelineRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DialogueCaseService(db);
        return service.getTimeline(request.dialogueCaseId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.GLOBAL_SCENE_TEMPLATE_LIST,
    async (_event, request: GlobalSceneTemplateListRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        if (request.locationHint) {
          return service.getSceneTemplatesByLocation(request.locationHint);
        }
        return service.listSceneTemplates();
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.GLOBAL_SCENE_TEMPLATE_CREATE,
    async (_event, request: GlobalSceneTemplateCreateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        return service.createSceneTemplateWithEntry({
          entry: {
            name: request.name,
            description: request.description,
            category: 'SCENE_TEMPLATE',
            contentJson: request.sceneStructureJson,
            isBuiltIn: request.isBuiltIn,
            sortOrder: request.sortOrder,
            metadata: request.metadata,
          },
          template: {
            name: request.name,
            description: request.description,
            locationHint: request.locationHint,
            timeOfDay: request.timeOfDay,
          },
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.GLOBAL_SCENE_TEMPLATE_UPDATE,
    async (_event, request: GlobalSceneTemplateUpdateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        const template = service.getSceneTemplate(request.id);
        if (!template.entryId) {
          throw new HairuiboError(
            DATABASE_ENTRY_ERROR_CODES.GLOBAL_SCENE_TEMPLATE_ENTRY_REQUIRED,
            'SceneTemplate has no associated entry',
            { templateId: request.id },
          );
        }
        service.updateEntry(template.entryId, {
          name: request.name,
          description: request.description,
          contentJson: request.sceneStructureJson,
          isBuiltIn: request.isBuiltIn,
          sortOrder: request.sortOrder,
          metadata: request.metadata,
        });
        return service.getSceneTemplateDetail(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.GLOBAL_SCENE_TEMPLATE_COPY_TO_PROJECT,
    async (_event, request: GlobalSceneTemplateCopyToProjectRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getWritableProjectDb();
        const service = new SceneTemplateCopyService({ globalDb, projectDb });
        return service.copyToProject(request.templateId, request.projectId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_BIND_TO_PROJECT,
    async (_event, request: DbEntryBindToProjectRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getWritableProjectDb();
        const service = new DatabaseBindingService(globalDb, projectDb);
        service.bindEntryToProject(request.entryId, request.projectId);
        return {
          entryId: request.entryId,
          projectId: request.projectId,
          bound: true,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_UNBIND_FROM_PROJECT,
    async (_event, request: DbEntryUnbindFromProjectRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getWritableProjectDb();
        const service = new DatabaseBindingService(globalDb, projectDb);
        const unbound = service.unbindEntryFromProject(request.entryId, request.projectId);
        return {
          entryId: request.entryId,
          projectId: request.projectId,
          unbound,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_DELETE_GUARD,
    async (_event, request: DbEntryDeleteGuardRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryAssetService(db);
        return service.deleteGuard(request.entryId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_COPY_TO_PROJECT,
    async (_event, request: DbEntryCopyToProjectRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getWritableProjectDb();
        const service = new DatabaseBindingService(globalDb, projectDb);
        const result = service.copyGlobalEntryToProject(request.sourceEntryId, request.projectId);
        const copiedEntry = result.snapshot.snapshotPayload
          ? (JSON.parse(
              result.snapshot.snapshotPayload,
            ) as import('@hairuibo/shared-types').DatabaseEntry)
          : null;
        return {
          binding: result.binding,
          copiedEntry,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_REFRESH_BINDING_STATE,
    async (_event, request: DbEntryRefreshBindingStateRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getWritableProjectDb();
        const service = new DatabaseBindingService(globalDb, projectDb);
        return service.refreshBindingState(request.sourceEntryId, request.projectId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_FORK_BINDING,
    async (_event, request: DbEntryForkBindingRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getWritableProjectDb();
        const service = new DatabaseBindingService(globalDb, projectDb);
        const result = service.forkProjectBinding(
          request.sourceEntryId,
          request.projectId,
          request.name,
        );
        const forkedEntry = result.forkedSnapshot.snapshotPayload
          ? (JSON.parse(
              result.forkedSnapshot.snapshotPayload,
            ) as import('@hairuibo/shared-types').DatabaseEntry)
          : null;
        return {
          forkedEntry,
          forkedVersionId: result.forkedSnapshot.sourceVersionId ?? '',
          originalBinding: result.originalBinding,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_UPDATE_FROM_SOURCE,
    async (_event, request: DbEntryUpdateFromSourceRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getWritableProjectDb();
        const service = new DatabaseBindingService(globalDb, projectDb);
        const result = service.updateFromSource(request.sourceEntryId, request.projectId);
        const updatedEntry = result.snapshot.snapshotPayload
          ? (JSON.parse(
              result.snapshot.snapshotPayload,
            ) as import('@hairuibo/shared-types').DatabaseEntry)
          : null;
        return {
          binding: result.binding,
          updatedEntry,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    LOCATION_CHANNELS.LOCATION_CREATE,
    async (_event, request: LocationCreateRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const service = new LocationService(projectDb);
        return service.createLocation(request as Parameters<typeof service.createLocation>[0]);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    LOCATION_CHANNELS.SCENE_LOCATION_BIND,
    async (_event, request: SceneLocationBindRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const service = new StoryService(projectDb);
        return service.updateScene(request.sceneId, request.projectId, {
          locationId: request.locationId,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    LOCATION_CHANNELS.LOCATION_ASSET_BIND,
    async (_event, request: LocationAssetBindRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const service = new AssetReferenceService(projectDb);
        return service.attach(
          request.projectId,
          request.assetRef,
          'LOCATION',
          'LOCATION',
          request.locationId,
          request.role,
        );
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.WORKSCOPE_COPY,
    async (_event, request: WorkScopeCopyRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getWritableProjectDb();
        const service = new WorkScopeBindingService(globalDb, projectDb);
        const workScope: WorkScopeRef = {
          scopeType: request.scopeType as WorkScopeRef['scopeType'],
          scopeId: request.scopeId,
        };
        const result = service.copyToWorkScope({
          sourceEntryId: request.sourceEntryId,
          workScope,
        });
        return {
          binding: result.binding,
          workScope: { scopeType: result.workScope.scopeType, scopeId: result.workScope.scopeId },
          status: result.status as string,
          snapshot: result.snapshot,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.WORKSCOPE_COMPARE_BINDING,
    async (_event, request: WorkScopeCompareBindingRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getProjectDb();
        const service = new WorkScopeBindingService(globalDb, projectDb);
        const workScope: WorkScopeRef = {
          scopeType: request.scopeType as WorkScopeRef['scopeType'],
          scopeId: request.scopeId,
        };
        const result = service.compareWorkScopeBinding(request.sourceEntryId, workScope);
        return {
          isIdentical: result.isIdentical,
          differences: result.differences.map((d) => ({
            field: d.field,
            changeType: d.changeType,
            sourceValue: d.sourceValue,
            targetValue: d.targetValue,
          })),
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.WORKSCOPE_LIST_BINDINGS,
    async (_event, request: WorkScopeListBindingsRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getProjectDb();
        const service = new WorkScopeBindingService(globalDb, projectDb);
        const workScope: WorkScopeRef = {
          scopeType: request.scopeType as WorkScopeRef['scopeType'],
          scopeId: request.scopeId,
        };
        const result = service.listWorkScopeBindings({
          workScope,
          status: request.status as BindingStatus | undefined,
          relationshipType: request.relationshipType as 'REFERENCE' | 'COPY' | 'FORK' | undefined,
          limit: request.limit,
          offset: request.offset,
        });
        return {
          records: result.records.map((r) => ({
            binding: r.binding,
            workScope: { scopeType: r.workScope.scopeType, scopeId: r.workScope.scopeId },
            status: r.status,
            snapshot: r.snapshot,
          })),
          total: result.total,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.SYNC_RESOLVE_STATUS,
    async (_event, request: SyncResolveStatusRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getProjectDb();
        const service = new ExplicitSyncService(globalDb, projectDb);
        const workScope: WorkScopeRef = {
          scopeType: request.scopeType as WorkScopeRef['scopeType'],
          scopeId: request.scopeId,
        };
        const result = service.resolveSyncStatus(request.sourceEntryId, workScope);
        return {
          sourceEntryId: result.sourceEntryId,
          workScope: { scopeType: result.workScope.scopeType, scopeId: result.workScope.scopeId },
          status: result.status as string,
          needsDecision: result.needsDecision,
          availableDecisions: result.availableDecisions as readonly string[],
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.SYNC_EXECUTE_DECISION,
    async (_event, request: SyncExecuteDecisionRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getWritableProjectDb();
        const service = new ExplicitSyncService(globalDb, projectDb);
        const workScope: WorkScopeRef = {
          scopeType: request.scopeType as WorkScopeRef['scopeType'],
          scopeId: request.scopeId,
        };
        const result = service.executeDecision({
          sourceEntryId: request.sourceEntryId,
          workScope,
          decision: request.decision as import('@hairuibo/database-entry-core').SyncDecision,
          forkName: request.forkName,
        });
        return {
          binding: result.binding,
          workScope: { scopeType: result.workScope.scopeType, scopeId: result.workScope.scopeId },
          status: result.status as string,
          snapshot: result.snapshot,
          decision: result.decision as string,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.WORKSCOPE_GET_ENTRY_WITH_ASSET_REFS,
    async (_event, request: WorkScopeGetEntryWithAssetRefsRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const service = new WorkScopeBindingService(globalDb, ctx.getProjectDb());
        const result = service.getEntryWithAssetRefs(request.entryId);
        if (!result) return null;
        return { entry: result.entry, assetRefs: result.assetRefs };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
}
