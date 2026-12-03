/**
 * Database Entry IPC Handlers
 *
 * M08-A35 — registers all hairuibo:dbentry:* IPC handlers.
 * Bridges the Renderer process to Database Entry Core services.
 *
 * Architecture:
 * - DatabaseEntryIpcContext provides both globalDb and projectDb access
 * - Global DB (database.db): CRUD, FACS, Expression, Action, Dialogue, SceneTemplate,
 *   Version/Source/Compare, DeleteGuard
 * - Dual-DB (globalDb + projectDb): Binding (A07/A08), SceneTemplateCopy, ProjectLocationSave
 * - Services are instantiated per-request with the current DB(s)
 * - Errors are serialized for IPC boundary crossing
 */

import { dialog } from 'electron';
import { legacyIpcMain as ipcMain } from './legacy-ipc-boundary';
import {
  DATABASE_ENTRY_CHANNELS,
  LOCATION_CHANNELS,
  toIpcRejection,
} from '@hairuibo/ipc-contracts';
import type {
  // Database Entry CRUD
  DbEntryListRequest,
  DbEntryGetRequest,
  DbEntryGetByNameRequest,
  DbEntryCreateRequest,
  DbEntryUpdateRequest,
  DbEntryDeleteRequest,
  DbEntrySearchRequest,
  DbEntryCompareRequest,
  // Database Entry Tag
  DbEntryListTagsRequest,
  DbEntryAddTagRequest,
  DbEntryRemoveTagRequest,
  DbEntryReplaceTagsRequest,
  // FACS Unit
  FacsUnitListRequest,
  FacsUnitGetRequest,
  FacsUnitGetByAuNumberRequest,
  FacsUnitCreateRequest,
  FacsUnitUpdateRequest,
  FacsUnitDeleteRequest,
  // FACS Extension
  FacsExtensionListRequest,
  FacsExtensionGetRequest,
  FacsExtensionCreateRequest,
  FacsExtensionUpdateRequest,
  FacsExtensionDeleteRequest,
  // Expression
  ExpressionListRequest,
  ExpressionGetRequest,
  ExpressionCreateRequest,
  ExpressionUpdateRequest,
  ExpressionDeleteRequest,
  // FACS Extension Set
  FacsExtensionSetGetRequest,
  FacsExtensionSetCreateRequest,
  FacsExtensionSetRenameRequest,
  FacsExtensionSetUpdateRequest,
  FacsExtensionSetArchiveRequest,
  FacsExtensionSetSetDefaultRequest,
  FacsExtensionSetGetReferenceCountRequest,
  FacsExtensionSetDeleteGuardRequest,
  FacsExtensionSetDeleteRequest,
  // FACS Extension Item
  FacsExtensionItemListRequest,
  FacsExtensionItemGetOverrideItemsRequest,
  FacsExtensionItemGetCustomItemsRequest,
  FacsExtensionItemGetOverrideByAuRequest,
  FacsExtensionItemCreateRequest,
  FacsExtensionItemUpdateRequest,
  FacsExtensionItemDeleteRequest,
  // Expression AU
  ExpressionAuGetCompositionRequest,
  ExpressionAuSetCompositionRequest,
  ExpressionAuAddRequest,
  ExpressionAuUpdateRequest,
  ExpressionAuRemoveRequest,
  // Expression Phase
  ExpressionPhaseGetRequest,
  ExpressionPhaseSetRequest,
  ExpressionPhaseAddRequest,
  ExpressionPhaseUpdateRequest,
  ExpressionPhaseRemoveRequest,
  // Expression Phase AU
  ExpressionPhaseAuGetRequest,
  ExpressionPhaseAuSetRequest,
  ExpressionPhaseAuAddRequest,
  ExpressionPhaseAuUpdateRequest,
  ExpressionPhaseAuRemoveRequest,
  // Expression Asset Reference
  ExpressionAssetRefListRequest,
  ExpressionAssetRefListByRoleRequest,
  ExpressionAssetRefAddRequest,
  ExpressionAssetRefUpdateRequest,
  ExpressionAssetRefRemoveRequest,
  // Character Expression Reference
  CharacterExpressionListRequest,
  CharacterExpressionListByRoleRequest,
  CharacterExpressionGetDefaultRequest,
  CharacterExpressionGetReferenceRequest,
  CharacterExpressionBindRequest,
  CharacterExpressionUnbindRequest,
  CharacterExpressionSetDefaultRequest,
  CharacterExpressionUpdateReferenceRequest,
  CharacterExpressionValidateRequest,
  CharacterExpressionCountByExpressionRequest,
  CharacterExpressionCountByCharacterRequest,
  CharacterExpressionListReferencingRequest,
  CharacterExpressionRefreshSyncRequest,
  CharacterExpressionGetSnapshotRequest,
  CharacterExpressionGetCharacterSnapshotsRequest,
  // ExpressionAction
  ExpressionActionListRequest,
  ExpressionActionGetRequest,
  ExpressionActionGetByEntryRequest,
  ExpressionActionCreateRequest,
  ExpressionActionCreateWithEntryRequest,
  ExpressionActionUpdateRequest,
  ExpressionActionDeleteRequest,
  ExpressionActionFindByExpressionRequest,
  ExpressionActionFindByActionRequest,
  ExpressionActionFindByRelationTypeRequest,
  ExpressionActionGetContextRequest,
  ExpressionActionResolveByExpressionRequest,
  ExpressionActionResolveByActionRequest,
  ExpressionActionIsExpressionReferencedRequest,
  ExpressionActionIsActionReferencedRequest,
  // Action
  ActionListRequest,
  ActionGetRequest,
  ActionCreateRequest,
  ActionUpdateRequest,
  ActionDeleteRequest,
  ActionArchiveRequest,
  ActionFindByModeRequest,
  ActionFindByBodyPartRequest,
  ActionGetBodyPartsRequest,
  ActionAssetRefAddRequest,
  ActionAssetRefRemoveRequest,
  ActionAssetRefListRequest,
  // Action Sequence
  ActionSequenceGetRequest,
  ActionSequenceGetByActionIdRequest,
  ActionSequenceHasDataRequest,
  ActionSequenceCreateRequest,
  ActionSequenceUpdateRequest,
  ActionSequenceDeleteRequest,
  // Action Participant
  ActionParticipantAddRequest,
  ActionParticipantUpdateRequest,
  ActionParticipantUpdateTrackRequest,
  ActionParticipantRemoveRequest,
  ActionParticipantListRequest,
  ActionParticipantListTracksRequest,
  // Action Phase
  ActionPhaseCreateRequest,
  ActionPhaseUpdateRequest,
  ActionPhaseRemoveRequest,
  ActionPhaseListRequest,
  ActionPhaseListByTimeRequest,
  // Action Track Phase
  ActionTrackPhaseSetRequest,
  ActionTrackPhaseGetRequest,
  ActionTrackPhaseListRequest,
  // Action Phase Video Range
  ActionPhaseVideoRangeAddRequest,
  ActionPhaseVideoRangeUpdateRequest,
  ActionPhaseVideoRangeRemoveRequest,
  ActionPhaseVideoRangeListRequest,
  // Action Interaction
  ActionInteractionCreateRequest,
  ActionInteractionGetRequest,
  ActionInteractionListRequest,
  ActionInteractionUpdateRequest,
  ActionInteractionDeleteRequest,
  ActionInteractionCountRequest,
  // Dialogue Case
  DialogueCaseListRequest,
  DialogueCaseGetRequest,
  DialogueCaseGetByEntryIdRequest,
  DialogueCaseCreateRequest,
  DialogueCaseUpdateRequest,
  DialogueCaseDeleteRequest,
  // Dialogue Participant Slot
  DialogueParticipantSlotAddRequest,
  DialogueParticipantSlotGetRequest,
  DialogueParticipantSlotListRequest,
  DialogueParticipantSlotUpdateRequest,
  DialogueParticipantSlotRemoveRequest,
  // Dialogue Turn
  DialogueTurnListRequest,
  DialogueTurnGetRequest,
  DialogueTurnCreateRequest,
  DialogueTurnUpdateRequest,
  DialogueTurnDeleteRequest,
  DialogueTurnCountRequest,
  DialogueTurnReorderRequest,
  // Dialogue Timeline
  DialogueGetTimelineRequest,
  // Global Scene Template
  GlobalSceneTemplateListRequest,
  GlobalSceneTemplateGetRequest,
  GlobalSceneTemplateCreateRequest,
  GlobalSceneTemplateUpdateRequest,
  GlobalSceneTemplateDeleteRequest,
  GlobalSceneTemplateCopyToProjectRequest,
  // Global↔Project Binding (A07)
  DbEntryBindToProjectRequest,
  DbEntryUnbindFromProjectRequest,
  DbEntryListBindingsRequest,
  DbEntryCheckUpdatesRequest,
  // Version/Source/Compare (A07)
  DbEntryGetVersionInfoRequest,
  DbEntryGetVersionsRequest,
  DbEntryGetLatestVersionRequest,
  DbEntryCreateVersionSnapshotRequest,
  DbEntryGetUpdateStateRequest,
  DbEntryForkRequest,
  DbEntryDeleteGuardRequest,
  // Global↔Project Binding (A08)
  DbEntryCopyToProjectRequest,
  DbEntryGetBindingStateRequest,
  DbEntryRefreshBindingStateRequest,
  DbEntryCompareBindingRequest,
  DbEntryForkBindingRequest,
  DbEntryUpdateFromSourceRequest,
  DbEntrySaveAsGlobalRequest,
  // Location CRUD
  LocationListRequest,
  LocationGetRequest,
  LocationCreateRequest,
  LocationUpdateRequest,
  LocationDeleteRequest,
  LocationSearchRequest,
  // Scene Environment State
  EnvironmentStateListRequest,
  EnvironmentStateGetRequest,
  EnvironmentStateCreateRequest,
  EnvironmentStateUpdateRequest,
  EnvironmentStateSetDefaultRequest,
  EnvironmentStateDeleteRequest,
  // Spatial Anchor
  SpatialAnchorListRequest,
  SpatialAnchorGetRequest,
  SpatialAnchorCreateRequest,
  SpatialAnchorUpdateRequest,
  SpatialAnchorDeleteRequest,
  // Blocking Preset
  BlockingPresetListRequest,
  BlockingPresetGetRequest,
  BlockingPresetCreateRequest,
  BlockingPresetUpdateRequest,
  BlockingPresetSetDefaultRequest,
  BlockingPresetDeleteRequest,
  // Location Context / Detail
  LocationGetContextRequest,
  LocationGetDetailRequest,
  // Scene Location Binding
  SceneLocationBindRequest,
  SceneLocationUnbindRequest,
  SceneLocationGetBindingRequest,
  // Location Asset Binding
  LocationAssetListRequest,
  LocationAssetBindRequest,
  LocationAssetUnbindRequest,
  // Location Global↔Project Binding
  LocationGlobalBindRequest,
  LocationGlobalUnbindRequest,
  LocationGlobalCopyToProjectRequest,
  LocationGlobalCopyToGlobalRequest,
  LocationGlobalListLinksRequest,
  // WorkScope Binding (M08-A31)
  WorkScopeBindRequest,
  WorkScopeUnbindRequest,
  WorkScopeCopyRequest,
  WorkScopeGetBindingRequest,
  WorkScopeRefreshBindingRequest,
  WorkScopeCompareBindingRequest,
  WorkScopeForkBindingRequest,
  WorkScopeUpdateFromSourceRequest,
  WorkScopeListBindingsRequest,
  WorkScopeGetBindingWithSourceRequest,
  WorkScopeGetEntryWithAssetRefsRequest,
  WorkScopeCountActiveBindingsRequest,
  // Explicit Sync (M08-A32 PART-1)
  SyncResolveStatusRequest,
  SyncCompareRequest,
  SyncExecuteDecisionRequest,
  SyncHandleSourceMissingRequest,
  SyncBatchResolveStatusRequest,
  // Database Import (M08-A32 PART-2)
  ImportFromArchiveRequest,
  ImportFromStagingRequest,
  ImportSelectiveUpdateRequest,
  ImportCheckSchemaCompatibilityRequest,
  ImportGenerateConflictPlanRequest,
  ImportVerifyIntegrityRequest,
  // Delete Guard (M08-A33)
  DeleteGuardCheckEntryRequest,
  DeleteGuardCheckExpressionRequest,
  DeleteGuardCheckActionRequest,
  DeleteGuardCheckFacsExtensionSetRequest,
  DeleteGuardCheckDialogueCaseRequest,
  DeleteGuardCheckSceneTemplateRequest,
  DeleteGuardGetReferenceGraphRequest,
} from '@hairuibo/ipc-contracts';
import {
  DatabaseEntryService,
  DatabaseEntryBindingRepository,
  DatabaseEntryAssetService,
  DatabaseBindingService,
  SceneTemplateCopyService,
  ProjectLocationSaveService,
  FACSExtensionService,
  ExpressionService,
  ExpressionActionService,
  CharacterExpressionService,
  ActionService,
  ActionSequenceService,
  ActionInteractionService,
  DialogueCaseService,
  WorkScopeBindingService,
  ExplicitSyncService,
  DatabaseImportService,
  DeleteGuardService,
  initializeGlobalDatabase,
} from '@hairuibo/database-entry-core';
import type {
  DatabaseEntrySourceIdentity,
  CharacterExpressionReferenceRole,
  ExpressionActionRelationType,
  WorkScopeRef,
  BindingStatus,
} from '@hairuibo/shared-types';
import { ProjectSessionService } from '@hairuibo/project-core';
import {
  ProjectSceneContextService,
  StorySceneServiceLookupAdapter,
  StoryService,
  SceneService,
} from '@hairuibo/story-engine';
import { AssetReferenceService } from '@hairuibo/asset-core';
import {
  type DatabaseClient,
  LocationService,
  SceneEnvironmentStateService,
  SpatialAnchorService,
  BlockingPresetService,
  LocationRepository,
  SceneEnvironmentStateRepository,
  SpatialAnchorRepository,
  BlockingPresetRepository,
} from '@hairuibo/database';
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

// ---- Context ----

/**
 * Holds DB access for Database Entry IPC handlers (globalDb + projectDb).
 *
 * Both databases are owned by the canonical main-process accessors in
 * project-session-access.ts so that Database Entry handlers share THE project the
 * user opened (single ProjectSessionService) and THE Global database — no private
 * session/factory duplicates.
 */
class DatabaseEntryIpcContext {
  /** The Global database (database.db), owned by the shared accessor. */
  getGlobalDb(): Promise<ReturnType<DatabaseClient['getDb']>> {
    return getGlobalDatabase();
  }

  /** The current project database from the shared active session. */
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

/** Singleton context for database entry IPC handlers */
const ctx = new DatabaseEntryIpcContext();

/**
 * The app's single Global database handle (database.db), shared with Main-side
 * services that need the user Expression store (FACS Knowledge USER wiring).
 * It is the same connection the dbentry handlers use — no second DB system.
 */
export function getSharedGlobalDb(): Promise<ReturnType<DatabaseClient['getDb']>> {
  return ctx.getGlobalDb();
}

// ---- Handler Registration ----

/**
 * Register all dbentry:* IPC handlers.
 * Called once during app initialization by registerIpcHandlers().
 */
export function registerDatabaseEntryHandlers(): void {
  // The canonical FACS seed runs when the Global database (database.db) is first created.
  setGlobalDatabaseInitializer((db) => {
    const init = initializeGlobalDatabase(db);
    if (init.canonicalFacs.status === 'SEED_FAILED') {
      console.error('[GlobalDatabase] Canonical FACS seed failed:', init.canonicalFacs);
    }
  });

  // ================================================================
  // Database Entry CRUD
  // ================================================================

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_LIST,
    async (_event, request: DbEntryListRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        return service.listEntries({
          category: request.category,
          nameContains: request.nameContains,
          isBuiltIn: request.isBuiltIn,
          includeDeleted: request.includeDeleted,
          limit: request.limit,
          offset: request.offset,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_GET,
    async (_event, request: DbEntryGetRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        return service.getEntry(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_GET_BY_NAME,
    async (_event, request: DbEntryGetByNameRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        return service.getEntryByName(request.name);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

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
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_DELETE,
    async (_event, request: DbEntryDeleteRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        if (request.hard) {
          service.hardDeleteEntry(request.id);
        } else {
          service.softDeleteEntry(request.id);
        }
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_SEARCH,
    async (_event, request: DbEntrySearchRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        return service.searchEntries({
          text: request.text,
          category: request.category,
          tags: request.tags ? [...request.tags] : undefined,
          limit: request.limit,
          offset: request.offset,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_COMPARE,
    async (_event, request: DbEntryCompareRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryAssetService(db);
        return service.compareEntries(request.sourceId, request.targetId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Database Entry Tag
  // ================================================================

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_LIST_TAGS,
    async (_event, request: DbEntryListTagsRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        return service.getTagsForEntry(request.entryId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_ADD_TAG,
    async (_event, request: DbEntryAddTagRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        return service.addTag({
          entryId: request.entryId,
          tag: request.tag,
          namespace: request.namespace,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_REMOVE_TAG,
    async (_event, request: DbEntryRemoveTagRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        service.removeTag(request.entryId, request.tag, request.namespace);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_REPLACE_TAGS,
    async (_event, request: DbEntryReplaceTagsRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        return service.replaceTagsForEntry(
          request.entryId,
          request.tags.map((t) => ({ tag: t.tag, namespace: t.namespace })),
        );
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // FACS Unit
  // ================================================================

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
    DATABASE_ENTRY_CHANNELS.FACS_UNIT_GET,
    async (_event, request: FacsUnitGetRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        return service.getFACSUnit(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_UNIT_GET_BY_AU_NUMBER,
    async (_event, request: FacsUnitGetByAuNumberRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        return service.getFACSUnitByAuNumber(request.auNumber);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_UNIT_CREATE,
    async (_event, request: FacsUnitCreateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        // request.isBuiltIn is ignored: the renderer can never create canonical FACS.
        return service.createFACSUnit({
          auNumber: request.auNumber,
          name: request.name,
          description: request.description,
          muscleGroup: request.muscleGroup,
          contentJson: request.contentJson,
          sortOrder: request.sortOrder,
          metadata: request.metadata,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_UNIT_UPDATE,
    async (_event, request: FacsUnitUpdateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        // request.isBuiltIn is ignored: built-in status is not renderer-editable.
        return service.updateFACSUnit(request.id, {
          auNumber: request.auNumber,
          name: request.name,
          description: request.description,
          muscleGroup: request.muscleGroup,
          contentJson: request.contentJson,
          sortOrder: request.sortOrder,
          metadata: request.metadata,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_UNIT_DELETE,
    async (_event, request: FacsUnitDeleteRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        service.softDeleteFACSUnit(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // FACS Extension
  // ================================================================

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_LIST,
    async (_event, request: FacsExtensionListRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        if (request.baseAuNumber) {
          return service.getFACSExtensionsByBaseAu(request.baseAuNumber);
        }
        return service.listFACSExtensions();
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_GET,
    async (_event, request: FacsExtensionGetRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        return service.getFACSExtension(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_CREATE,
    async (_event, request: FacsExtensionCreateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        return service.createFACSExtension({
          baseAuNumber: request.baseAuNumber,
          name: request.name,
          description: request.description,
          contentJson: request.contentJson,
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
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_UPDATE,
    async (_event, request: FacsExtensionUpdateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        return service.updateFACSExtension(request.id, {
          baseAuNumber: request.baseAuNumber,
          name: request.name,
          description: request.description,
          contentJson: request.contentJson,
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
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_DELETE,
    async (_event, request: FacsExtensionDeleteRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        service.softDeleteFACSExtension(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Expression
  // ================================================================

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
    DATABASE_ENTRY_CHANNELS.EXPRESSION_GET,
    async (_event, request: ExpressionGetRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        return service.getExpression(request.id);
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

  // ================================================================
  // FACS Extension Set
  // ================================================================

  ipcMain.handle(DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_LIST, async () => {
    try {
      const db = await ctx.getGlobalDb();
      const service = new FACSExtensionService(db);
      return service.listExtensionSets();
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_LIST_ACTIVE, async () => {
    try {
      const db = await ctx.getGlobalDb();
      const service = new FACSExtensionService(db);
      return service.listActiveExtensionSets();
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_GET,
    async (_event, request: FacsExtensionSetGetRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new FACSExtensionService(db);
        return service.getExtensionSet(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_GET_DEFAULT, async () => {
    try {
      const db = await ctx.getGlobalDb();
      const service = new FACSExtensionService(db);
      return service.getDefaultExtensionSet();
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_CREATE,
    async (_event, request: FacsExtensionSetCreateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new FACSExtensionService(db);
        return service.createExtensionSet({
          name: request.name,
          description: request.description,
          isDefault: request.isDefault,
          metadata: request.metadata,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_RENAME,
    async (_event, request: FacsExtensionSetRenameRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new FACSExtensionService(db);
        return service.renameExtensionSet(request.id, request.name);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_UPDATE,
    async (_event, request: FacsExtensionSetUpdateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new FACSExtensionService(db);
        return service.updateExtensionSet(request.id, {
          name: request.name,
          description: request.description,
          isDefault: request.isDefault,
          metadata: request.metadata,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_ARCHIVE,
    async (_event, request: FacsExtensionSetArchiveRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new FACSExtensionService(db);
        return service.archiveExtensionSet(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_SET_DEFAULT,
    async (_event, request: FacsExtensionSetSetDefaultRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new FACSExtensionService(db);
        return service.setDefaultExtensionSet(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_GET_REFERENCE_COUNT,
    async (_event, request: FacsExtensionSetGetReferenceCountRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new FACSExtensionService(db);
        return service.getReferenceCount(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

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
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_SET_DELETE,
    async (_event, request: FacsExtensionSetDeleteRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new FACSExtensionService(db);
        service.deleteExtensionSet(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // FACS Extension Item
  // ================================================================

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_ITEM_LIST,
    async (_event, request: FacsExtensionItemListRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new FACSExtensionService(db);
        return service.getExtensionItems(request.extensionSetId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_ITEM_GET_OVERRIDE_ITEMS,
    async (_event, request: FacsExtensionItemGetOverrideItemsRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new FACSExtensionService(db);
        return service.getOverrideItems(request.extensionSetId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_ITEM_GET_CUSTOM_ITEMS,
    async (_event, request: FacsExtensionItemGetCustomItemsRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new FACSExtensionService(db);
        return service.getCustomItems(request.extensionSetId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_ITEM_GET_OVERRIDE_BY_AU,
    async (_event, request: FacsExtensionItemGetOverrideByAuRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new FACSExtensionService(db);
        return service.getOverrideByAu(request.extensionSetId, request.baseAuNumber);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_ITEM_CREATE,
    async (_event, request: FacsExtensionItemCreateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new FACSExtensionService(db);
        return service.createExtensionItem({
          extensionSetId: request.extensionSetId,
          mode: request.mode as 'OVERRIDE' | 'CUSTOM',
          baseAuNumber: request.baseAuNumber,
          customAuNumber: request.customAuNumber,
          name: request.name,
          laterality: request.laterality,
          facialRegion: request.facialRegion,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_ITEM_UPDATE,
    async (_event, request: FacsExtensionItemUpdateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new FACSExtensionService(db);
        return service.updateExtensionItem(request.id, {
          mode: request.mode as 'OVERRIDE' | 'CUSTOM' | undefined,
          baseAuNumber: request.baseAuNumber,
          customAuNumber: request.customAuNumber,
          name: request.name,
          laterality: request.laterality,
          facialRegion: request.facialRegion,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.FACS_EXTENSION_ITEM_DELETE,
    async (_event, request: FacsExtensionItemDeleteRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new FACSExtensionService(db);
        service.deleteExtensionItem(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Expression AU
  // ================================================================

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_AU_GET_COMPOSITION,
    async (_event, request: ExpressionAuGetCompositionRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionService(db);
        return service.getAUComposition(request.expressionId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_AU_SET_COMPOSITION,
    async (_event, request: ExpressionAuSetCompositionRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionService(db);
        return service.setAUComposition(
          request.expressionId,
          request.aus.map((au) => ({ expressionId: request.expressionId, ...au })),
        );
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_AU_ADD,
    async (_event, request: ExpressionAuAddRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionService(db);
        return service.addAU({
          expressionId: request.expressionId,
          auNumber: request.auNumber,
          intensity: request.intensity,
          lateralityOverride: request.lateralityOverride,
          weight: request.weight,
          notes: request.notes,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_AU_UPDATE,
    async (_event, request: ExpressionAuUpdateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionService(db);
        return service.updateAU(request.id, {
          intensity: request.intensity,
          lateralityOverride: request.lateralityOverride,
          weight: request.weight,
          notes: request.notes,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_AU_REMOVE,
    async (_event, request: ExpressionAuRemoveRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionService(db);
        service.removeAU(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Expression Phase
  // ================================================================

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_PHASE_GET,
    async (_event, request: ExpressionPhaseGetRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionService(db);
        return service.getPhases(request.expressionId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_PHASE_SET,
    async (_event, request: ExpressionPhaseSetRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionService(db);
        return service.setPhases(
          request.expressionId,
          request.phases.map((p) => ({
            expressionId: request.expressionId,
            ...p,
            phaseType: p.phaseType as 'ONSET' | 'PEAK' | 'HOLD' | 'RECOVERY',
          })),
        );
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_PHASE_ADD,
    async (_event, request: ExpressionPhaseAddRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionService(db);
        return service.addPhase({
          expressionId: request.expressionId,
          phaseType: request.phaseType as 'ONSET' | 'PEAK' | 'HOLD' | 'RECOVERY',
          orderIndex: request.orderIndex,
          duration: request.duration,
          gazeDirectionOverride: request.gazeDirectionOverride,
          performanceNote: request.description,
          metadata: request.metadata,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_PHASE_UPDATE,
    async (_event, request: ExpressionPhaseUpdateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionService(db);
        return service.updatePhase(request.id, {
          duration: request.duration,
          gazeDirectionOverride: request.gazeDirectionOverride,
          performanceNote: request.description,
          metadata: request.metadata,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_PHASE_REMOVE,
    async (_event, request: ExpressionPhaseRemoveRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionService(db);
        service.removePhase(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Expression Phase AU
  // ================================================================

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_PHASE_AU_GET,
    async (_event, request: ExpressionPhaseAuGetRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionService(db);
        return service.getPhaseAUOverrides(request.phaseId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_PHASE_AU_SET,
    async (_event, request: ExpressionPhaseAuSetRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionService(db);
        return service.setPhaseAUOverrides(
          request.phaseId,
          request.aus.map((au) => ({ phaseId: request.phaseId, ...au })),
        );
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_PHASE_AU_ADD,
    async (_event, request: ExpressionPhaseAuAddRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionService(db);
        return service.addPhaseAU({
          phaseId: request.phaseId,
          auNumber: request.auNumber,
          intensity: request.intensity,
          lateralityOverride: request.lateralityOverride,
          weight: request.weight,
          notes: request.notes,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_PHASE_AU_UPDATE,
    async (_event, request: ExpressionPhaseAuUpdateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionService(db);
        return service.updatePhaseAU(request.id, {
          intensity: request.intensity,
          lateralityOverride: request.lateralityOverride,
          weight: request.weight,
          notes: request.notes,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_PHASE_AU_REMOVE,
    async (_event, request: ExpressionPhaseAuRemoveRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionService(db);
        service.removePhaseAU(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Expression Asset Reference
  // ================================================================

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ASSET_REF_LIST,
    async (_event, request: ExpressionAssetRefListRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionService(db);
        return service.getAssetReferences(request.expressionId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ASSET_REF_LIST_BY_ROLE,
    async (_event, request: ExpressionAssetRefListByRoleRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionService(db);
        return service.getAssetReferencesByRole(request.expressionId, request.role);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ASSET_REF_ADD,
    async (_event, request: ExpressionAssetRefAddRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionService(db);
        return service.addAssetReference({
          expressionId: request.expressionId,
          assetId: request.assetId,
          role: request.role as 'FACE_REFERENCE' | 'PERFORMANCE_VIDEO' | 'OTHER',
          notes: request.notes,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ASSET_REF_UPDATE,
    async (_event, request: ExpressionAssetRefUpdateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionService(db);
        return service.updateAssetReference(request.id, {
          role: request.role,
          notes: request.notes,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ASSET_REF_REMOVE,
    async (_event, request: ExpressionAssetRefRemoveRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionService(db);
        service.removeAssetReference(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Character Expression Reference
  // ================================================================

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
    DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_LIST_BY_ROLE,
    async (_event, request: CharacterExpressionListByRoleRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new CharacterExpressionService(db);
        return service.listByRole(
          request.characterId,
          request.role as CharacterExpressionReferenceRole,
        );
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_GET_DEFAULT,
    async (_event, request: CharacterExpressionGetDefaultRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new CharacterExpressionService(db);
        return service.getDefaultExpression(request.characterId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_GET_REFERENCE,
    async (_event, request: CharacterExpressionGetReferenceRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new CharacterExpressionService(db);
        return service.getReferenceById(request.id);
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
    DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_VALIDATE,
    async (_event, request: CharacterExpressionValidateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new CharacterExpressionService(db);
        return service.validateExpressionBinding(request.expressionId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_COUNT_BY_EXPRESSION,
    async (_event, request: CharacterExpressionCountByExpressionRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new CharacterExpressionService(db);
        return service.countByExpressionId(request.expressionId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_COUNT_BY_CHARACTER,
    async (_event, request: CharacterExpressionCountByCharacterRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new CharacterExpressionService(db);
        return service.countByCharacterId(request.characterId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_LIST_REFERENCING,
    async (_event, request: CharacterExpressionListReferencingRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new CharacterExpressionService(db);
        return service.listCharactersReferencingExpression(request.expressionId);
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
    DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_GET_SNAPSHOT,
    async (_event, request: CharacterExpressionGetSnapshotRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new CharacterExpressionService(db);
        return service.getSnapshot(request.referenceId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.CHARACTER_EXPRESSION_GET_CHARACTER_SNAPSHOTS,
    async (_event, request: CharacterExpressionGetCharacterSnapshotsRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new CharacterExpressionService(db);
        return service.getCharacterSnapshots(request.characterId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // ExpressionAction
  // ================================================================

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_LIST,
    async (_event, request: ExpressionActionListRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionActionService(db);
        return service.listExpressionActions(request.limit, request.offset);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_GET,
    async (_event, request: ExpressionActionGetRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionActionService(db);
        return service.getExpressionAction(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_GET_BY_ENTRY,
    async (_event, request: ExpressionActionGetByEntryRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionActionService(db);
        return service.getByEntryId(request.entryId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_CREATE,
    async (_event, request: ExpressionActionCreateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionActionService(db);
        return service.createExpressionAction({
          entryId: request.entryId,
          expressionId: request.expressionId,
          actionId: request.actionId,
          relationType: request.relationType,
          intensity: request.intensity,
          phaseAlignment: request.phaseAlignment,
          phaseOffsetMs: request.phaseOffsetMs,
          emotionContext: request.emotionContext,
          performanceNotes: request.notes,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_CREATE_WITH_ENTRY,
    async (_event, request: ExpressionActionCreateWithEntryRequest) => {
      try {
        const entryMeta = request.entry as unknown as Record<string, unknown> | undefined;
        if (entryMeta?.['isBuiltIn'] || entryMeta?.['sourceIdentity'] === 'OFFICIAL') {
          throw new HairuiboError(
            DATABASE_ENTRY_ERROR_CODES.DELETE_GUARD_BUILTIN_PROTECTED,
            '普通编辑操作不能创建内置或官方条目。',
          );
        }
        const db = await ctx.getGlobalDb();
        const service = new ExpressionActionService(db);
        return service.createExpressionActionWithEntry({
          entry: request.entry,
          expressionAction: request.expressionAction,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_UPDATE,
    async (_event, request: ExpressionActionUpdateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionActionService(db);
        return service.updateExpressionAction(request.id, {
          relationType: request.relationType,
          intensity: request.intensity,
          phaseAlignment: request.phaseAlignment,
          phaseOffsetMs: request.phaseOffsetMs,
          emotionContext: request.emotionContext,
          performanceNotes: request.notes,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_DELETE,
    async (_event, request: ExpressionActionDeleteRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionActionService(db);
        service.deleteExpressionAction(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_FIND_BY_EXPRESSION,
    async (_event, request: ExpressionActionFindByExpressionRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionActionService(db);
        return service.findByExpressionId(request.expressionId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_FIND_BY_ACTION,
    async (_event, request: ExpressionActionFindByActionRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionActionService(db);
        return service.findByActionId(request.actionId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_FIND_BY_RELATION_TYPE,
    async (_event, request: ExpressionActionFindByRelationTypeRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionActionService(db);
        return service.findByRelationType(request.relationType as ExpressionActionRelationType);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_COUNT, async () => {
    try {
      const db = await ctx.getGlobalDb();
      const service = new ExpressionActionService(db);
      return service.count();
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_GET_CONTEXT,
    async (_event, request: ExpressionActionGetContextRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionActionService(db);
        return service.getExpressionActionContext(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_RESOLVE_BY_EXPRESSION,
    async (_event, request: ExpressionActionResolveByExpressionRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionActionService(db);
        return service.resolveContextsByExpressionId(request.expressionId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_RESOLVE_BY_ACTION,
    async (_event, request: ExpressionActionResolveByActionRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionActionService(db);
        return service.resolveContextsByActionId(request.actionId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_IS_EXPRESSION_REFERENCED,
    async (_event, request: ExpressionActionIsExpressionReferencedRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionActionService(db);
        return service.isExpressionReferenced(request.expressionId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.EXPRESSION_ACTION_IS_ACTION_REFERENCED,
    async (_event, request: ExpressionActionIsActionReferencedRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ExpressionActionService(db);
        return service.isActionReferenced(request.actionId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Action
  // ================================================================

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

  ipcMain.handle(DATABASE_ENTRY_CHANNELS.ACTION_GET, async (_event, request: ActionGetRequest) => {
    try {
      const db = await ctx.getGlobalDb();
      const service = new ActionService(db);
      return service.getAction(request.id);
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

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
    DATABASE_ENTRY_CHANNELS.ACTION_DELETE,
    async (_event, request: ActionDeleteRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionService(db);
        service.deleteAction(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_ARCHIVE,
    async (_event, request: ActionArchiveRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionService(db);
        return service.archiveAction(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_FIND_BY_MODE,
    async (_event, request: ActionFindByModeRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionService(db);
        return service.findByMode(request.mode);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_FIND_BY_BODY_PART,
    async (_event, request: ActionFindByBodyPartRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionService(db);
        return service.findByBodyPart(request.bodyPart);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_GET_BODY_PARTS,
    async (_event, request: ActionGetBodyPartsRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionService(db);
        return service.getBodyParts(request.actionId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_ASSET_REF_ADD,
    async (_event, request: ActionAssetRefAddRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionService(db);
        return service.addReferenceAsset({
          actionId: request.actionId,
          assetId: request.assetId,
          role: request.role as
            | 'ACTION_REFERENCE'
            | 'POSE_REFERENCE'
            | 'PERFORMANCE_VIDEO'
            | 'MOTION_REFERENCE'
            | 'OTHER',
          notes: request.notes,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_ASSET_REF_REMOVE,
    async (_event, request: ActionAssetRefRemoveRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionService(db);
        service.removeReferenceAsset(request.referenceId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_ASSET_REF_LIST,
    async (_event, request: ActionAssetRefListRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionService(db);
        return service.listReferenceAssets(request.actionId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Action Sequence
  // ================================================================

  ipcMain.handle(DATABASE_ENTRY_CHANNELS.ACTION_SEQUENCE_LIST, async () => {
    try {
      const db = await ctx.getGlobalDb();
      const service = new DatabaseEntryService(db);
      return service.listActionSequences();
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_SEQUENCE_GET,
    async (_event, request: ActionSequenceGetRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        return service.getSequence(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_SEQUENCE_GET_BY_ACTION_ID,
    async (_event, request: ActionSequenceGetByActionIdRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        return service.getSequenceByActionId(request.actionId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_SEQUENCE_HAS_DATA,
    async (_event, request: ActionSequenceHasDataRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        return service.hasSequenceData(request.actionId);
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
    DATABASE_ENTRY_CHANNELS.ACTION_SEQUENCE_UPDATE,
    async (_event, request: ActionSequenceUpdateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        return service.updateSequence(request.id, {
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
    DATABASE_ENTRY_CHANNELS.ACTION_SEQUENCE_DELETE,
    async (_event, request: ActionSequenceDeleteRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        service.deleteSequence(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Action Participant
  // ================================================================

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_PARTICIPANT_ADD,
    async (_event, request: ActionParticipantAddRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        return service.addParticipant({
          sequenceId: request.sequenceId,
          slotId: request.slotId,
          label: request.label,
          role: request.role,
          description: request.description,
          orderIndex: request.orderIndex,
          metadata: request.metadata,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_PARTICIPANT_UPDATE,
    async (_event, request: ActionParticipantUpdateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        return service.updateParticipant(request.id, {
          label: request.label,
          role: request.role,
          description: request.description,
          orderIndex: request.orderIndex,
          metadata: request.metadata,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_PARTICIPANT_UPDATE_TRACK,
    async (_event, request: ActionParticipantUpdateTrackRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        return service.updateParticipantTrack(request.id, {
          name: request.name,
          description: request.description,
          orderIndex: request.orderIndex,
          metadata: request.metadata,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_PARTICIPANT_REMOVE,
    async (_event, request: ActionParticipantRemoveRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        service.removeParticipant(request.slotId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_PARTICIPANT_LIST,
    async (_event, request: ActionParticipantListRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        return service.listParticipants(request.sequenceId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_PARTICIPANT_LIST_TRACKS,
    async (_event, request: ActionParticipantListTracksRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        return service.listParticipantTracks(request.sequenceId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Action Phase
  // ================================================================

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
    DATABASE_ENTRY_CHANNELS.ACTION_PHASE_UPDATE,
    async (_event, request: ActionPhaseUpdateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        return service.updatePhase(request.id, {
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
    DATABASE_ENTRY_CHANNELS.ACTION_PHASE_REMOVE,
    async (_event, request: ActionPhaseRemoveRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        service.removePhase(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_PHASE_LIST,
    async (_event, request: ActionPhaseListRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        return service.listPhases(request.sequenceId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_PHASE_LIST_BY_TIME,
    async (_event, request: ActionPhaseListByTimeRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        return service.listPhasesByTime(request.sequenceId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Action Track Phase
  // ================================================================

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_TRACK_PHASE_SET,
    async (_event, request: ActionTrackPhaseSetRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        return service.setTrackPhaseData({
          trackId: request.trackId,
          phaseId: request.phaseId,
          actionDescription: request.actionDescription,
          pose: request.pose,
          movement: request.movement,
          intensity: request.intensity,
          notes: request.notes,
          metadata: request.metadata,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_TRACK_PHASE_GET,
    async (_event, request: ActionTrackPhaseGetRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        return service.getTrackPhaseData(request.trackId, request.phaseId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_TRACK_PHASE_LIST,
    async (_event, request: ActionTrackPhaseListRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        return service.listTrackPhases(request.trackId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Action Phase Video Range
  // ================================================================

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_PHASE_VIDEO_RANGE_ADD,
    async (_event, request: ActionPhaseVideoRangeAddRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        return service.addPhaseVideoRange({
          phaseId: request.phaseId,
          assetReferenceId: request.assetReferenceId,
          sourceStartTime: request.sourceStartTime,
          sourceEndTime: request.sourceEndTime,
          notes: request.notes,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_PHASE_VIDEO_RANGE_UPDATE,
    async (_event, request: ActionPhaseVideoRangeUpdateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        return service.updatePhaseVideoRange(request.id, {
          sourceStartTime: request.sourceStartTime,
          sourceEndTime: request.sourceEndTime,
          notes: request.notes,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_PHASE_VIDEO_RANGE_REMOVE,
    async (_event, request: ActionPhaseVideoRangeRemoveRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        service.removePhaseVideoRange(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_PHASE_VIDEO_RANGE_LIST,
    async (_event, request: ActionPhaseVideoRangeListRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionSequenceService(db);
        return service.listPhaseVideoRanges(request.phaseId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Action Interaction
  // ================================================================

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_INTERACTION_CREATE,
    async (_event, request: ActionInteractionCreateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionInteractionService(db);
        return service.createInteraction({
          sequenceId: request.sequenceId,
          sourceSlotId: request.sourceSlotId,
          targetSlotId: request.targetSlotId,
          interactionType: request.interactionType,
          time: request.time,
          targetBodyPart: request.targetBodyPart,
          distance: request.distance,
          facing: request.facing,
          relativePosition: request.relativePosition,
          notes: request.notes,
          metadata: request.metadata,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_INTERACTION_GET,
    async (_event, request: ActionInteractionGetRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionInteractionService(db);
        return service.getInteraction(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_INTERACTION_LIST,
    async (_event, request: ActionInteractionListRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionInteractionService(db);
        return service.listInteractions(request.sequenceId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_INTERACTION_UPDATE,
    async (_event, request: ActionInteractionUpdateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionInteractionService(db);
        return service.updateInteraction(request.id, {
          interactionType: request.interactionType,
          time: request.time,
          targetBodyPart: request.targetBodyPart,
          distance: request.distance,
          facing: request.facing,
          relativePosition: request.relativePosition,
          notes: request.notes,
          metadata: request.metadata,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_INTERACTION_DELETE,
    async (_event, request: ActionInteractionDeleteRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionInteractionService(db);
        service.deleteInteraction(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.ACTION_INTERACTION_COUNT,
    async (_event, request: ActionInteractionCountRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new ActionInteractionService(db);
        return service.countInteractions(request.sequenceId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Dialogue Case
  // ================================================================

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DIALOGUE_CASE_LIST,
    async (_event, request: DialogueCaseListRequest) => {
      try {
        void request;
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        return service.listDialogueCases();
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DIALOGUE_CASE_GET,
    async (_event, request: DialogueCaseGetRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DialogueCaseService(db);
        return service.getDialogueCase(request.id);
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
    DATABASE_ENTRY_CHANNELS.DIALOGUE_CASE_CREATE,
    async (_event, request: DialogueCaseCreateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DialogueCaseService(db);
        return service.createDialogueCase({
          entryId: request.entryId,
          sourceType: request.sourceType,
          sceneContext: request.sceneContext,
          dramaticGoal: request.dramaticGoal,
          conflict: request.conflict,
          overallRhythm: request.overallRhythm,
          emotionalArc: request.emotionalArc,
          dialogueStrategy: request.dialogueStrategy,
          performanceAnalysis: request.performanceAnalysis,
          promptAnalysis: request.promptAnalysis,
          metadata: request.metadata,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DIALOGUE_CASE_UPDATE,
    async (_event, request: DialogueCaseUpdateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DialogueCaseService(db);
        return service.updateDialogueCase(request.id, {
          sourceType: request.sourceType,
          sceneContext: request.sceneContext,
          dramaticGoal: request.dramaticGoal,
          conflict: request.conflict,
          overallRhythm: request.overallRhythm,
          emotionalArc: request.emotionalArc,
          dialogueStrategy: request.dialogueStrategy,
          performanceAnalysis: request.performanceAnalysis,
          promptAnalysis: request.promptAnalysis,
          metadata: request.metadata,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DIALOGUE_CASE_DELETE,
    async (_event, request: DialogueCaseDeleteRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DialogueCaseService(db);
        service.deleteDialogueCase(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Dialogue Participant Slot
  // ================================================================

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DIALOGUE_PARTICIPANT_SLOT_ADD,
    async (_event, request: DialogueParticipantSlotAddRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DialogueCaseService(db);
        return service.addParticipantSlot({
          dialogueCaseId: request.dialogueCaseId,
          slotId: request.slotId,
          label: request.label,
          role: request.role,
          description: request.description,
          metadata: request.metadata,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DIALOGUE_PARTICIPANT_SLOT_GET,
    async (_event, request: DialogueParticipantSlotGetRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DialogueCaseService(db);
        return service.getParticipantSlot(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DIALOGUE_PARTICIPANT_SLOT_LIST,
    async (_event, request: DialogueParticipantSlotListRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DialogueCaseService(db);
        return service.listParticipantSlots(request.dialogueCaseId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DIALOGUE_PARTICIPANT_SLOT_UPDATE,
    async (_event, request: DialogueParticipantSlotUpdateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DialogueCaseService(db);
        return service.updateParticipantSlot(request.id, {
          label: request.label,
          role: request.role,
          description: request.description,
          metadata: request.metadata,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DIALOGUE_PARTICIPANT_SLOT_REMOVE,
    async (_event, request: DialogueParticipantSlotRemoveRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DialogueCaseService(db);
        service.removeParticipantSlot(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Dialogue Turn
  // ================================================================

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DIALOGUE_TURN_LIST,
    async (_event, request: DialogueTurnListRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DialogueCaseService(db);
        return service.listTurns(request.dialogueCaseId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DIALOGUE_TURN_GET,
    async (_event, request: DialogueTurnGetRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DialogueCaseService(db);
        return service.getTurn(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DIALOGUE_TURN_CREATE,
    async (_event, request: DialogueTurnCreateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DialogueCaseService(db);
        return service.addTurn({
          dialogueCaseId: request.dialogueCaseId,
          index: request.index,
          speakerSlotId: request.speakerSlotId,
          text: request.text,
          speechSpeed: request.speechSpeed,
          pause: request.pause,
          emphasis: request.emphasis,
          tone: request.tone,
          subtext: request.subtext,
          intention: request.intention,
          responseToTurnId: request.responseToTurnId,
          actionRef: request.actionRef,
          expressionRef: request.expressionRef,
          gaze: request.gaze,
          breath: request.breath,
          performanceNote: request.performanceNote,
          metadata: request.metadata,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DIALOGUE_TURN_UPDATE,
    async (_event, request: DialogueTurnUpdateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DialogueCaseService(db);
        return service.updateTurn(request.id, {
          index: request.index,
          speakerSlotId: request.speakerSlotId,
          text: request.text,
          speechSpeed: request.speechSpeed,
          pause: request.pause,
          emphasis: request.emphasis,
          tone: request.tone,
          subtext: request.subtext,
          intention: request.intention,
          responseToTurnId: request.responseToTurnId,
          actionRef: request.actionRef,
          expressionRef: request.expressionRef,
          gaze: request.gaze,
          breath: request.breath,
          performanceNote: request.performanceNote,
          metadata: request.metadata,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DIALOGUE_TURN_DELETE,
    async (_event, request: DialogueTurnDeleteRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DialogueCaseService(db);
        service.removeTurn(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DIALOGUE_TURN_COUNT,
    async (_event, request: DialogueTurnCountRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DialogueCaseService(db);
        return service.countTurns(request.dialogueCaseId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DIALOGUE_TURN_REORDER,
    async (_event, request: DialogueTurnReorderRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DialogueCaseService(db);
        const orderMap = new Map<string, number>(
          request.turnIds.map((id: string, idx: number) => [id, idx]),
        );
        service.reorderTurns(request.dialogueCaseId, orderMap);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Dialogue Timeline
  // ================================================================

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

  // ================================================================
  // Global Scene Template
  // ================================================================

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
    DATABASE_ENTRY_CHANNELS.GLOBAL_SCENE_TEMPLATE_GET,
    async (_event, request: GlobalSceneTemplateGetRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryService(db);
        return service.getSceneTemplateDetail(request.id);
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
        // TODO(A35-bridge): createSceneTemplateWithEntry requires { entry, template } where
        // template is Omit<CreateGlobalSceneTemplateInput, 'entryId'> — must include `name`.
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
        // Update the entry part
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
        // Return updated detail
        return service.getSceneTemplateDetail(request.id);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.GLOBAL_SCENE_TEMPLATE_DELETE,
    async (_event, request: GlobalSceneTemplateDeleteRequest) => {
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
        service.softDeleteEntry(template.entryId);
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

  // ================================================================
  // Global↔Project Binding (A07)
  // ================================================================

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
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_LIST_BINDINGS,
    async (_event, request: DbEntryListBindingsRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getProjectDb();
        const service = new DatabaseBindingService(globalDb, projectDb);
        const result = service.listEntryBindings(request.entryId);
        return {
          entryId: request.entryId,
          projectIds: result.bindings.map((b: { projectId: string }) => b.projectId),
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_CHECK_UPDATES,
    async (_event, request: DbEntryCheckUpdatesRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryAssetService(db);
        const result = service.checkSourceSync(request.entryId);
        return {
          entryId: request.entryId,
          versionMismatch: result.versionMismatch,
          fingerprintMismatch: result.fingerprintMismatch,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Version/Source/Compare (A07)
  // ================================================================

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_GET_VERSION_INFO,
    async (_event, request: DbEntryGetVersionInfoRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryAssetService(db);
        return service.getVersionInfo(request.entryId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_GET_VERSIONS,
    async (_event, request: DbEntryGetVersionsRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryAssetService(db);
        const versions = service.getEntryVersions(request.entryId);
        return { versions, total: versions.length };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_GET_LATEST_VERSION,
    async (_event, request: DbEntryGetLatestVersionRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryAssetService(db);
        return service.getLatestVersion(request.entryId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_CREATE_VERSION_SNAPSHOT,
    async (_event, request: DbEntryCreateVersionSnapshotRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryAssetService(db);
        return service.createVersionSnapshot(request.entryId, request.metadata, request.source);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_GET_UPDATE_STATE,
    async (_event, request: DbEntryGetUpdateStateRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const assetService = new DatabaseEntryAssetService(db);
        const state = assetService.getUpdateState(request.entryId);
        const latestVersion = assetService.getLatestVersion(request.entryId);
        const entryService = new DatabaseEntryService(db);
        const entry = entryService.getEntry(request.entryId);
        return {
          entryId: request.entryId,
          state,
          latestVersionNumber: latestVersion?.versionNumber ?? null,
          currentChecksum: entry.sourceFingerprint ?? null,
          latestChecksum: latestVersion?.checksum ?? null,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_FORK,
    async (_event, request: DbEntryForkRequest) => {
      try {
        const db = await ctx.getGlobalDb();
        const service = new DatabaseEntryAssetService(db);
        // TODO(A35-bridge): DatabaseEntryForkInput only has entryId/name/createdBy — no description field.
        const result = service.forkEntry({
          entryId: request.entryId,
          name: request.name,
        });
        return {
          entry: result.forkedEntry,
          versionId: result.forkedVersion.id,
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

  // ================================================================
  // Global↔Project Binding (A08)
  // ================================================================

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_COPY_TO_PROJECT,
    async (_event, request: DbEntryCopyToProjectRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getWritableProjectDb();
        const service = new DatabaseBindingService(globalDb, projectDb);
        const result = service.copyGlobalEntryToProject(request.sourceEntryId, request.projectId);
        // Deserialize snapshot payload to reconstruct the copied entry data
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
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_GET_BINDING_STATE,
    async (_event, request: DbEntryGetBindingStateRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getProjectDb();
        const service = new DatabaseBindingService(globalDb, projectDb);
        return service.getBindingState(request.sourceEntryId, request.projectId);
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
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_COMPARE_BINDING,
    async (_event, request: DbEntryCompareBindingRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getProjectDb();
        const service = new DatabaseBindingService(globalDb, projectDb);
        const binding = service.getBindingState(request.sourceEntryId, request.projectId);
        const compareResult = service.compareBindingVersion(
          request.sourceEntryId,
          request.projectId,
        );
        return {
          binding,
          sourceEntry: compareResult.sourceEntry,
          targetEntry: compareResult.targetEntry,
          isIdentical: compareResult.isIdentical,
          differences: compareResult.differences,
        };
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
        // Deserialize snapshot payload to reconstruct the forked entry data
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
        // Deserialize snapshot payload to reconstruct the updated entry data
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
    DATABASE_ENTRY_CHANNELS.DB_ENTRY_SAVE_AS_GLOBAL,
    async (_event, request: DbEntrySaveAsGlobalRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getProjectDb();
        const service = new ProjectLocationSaveService({ globalDb, projectDb });
        const result = service.saveAsTemplate({
          projectId: request.projectId,
          locationId: request.entryId,
          name: request.name,
          category: request.category,
        });
        // Fetch the created entry from Global DB for the response
        const entryService = new DatabaseEntryService(globalDb);
        const entry = entryService.getEntry(result.entryId);
        return {
          entry,
          versionId: result.templateId,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Location Domain (M08-A)
  // ================================================================

  // ---- Location CRUD ----

  ipcMain.handle(LOCATION_CHANNELS.LOCATION_LIST, async (_event, request: LocationListRequest) => {
    try {
      const projectDb = ctx.getProjectDb();
      const service = new LocationService(projectDb);
      return service.listLocations(request.projectId, {
        includeArchived: request.includeArchived,
        orderBy: request.orderBy,
        limit: request.limit,
        offset: request.offset,
      });
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

  ipcMain.handle(LOCATION_CHANNELS.LOCATION_GET, async (_event, request: LocationGetRequest) => {
    try {
      const projectDb = ctx.getProjectDb();
      const service = new LocationService(projectDb);
      return service.getLocation(request.id, request.projectId);
    } catch (error) {
      throw toIpcRejection(error);
    }
  });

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
    LOCATION_CHANNELS.LOCATION_UPDATE,
    async (_event, request: LocationUpdateRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const service = new LocationService(projectDb);
        const { id, projectId, ...input } = request;
        return service.updateLocation(
          id,
          projectId,
          input as Parameters<typeof service.updateLocation>[2],
        );
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.LOCATION_DELETE_GUARD,
    async (_event, request: LocationDeleteRequest) => {
      try {
        const service = new LocationService(ctx.getProjectDb());
        const references = service.getDeleteReferences(request.id, request.projectId);
        return {
          canDelete: references.length === 0,
          references: references.map((ref) => ({
            ...ref, sourceType: 'STORY_SCENE', category: 'EXTERNAL_CONSUMER', canAutoCleanup: false,
          })),
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.LOCATION_DELETE,
    async (_event, request: LocationDeleteRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const service = new LocationService(projectDb);
        service.deleteLocation(request.id, request.projectId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.LOCATION_SEARCH,
    async (_event, request: LocationSearchRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const service = new LocationService(projectDb);
        return service.listLocations(request.projectId, {
          query: request.query,
          includeArchived: request.includeArchived,
          limit: request.limit,
          offset: request.offset,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ---- Scene Environment State ----

  ipcMain.handle(
    LOCATION_CHANNELS.ENVIRONMENT_STATE_LIST,
    async (_event, request: EnvironmentStateListRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const sceneService = new SceneService(projectDb);
        const sceneLookup = new StorySceneServiceLookupAdapter(sceneService);
        const locationRepo = new LocationRepository(projectDb);
        const envStateRepo = new SceneEnvironmentStateRepository(projectDb);
        const service = new SceneEnvironmentStateService({
          sceneLookup,
          locationRepo,
          repo: envStateRepo,
        });
        if (request.locationId) {
          return service.listByLocation(request.locationId, request.projectId);
        }
        return service.listByProject(request.projectId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.ENVIRONMENT_STATE_GET,
    async (_event, request: EnvironmentStateGetRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const sceneService = new SceneService(projectDb);
        const sceneLookup = new StorySceneServiceLookupAdapter(sceneService);
        const locationRepo = new LocationRepository(projectDb);
        const envStateRepo = new SceneEnvironmentStateRepository(projectDb);
        const service = new SceneEnvironmentStateService({
          sceneLookup,
          locationRepo,
          repo: envStateRepo,
        });
        return service.getState(request.id, request.projectId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.ENVIRONMENT_STATE_CREATE,
    async (_event, request: EnvironmentStateCreateRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const sceneService = new SceneService(projectDb);
        const sceneLookup = new StorySceneServiceLookupAdapter(sceneService);
        const locationRepo = new LocationRepository(projectDb);
        const envStateRepo = new SceneEnvironmentStateRepository(projectDb);
        const service = new SceneEnvironmentStateService({
          sceneLookup,
          locationRepo,
          repo: envStateRepo,
        });
        return service.createState(request as Parameters<typeof service.createState>[0]);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.ENVIRONMENT_STATE_UPDATE,
    async (_event, request: EnvironmentStateUpdateRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const sceneService = new SceneService(projectDb);
        const sceneLookup = new StorySceneServiceLookupAdapter(sceneService);
        const locationRepo = new LocationRepository(projectDb);
        const envStateRepo = new SceneEnvironmentStateRepository(projectDb);
        const service = new SceneEnvironmentStateService({
          sceneLookup,
          locationRepo,
          repo: envStateRepo,
        });
        const { id, projectId, ...input } = request;
        return service.updateState(
          id,
          projectId,
          input as Parameters<typeof service.updateState>[2],
        );
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.ENVIRONMENT_STATE_SET_DEFAULT,
    async (_event, request: EnvironmentStateSetDefaultRequest) => {
      try {
        // TODO(A35-bridge): A21 uses 1:1 scene cardinality — isDefault is deprecated.
        // This handler returns the state unchanged as a no-op placeholder.
        const projectDb = ctx.getProjectDb();
        const sceneService = new SceneService(projectDb);
        const sceneLookup = new StorySceneServiceLookupAdapter(sceneService);
        const locationRepo = new LocationRepository(projectDb);
        const envStateRepo = new SceneEnvironmentStateRepository(projectDb);
        const service = new SceneEnvironmentStateService({
          sceneLookup,
          locationRepo,
          repo: envStateRepo,
        });
        return service.getState(request.id, request.projectId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.ENVIRONMENT_STATE_DELETE,
    async (_event, request: EnvironmentStateDeleteRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const sceneService = new SceneService(projectDb);
        const sceneLookup = new StorySceneServiceLookupAdapter(sceneService);
        const locationRepo = new LocationRepository(projectDb);
        const envStateRepo = new SceneEnvironmentStateRepository(projectDb);
        const service = new SceneEnvironmentStateService({
          sceneLookup,
          locationRepo,
          repo: envStateRepo,
        });
        service.deleteState(request.id, request.projectId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ---- Spatial Anchor ----

  ipcMain.handle(
    LOCATION_CHANNELS.SPATIAL_ANCHOR_LIST,
    async (_event, request: SpatialAnchorListRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const locationRepo = new LocationRepository(projectDb);
        const anchorRepo = new SpatialAnchorRepository(projectDb);
        const service = new SpatialAnchorService({
          locationRepo,
          repo: anchorRepo,
        });
        if (request.locationId) {
          return service.listByLocation(request.locationId, request.projectId);
        }
        return service.listByProject(request.projectId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.SPATIAL_ANCHOR_GET,
    async (_event, request: SpatialAnchorGetRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const locationRepo = new LocationRepository(projectDb);
        const anchorRepo = new SpatialAnchorRepository(projectDb);
        const service = new SpatialAnchorService({
          locationRepo,
          repo: anchorRepo,
        });
        return service.getAnchor(request.id, request.projectId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.SPATIAL_ANCHOR_CREATE,
    async (_event, request: SpatialAnchorCreateRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const locationRepo = new LocationRepository(projectDb);
        const anchorRepo = new SpatialAnchorRepository(projectDb);
        const service = new SpatialAnchorService({
          locationRepo,
          repo: anchorRepo,
        });
        return service.createAnchor(request as Parameters<typeof service.createAnchor>[0]);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.SPATIAL_ANCHOR_UPDATE,
    async (_event, request: SpatialAnchorUpdateRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const locationRepo = new LocationRepository(projectDb);
        const anchorRepo = new SpatialAnchorRepository(projectDb);
        const service = new SpatialAnchorService({
          locationRepo,
          repo: anchorRepo,
        });
        const { id, projectId, ...input } = request;
        return service.updateAnchor(
          id,
          projectId,
          input as Parameters<typeof service.updateAnchor>[2],
        );
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.SPATIAL_ANCHOR_DELETE,
    async (_event, request: SpatialAnchorDeleteRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const locationRepo = new LocationRepository(projectDb);
        const anchorRepo = new SpatialAnchorRepository(projectDb);
        const service = new SpatialAnchorService({
          locationRepo,
          repo: anchorRepo,
        });
        service.deleteAnchor(request.id, request.projectId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ---- Blocking Preset ----

  ipcMain.handle(
    LOCATION_CHANNELS.BLOCKING_PRESET_LIST,
    async (_event, request: BlockingPresetListRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const locationRepo = new LocationRepository(projectDb);
        const presetRepo = new BlockingPresetRepository(projectDb);
        const service = new BlockingPresetService({
          repo: presetRepo,
          locationRepo,
        });
        if (request.locationId) {
          return service.listByLocation(request.locationId, request.projectId);
        }
        // Project-wide listing not available in BlockingPresetService;
        // return empty result — caller should always provide locationId
        return [];
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.BLOCKING_PRESET_GET,
    async (_event, request: BlockingPresetGetRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const locationRepo = new LocationRepository(projectDb);
        const presetRepo = new BlockingPresetRepository(projectDb);
        const service = new BlockingPresetService({
          repo: presetRepo,
          locationRepo,
        });
        return service.getBlockingPresetDetail(request.id, request.projectId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.BLOCKING_PRESET_CREATE,
    async (_event, request: BlockingPresetCreateRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const locationRepo = new LocationRepository(projectDb);
        const presetRepo = new BlockingPresetRepository(projectDb);
        const service = new BlockingPresetService({
          repo: presetRepo,
          locationRepo,
        });
        return service.createBlockingPreset(
          request as Parameters<typeof service.createBlockingPreset>[0],
        );
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.BLOCKING_PRESET_UPDATE,
    async (_event, request: BlockingPresetUpdateRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const locationRepo = new LocationRepository(projectDb);
        const presetRepo = new BlockingPresetRepository(projectDb);
        const service = new BlockingPresetService({
          repo: presetRepo,
          locationRepo,
        });
        const { id, projectId, ...input } = request;
        return service.updateBlockingPreset(
          id,
          projectId,
          input as Parameters<typeof service.updateBlockingPreset>[2],
        );
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.BLOCKING_PRESET_SET_DEFAULT,
    async (_event, request: BlockingPresetSetDefaultRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const locationRepo = new LocationRepository(projectDb);
        const presetRepo = new BlockingPresetRepository(projectDb);
        const service = new BlockingPresetService({
          repo: presetRepo,
          locationRepo,
        });
        return service.updateBlockingPreset(request.id, request.projectId, { isDefault: true });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.BLOCKING_PRESET_DELETE,
    async (_event, request: BlockingPresetDeleteRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const locationRepo = new LocationRepository(projectDb);
        const presetRepo = new BlockingPresetRepository(projectDb);
        const service = new BlockingPresetService({
          repo: presetRepo,
          locationRepo,
        });
        service.deleteBlockingPreset(request.id, request.projectId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ---- Location Context / Detail ----

  ipcMain.handle(
    LOCATION_CHANNELS.LOCATION_GET_CONTEXT,
    async (_event, request: LocationGetContextRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const service = new ProjectSceneContextService(projectDb);
        return service.get(request.sceneId, request.projectId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.LOCATION_GET_DETAIL,
    async (_event, request: LocationGetDetailRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const service = new ProjectSceneContextService(projectDb);
        return service.getLocationDetail(request.sceneId, request.projectId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ---- Scene Location Binding ----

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
    LOCATION_CHANNELS.SCENE_LOCATION_UNBIND,
    async (_event, request: SceneLocationUnbindRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const service = new StoryService(projectDb);
        return service.updateScene(request.sceneId, request.projectId, {
          locationId: null,
        });
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.SCENE_LOCATION_GET_BINDING,
    async (_event, request: SceneLocationGetBindingRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const service = new StoryService(projectDb);
        const scene = service.getScene(request.sceneId, request.projectId);
        return {
          sceneId: scene.id,
          locationId: scene.locationId,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ---- Location Asset Binding ----

  ipcMain.handle(
    LOCATION_CHANNELS.LOCATION_ASSET_LIST,
    async (_event, request: LocationAssetListRequest) => {
      try {
        const projectDb = ctx.getProjectDb();
        const service = new AssetReferenceService(projectDb);
        return service.list(request.projectId, undefined, 'LOCATION', request.locationId);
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
    LOCATION_CHANNELS.LOCATION_ASSET_UNBIND,
    async (_event, request: LocationAssetUnbindRequest) => {
      try {
        const projectDb = ctx.getWritableProjectDb();
        const service = new AssetReferenceService(projectDb);
        const projectId = ctx.sessionService.getCurrentProjectId();
        if (!projectId) {
          throw new HairuiboError(
            PROJECT_ERROR_CODES.PROJECT_NOT_OPEN,
            'No active project session',
          );
        }
        service.detach(projectId, request.referenceId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ---- Location Global↔Project Binding ----

  ipcMain.handle(
    LOCATION_CHANNELS.LOCATION_GLOBAL_BIND,
    async (_event, request: LocationGlobalBindRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getProjectDb();
        const service = new DatabaseBindingService(globalDb, projectDb);
        service.bindEntryToProject(request.globalEntryId, request.projectId);
        return {
          globalEntryId: request.globalEntryId,
          projectId: request.projectId,
          bound: true,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.LOCATION_GLOBAL_UNBIND,
    async (_event, request: LocationGlobalUnbindRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getProjectDb();
        const service = new DatabaseBindingService(globalDb, projectDb);
        const unbound = service.unbindEntryFromProject(request.globalEntryId, request.projectId);
        return {
          globalEntryId: request.globalEntryId,
          projectId: request.projectId,
          unbound,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.LOCATION_GLOBAL_COPY_TO_PROJECT,
    async (_event, request: LocationGlobalCopyToProjectRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getProjectDb();
        const service = new SceneTemplateCopyService({ globalDb, projectDb });
        return service.copyToProject(request.templateId, request.projectId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.LOCATION_GLOBAL_COPY_TO_GLOBAL,
    async (_event, request: LocationGlobalCopyToGlobalRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getProjectDb();
        const service = new ProjectLocationSaveService({ globalDb, projectDb });
        const result = service.saveAsTemplate({
          projectId: request.projectId,
          locationId: request.locationId,
          name: request.name,
          category: request.category,
        });
        // Fetch the created entry from Global DB for the response
        const entryService = new DatabaseEntryService(globalDb);
        const entry = entryService.getEntry(result.entryId);
        return {
          entry,
          versionId: result.templateId,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    LOCATION_CHANNELS.LOCATION_GLOBAL_LIST_LINKS,
    async (_event, request: LocationGlobalListLinksRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getProjectDb();
        const service = new DatabaseBindingService(globalDb, projectDb);
        if (request.locationId) {
          const result = service.listEntryBindings(request.locationId);
          return result.bindings.map((b: { projectId: string }) => b.projectId);
        }
        // Project-wide: list all bindings for the project
        // DatabaseBindingService doesn't have a project-wide list method;
        // return empty array as stub — caller should provide locationId
        return [];
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // WorkScope Binding (M08-A31) — 12 handlers
  // ================================================================

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.WORKSCOPE_BIND,
    async (_event, request: WorkScopeBindRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getWritableProjectDb();
        const service = new WorkScopeBindingService(globalDb, projectDb);
        const workScope: WorkScopeRef = {
          scopeType: request.scopeType as WorkScopeRef['scopeType'],
          scopeId: request.scopeId,
        };
        const result = service.bindToWorkScope({
          sourceEntryId: request.sourceEntryId,
          workScope,
          relationshipType: request.relationshipType,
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
    DATABASE_ENTRY_CHANNELS.WORKSCOPE_UNBIND,
    async (_event, request: WorkScopeUnbindRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getWritableProjectDb();
        const service = new WorkScopeBindingService(globalDb, projectDb);
        const workScope: WorkScopeRef = {
          scopeType: request.scopeType as WorkScopeRef['scopeType'],
          scopeId: request.scopeId,
        };
        return service.unbindFromWorkScope({
          sourceEntryId: request.sourceEntryId,
          workScope,
        });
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
    DATABASE_ENTRY_CHANNELS.WORKSCOPE_GET_BINDING,
    async (_event, request: WorkScopeGetBindingRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getProjectDb();
        const service = new WorkScopeBindingService(globalDb, projectDb);
        const workScope: WorkScopeRef = {
          scopeType: request.scopeType as WorkScopeRef['scopeType'],
          scopeId: request.scopeId,
        };
        const result = service.getWorkScopeBinding(request.sourceEntryId, workScope);
        if (!result) return null;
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
    DATABASE_ENTRY_CHANNELS.WORKSCOPE_REFRESH_BINDING,
    async (_event, request: WorkScopeRefreshBindingRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getWritableProjectDb();
        const service = new WorkScopeBindingService(globalDb, projectDb);
        const workScope: WorkScopeRef = {
          scopeType: request.scopeType as WorkScopeRef['scopeType'],
          scopeId: request.scopeId,
        };
        const result = service.refreshWorkScopeBinding(request.sourceEntryId, workScope);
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
    DATABASE_ENTRY_CHANNELS.WORKSCOPE_FORK_BINDING,
    async (_event, request: WorkScopeForkBindingRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getWritableProjectDb();
        const service = new WorkScopeBindingService(globalDb, projectDb);
        const workScope: WorkScopeRef = {
          scopeType: request.scopeType as WorkScopeRef['scopeType'],
          scopeId: request.scopeId,
        };
        const result = service.forkWorkScopeBinding(
          request.sourceEntryId,
          workScope,
          request.forkName,
        );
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
    DATABASE_ENTRY_CHANNELS.WORKSCOPE_UPDATE_FROM_SOURCE,
    async (_event, request: WorkScopeUpdateFromSourceRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getWritableProjectDb();
        const service = new WorkScopeBindingService(globalDb, projectDb);
        const workScope: WorkScopeRef = {
          scopeType: request.scopeType as WorkScopeRef['scopeType'],
          scopeId: request.scopeId,
        };
        const result = service.updateFromSource(request.sourceEntryId, workScope);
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
    DATABASE_ENTRY_CHANNELS.WORKSCOPE_GET_BINDING_WITH_SOURCE,
    async (_event, request: WorkScopeGetBindingWithSourceRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getProjectDb();
        const service = new WorkScopeBindingService(globalDb, projectDb);
        const workScope: WorkScopeRef = {
          scopeType: request.scopeType as WorkScopeRef['scopeType'],
          scopeId: request.scopeId,
        };
        const result = service.getWorkScopeBindingWithSource(request.sourceEntryId, workScope);
        if (!result) return null;
        return {
          binding: result.binding,
          workScope: { scopeType: result.workScope.scopeType, scopeId: result.workScope.scopeId },
          status: result.status as string,
          sourceEntry: result.sourceEntry,
          assetRefs: result.assetRefs,
          snapshot: result.snapshot,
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
        return {
          entry: result.entry,
          assetRefs: result.assetRefs,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.WORKSCOPE_COUNT_ACTIVE_BINDINGS,
    async (_event, request: WorkScopeCountActiveBindingsRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getProjectDb();
        const service = new WorkScopeBindingService(globalDb, projectDb);
        return service.countActiveWorkScopeBindings(request.sourceEntryId);
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Explicit Sync (M08-A32 PART-1) — 5 handlers
  // ================================================================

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
    DATABASE_ENTRY_CHANNELS.SYNC_COMPARE,
    async (_event, request: SyncCompareRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getProjectDb();
        const service = new ExplicitSyncService(globalDb, projectDb);
        const workScope: WorkScopeRef = {
          scopeType: request.scopeType as WorkScopeRef['scopeType'],
          scopeId: request.scopeId,
        };
        const result = service.compare(request.sourceEntryId, workScope);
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
    DATABASE_ENTRY_CHANNELS.SYNC_HANDLE_SOURCE_MISSING,
    async (_event, request: SyncHandleSourceMissingRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getWritableProjectDb();
        const service = new ExplicitSyncService(globalDb, projectDb);
        const workScope: WorkScopeRef = {
          scopeType: request.scopeType as WorkScopeRef['scopeType'],
          scopeId: request.scopeId,
        };
        const result = service.handleSourceMissing(request.sourceEntryId, workScope);
        return {
          sourceEntryId: result.sourceEntryId,
          workScope: { scopeType: result.workScope.scopeType, scopeId: result.workScope.scopeId },
          status: 'SOURCE_MISSING' as const,
          snapshot: result.snapshot,
          snapshotEntry: result.snapshotEntry,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.SYNC_BATCH_RESOLVE_STATUS,
    async (_event, request: SyncBatchResolveStatusRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const projectDb = ctx.getProjectDb();
        const service = new ExplicitSyncService(globalDb, projectDb);
        const workScope: WorkScopeRef = {
          scopeType: request.scopeType as WorkScopeRef['scopeType'],
          scopeId: request.scopeId,
        };
        const results = service.batchResolveSyncStatus(workScope);
        return results.map((r) => ({
          sourceEntryId: r.sourceEntryId,
          workScope: { scopeType: r.workScope.scopeType, scopeId: r.workScope.scopeId },
          status: r.status,
          needsDecision: r.needsDecision,
          availableDecisions: r.availableDecisions,
        }));
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Database Import (M08-A32 PART-2) — 6 handlers
  // ================================================================

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.IMPORT_FROM_ARCHIVE,
    async (_event, request: ImportFromArchiveRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const service = new DatabaseImportService(globalDb);
        const picked = await dialog.showOpenDialog({title: '选择要导入的资料包', properties: ['openFile'], filters: [{name: '数据库包', extensions: ['zip', 'hrdb']}]});
        if (picked.canceled || !picked.filePaths[0]) throw new Error('已取消导入。');
        const result = await service.importFromArchive(picked.filePaths[0], {
          validateSchema: true,
          verifyIntegrity: true,
          verifySignature: request.verifySignature,
          signaturePublicKey: request.signaturePublicKey,
          createBackup: true,

        });
        return {
          success: result.success,
          totalProcessed: result.totalProcessed,
          added: result.added,
          updated: result.updated,
          skipped: result.skipped,
          forked: result.forked,
          durationMs: result.durationMs,
          backupPath: result.backupPath,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.IMPORT_FROM_STAGING,
    async (_event, request: ImportFromStagingRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const service = new DatabaseImportService(globalDb);
        const picked = await dialog.showOpenDialog({title: '选择已解包的资料目录', properties: ['openDirectory']});
        if (picked.canceled || !picked.filePaths[0]) throw new Error('已取消导入。');
        const dir = picked.filePaths[0];
        const result = await service.importFromStaging(dir, service.readPackageManifest(dir), {
          validateSchema: true,
          verifyIntegrity: true,
          verifySignature: request.verifySignature,
          signaturePublicKey: request.signaturePublicKey,
          createBackup: true,

        });
        return {
          success: result.success,
          totalProcessed: result.totalProcessed,
          added: result.added,
          updated: result.updated,
          skipped: result.skipped,
          forked: result.forked,
          durationMs: result.durationMs,
          backupPath: result.backupPath,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.IMPORT_SELECTIVE_UPDATE,
    async (_event, request: ImportSelectiveUpdateRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const service = new DatabaseImportService(globalDb);
        const directory = !/\.(?:zip|hrdb)$/iu.test(request.source);
        const picked = await dialog.showOpenDialog({title: '选择更新来源', properties: [directory ? 'openDirectory' : 'openFile']});
        if (picked.canceled || !picked.filePaths[0]) throw new Error('已取消更新。');
        const result = await service.selectiveUpdate({
          source: picked.filePaths[0],
          entryIds: request.entryIds ? [...request.entryIds] : undefined,
          options: {
            validateSchema: true,
            verifyIntegrity: true,
            createBackup: true,

          },
        });
        return {
          success: result.success,
          updated: result.updated,
          skipped: result.skipped,
          failed: result.failed,
          durationMs: result.durationMs,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.IMPORT_CHECK_SCHEMA_COMPATIBILITY,
    async (_event, request: ImportCheckSchemaCompatibilityRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const service = new DatabaseImportService(globalDb);
        const manifest =
          request.manifest as import('@hairuibo/database-entry-core').DatabasePackageManifest;
        const result = service.checkSchemaCompatibility(manifest);
        return {
          compatible: result.compatible,
          packageSchemaVersion: result.packageSchemaVersion,
          globalSchemaVersion: result.globalSchemaVersion,
          requiredMigrations: result.requiredMigrations,
          error: result.error,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.IMPORT_GENERATE_CONFLICT_PLAN,
    async (_event, request: ImportGenerateConflictPlanRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const service = new DatabaseImportService(globalDb);
        const manifest =
          request.manifest as import('@hairuibo/database-entry-core').DatabasePackageManifest;
        const result = service.generateConflictPlan(manifest);
        return {
          totalEntries: result.totalEntries,
          conflicts: result.conflicts.map((c) => ({
            entryId: c.entryId,
            entryType: c.entryType,
            entryName: c.entryName,
            conflictType: c.conflictType,
            localVersion: c.localVersion,
            incomingVersion: c.incomingVersion,
            localChecksum: c.localChecksum,
            incomingChecksum: c.incomingChecksum,
            defaultResolution: c.defaultResolution,
            resolution: c.resolution,
          })),
          additions: result.additions.map((a) => ({
            id: a.id,
            entryType: a.entryType,
            category: a.category,
            name: a.name,
          })),
          unchanged: result.unchanged,
          hasUnresolvedConflicts: result.hasUnresolvedConflicts,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.IMPORT_VERIFY_INTEGRITY,
    async (_event, request: ImportVerifyIntegrityRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const service = new DatabaseImportService(globalDb);
        const manifest =
          request.manifest as import('@hairuibo/database-entry-core').DatabasePackageManifest;
        service.verifyPackageIntegrity(manifest);
        // verifyPackageIntegrity throws on failure, returns void on success
        return;
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  // ================================================================
  // Delete Guard (M08-A33) — 7 handlers
  // ================================================================

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DELETE_GUARD_CHECK_ENTRY,
    async (_event, request: DeleteGuardCheckEntryRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const active = getSharedProjectSession().getCurrentContext();
        const bindings = active ? new DatabaseEntryBindingRepository(ctx.getProjectDb()) : null;
        const service = new DeleteGuardService(globalDb, bindings);
        const result = service.checkEntryDeleteGuard(request.entryId);
        return {
          targetId: result.targetId,
          targetType: result.targetType as string,
          canDelete: result.canDelete,
          canArchive: result.canArchive,
          ownedChildren: result.ownedChildren.map((c) => ({
            sourceType: c.sourceType,
            sourceId: c.sourceId,
            description: c.description,
            category: c.category,
            canAutoCleanup: c.canAutoCleanup,
          })),
          externalConsumers: result.externalConsumers.map((c) => ({
            sourceType: c.sourceType,
            sourceId: c.sourceId,
            description: c.description,
            category: c.category,
            canAutoCleanup: c.canAutoCleanup,
          })),
          reasons: result.reasons,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DELETE_GUARD_CHECK_EXPRESSION,
    async (_event, request: DeleteGuardCheckExpressionRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const service = new DeleteGuardService(globalDb);
        const result = service.checkExpressionDeleteGuard(request.expressionId);
        return {
          targetId: result.targetId,
          targetType: result.targetType as string,
          canDelete: result.canDelete,
          canArchive: result.canArchive,
          ownedChildren: result.ownedChildren.map((c) => ({
            sourceType: c.sourceType,
            sourceId: c.sourceId,
            description: c.description,
            category: c.category,
            canAutoCleanup: c.canAutoCleanup,
          })),
          externalConsumers: result.externalConsumers.map((c) => ({
            sourceType: c.sourceType,
            sourceId: c.sourceId,
            description: c.description,
            category: c.category,
            canAutoCleanup: c.canAutoCleanup,
          })),
          reasons: result.reasons,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DELETE_GUARD_CHECK_ACTION,
    async (_event, request: DeleteGuardCheckActionRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const service = new DeleteGuardService(globalDb);
        const result = service.checkActionDeleteGuard(request.actionId);
        return {
          targetId: result.targetId,
          targetType: result.targetType as string,
          canDelete: result.canDelete,
          canArchive: result.canArchive,
          ownedChildren: result.ownedChildren.map((c) => ({
            sourceType: c.sourceType,
            sourceId: c.sourceId,
            description: c.description,
            category: c.category,
            canAutoCleanup: c.canAutoCleanup,
          })),
          externalConsumers: result.externalConsumers.map((c) => ({
            sourceType: c.sourceType,
            sourceId: c.sourceId,
            description: c.description,
            category: c.category,
            canAutoCleanup: c.canAutoCleanup,
          })),
          reasons: result.reasons,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DELETE_GUARD_CHECK_FACS_EXTENSION_SET,
    async (_event, request: DeleteGuardCheckFacsExtensionSetRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const service = new DeleteGuardService(globalDb);
        const result = service.checkFACSExtensionSetDeleteGuard(request.extensionSetId);
        return {
          targetId: result.targetId,
          targetType: result.targetType as string,
          canDelete: result.canDelete,
          canArchive: result.canArchive,
          ownedChildren: result.ownedChildren.map((c) => ({
            sourceType: c.sourceType,
            sourceId: c.sourceId,
            description: c.description,
            category: c.category,
            canAutoCleanup: c.canAutoCleanup,
          })),
          externalConsumers: result.externalConsumers.map((c) => ({
            sourceType: c.sourceType,
            sourceId: c.sourceId,
            description: c.description,
            category: c.category,
            canAutoCleanup: c.canAutoCleanup,
          })),
          reasons: result.reasons,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DELETE_GUARD_CHECK_DIALOGUE_CASE,
    async (_event, request: DeleteGuardCheckDialogueCaseRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const service = new DeleteGuardService(globalDb);
        const result = service.checkDialogueCaseDeleteGuard(request.caseId);
        return {
          targetId: result.targetId,
          targetType: result.targetType as string,
          canDelete: result.canDelete,
          canArchive: result.canArchive,
          ownedChildren: result.ownedChildren.map((c) => ({
            sourceType: c.sourceType,
            sourceId: c.sourceId,
            description: c.description,
            category: c.category,
            canAutoCleanup: c.canAutoCleanup,
          })),
          externalConsumers: result.externalConsumers.map((c) => ({
            sourceType: c.sourceType,
            sourceId: c.sourceId,
            description: c.description,
            category: c.category,
            canAutoCleanup: c.canAutoCleanup,
          })),
          reasons: result.reasons,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DELETE_GUARD_CHECK_SCENE_TEMPLATE,
    async (_event, request: DeleteGuardCheckSceneTemplateRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const service = new DeleteGuardService(globalDb);
        const result = service.checkSceneTemplateDeleteGuard(request.templateId);
        return {
          targetId: result.targetId,
          targetType: result.targetType as string,
          canDelete: result.canDelete,
          canArchive: result.canArchive,
          ownedChildren: result.ownedChildren.map((c) => ({
            sourceType: c.sourceType,
            sourceId: c.sourceId,
            description: c.description,
            category: c.category,
            canAutoCleanup: c.canAutoCleanup,
          })),
          externalConsumers: result.externalConsumers.map((c) => ({
            sourceType: c.sourceType,
            sourceId: c.sourceId,
            description: c.description,
            category: c.category,
            canAutoCleanup: c.canAutoCleanup,
          })),
          reasons: result.reasons,
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );

  ipcMain.handle(
    DATABASE_ENTRY_CHANNELS.DELETE_GUARD_GET_REFERENCE_GRAPH,
    async (_event, request: DeleteGuardGetReferenceGraphRequest) => {
      try {
        const globalDb = await ctx.getGlobalDb();
        const service = new DeleteGuardService(globalDb);
        const result = service.getReferenceGraph(
          request.targetType as import('@hairuibo/database-entry-core').DeleteGuardTargetType,
        );
        return {
          targetType: result.targetType as string,
          ownedChildren: result.ownedChildren.map((c) => ({
            childType: c.childType,
            description: c.description,
            canAutoCleanup: c.canAutoCleanup,
          })),
          externalConsumers: result.externalConsumers.map((c) => ({
            consumerType: c.consumerType,
            description: c.description,
            checkMethod: c.checkMethod,
          })),
        };
      } catch (error) {
        throw toIpcRejection(error);
      }
    },
  );
}
