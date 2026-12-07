/**
 * Electron Preload Script
 *
 * This is the ONLY bridge between the Renderer and Main process.
 * It uses contextBridge to expose a minimal, typed API.
 *
 * SECURITY RULES:
 * - NEVER expose ipcRenderer directly
 * - NEVER expose Node.js APIs (fs, path, child_process, process.env)
 * - Only expose methods that correspond to whitelisted IPC channels
 * - Each exposed method must have a corresponding type in the contract
 */

import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { EXCHANGE_CHANNELS, type HairuiboExchangeApi } from '../shared/gemini-exchange';
import { createAgentApi } from './agent-api';
import { createCodexApi } from './codex-api';
import { GEMINI_CHANNEL, GEMINI_CHANGED, OLLAMA_CHANNEL, OLLAMA_CHANGED } from '../shared/codex';
contextBridge.exposeInMainWorld('hairuiboAgent', createAgentApi());
contextBridge.exposeInMainWorld('hairuiboCodex', createCodexApi());
contextBridge.exposeInMainWorld('hairuiboGemini', createCodexApi(GEMINI_CHANNEL, GEMINI_CHANGED));
contextBridge.exposeInMainWorld('hairuiboOllama', createCodexApi(OLLAMA_CHANNEL, OLLAMA_CHANGED));
contextBridge.exposeInMainWorld('hairuiboExchange', {
  exportRequest: (input) => ipcRenderer.invoke(EXCHANGE_CHANNELS.exportRequest, input),
  exportTemplate: (input) => ipcRenderer.invoke(EXCHANGE_CHANNELS.exportTemplate, input ?? {}),
  resolveResume: (input) => ipcRenderer.invoke(EXCHANGE_CHANNELS.resolveResume, input),
  previewReply: (input) => ipcRenderer.invoke(EXCHANGE_CHANNELS.previewReply, input),
  applyReply: (input) => ipcRenderer.invoke(EXCHANGE_CHANNELS.applyReply, input),
  showExport: (requestId) => ipcRenderer.invoke(EXCHANGE_CHANNELS.showExport, { requestId }),
  undoCandidate: (storyId, candidateId) => ipcRenderer.invoke(EXCHANGE_CHANNELS.undoCandidate, { storyId, candidateId }),
  applyCandidate: (storyId, candidateId) => ipcRenderer.invoke(EXCHANGE_CHANNELS.applyCandidate, { storyId, candidateId }),
  previewCandidate: (storyId, candidateId) => ipcRenderer.invoke(EXCHANGE_CHANNELS.previewCandidate, { storyId, candidateId }),
  listCandidates: (storyId) => ipcRenderer.invoke(EXCHANGE_CHANNELS.listCandidates, { storyId }),
  pathForFile: (file) => webUtils.getPathForFile(file),
} satisfies HairuiboExchangeApi);
import { createAppPreferencesApi } from './app-preferences';
import { createWindowControlsApi } from './window-controls';
import { createPromptWorkspaceApi } from './prompt-api';
import { createReferenceLibraryApi } from './reference-library-api';
import { createPortfolioApi } from './portfolio-api';
import { createFilmProductionApi } from './film-production-api';
import { createWorkflowApi } from './workflow-api';
import { createComfyUiApi } from './comfyui-api';
import { createExecutionApi } from './execution-api';
import { createWorldMapV2Api } from './world-map-v2-api';
import {
  COMFYUI_EVENTS,
  EXECUTION_EVENTS,
  FILM_PRODUCTION_EVENTS,
  WORLD_MAP_V2_EVENTS,
  IPC_CHANNELS,
  isAllowedChannel,
} from '@hairuibo/ipc-contracts';
import type {
  WorldMapElevationMappingGetRequest,
  WorldMapElevationMappingSetRequest,
  WorldMapElevationMappingClearRequest,
  WorldMapBackgroundGetRequest,
  WorldMapBackgroundSetRequest,
  WorldMapBackgroundClearRequest,
  WorldMapReferenceListRequest,
  WorldMapReferenceAddRequest,
  WorldMapReferenceRemoveRequest,
} from '@hairuibo/ipc-contracts';
import type {
  SettingsCredentialSetRequest,
  SettingsModelIdRequest,
  SettingsModelSaveRequest,
  SettingsModelSetDefaultRequest,
  SettingsModelSetEnabledRequest,
  SettingsPromptApiClearRequest,
  SettingsPromptApiGetRequest,
  SettingsPromptApiSaveRequest,
  SettingsProviderDeleteRequest,
  SettingsProviderIdRequest,
  SettingsProviderListRequest,
  SettingsProviderSaveRequest,
  SettingsProviderSetEnabledRequest,
} from '@hairuibo/ipc-contracts';
import type { IpcChannel, IpcRequestMap } from '@hairuibo/ipc-contracts';
import type {
  IpcResponseMap,
  ProjectCreateRequest,
  ProjectOpenRequest,
  ProjectRenameRequest,
  ProjectArchiveRequest,
  ProjectDeleteRequest,
  ProjectDuplicateRequest,
  ProjectRebindRequest,
  ProjectRelocateRequest,
  ProjectBackupRequest,
  ProjectRestoreRequest,
  ProjectExportRequest,
  ProjectImportRequest,
  ProjectListRecentRequest,
  ProjectResolveRootRequest,
  // M04: Asset Engine request types
  AssetGetRequest,
  AssetReadModelRequest,
  AssetListRequest,
  AssetUpdateRequest,
  AssetImportRequest,
  AssetReplaceRequest,
  AssetRestoreVersionRequest,
  AssetGetHealthRequest,
  AssetRelinkRequest,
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
  AssetCreateTemporaryRequest,
  AssetPromoteTemporaryRequest,
  AssetCleanupExpiredRequest,
  AssetGetProvenanceRequest,
  AssetCreateLinkRequest,
  AssetUpdateLinkRequest,
  AssetDisconnectLinkRequest,
  AssetListLinksRequest,
  // M05: Character Engine request types
  CharacterCollectionListRequest,
  CharacterCollectionGetRequest,
  CharacterCollectionCreateRequest,
  CharacterCollectionUpdateRequest,
  CharacterCollectionDeleteRequest,
  CharacterListRequest,
  CharacterGetRequest,
  CharacterCreateRequest,
  CharacterUpdateRequest,
  CharacterRenameRequest,
  CharacterMoveRequest,
  CharacterArchiveRequest,
  CharacterCopyRequest,
  CharacterIpTransferRequest,
  CharacterDeleteGuardRequest,
  CharacterDeleteRequest,
  CharacterSearchRequest,
  CharacterStateListRequest,
  CharacterStateGetRequest,
  CharacterStateCreateRequest,
  CharacterStateUpdateRequest,
  CharacterStateCopyRequest,
  CharacterStateSetDefaultRequest,
  CharacterStateDeleteGuardRequest,
  CharacterStateDeleteRequest,
  CharacterEffectiveProfileRequest,
  CharacterResolveAssetRequest,
  CharacterTimelineListRequest,
  CharacterTimelineGetRequest,
  CharacterTimelineCreateRequest,
  CharacterTimelineUpdateRequest,
  CharacterTimelineDeleteRequest,
  CharacterTimelineAddParticipantRequest,
  CharacterTimelineRemoveParticipantRequest,
  CharacterTimelineReorderRequest,
  CharacterQueryReferencesRequest,
  CharacterStateQueryReferencesRequest,
  CharacterAIProposalRequest,
  CharacterAIProposalApplyRequest,
  CharacterAIProposalRejectRequest,
  // M06: Story Engine request types
  StoryListRequest,
  StoryGetRequest,
  StoryCreateRequest,
  StoryUpdateRequest,
  StoryDeleteRequest,
  StoryDeleteGuardRequest,
  StoryActListRequest,
  StoryActGetRequest,
  StoryActCreateRequest,
  StoryActUpdateRequest,
  StoryActDeleteRequest,
  StorySequenceListRequest,
  StorySequenceGetRequest,
  StorySequenceCreateRequest,
  StorySequenceUpdateRequest,
  StorySequenceDeleteRequest,
  StorySceneListRequest,
  StorySceneGetRequest,
  StorySceneCreateRequest,
  StorySceneUpdateRequest,
  StorySceneDeleteRequest,
  StoryBeatListRequest,
  StoryBeatGetRequest,
  StoryBeatCreateRequest,
  StoryBeatUpdateRequest,
  StoryBeatDeleteRequest,
  StorySceneCharacterListRequest,
  StorySceneCharacterAddRequest,
  StorySceneCharacterUpdateRequest,
  StorySceneCharacterRemoveRequest,
  StorySceneAssetListRequest,
  StorySceneAssetBindRequest,
  StorySceneAssetUnbindRequest,
  // M08: Database Entry request types
  DbEntryListRequest,
  DbEntryGetRequest,
  DbEntryGetByNameRequest,
  DbEntryCreateRequest,
  DbEntryUpdateRequest,
  DbEntryDeleteRequest,
  DbEntrySearchRequest,
  DbEntryCompareRequest,
  DbEntryListTagsRequest,
  DbEntryAddTagRequest,
  DbEntryRemoveTagRequest,
  DbEntryReplaceTagsRequest,
  FacsUnitListRequest,
  FacsUnitGetRequest,
  FacsUnitGetByAuNumberRequest,
  FacsUnitCreateRequest,
  FacsUnitUpdateRequest,
  FacsUnitDeleteRequest,
  FacsExtensionListRequest,
  FacsExtensionGetRequest,
  FacsExtensionCreateRequest,
  FacsExtensionUpdateRequest,
  FacsExtensionDeleteRequest,
  ExpressionListRequest,
  ExpressionGetRequest,
  ExpressionCreateRequest,
  ExpressionUpdateRequest,
  ExpressionDeleteRequest,
  FacsExtensionSetListRequest,
  FacsExtensionSetListActiveRequest,
  FacsExtensionSetGetRequest,
  FacsExtensionSetGetDefaultRequest,
  FacsExtensionSetCreateRequest,
  FacsExtensionSetRenameRequest,
  FacsExtensionSetUpdateRequest,
  FacsExtensionSetArchiveRequest,
  FacsExtensionSetSetDefaultRequest,
  FacsExtensionSetGetReferenceCountRequest,
  FacsExtensionSetDeleteGuardRequest,
  FacsExtensionSetDeleteRequest,
  FacsExtensionItemListRequest,
  FacsExtensionItemGetOverrideItemsRequest,
  FacsExtensionItemGetCustomItemsRequest,
  FacsExtensionItemGetOverrideByAuRequest,
  FacsExtensionItemCreateRequest,
  FacsExtensionItemUpdateRequest,
  FacsExtensionItemDeleteRequest,
  ExpressionAuGetCompositionRequest,
  ExpressionAuSetCompositionRequest,
  ExpressionAuAddRequest,
  ExpressionAuUpdateRequest,
  ExpressionAuRemoveRequest,
  ExpressionPhaseGetRequest,
  ExpressionPhaseSetRequest,
  ExpressionPhaseAddRequest,
  ExpressionPhaseUpdateRequest,
  ExpressionPhaseRemoveRequest,
  ExpressionPhaseAuGetRequest,
  ExpressionPhaseAuSetRequest,
  ExpressionPhaseAuAddRequest,
  ExpressionPhaseAuUpdateRequest,
  ExpressionPhaseAuRemoveRequest,
  ExpressionAssetRefListRequest,
  ExpressionAssetRefListByRoleRequest,
  ExpressionAssetRefAddRequest,
  ExpressionAssetRefUpdateRequest,
  ExpressionAssetRefRemoveRequest,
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
  ExpressionActionCountRequest,
  ExpressionActionGetContextRequest,
  ExpressionActionResolveByExpressionRequest,
  ExpressionActionResolveByActionRequest,
  ExpressionActionIsExpressionReferencedRequest,
  ExpressionActionIsActionReferencedRequest,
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
  ActionSequenceListRequest,
  ActionSequenceGetRequest,
  ActionSequenceGetByActionIdRequest,
  ActionSequenceHasDataRequest,
  ActionSequenceCreateRequest,
  ActionSequenceUpdateRequest,
  ActionSequenceDeleteRequest,
  ActionParticipantAddRequest,
  ActionParticipantUpdateRequest,
  ActionParticipantUpdateTrackRequest,
  ActionParticipantRemoveRequest,
  ActionParticipantListRequest,
  ActionParticipantListTracksRequest,
  ActionPhaseCreateRequest,
  ActionPhaseUpdateRequest,
  ActionPhaseRemoveRequest,
  ActionPhaseListRequest,
  ActionPhaseListByTimeRequest,
  ActionTrackPhaseSetRequest,
  ActionTrackPhaseGetRequest,
  ActionTrackPhaseListRequest,
  ActionPhaseVideoRangeAddRequest,
  ActionPhaseVideoRangeUpdateRequest,
  ActionPhaseVideoRangeRemoveRequest,
  ActionPhaseVideoRangeListRequest,
  ActionInteractionCreateRequest,
  ActionInteractionGetRequest,
  ActionInteractionListRequest,
  ActionInteractionUpdateRequest,
  ActionInteractionDeleteRequest,
  ActionInteractionCountRequest,
  DialogueCaseListRequest,
  DialogueCaseGetRequest,
  DialogueCaseGetByEntryIdRequest,
  DialogueCaseCreateRequest,
  DialogueCaseUpdateRequest,
  DialogueCaseDeleteRequest,
  DialogueParticipantSlotAddRequest,
  DialogueParticipantSlotGetRequest,
  DialogueParticipantSlotListRequest,
  DialogueParticipantSlotUpdateRequest,
  DialogueParticipantSlotRemoveRequest,
  DialogueTurnListRequest,
  DialogueTurnGetRequest,
  DialogueTurnCreateRequest,
  DialogueTurnUpdateRequest,
  DialogueTurnDeleteRequest,
  DialogueTurnCountRequest,
  DialogueTurnReorderRequest,
  DialogueGetTimelineRequest,
  GlobalSceneTemplateListRequest,
  GlobalSceneTemplateGetRequest,
  GlobalSceneTemplateCreateRequest,
  GlobalSceneTemplateUpdateRequest,
  GlobalSceneTemplateDeleteRequest,
  GlobalSceneTemplateCopyToProjectRequest,
  DbEntryBindToProjectRequest,
  DbEntryUnbindFromProjectRequest,
  DbEntryListBindingsRequest,
  DbEntryCheckUpdatesRequest,
  DbEntryGetVersionInfoRequest,
  DbEntryGetVersionsRequest,
  DbEntryGetLatestVersionRequest,
  DbEntryCreateVersionSnapshotRequest,
  DbEntryGetUpdateStateRequest,
  DbEntryForkRequest,
  DbEntryDeleteGuardRequest,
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
  LocationDeleteGuardRequest,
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
  // M08-B16: World Map
  WorldMapListRequest,
  WorldMapGetRequest,
  WorldMapCreateRequest,
  WorldMapPlaceListRequest,
  WorldMapPlaceSearchRequest,
  WorldMapRouteListRequest,
  WorldMapRouteGetRequest,
  WorldMapTerrainRegionsRequest,
  WorldMapLimitsRequest,
  WorldMapTransportTableRequest,
  WorldMapTransportSetRequest,
  WorldMapTransportResetRequest,
  WorldMapEditScopeRequest,
  WorldMapEditApplyRequest,
  WorldMapExportRequest,
  WorldMapImportStageRequest,
  WorldMapImportStagingRequest,
  WorldMapImportCommitRequest,
  WorldMapBackupSaveRequest,
  WorldMapPlaceCopyToGlobalRequest,
  WorldMapPlaceCopyFromGlobalRequest,
  WorldMapRendererLoadRequest,
  WorldMapSpatialLoadRequest,
  WorldMapSpatialSaveRequest,
  WorldMapTerrainGetRequest,
  WorldMapTerrainValidateRequest,
  WorldMapTerrainPlacementSetRequest,
  WorldMapFeatureResolveRequest,
  WorldMapLocationTransformRequest,
  WorldMapWorkLinkSetRequest,
  WorldMapWorkLinkClearRequest,
  WorldMapListByWorkRequest,
  WorldMapSourceInspectRequest,
  WorldMapSourceBindRequest,
  WorldMapSourceUnbindRequest,
  WorldMapSourceListRequest,
  WorldMapTerrainNormalizeRequest,
  LoadExpressionDraftRequest,
  SaveExpressionDraftRequest,
  // FACS Knowledge (IMPLEMENT-E)
  FacsKnowledgeAuRequest,
  FacsKnowledgeExpressionIdRequest,
  FacsKnowledgeListBuiltInExpressionsRequest,
  FacsKnowledgePerformanceProfileRequest,
  FacsKnowledgeProvenanceRequest,
  FacsKnowledgeResolveRequest,
  FacsKnowledgeRuntimeCapabilityRequest,
  FacsKnowledgeSearchRequest,
} from '@hairuibo/ipc-contracts';

/**
 * Type-safe IPC invoke helper.
 * Validates the channel against the whitelist before invoking.
 * Returns the typed response for the given channel.
 */
function invokeChannel<TChannel extends IpcChannel>(
  channel: TChannel,
  ...args: unknown[]
): Promise<TChannel extends keyof IpcResponseMap ? IpcResponseMap[TChannel] : unknown> {
  if (!isAllowedChannel(channel)) {
    return Promise.reject(new Error(`[Security] IPC channel not allowed: ${channel}`));
  }
  return ipcRenderer.invoke(channel, ...args) as Promise<
    TChannel extends keyof IpcResponseMap ? IpcResponseMap[TChannel] : unknown
  >;
}

/**
 * Subscribe to a Main → Renderer push event. Only the M12 ComfyUI state event, the M13
 * execution change event and the two WorldMap V2 host events are allowed; the listener receives the payload only, never the
 * IpcRendererEvent.
 */
function subscribeEvent(channel: string, listener: (payload: unknown) => void): () => void {
  if (
    !(
      [
        ...Object.values(COMFYUI_EVENTS),
        ...Object.values(EXECUTION_EVENTS),
        ...Object.values(FILM_PRODUCTION_EVENTS),
        ...Object.values(WORLD_MAP_V2_EVENTS),
      ] as string[]
    ).includes(channel)
  ) {
    throw new Error(`[Security] IPC event not allowed: ${channel}`);
  }
  const wrapped = (_event: unknown, payload: unknown): void => listener(payload);
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
  };
}

/**
 * The hairuiboAPI exposed to the Renderer via contextBridge.
 * Each method maps to exactly one whitelisted IPC channel.
 * The Renderer can only call these methods — no direct ipcRenderer access.
 */
const hairuiboAPI = {
  promptWorkspace: createPromptWorkspaceApi(invokeChannel),
  referenceLibrary: createReferenceLibraryApi(invokeChannel),
  portfolio: createPortfolioApi(invokeChannel),
  film: createFilmProductionApi(invokeChannel, subscribeEvent),
  workflow: createWorkflowApi(invokeChannel),
  comfyui: createComfyUiApi(invokeChannel, subscribeEvent),
  execution: createExecutionApi(invokeChannel, subscribeEvent),
  worldMapV2: createWorldMapV2Api(invokeChannel, subscribeEvent),
  // ---- App ----

  /**
   * Get application version info.
   * Maps to IPC channel: hairuibo:app:get-version
   */
  getAppVersion: (): Promise<IpcResponseMap['hairuibo:app:get-version']> => {
    return invokeChannel(IPC_CHANNELS.GET_VERSION);
  },

  // ---- Project Lifecycle ----

  /**
   * Create a new project.
   * Maps to IPC channel: hairuibo:project:create
   */
  createProject: (
    request: ProjectCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:project:create']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_CREATE, request);
  },

  /**
   * Create a project in a folder the user picks in the native dialog (Pre-M14 G-02).
   * No path is sent or returned; cancelling resolves { status: 'CANCELLED' }.
   * Maps to IPC channel: hairuibo:project:create-with-dialog
   */
  createProjectWithDialog: (
    request: IpcRequestMap['hairuibo:project:create-with-dialog'],
  ): Promise<IpcResponseMap['hairuibo:project:create-with-dialog']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_CREATE_WITH_DIALOG, request);
  },

  /**
   * List registered projects with real names and availability, without paths (Pre-M14 G-02).
   * Maps to IPC channel: hairuibo:project:list
   */
  listProjects: (
    request: IpcRequestMap['hairuibo:project:list'],
  ): Promise<IpcResponseMap['hairuibo:project:list']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_LIST, request);
  },

  /**
   * Works of the other registered projects, read-only, without paths (the 作品集 lists them).
   * Maps to IPC channel: hairuibo:project:list-works
   */
  listProjectWorks: (
    request: IpcRequestMap['hairuibo:project:list-works'],
  ): Promise<IpcResponseMap['hairuibo:project:list-works']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_LIST_WORKS, request);
  },

  /**
   * Reopen a registered project by id; Main resolves its folder (Pre-M14 G-02).
   * Maps to IPC channel: hairuibo:project:open-by-id
   */
  openProjectById: (
    request: IpcRequestMap['hairuibo:project:open-by-id'],
  ): Promise<IpcResponseMap['hairuibo:project:open-by-id']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_OPEN_BY_ID, request);
  },

  /**
   * Pick a folder or file with the native dialog owned by the Main process (Pre-M14 G-02).
   * Returns an opaque one-time grant to put in the path field of the operation it was picked for.
   * Maps to IPC channel: hairuibo:project:pick-path
   */
  pickProjectPath: (
    request: IpcRequestMap['hairuibo:project:pick-path'],
  ): Promise<IpcResponseMap['hairuibo:project:pick-path']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_PICK_PATH, request);
  },

  /**
   * Open an existing project.
   * Maps to IPC channel: hairuibo:project:open
   */
  openProject: (request: ProjectOpenRequest): Promise<IpcResponseMap['hairuibo:project:open']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_OPEN, request);
  },

  /**
   * Close the current project session.
   * Maps to IPC channel: hairuibo:project:close
   */
  closeProject: (): Promise<IpcResponseMap['hairuibo:project:close']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_CLOSE);
  },

  /**
   * Switch from the current project to a different one.
   * Maps to IPC channel: hairuibo:project:switch
   */
  switchProject: (
    request: ProjectOpenRequest,
  ): Promise<IpcResponseMap['hairuibo:project:switch']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_SWITCH, request);
  },

  /**
   * Rename a project.
   * Maps to IPC channel: hairuibo:project:rename
   */
  renameProject: (
    request: ProjectRenameRequest,
  ): Promise<IpcResponseMap['hairuibo:project:rename']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_RENAME, request);
  },

  /**
   * Archive a project.
   * Maps to IPC channel: hairuibo:project:archive
   */
  archiveProject: (
    request: ProjectArchiveRequest,
  ): Promise<IpcResponseMap['hairuibo:project:archive']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_ARCHIVE, request);
  },

  /**
   * Unarchive a project.
   * Maps to IPC channel: hairuibo:project:unarchive
   */
  unarchiveProject: (
    request: ProjectArchiveRequest,
  ): Promise<IpcResponseMap['hairuibo:project:unarchive']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_UNARCHIVE, request);
  },

  /**
   * Delete a local project.
   * Maps to IPC channel: hairuibo:project:delete
   */
  deleteProject: (
    request: ProjectDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:project:delete']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_DELETE, request);
  },

  // ---- Project Session ----

  /**
   * Get the current project context.
   * Maps to IPC channel: hairuibo:project:get-current-context
   */
  getCurrentProjectContext: (): Promise<IpcResponseMap['hairuibo:project:get-current-context']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_GET_CURRENT_CONTEXT);
  },

  /**
   * Get the current project ID.
   * Maps to IPC channel: hairuibo:project:get-current-project-id
   */
  getCurrentProjectId: (): Promise<IpcResponseMap['hairuibo:project:get-current-project-id']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_GET_CURRENT_PROJECT_ID);
  },

  // ---- Project Registry ----

  /**
   * List recent projects.
   * Maps to IPC channel: hairuibo:project:list-recent
   */
  listRecentProjects: (
    request: ProjectListRecentRequest,
  ): Promise<IpcResponseMap['hairuibo:project:list-recent']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_LIST_RECENT, request);
  },

  /**
   * Resolve a project's root path from the registry.
   * Maps to IPC channel: hairuibo:project:resolve-root
   */
  resolveProjectRoot: (
    request: ProjectResolveRootRequest,
  ): Promise<IpcResponseMap['hairuibo:project:resolve-root']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_RESOLVE_ROOT, request);
  },

  /**
   * Remove a project's registration from the registry.
   * Maps to IPC channel: hairuibo:project:remove-registration
   */
  removeRegistration: (
    request: ProjectResolveRootRequest,
  ): Promise<IpcResponseMap['hairuibo:project:remove-registration']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_REMOVE_REGISTRATION, request);
  },

  /**
   * Run health checks on all registered projects.
   * Maps to IPC channel: hairuibo:project:batch-health-check
   */
  batchHealthCheck: (): Promise<IpcResponseMap['hairuibo:project:batch-health-check']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_BATCH_HEALTH_CHECK);
  },

  // ---- Project Health ----

  /**
   * Run a health check on a specific project.
   * Maps to IPC channel: hairuibo:project:health-check
   */
  healthCheckProject: (
    request: ProjectResolveRootRequest,
  ): Promise<IpcResponseMap['hairuibo:project:health-check']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_HEALTH_CHECK, request);
  },

  // ---- Project Operations ----

  /**
   * Duplicate a project.
   * Maps to IPC channel: hairuibo:project:duplicate
   */
  duplicateProject: (
    request: ProjectDuplicateRequest,
  ): Promise<IpcResponseMap['hairuibo:project:duplicate']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_DUPLICATE, request);
  },

  /**
   * Rebind a project to a new path.
   * Maps to IPC channel: hairuibo:project:rebind
   */
  rebindProject: (
    request: ProjectRebindRequest,
  ): Promise<IpcResponseMap['hairuibo:project:rebind']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_REBIND, request);
  },

  /**
   * Relocate a project to a new path.
   * Maps to IPC channel: hairuibo:project:relocate
   */
  relocateProject: (
    request: ProjectRelocateRequest,
  ): Promise<IpcResponseMap['hairuibo:project:relocate']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_RELOCATE, request);
  },

  // ---- Project Backup & Restore ----

  /**
   * Create a project backup.
   * Maps to IPC channel: hairuibo:project:backup
   */
  backupProject: (
    request: ProjectBackupRequest,
  ): Promise<IpcResponseMap['hairuibo:project:backup']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_BACKUP, request);
  },

  /**
   * Restore a project from backup.
   * Maps to IPC channel: hairuibo:project:restore
   */
  restoreProject: (
    request: ProjectRestoreRequest,
  ): Promise<IpcResponseMap['hairuibo:project:restore']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_RESTORE, request);
  },

  // ---- Project Export & Import ----

  /**
   * Export a project to a portable archive.
   * Maps to IPC channel: hairuibo:project:export
   */
  exportProject: (
    request: ProjectExportRequest,
  ): Promise<IpcResponseMap['hairuibo:project:export']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_EXPORT, request);
  },

  /**
   * Import a project from an archive.
   * Maps to IPC channel: hairuibo:project:import
   */
  importProject: (
    request: ProjectImportRequest,
  ): Promise<IpcResponseMap['hairuibo:project:import']> => {
    return invokeChannel(IPC_CHANNELS.PROJECT_IMPORT, request);
  },

  // ---- Asset CRUD (M04) ----

  /**
   * F01: read an existing model Asset's bytes by Asset ID (no paths cross this boundary).
   * Maps to: hairuibo:asset:read-model
   */
  readModelAsset: (
    request: AssetReadModelRequest,
  ): Promise<IpcResponseMap['hairuibo:asset:read-model']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_READ_MODEL, request);
  },

  /** Get a single asset by ID. Maps to: hairuibo:asset:get */
  getAsset: (request: AssetGetRequest): Promise<IpcResponseMap['hairuibo:asset:get']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_GET, request);
  },

  /** List assets with optional filtering. Maps to: hairuibo:asset:list */
  listAssets: (request: AssetListRequest): Promise<IpcResponseMap['hairuibo:asset:list']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_LIST, request);
  },

  /** Update asset metadata. Maps to: hairuibo:asset:update */
  updateAsset: (request: AssetUpdateRequest): Promise<IpcResponseMap['hairuibo:asset:update']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_UPDATE, request);
  },

  // ---- Asset Import & Replace (M04) ----

  /** Import a new asset from file. Maps to: hairuibo:asset:import */
  importAsset: (request: AssetImportRequest): Promise<IpcResponseMap['hairuibo:asset:import']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_IMPORT, request);
  },

  /** Replace an asset file (creates new version). Maps to: hairuibo:asset:replace */
  replaceAsset: (
    request: AssetReplaceRequest,
  ): Promise<IpcResponseMap['hairuibo:asset:replace']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_REPLACE, request);
  },

  // ---- Asset Version (M04) ----

  /** Restore asset to previous version. Maps to: hairuibo:asset:restore-version */
  restoreAssetVersion: (
    request: AssetRestoreVersionRequest,
  ): Promise<IpcResponseMap['hairuibo:asset:restore-version']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_RESTORE_VERSION, request);
  },

  // ---- Asset Health & Repair (M04) ----

  /** Get asset health status. Maps to: hairuibo:asset:get-health */
  getAssetHealth: (
    request: AssetGetHealthRequest,
  ): Promise<IpcResponseMap['hairuibo:asset:get-health']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_GET_HEALTH, request);
  },

  /** Relink asset to a new file path. Maps to: hairuibo:asset:relink */
  relinkAsset: (request: AssetRelinkRequest): Promise<IpcResponseMap['hairuibo:asset:relink']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_RELINK, request);
  },

  // ---- Asset Delete & Recycle (M04) ----

  /** Move asset to recycle bin. Maps to: hairuibo:asset:recycle */
  recycleAsset: (
    request: AssetRecycleRequest,
  ): Promise<IpcResponseMap['hairuibo:asset:recycle']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_RECYCLE, request);
  },

  /** Restore asset from recycle bin. Maps to: hairuibo:asset:restore-from-recycle */
  restoreAssetFromRecycle: (
    request: AssetRestoreFromRecycleRequest,
  ): Promise<IpcResponseMap['hairuibo:asset:restore-from-recycle']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_RESTORE_FROM_RECYCLE, request);
  },

  /** Permanently delete an asset. Maps to: hairuibo:asset:force-delete */
  forceDeleteAsset: (
    request: AssetForceDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:asset:force-delete']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_FORCE_DELETE, request);
  },

  /** Purge a recycled asset immediately. Maps to: hairuibo:asset:purge */
  purgeAsset: (request: AssetPurgeRequest): Promise<IpcResponseMap['hairuibo:asset:purge']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_PURGE, request);
  },

  // ---- Asset Fork (M04) ----

  /** Fork an asset with reference migration. Maps to: hairuibo:asset:fork */
  forkAsset: (request: AssetForkRequest): Promise<IpcResponseMap['hairuibo:asset:fork']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_FORK, request);
  },

  // ---- Asset Reference (M04) ----

  /** List asset references. Maps to: hairuibo:asset:list-references */
  listAssetReferences: (
    request: AssetListReferencesRequest,
  ): Promise<IpcResponseMap['hairuibo:asset:list-references']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_LIST_REFERENCES, request);
  },

  /** Attach a reference to an asset. Maps to: hairuibo:asset:attach-reference */
  attachAssetReference: (
    request: AssetAttachReferenceRequest,
  ): Promise<IpcResponseMap['hairuibo:asset:attach-reference']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_ATTACH_REFERENCE, request);
  },

  /** Detach a reference from an asset. Maps to: hairuibo:asset:detach-reference */
  detachAssetReference: (
    request: AssetDetachReferenceRequest,
  ): Promise<IpcResponseMap['hairuibo:asset:detach-reference']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_DETACH_REFERENCE, request);
  },

  // ---- Asset Tag (M04) ----

  /** List tags for an asset. Maps to: hairuibo:asset:list-tags */
  listAssetTags: (
    request: AssetListTagsRequest,
  ): Promise<IpcResponseMap['hairuibo:asset:list-tags']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_LIST_TAGS, request);
  },

  /** Add a tag to an asset. Maps to: hairuibo:asset:add-tag */
  addAssetTag: (request: AssetAddTagRequest): Promise<IpcResponseMap['hairuibo:asset:add-tag']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_ADD_TAG, request);
  },

  /** Remove a tag from an asset. Maps to: hairuibo:asset:remove-tag */
  removeAssetTag: (
    request: AssetRemoveTagRequest,
  ): Promise<IpcResponseMap['hairuibo:asset:remove-tag']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_REMOVE_TAG, request);
  },

  // ---- Asset Temporary (M04) ----

  /** Create a temporary asset result. Maps to: hairuibo:asset:create-temporary */
  createAssetTemporary: (
    request: AssetCreateTemporaryRequest,
  ): Promise<IpcResponseMap['hairuibo:asset:create-temporary']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_CREATE_TEMPORARY, request);
  },

  /** Promote a temporary asset to permanent. Maps to: hairuibo:asset:promote-temporary */
  promoteAssetTemporary: (
    request: AssetPromoteTemporaryRequest,
  ): Promise<IpcResponseMap['hairuibo:asset:promote-temporary']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_PROMOTE_TEMPORARY, request);
  },

  /** Cleanup expired temporary assets. Maps to: hairuibo:asset:cleanup-expired */
  cleanupAssetExpired: (
    request: AssetCleanupExpiredRequest,
  ): Promise<IpcResponseMap['hairuibo:asset:cleanup-expired']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_CLEANUP_EXPIRED, request);
  },

  // ---- Asset Provenance (M04) ----

  /** Get generation provenance for an asset. Maps to: hairuibo:asset:get-provenance */
  getAssetProvenance: (
    request: AssetGetProvenanceRequest,
  ): Promise<IpcResponseMap['hairuibo:asset:get-provenance']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_GET_PROVENANCE, request);
  },

  // ---- Asset Link (M04) ----

  /** Create an external asset link. Maps to: hairuibo:asset:create-link */
  createAssetLink: (
    request: AssetCreateLinkRequest,
  ): Promise<IpcResponseMap['hairuibo:asset:create-link']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_CREATE_LINK, request);
  },

  /** Update an external asset link. Maps to: hairuibo:asset:update-link */
  updateAssetLink: (
    request: AssetUpdateLinkRequest,
  ): Promise<IpcResponseMap['hairuibo:asset:update-link']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_UPDATE_LINK, request);
  },

  /** Disconnect an external asset link. Maps to: hairuibo:asset:disconnect-link */
  disconnectAssetLink: (
    request: AssetDisconnectLinkRequest,
  ): Promise<IpcResponseMap['hairuibo:asset:disconnect-link']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_DISCONNECT_LINK, request);
  },

  /** List external asset links. Maps to: hairuibo:asset:list-links */
  listAssetLinks: (
    request: AssetListLinksRequest,
  ): Promise<IpcResponseMap['hairuibo:asset:list-links']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_LIST_LINKS, request);
  },

  // ---- Character Collection (M05) ----

  /** List character collections. Maps to: hairuibo:character:collection-list */
  listCharacterCollections: (
    request: CharacterCollectionListRequest,
  ): Promise<IpcResponseMap['hairuibo:character:collection-list']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_COLLECTION_LIST, request);
  },

  /** Get a character collection. Maps to: hairuibo:character:collection-get */
  getCharacterCollection: (
    request: CharacterCollectionGetRequest,
  ): Promise<IpcResponseMap['hairuibo:character:collection-get']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_COLLECTION_GET, request);
  },

  /** Create a character collection. Maps to: hairuibo:character:collection-create */
  createCharacterCollection: (
    request: CharacterCollectionCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:character:collection-create']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_COLLECTION_CREATE, request);
  },

  /** Update a character collection. Maps to: hairuibo:character:collection-update */
  updateCharacterCollection: (
    request: CharacterCollectionUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:character:collection-update']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_COLLECTION_UPDATE, request);
  },

  /** Delete a character collection. Maps to: hairuibo:character:collection-delete */
  deleteCharacterCollection: (
    request: CharacterCollectionDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:character:collection-delete']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_COLLECTION_DELETE, request);
  },

  // ---- Character CRUD + Lifecycle (M05) ----

  /** List characters. Maps to: hairuibo:character:list */
  listCharacters: (
    request: CharacterListRequest,
  ): Promise<IpcResponseMap['hairuibo:character:list']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_LIST, request);
  },

  /** List characters by project. Maps to: hairuibo:character:list-by-project */
  listCharactersByProject: (
    request: CharacterListRequest,
  ): Promise<IpcResponseMap['hairuibo:character:list-by-project']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_LIST_BY_PROJECT, request);
  },

  /** Get a character. Maps to: hairuibo:character:get */
  getCharacter: (
    request: CharacterGetRequest,
  ): Promise<IpcResponseMap['hairuibo:character:get']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_GET, request);
  },

  /** Get a character with all states. Maps to: hairuibo:character:get-with-states */
  getCharacterWithStates: (
    request: CharacterGetRequest,
  ): Promise<IpcResponseMap['hairuibo:character:get-with-states']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_GET_WITH_STATES, request);
  },

  /** Create a character. Maps to: hairuibo:character:create */
  createCharacter: (
    request: CharacterCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:character:create']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_CREATE, request);
  },

  /** Update a character. Maps to: hairuibo:character:update */
  updateCharacter: (
    request: CharacterUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:character:update']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_UPDATE, request);
  },

  /** Rename a character. Maps to: hairuibo:character:rename */
  renameCharacter: (
    request: CharacterRenameRequest,
  ): Promise<IpcResponseMap['hairuibo:character:rename']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_RENAME, request);
  },

  /** Move a character to a different collection. Maps to: hairuibo:character:move */
  moveCharacter: (
    request: CharacterMoveRequest,
  ): Promise<IpcResponseMap['hairuibo:character:move']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_MOVE, request);
  },

  /** Archive a character. Maps to: hairuibo:character:archive */
  archiveCharacter: (
    request: CharacterArchiveRequest,
  ): Promise<IpcResponseMap['hairuibo:character:archive']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_ARCHIVE, request);
  },

  /** Restore a character from archive. Maps to: hairuibo:character:restore */
  restoreCharacter: (
    request: CharacterArchiveRequest,
  ): Promise<IpcResponseMap['hairuibo:character:restore']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_RESTORE, request);
  },

  /** Copy a character. Maps to: hairuibo:character:copy */
  transferCharacterBetweenProjects: (request: CharacterIpTransferRequest) =>
    invokeChannel(IPC_CHANNELS.CHARACTER_IP_TRANSFER, request),
  syncCharacterIpAppearance: (
    request: IpcRequestMap['hairuibo:character:ip-sync-appearance'],
  ): Promise<IpcResponseMap['hairuibo:character:ip-sync-appearance']> =>
    invokeChannel(IPC_CHANNELS.CHARACTER_IP_SYNC_APPEARANCE, request),
  copyCharacterLookAcrossWorks: (
    request: IpcRequestMap['hairuibo:character:ip-copy-look-across-works'],
  ): Promise<IpcResponseMap['hairuibo:character:ip-copy-look-across-works']> =>
    invokeChannel(IPC_CHANNELS.CHARACTER_IP_COPY_LOOK_ACROSS_WORKS, request),
  listCharacterIpCrossProjectAppearances: (
    request: IpcRequestMap['hairuibo:character:ip-cross-project-appearances'],
  ): Promise<IpcResponseMap['hairuibo:character:ip-cross-project-appearances']> =>
    invokeChannel(IPC_CHANNELS.CHARACTER_IP_CROSS_PROJECT_APPEARANCES, request),
  listCharacterLookReuseOptions: (request: IpcRequestMap['hairuibo:character:look-reuse-options']) =>
    invokeChannel(IPC_CHANNELS.CHARACTER_LOOK_REUSE_OPTIONS, request),
  reuseCharacterLook: (request: IpcRequestMap['hairuibo:character:look-reuse']) =>
    invokeChannel(IPC_CHANNELS.CHARACTER_LOOK_REUSE, request),
  copyCharacter: (
    request: CharacterCopyRequest,
  ): Promise<IpcResponseMap['hairuibo:character:copy']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_COPY, request);
  },

  /** Check character delete guard. Maps to: hairuibo:character:delete-guard */
  checkCharacterDeleteGuard: (
    request: CharacterDeleteGuardRequest,
  ): Promise<IpcResponseMap['hairuibo:character:delete-guard']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_DELETE_GUARD, request);
  },

  /** Delete a character. Maps to: hairuibo:character:delete */
  deleteCharacter: (
    request: CharacterDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:character:delete']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_DELETE, request);
  },

  /** Search characters. Maps to: hairuibo:character:search */
  searchCharacters: (
    request: CharacterSearchRequest,
  ): Promise<IpcResponseMap['hairuibo:character:search']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_SEARCH, request);
  },

  /** List archived characters. Maps to: hairuibo:character:list-archived */
  listArchivedCharacters: (
    request: CharacterListRequest,
  ): Promise<IpcResponseMap['hairuibo:character:list-archived']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_LIST_ARCHIVED, request);
  },

  // ---- Character State (M05) ----

  /** List character states. Maps to: hairuibo:character:state-list */
  listCharacterStates: (
    request: CharacterStateListRequest,
  ): Promise<IpcResponseMap['hairuibo:character:state-list']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_STATE_LIST, request);
  },

  /** Get a character state. Maps to: hairuibo:character:state-get */
  getCharacterState: (
    request: CharacterStateGetRequest,
  ): Promise<IpcResponseMap['hairuibo:character:state-get']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_STATE_GET, request);
  },

  /** Create a character state. Maps to: hairuibo:character:state-create */
  createCharacterState: (
    request: CharacterStateCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:character:state-create']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_STATE_CREATE, request);
  },

  /** Update a character state. Maps to: hairuibo:character:state-update */
  updateCharacterState: (
    request: CharacterStateUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:character:state-update']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_STATE_UPDATE, request);
  },

  /** Copy a character state. Maps to: hairuibo:character:state-copy */
  copyCharacterState: (
    request: CharacterStateCopyRequest,
  ): Promise<IpcResponseMap['hairuibo:character:state-copy']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_STATE_COPY, request);
  },

  /** Set default character state. Maps to: hairuibo:character:state-set-default */
  setDefaultCharacterState: (
    request: CharacterStateSetDefaultRequest,
  ): Promise<IpcResponseMap['hairuibo:character:state-set-default']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_STATE_SET_DEFAULT, request);
  },

  /** Check state delete guard. Maps to: hairuibo:character:state-delete-guard */
  checkCharacterStateDeleteGuard: (
    request: CharacterStateDeleteGuardRequest,
  ): Promise<IpcResponseMap['hairuibo:character:state-delete-guard']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_STATE_DELETE_GUARD, request);
  },

  /** Delete a character state. Maps to: hairuibo:character:state-delete */
  deleteCharacterState: (
    request: CharacterStateDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:character:state-delete']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_STATE_DELETE, request);
  },

  /** Get effective character profile. Maps to: hairuibo:character:effective-profile */
  getEffectiveProfile: (
    request: CharacterEffectiveProfileRequest,
  ): Promise<IpcResponseMap['hairuibo:character:effective-profile']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_EFFECTIVE_PROFILE, request);
  },

  // ---- Character Portrait / Voice (M05) ----

  /** Resolve portrait asset. Maps to: hairuibo:character:resolve-portrait */
  resolveCharacterPortrait: (
    request: CharacterResolveAssetRequest,
  ): Promise<IpcResponseMap['hairuibo:character:resolve-portrait']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_RESOLVE_PORTRAIT, request);
  },

  /** Resolve face closeup asset. Maps to: hairuibo:character:resolve-face-closeup */
  resolveCharacterFaceCloseup: (
    request: CharacterResolveAssetRequest,
  ): Promise<IpcResponseMap['hairuibo:character:resolve-face-closeup']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_RESOLVE_FACE_CLOSEUP, request);
  },

  /** Resolve voice asset. Maps to: hairuibo:character:resolve-voice */
  resolveCharacterVoice: (
    request: CharacterResolveAssetRequest,
  ): Promise<IpcResponseMap['hairuibo:character:resolve-voice']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_RESOLVE_VOICE, request);
  },

  // ---- Character Timeline (M05) ----

  /** List timeline events. Maps to: hairuibo:character:timeline-list */
  listTimelineEvents: (
    request: CharacterTimelineListRequest,
  ): Promise<IpcResponseMap['hairuibo:character:timeline-list']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_TIMELINE_LIST, request);
  },

  /** Get a timeline event. Maps to: hairuibo:character:timeline-get */
  getTimelineEvent: (
    request: CharacterTimelineGetRequest,
  ): Promise<IpcResponseMap['hairuibo:character:timeline-get']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_TIMELINE_GET, request);
  },

  /** Create a timeline event. Maps to: hairuibo:character:timeline-create */
  createTimelineEvent: (
    request: CharacterTimelineCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:character:timeline-create']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_TIMELINE_CREATE, request);
  },

  /** Update a timeline event. Maps to: hairuibo:character:timeline-update */
  updateTimelineEvent: (
    request: CharacterTimelineUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:character:timeline-update']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_TIMELINE_UPDATE, request);
  },

  /** Delete a timeline event. Maps to: hairuibo:character:timeline-delete */
  deleteTimelineEvent: (
    request: CharacterTimelineDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:character:timeline-delete']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_TIMELINE_DELETE, request);
  },

  /** Add a timeline participant. Maps to: hairuibo:character:timeline-add-participant */
  addTimelineParticipant: (
    request: CharacterTimelineAddParticipantRequest,
  ): Promise<IpcResponseMap['hairuibo:character:timeline-add-participant']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_TIMELINE_ADD_PARTICIPANT, request);
  },

  /** Remove a timeline participant. Maps to: hairuibo:character:timeline-remove-participant */
  removeTimelineParticipant: (
    request: CharacterTimelineRemoveParticipantRequest,
  ): Promise<IpcResponseMap['hairuibo:character:timeline-remove-participant']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_TIMELINE_REMOVE_PARTICIPANT, request);
  },

  /** Reorder a timeline event. Maps to: hairuibo:character:timeline-reorder */
  reorderTimelineEvent: (
    request: CharacterTimelineReorderRequest,
  ): Promise<IpcResponseMap['hairuibo:character:timeline-reorder']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_TIMELINE_REORDER, request);
  },

  // ---- Character Asset Binding (M05) ----

  /** Query character references. Maps to: hairuibo:character:query-character-references */
  queryCharacterReferences: (
    request: CharacterQueryReferencesRequest,
  ): Promise<IpcResponseMap['hairuibo:character:query-character-references']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_QUERY_CHARACTER_REFERENCES, request);
  },

  /** Query state references. Maps to: hairuibo:character:query-state-references */
  queryCharacterStateReferences: (
    request: CharacterStateQueryReferencesRequest,
  ): Promise<IpcResponseMap['hairuibo:character:query-state-references']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_QUERY_STATE_REFERENCES, request);
  },

  // ---- Character AI Proposal (M05) ----

  /** Request an AI proposal. Maps to: hairuibo:character:ai-proposal-request */
  requestCharacterAIProposal: (
    request: CharacterAIProposalRequest,
  ): Promise<IpcResponseMap['hairuibo:character:ai-proposal-request']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_AI_PROPOSAL_REQUEST, request);
  },

  /** Apply an AI proposal. Maps to: hairuibo:character:ai-proposal-apply */
  applyCharacterAIProposal: (
    request: CharacterAIProposalApplyRequest,
  ): Promise<IpcResponseMap['hairuibo:character:ai-proposal-apply']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_AI_PROPOSAL_APPLY, request);
  },

  /** Reject an AI proposal. Maps to: hairuibo:character:ai-proposal-reject */
  rejectCharacterAIProposal: (
    request: CharacterAIProposalRejectRequest,
  ): Promise<IpcResponseMap['hairuibo:character:ai-proposal-reject']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_AI_PROPOSAL_REJECT, request);
  },

  // ---- Story CRUD (M06) ----

  /** List stories. Maps to: hairuibo:story:story-list */
  listStories: (
    request: StoryListRequest,
  ): Promise<IpcResponseMap['hairuibo:story:story-list']> => {
    return invokeChannel(IPC_CHANNELS.STORY_LIST, request);
  },

  /** Get a story. Maps to: hairuibo:story:story-get */
  getStory: (request: StoryGetRequest): Promise<IpcResponseMap['hairuibo:story:story-get']> => {
    return invokeChannel(IPC_CHANNELS.STORY_GET, request);
  },

  /** Create a story. Maps to: hairuibo:story:story-create */
  createStory: (
    request: StoryCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:story:story-create']> => {
    return invokeChannel(IPC_CHANNELS.STORY_CREATE, request);
  },

  /** Update a story. Maps to: hairuibo:story:story-update */
  updateStory: (
    request: StoryUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:story:story-update']> => {
    return invokeChannel(IPC_CHANNELS.STORY_UPDATE, request);
  },

  /** Delete a story. Maps to: hairuibo:story:story-delete */
  deleteStory: (
    request: StoryDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:story:story-delete']> => {
    return invokeChannel(IPC_CHANNELS.STORY_DELETE, request);
  },

  /** Check story delete guard. Maps to: hairuibo:story:story-delete-guard */
  checkStoryDeleteGuard: (
    request: StoryDeleteGuardRequest,
  ): Promise<IpcResponseMap['hairuibo:story:story-delete-guard']> => {
    return invokeChannel(IPC_CHANNELS.STORY_DELETE_GUARD, request);
  },

  // ---- Story Act CRUD (M06) ----

  /** List acts in a story. Maps to: hairuibo:story:act-list */
  listActs: (request: StoryActListRequest): Promise<IpcResponseMap['hairuibo:story:act-list']> => {
    return invokeChannel(IPC_CHANNELS.STORY_ACT_LIST, request);
  },

  /** Get an act. Maps to: hairuibo:story:act-get */
  getAct: (request: StoryActGetRequest): Promise<IpcResponseMap['hairuibo:story:act-get']> => {
    return invokeChannel(IPC_CHANNELS.STORY_ACT_GET, request);
  },

  /** Create an act. Maps to: hairuibo:story:act-create */
  createAct: (
    request: StoryActCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:story:act-create']> => {
    return invokeChannel(IPC_CHANNELS.STORY_ACT_CREATE, request);
  },

  /** Update an act. Maps to: hairuibo:story:act-update */
  updateAct: (
    request: StoryActUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:story:act-update']> => {
    return invokeChannel(IPC_CHANNELS.STORY_ACT_UPDATE, request);
  },

  /** What depends on an act / episode (read-only). Maps to: hairuibo:story:act-impact */
  getActImpact: (
    request: IpcRequestMap['hairuibo:story:act-impact'],
  ): Promise<IpcResponseMap['hairuibo:story:act-impact']> => {
    return invokeChannel(IPC_CHANNELS.STORY_ACT_IMPACT, request);
  },

  /** Delete an act. Maps to: hairuibo:story:act-delete */
  deleteAct: (
    request: StoryActDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:story:act-delete']> => {
    return invokeChannel(IPC_CHANNELS.STORY_ACT_DELETE, request);
  },

  // ---- Story Sequence CRUD (M06) ----

  /** List sequences in an act. Maps to: hairuibo:story:sequence-list */
  listSequences: (
    request: StorySequenceListRequest,
  ): Promise<IpcResponseMap['hairuibo:story:sequence-list']> => {
    return invokeChannel(IPC_CHANNELS.STORY_SEQUENCE_LIST, request);
  },

  /** Get a sequence. Maps to: hairuibo:story:sequence-get */
  getSequence: (
    request: StorySequenceGetRequest,
  ): Promise<IpcResponseMap['hairuibo:story:sequence-get']> => {
    return invokeChannel(IPC_CHANNELS.STORY_SEQUENCE_GET, request);
  },

  /** Create a sequence. Maps to: hairuibo:story:sequence-create */
  createSequence: (
    request: StorySequenceCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:story:sequence-create']> => {
    return invokeChannel(IPC_CHANNELS.STORY_SEQUENCE_CREATE, request);
  },

  /** Update a sequence. Maps to: hairuibo:story:sequence-update */
  updateSequence: (
    request: StorySequenceUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:story:sequence-update']> => {
    return invokeChannel(IPC_CHANNELS.STORY_SEQUENCE_UPDATE, request);
  },

  /** Delete a sequence. Maps to: hairuibo:story:sequence-delete */
  deleteSequence: (
    request: StorySequenceDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:story:sequence-delete']> => {
    return invokeChannel(IPC_CHANNELS.STORY_SEQUENCE_DELETE, request);
  },

  // ---- Story Scene CRUD (M06) ----

  /** List scenes in a sequence. Maps to: hairuibo:story:scene-list */
  listScenes: (
    request: StorySceneListRequest,
  ): Promise<IpcResponseMap['hairuibo:story:scene-list']> => {
    return invokeChannel(IPC_CHANNELS.STORY_SCENE_LIST, request);
  },

  /** Get a scene. Maps to: hairuibo:story:scene-get */
  getScene: (
    request: StorySceneGetRequest,
  ): Promise<IpcResponseMap['hairuibo:story:scene-get']> => {
    return invokeChannel(IPC_CHANNELS.STORY_SCENE_GET, request);
  },

  /** Create a scene. Maps to: hairuibo:story:scene-create */
  createScene: (
    request: StorySceneCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:story:scene-create']> => {
    return invokeChannel(IPC_CHANNELS.STORY_SCENE_CREATE, request);
  },

  /** Update a scene. Maps to: hairuibo:story:scene-update */
  updateScene: (
    request: StorySceneUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:story:scene-update']> => {
    return invokeChannel(IPC_CHANNELS.STORY_SCENE_UPDATE, request);
  },

  /** Delete a scene. Maps to: hairuibo:story:scene-delete */
  deleteScene: (
    request: StorySceneDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:story:scene-delete']> => {
    return invokeChannel(IPC_CHANNELS.STORY_SCENE_DELETE, request);
  },

  // ---- Story Beat CRUD (M06) ----

  /** List beats in a scene. Maps to: hairuibo:story:beat-list */
  listBeats: (
    request: StoryBeatListRequest,
  ): Promise<IpcResponseMap['hairuibo:story:beat-list']> => {
    return invokeChannel(IPC_CHANNELS.STORY_BEAT_LIST, request);
  },

  /** Get a beat. Maps to: hairuibo:story:beat-get */
  getBeat: (request: StoryBeatGetRequest): Promise<IpcResponseMap['hairuibo:story:beat-get']> => {
    return invokeChannel(IPC_CHANNELS.STORY_BEAT_GET, request);
  },

  /** Create a beat. Maps to: hairuibo:story:beat-create */
  createBeat: (
    request: StoryBeatCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:story:beat-create']> => {
    return invokeChannel(IPC_CHANNELS.STORY_BEAT_CREATE, request);
  },

  /** Update a beat. Maps to: hairuibo:story:beat-update */
  updateBeat: (
    request: StoryBeatUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:story:beat-update']> => {
    return invokeChannel(IPC_CHANNELS.STORY_BEAT_UPDATE, request);
  },

  /** Delete a beat. Maps to: hairuibo:story:beat-delete */
  deleteBeat: (
    request: StoryBeatDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:story:beat-delete']> => {
    return invokeChannel(IPC_CHANNELS.STORY_BEAT_DELETE, request);
  },

  // ---- Scene Character Reference (M06) ----

  /** List scene character references. Maps to: hairuibo:story:scene-character-list */
  listSceneCharacterRefs: (
    request: StorySceneCharacterListRequest,
  ): Promise<IpcResponseMap['hairuibo:story:scene-character-list']> => {
    return invokeChannel(IPC_CHANNELS.STORY_SCENE_CHARACTER_LIST, request);
  },

  /** Add a character to a scene. Maps to: hairuibo:story:scene-character-add */
  addCharacterToScene: (
    request: StorySceneCharacterAddRequest,
  ): Promise<IpcResponseMap['hairuibo:story:scene-character-add']> => {
    return invokeChannel(IPC_CHANNELS.STORY_SCENE_CHARACTER_ADD, request);
  },

  /** Update a scene character reference. Maps to: hairuibo:story:scene-character-update */
  updateSceneCharacterRef: (
    request: StorySceneCharacterUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:story:scene-character-update']> => {
    return invokeChannel(IPC_CHANNELS.STORY_SCENE_CHARACTER_UPDATE, request);
  },

  /** Remove a character from a scene. Maps to: hairuibo:story:scene-character-remove */
  removeCharacterFromScene: (
    request: StorySceneCharacterRemoveRequest,
  ): Promise<IpcResponseMap['hairuibo:story:scene-character-remove']> => {
    return invokeChannel(IPC_CHANNELS.STORY_SCENE_CHARACTER_REMOVE, request);
  },

  // ---- Scene Asset Binding (M06) ----

  /** List scene asset bindings. Maps to: hairuibo:story:scene-asset-list */
  listSceneAssets: (
    request: StorySceneAssetListRequest,
  ): Promise<IpcResponseMap['hairuibo:story:scene-asset-list']> => {
    return invokeChannel(IPC_CHANNELS.STORY_SCENE_ASSET_LIST, request);
  },

  /** Bind an asset to a scene. Maps to: hairuibo:story:scene-asset-bind */
  bindAssetToScene: (
    request: StorySceneAssetBindRequest,
  ): Promise<IpcResponseMap['hairuibo:story:scene-asset-bind']> => {
    return invokeChannel(IPC_CHANNELS.STORY_SCENE_ASSET_BIND, request);
  },

  /** Unbind an asset from a scene. Maps to: hairuibo:story:scene-asset-unbind */
  unbindAssetFromScene: (
    request: StorySceneAssetUnbindRequest,
  ): Promise<IpcResponseMap['hairuibo:story:scene-asset-unbind']> => {
    return invokeChannel(IPC_CHANNELS.STORY_SCENE_ASSET_UNBIND, request);
  },

  // ---- Database Entry CRUD (M08) ----

  /** List database entries. Maps to: hairuibo:dbentry:list */
  listDbEntries: (
    request: DbEntryListRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:list']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_LIST, request);
  },

  /** Get a database entry. Maps to: hairuibo:dbentry:get */
  getDbEntry: (request: DbEntryGetRequest): Promise<IpcResponseMap['hairuibo:dbentry:get']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_GET, request);
  },

  /** Get a database entry by name. Maps to: hairuibo:dbentry:get-by-name */
  getDbEntryByName: (
    request: DbEntryGetByNameRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:get-by-name']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_GET_BY_NAME, request);
  },

  /** Create a database entry. Maps to: hairuibo:dbentry:create */
  createDbEntry: (
    request: DbEntryCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:create']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_CREATE, request);
  },

  /** Update a database entry. Maps to: hairuibo:dbentry:update */
  updateDbEntry: (
    request: DbEntryUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:update']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_UPDATE, request);
  },

  /** Delete a database entry. Maps to: hairuibo:dbentry:delete */
  deleteDbEntry: (
    request: DbEntryDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:delete']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_DELETE, request);
  },

  /** Search database entries. Maps to: hairuibo:dbentry:search */
  searchDbEntries: (
    request: DbEntrySearchRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:search']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_SEARCH, request);
  },

  /** Compare database entries. Maps to: hairuibo:dbentry:compare */
  compareDbEntries: (
    request: DbEntryCompareRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:compare']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_COMPARE, request);
  },

  // ---- Database Entry Tag (M08) ----

  /** List tags for a database entry. Maps to: hairuibo:dbentry:list-tags */
  listDbEntryTags: (
    request: DbEntryListTagsRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:list-tags']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_LIST_TAGS, request);
  },

  /** Add a tag to a database entry. Maps to: hairuibo:dbentry:add-tag */
  addDbEntryTag: (
    request: DbEntryAddTagRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:add-tag']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_ADD_TAG, request);
  },

  /** Remove a tag from a database entry. Maps to: hairuibo:dbentry:remove-tag */
  removeDbEntryTag: (
    request: DbEntryRemoveTagRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:remove-tag']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_REMOVE_TAG, request);
  },

  /** Replace tags on a database entry. Maps to: hairuibo:dbentry:replace-tags */
  replaceDbEntryTags: (
    request: DbEntryReplaceTagsRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:replace-tags']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_REPLACE_TAGS, request);
  },

  // ---- FACS Unit (M08) ----

  /** List FACS units. Maps to: hairuibo:dbentry:facs-unit-list */
  listFacsUnits: (
    request: FacsUnitListRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-unit-list']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_UNIT_LIST, request);
  },

  /** Get a FACS unit. Maps to: hairuibo:dbentry:facs-unit-get */
  getFacsUnit: (
    request: FacsUnitGetRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-unit-get']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_UNIT_GET, request);
  },

  /** Get a FACS unit by AU number. Maps to: hairuibo:dbentry:facs-unit-get-by-au-number */
  getFacsUnitByAuNumber: (
    request: FacsUnitGetByAuNumberRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-unit-get-by-au-number']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_UNIT_GET_BY_AU_NUMBER, request);
  },

  /** Create a FACS unit. Maps to: hairuibo:dbentry:facs-unit-create */
  createFacsUnit: (
    request: FacsUnitCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-unit-create']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_UNIT_CREATE, request);
  },

  /** Update a FACS unit. Maps to: hairuibo:dbentry:facs-unit-update */
  updateFacsUnit: (
    request: FacsUnitUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-unit-update']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_UNIT_UPDATE, request);
  },

  /** Delete a FACS unit. Maps to: hairuibo:dbentry:facs-unit-delete */
  deleteFacsUnit: (
    request: FacsUnitDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-unit-delete']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_UNIT_DELETE, request);
  },

  // ---- FACS Extension (M08) ----

  /** List FACS extensions. Maps to: hairuibo:dbentry:facs-extension-list */
  listFacsExtensions: (
    request: FacsExtensionListRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-list']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_LIST, request);
  },

  /** Get a FACS extension. Maps to: hairuibo:dbentry:facs-extension-get */
  getFacsExtension: (
    request: FacsExtensionGetRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-get']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_GET, request);
  },

  /** Create a FACS extension. Maps to: hairuibo:dbentry:facs-extension-create */
  createFacsExtension: (
    request: FacsExtensionCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-create']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_CREATE, request);
  },

  /** Update a FACS extension. Maps to: hairuibo:dbentry:facs-extension-update */
  updateFacsExtension: (
    request: FacsExtensionUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-update']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_UPDATE, request);
  },

  /** Delete a FACS extension. Maps to: hairuibo:dbentry:facs-extension-delete */
  deleteFacsExtension: (
    request: FacsExtensionDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-delete']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_DELETE, request);
  },

  // ---- Expression (M08) ----

  /** List expressions. Maps to: hairuibo:dbentry:expression-list */
  listExpressions: (
    request: ExpressionListRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-list']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_LIST, request);
  },

  /** Get an expression. Maps to: hairuibo:dbentry:expression-get */
  getExpression: (
    request: ExpressionGetRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-get']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_GET, request);
  },

  /** Create an expression. Maps to: hairuibo:dbentry:expression-create */
  createExpression: (
    request: ExpressionCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-create']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_CREATE, request);
  },

  /** Update an expression. Maps to: hairuibo:dbentry:expression-update */
  updateExpression: (
    request: ExpressionUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-update']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_UPDATE, request);
  },

  /** Delete an expression. Maps to: hairuibo:dbentry:expression-delete */
  deleteExpression: (
    request: ExpressionDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-delete']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_DELETE, request);
  },

  // ---- FACS Extension Set (M08-A35) ----

  /** List FACS extension sets. Maps to: hairuibo:dbentry:facs-extension-set-list */
  listFacsExtensionSets: (
    request: FacsExtensionSetListRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-set-list']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_SET_LIST, request);
  },

  /** List active FACS extension sets. Maps to: hairuibo:dbentry:facs-extension-set-list-active */
  listActiveFacsExtensionSets: (
    request: FacsExtensionSetListActiveRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-set-list-active']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_SET_LIST_ACTIVE, request);
  },

  /** Get a FACS extension set. Maps to: hairuibo:dbentry:facs-extension-set-get */
  getFacsExtensionSet: (
    request: FacsExtensionSetGetRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-set-get']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_SET_GET, request);
  },

  /** Get the default FACS extension set. Maps to: hairuibo:dbentry:facs-extension-set-get-default */
  getDefaultFacsExtensionSet: (
    request: FacsExtensionSetGetDefaultRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-set-get-default']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_SET_GET_DEFAULT, request);
  },

  /** Create a FACS extension set. Maps to: hairuibo:dbentry:facs-extension-set-create */
  createFacsExtensionSet: (
    request: FacsExtensionSetCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-set-create']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_SET_CREATE, request);
  },

  /** Rename a FACS extension set. Maps to: hairuibo:dbentry:facs-extension-set-rename */
  renameFacsExtensionSet: (
    request: FacsExtensionSetRenameRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-set-rename']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_SET_RENAME, request);
  },

  /** Update a FACS extension set. Maps to: hairuibo:dbentry:facs-extension-set-update */
  updateFacsExtensionSet: (
    request: FacsExtensionSetUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-set-update']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_SET_UPDATE, request);
  },

  /** Archive a FACS extension set. Maps to: hairuibo:dbentry:facs-extension-set-archive */
  archiveFacsExtensionSet: (
    request: FacsExtensionSetArchiveRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-set-archive']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_SET_ARCHIVE, request);
  },

  /** Set a FACS extension set as default. Maps to: hairuibo:dbentry:facs-extension-set-set-default */
  setDefaultFacsExtensionSet: (
    request: FacsExtensionSetSetDefaultRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-set-set-default']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_SET_SET_DEFAULT, request);
  },

  /** Get reference count for a FACS extension set. Maps to: hairuibo:dbentry:facs-extension-set-get-reference-count */
  getFacsExtensionSetReferenceCount: (
    request: FacsExtensionSetGetReferenceCountRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-set-get-reference-count']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_SET_GET_REFERENCE_COUNT, request);
  },

  /** Check if a FACS extension set can be deleted. Maps to: hairuibo:dbentry:facs-extension-set-delete-guard */
  facsExtensionSetDeleteGuard: (
    request: FacsExtensionSetDeleteGuardRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-set-delete-guard']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_SET_DELETE_GUARD, request);
  },

  /** Delete a FACS extension set. Maps to: hairuibo:dbentry:facs-extension-set-delete */
  deleteFacsExtensionSet: (
    request: FacsExtensionSetDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-set-delete']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_SET_DELETE, request);
  },

  // ---- FACS Extension Item (M08-A35) ----

  /** List FACS extension items. Maps to: hairuibo:dbentry:facs-extension-item-list */
  listFacsExtensionItems: (
    request: FacsExtensionItemListRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-item-list']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_ITEM_LIST, request);
  },

  /** Get override items for a FACS extension set. Maps to: hairuibo:dbentry:facs-extension-item-get-override-items */
  getFacsExtensionOverrideItems: (
    request: FacsExtensionItemGetOverrideItemsRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-item-get-override-items']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_ITEM_GET_OVERRIDE_ITEMS, request);
  },

  /** Get custom items for a FACS extension set. Maps to: hairuibo:dbentry:facs-extension-item-get-custom-items */
  getFacsExtensionCustomItems: (
    request: FacsExtensionItemGetCustomItemsRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-item-get-custom-items']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_ITEM_GET_CUSTOM_ITEMS, request);
  },

  /** Get override by AU for a FACS extension set. Maps to: hairuibo:dbentry:facs-extension-item-get-override-by-au */
  getFacsExtensionOverrideByAu: (
    request: FacsExtensionItemGetOverrideByAuRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-item-get-override-by-au']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_ITEM_GET_OVERRIDE_BY_AU, request);
  },

  /** Create a FACS extension item. Maps to: hairuibo:dbentry:facs-extension-item-create */
  createFacsExtensionItem: (
    request: FacsExtensionItemCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-item-create']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_ITEM_CREATE, request);
  },

  /** Update a FACS extension item. Maps to: hairuibo:dbentry:facs-extension-item-update */
  updateFacsExtensionItem: (
    request: FacsExtensionItemUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-item-update']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_ITEM_UPDATE, request);
  },

  /** Delete a FACS extension item. Maps to: hairuibo:dbentry:facs-extension-item-delete */
  deleteFacsExtensionItem: (
    request: FacsExtensionItemDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-item-delete']> => {
    return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_ITEM_DELETE, request);
  },

  // ---- Expression AU (M08-A35) ----

  /** Get AU composition for an expression. Maps to: hairuibo:dbentry:expression-au-get-composition */
  getExpressionAuComposition: (
    request: ExpressionAuGetCompositionRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-au-get-composition']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_AU_GET_COMPOSITION, request);
  },

  /** Set AU composition for an expression. Maps to: hairuibo:dbentry:expression-au-set-composition */
  setExpressionAuComposition: (
    request: ExpressionAuSetCompositionRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-au-set-composition']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_AU_SET_COMPOSITION, request);
  },

  /** Add an AU to an expression. Maps to: hairuibo:dbentry:expression-au-add */
  addExpressionAu: (
    request: ExpressionAuAddRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-au-add']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_AU_ADD, request);
  },

  /** Update an expression AU. Maps to: hairuibo:dbentry:expression-au-update */
  updateExpressionAu: (
    request: ExpressionAuUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-au-update']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_AU_UPDATE, request);
  },

  /** Remove an AU from an expression. Maps to: hairuibo:dbentry:expression-au-remove */
  removeExpressionAu: (
    request: ExpressionAuRemoveRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-au-remove']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_AU_REMOVE, request);
  },

  // ---- Expression Phase (M08-A35) ----

  /** Get phases for an expression. Maps to: hairuibo:dbentry:expression-phase-get */
  getExpressionPhases: (
    request: ExpressionPhaseGetRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-phase-get']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_PHASE_GET, request);
  },

  /** Set phases for an expression. Maps to: hairuibo:dbentry:expression-phase-set */
  setExpressionPhases: (
    request: ExpressionPhaseSetRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-phase-set']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_PHASE_SET, request);
  },

  /** Add a phase to an expression. Maps to: hairuibo:dbentry:expression-phase-add */
  addExpressionPhase: (
    request: ExpressionPhaseAddRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-phase-add']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_PHASE_ADD, request);
  },

  /** Update an expression phase. Maps to: hairuibo:dbentry:expression-phase-update */
  updateExpressionPhase: (
    request: ExpressionPhaseUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-phase-update']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_PHASE_UPDATE, request);
  },

  /** Remove a phase from an expression. Maps to: hairuibo:dbentry:expression-phase-remove */
  removeExpressionPhase: (
    request: ExpressionPhaseRemoveRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-phase-remove']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_PHASE_REMOVE, request);
  },

  // ---- Expression Phase AU (M08-A35) ----

  /** Get phase AU overrides. Maps to: hairuibo:dbentry:expression-phase-au-get */
  getExpressionPhaseAu: (
    request: ExpressionPhaseAuGetRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-phase-au-get']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_PHASE_AU_GET, request);
  },

  /** Set phase AU overrides. Maps to: hairuibo:dbentry:expression-phase-au-set */
  setExpressionPhaseAu: (
    request: ExpressionPhaseAuSetRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-phase-au-set']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_PHASE_AU_SET, request);
  },

  /** Add a phase AU override. Maps to: hairuibo:dbentry:expression-phase-au-add */
  addExpressionPhaseAu: (
    request: ExpressionPhaseAuAddRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-phase-au-add']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_PHASE_AU_ADD, request);
  },

  /** Update a phase AU override. Maps to: hairuibo:dbentry:expression-phase-au-update */
  updateExpressionPhaseAu: (
    request: ExpressionPhaseAuUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-phase-au-update']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_PHASE_AU_UPDATE, request);
  },

  /** Remove a phase AU override. Maps to: hairuibo:dbentry:expression-phase-au-remove */
  removeExpressionPhaseAu: (
    request: ExpressionPhaseAuRemoveRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-phase-au-remove']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_PHASE_AU_REMOVE, request);
  },

  // ---- Expression Asset Reference (M08-A35) ----

  /** List asset references for an expression. Maps to: hairuibo:dbentry:expression-asset-ref-list */
  listExpressionAssetRefs: (
    request: ExpressionAssetRefListRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-asset-ref-list']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_ASSET_REF_LIST, request);
  },

  /** List asset references by role for an expression. Maps to: hairuibo:dbentry:expression-asset-ref-list-by-role */
  listExpressionAssetRefsByRole: (
    request: ExpressionAssetRefListByRoleRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-asset-ref-list-by-role']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_ASSET_REF_LIST_BY_ROLE, request);
  },

  /** Add an asset reference to an expression. Maps to: hairuibo:dbentry:expression-asset-ref-add */
  addExpressionAssetRef: (
    request: ExpressionAssetRefAddRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-asset-ref-add']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_ASSET_REF_ADD, request);
  },

  /** Update an expression asset reference. Maps to: hairuibo:dbentry:expression-asset-ref-update */
  updateExpressionAssetRef: (
    request: ExpressionAssetRefUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-asset-ref-update']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_ASSET_REF_UPDATE, request);
  },

  /** Remove an asset reference from an expression. Maps to: hairuibo:dbentry:expression-asset-ref-remove */
  removeExpressionAssetRef: (
    request: ExpressionAssetRefRemoveRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-asset-ref-remove']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_ASSET_REF_REMOVE, request);
  },

  // ---- Character Expression Reference (M08-A35) ----

  /** List character expression references. Maps to: hairuibo:dbentry:character-expression-list */
  listCharacterExpressions: (
    request: CharacterExpressionListRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:character-expression-list']> => {
    return invokeChannel(IPC_CHANNELS.DB_CHARACTER_EXPRESSION_LIST, request);
  },

  /** List character expression references by role. Maps to: hairuibo:dbentry:character-expression-list-by-role */
  listCharacterExpressionsByRole: (
    request: CharacterExpressionListByRoleRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:character-expression-list-by-role']> => {
    return invokeChannel(IPC_CHANNELS.DB_CHARACTER_EXPRESSION_LIST_BY_ROLE, request);
  },

  /** Get the default expression for a character. Maps to: hairuibo:dbentry:character-expression-get-default */
  getCharacterDefaultExpression: (
    request: CharacterExpressionGetDefaultRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:character-expression-get-default']> => {
    return invokeChannel(IPC_CHANNELS.DB_CHARACTER_EXPRESSION_GET_DEFAULT, request);
  },

  /** Get a character expression reference by ID. Maps to: hairuibo:dbentry:character-expression-get-reference */
  getCharacterExpressionReference: (
    request: CharacterExpressionGetReferenceRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:character-expression-get-reference']> => {
    return invokeChannel(IPC_CHANNELS.DB_CHARACTER_EXPRESSION_GET_REFERENCE, request);
  },

  /** Bind an expression to a character. Maps to: hairuibo:dbentry:character-expression-bind */
  bindCharacterExpression: (
    request: CharacterExpressionBindRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:character-expression-bind']> => {
    return invokeChannel(IPC_CHANNELS.DB_CHARACTER_EXPRESSION_BIND, request);
  },

  /** Unbind an expression from a character. Maps to: hairuibo:dbentry:character-expression-unbind */
  unbindCharacterExpression: (
    request: CharacterExpressionUnbindRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:character-expression-unbind']> => {
    return invokeChannel(IPC_CHANNELS.DB_CHARACTER_EXPRESSION_UNBIND, request);
  },

  /** Set the default expression for a character. Maps to: hairuibo:dbentry:character-expression-set-default */
  setCharacterDefaultExpression: (
    request: CharacterExpressionSetDefaultRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:character-expression-set-default']> => {
    return invokeChannel(IPC_CHANNELS.DB_CHARACTER_EXPRESSION_SET_DEFAULT, request);
  },

  /** Update a character expression reference. Maps to: hairuibo:dbentry:character-expression-update-reference */
  updateCharacterExpressionReference: (
    request: CharacterExpressionUpdateReferenceRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:character-expression-update-reference']> => {
    return invokeChannel(IPC_CHANNELS.DB_CHARACTER_EXPRESSION_UPDATE_REFERENCE, request);
  },

  /** Validate an expression binding. Maps to: hairuibo:dbentry:character-expression-validate */
  validateCharacterExpressionBinding: (
    request: CharacterExpressionValidateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:character-expression-validate']> => {
    return invokeChannel(IPC_CHANNELS.DB_CHARACTER_EXPRESSION_VALIDATE, request);
  },

  /** Count references by expression. Maps to: hairuibo:dbentry:character-expression-count-by-expression */
  countCharacterExpressionsByExpression: (
    request: CharacterExpressionCountByExpressionRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:character-expression-count-by-expression']> => {
    return invokeChannel(IPC_CHANNELS.DB_CHARACTER_EXPRESSION_COUNT_BY_EXPRESSION, request);
  },

  /** Count references by character. Maps to: hairuibo:dbentry:character-expression-count-by-character */
  countCharacterExpressionsByCharacter: (
    request: CharacterExpressionCountByCharacterRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:character-expression-count-by-character']> => {
    return invokeChannel(IPC_CHANNELS.DB_CHARACTER_EXPRESSION_COUNT_BY_CHARACTER, request);
  },

  /** List characters referencing an expression. Maps to: hairuibo:dbentry:character-expression-list-referencing */
  listCharactersReferencingExpression: (
    request: CharacterExpressionListReferencingRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:character-expression-list-referencing']> => {
    return invokeChannel(IPC_CHANNELS.DB_CHARACTER_EXPRESSION_LIST_REFERENCING, request);
  },

  /** Refresh sync state for a character expression reference. Maps to: hairuibo:dbentry:character-expression-refresh-sync */
  refreshCharacterExpressionSync: (
    request: CharacterExpressionRefreshSyncRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:character-expression-refresh-sync']> => {
    return invokeChannel(IPC_CHANNELS.DB_CHARACTER_EXPRESSION_REFRESH_SYNC, request);
  },

  /** Get snapshot for a character expression reference. Maps to: hairuibo:dbentry:character-expression-get-snapshot */
  getCharacterExpressionSnapshot: (
    request: CharacterExpressionGetSnapshotRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:character-expression-get-snapshot']> => {
    return invokeChannel(IPC_CHANNELS.DB_CHARACTER_EXPRESSION_GET_SNAPSHOT, request);
  },

  /** Get all snapshots for a character. Maps to: hairuibo:dbentry:character-expression-get-character-snapshots */
  getCharacterExpressionSnapshots: (
    request: CharacterExpressionGetCharacterSnapshotsRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:character-expression-get-character-snapshots']> => {
    return invokeChannel(IPC_CHANNELS.DB_CHARACTER_EXPRESSION_GET_CHARACTER_SNAPSHOTS, request);
  },

  // ---- ExpressionAction (M08-A35) ----

  /** List expression actions. Maps to: hairuibo:dbentry:expression-action-list */
  listExpressionActions: (
    request: ExpressionActionListRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-action-list']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_ACTION_LIST, request);
  },

  /** Get an expression action. Maps to: hairuibo:dbentry:expression-action-get */
  getExpressionAction: (
    request: ExpressionActionGetRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-action-get']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_ACTION_GET, request);
  },

  /** Get an expression action by entry ID. Maps to: hairuibo:dbentry:expression-action-get-by-entry */
  getExpressionActionByEntry: (
    request: ExpressionActionGetByEntryRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-action-get-by-entry']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_ACTION_GET_BY_ENTRY, request);
  },

  /** Create an expression action. Maps to: hairuibo:dbentry:expression-action-create */
  createExpressionAction: (
    request: ExpressionActionCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-action-create']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_ACTION_CREATE, request);
  },

  /** Create an expression action with entry. Maps to: hairuibo:dbentry:expression-action-create-with-entry */
  createExpressionActionWithEntry: (
    request: ExpressionActionCreateWithEntryRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-action-create-with-entry']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_ACTION_CREATE_WITH_ENTRY, request);
  },

  /** Update an expression action. Maps to: hairuibo:dbentry:expression-action-update */
  updateExpressionAction: (
    request: ExpressionActionUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-action-update']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_ACTION_UPDATE, request);
  },

  /** Delete an expression action. Maps to: hairuibo:dbentry:expression-action-delete */
  deleteExpressionAction: (
    request: ExpressionActionDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-action-delete']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_ACTION_DELETE, request);
  },

  /** Find expression actions by expression ID. Maps to: hairuibo:dbentry:expression-action-find-by-expression */
  findExpressionActionsByExpression: (
    request: ExpressionActionFindByExpressionRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-action-find-by-expression']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_ACTION_FIND_BY_EXPRESSION, request);
  },

  /** Find expression actions by action ID. Maps to: hairuibo:dbentry:expression-action-find-by-action */
  findExpressionActionsByAction: (
    request: ExpressionActionFindByActionRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-action-find-by-action']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_ACTION_FIND_BY_ACTION, request);
  },

  /** Find expression actions by relation type. Maps to: hairuibo:dbentry:expression-action-find-by-relation-type */
  findExpressionActionsByRelationType: (
    request: ExpressionActionFindByRelationTypeRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-action-find-by-relation-type']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_ACTION_FIND_BY_RELATION_TYPE, request);
  },

  /** Count expression actions. Maps to: hairuibo:dbentry:expression-action-count */
  countExpressionActions: (
    request: ExpressionActionCountRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-action-count']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_ACTION_COUNT, request);
  },

  /** Get context for an expression action. Maps to: hairuibo:dbentry:expression-action-get-context */
  getExpressionActionContext: (
    request: ExpressionActionGetContextRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-action-get-context']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_ACTION_GET_CONTEXT, request);
  },

  /** Resolve contexts by expression ID. Maps to: hairuibo:dbentry:expression-action-resolve-by-expression */
  resolveExpressionActionContextsByExpression: (
    request: ExpressionActionResolveByExpressionRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-action-resolve-by-expression']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_ACTION_RESOLVE_BY_EXPRESSION, request);
  },

  /** Resolve contexts by action ID. Maps to: hairuibo:dbentry:expression-action-resolve-by-action */
  resolveExpressionActionContextsByAction: (
    request: ExpressionActionResolveByActionRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-action-resolve-by-action']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_ACTION_RESOLVE_BY_ACTION, request);
  },

  /** Check if an expression is referenced. Maps to: hairuibo:dbentry:expression-action-is-expression-referenced */
  isExpressionReferencedByAction: (
    request: ExpressionActionIsExpressionReferencedRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-action-is-expression-referenced']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_ACTION_IS_EXPRESSION_REFERENCED, request);
  },

  /** Check if an action is referenced. Maps to: hairuibo:dbentry:expression-action-is-action-referenced */
  isActionReferencedByExpression: (
    request: ExpressionActionIsActionReferencedRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-action-is-action-referenced']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_ACTION_IS_ACTION_REFERENCED, request);
  },

  // ---- Action (M08) ----

  /** List actions. Maps to: hairuibo:dbentry:action-list */
  listActions: (
    request: ActionListRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-list']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_LIST, request);
  },

  /** Get an action. Maps to: hairuibo:dbentry:action-get */
  getAction: (
    request: ActionGetRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-get']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_GET, request);
  },

  /** Create an action. Maps to: hairuibo:dbentry:action-create */
  createAction: (
    request: ActionCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-create']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_CREATE, request);
  },

  /** Update an action. Maps to: hairuibo:dbentry:action-update */
  updateAction: (
    request: ActionUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-update']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_UPDATE, request);
  },

  /** Delete an action. Maps to: hairuibo:dbentry:action-delete */
  deleteAction: (
    request: ActionDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-delete']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_DELETE, request);
  },

  /** Archive an action. Maps to: hairuibo:dbentry:action-archive */
  archiveAction: (
    request: ActionArchiveRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-archive']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_ARCHIVE, request);
  },

  /** Find actions by mode. Maps to: hairuibo:dbentry:action-find-by-mode */
  findActionsByMode: (
    request: ActionFindByModeRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-find-by-mode']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_FIND_BY_MODE, request);
  },

  /** Find actions by body part. Maps to: hairuibo:dbentry:action-find-by-body-part */
  findActionsByBodyPart: (
    request: ActionFindByBodyPartRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-find-by-body-part']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_FIND_BY_BODY_PART, request);
  },

  /** Get body parts for an action. Maps to: hairuibo:dbentry:action-get-body-parts */
  getActionBodyParts: (
    request: ActionGetBodyPartsRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-get-body-parts']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_GET_BODY_PARTS, request);
  },

  /** Add reference asset to action. Maps to: hairuibo:dbentry:action-asset-ref-add */
  addActionAssetRef: (
    request: ActionAssetRefAddRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-asset-ref-add']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_ASSET_REF_ADD, request);
  },

  /** Remove reference asset from action. Maps to: hairuibo:dbentry:action-asset-ref-remove */
  removeActionAssetRef: (
    request: ActionAssetRefRemoveRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-asset-ref-remove']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_ASSET_REF_REMOVE, request);
  },

  /** List reference assets for action. Maps to: hairuibo:dbentry:action-asset-ref-list */
  listActionAssetRefs: (
    request: ActionAssetRefListRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-asset-ref-list']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_ASSET_REF_LIST, request);
  },

  // ---- Action Sequence (M08) ----

  /** List action sequences. Maps to: hairuibo:dbentry:action-sequence-list */
  listActionSequences: (
    request: ActionSequenceListRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-sequence-list']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_SEQUENCE_LIST, request);
  },

  /** Get an action sequence. Maps to: hairuibo:dbentry:action-sequence-get */
  getActionSequence: (
    request: ActionSequenceGetRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-sequence-get']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_SEQUENCE_GET, request);
  },

  /** Get action sequence by action ID. Maps to: hairuibo:dbentry:action-sequence-get-by-action-id */
  getActionSequenceByActionId: (
    request: ActionSequenceGetByActionIdRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-sequence-get-by-action-id']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_SEQUENCE_GET_BY_ACTION_ID, request);
  },

  /** Check if action has sequence data. Maps to: hairuibo:dbentry:action-sequence-has-data */
  hasActionSequenceData: (
    request: ActionSequenceHasDataRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-sequence-has-data']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_SEQUENCE_HAS_DATA, request);
  },

  /** Create an action sequence. Maps to: hairuibo:dbentry:action-sequence-create */
  createActionSequence: (
    request: ActionSequenceCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-sequence-create']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_SEQUENCE_CREATE, request);
  },

  /** Update an action sequence. Maps to: hairuibo:dbentry:action-sequence-update */
  updateActionSequence: (
    request: ActionSequenceUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-sequence-update']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_SEQUENCE_UPDATE, request);
  },

  /** Delete an action sequence. Maps to: hairuibo:dbentry:action-sequence-delete */
  deleteActionSequence: (
    request: ActionSequenceDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-sequence-delete']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_SEQUENCE_DELETE, request);
  },

  // ---- Action Participant (M08) ----

  /** Add participant to sequence. Maps to: hairuibo:dbentry:action-participant-add */
  addActionParticipant: (
    request: ActionParticipantAddRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-participant-add']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_PARTICIPANT_ADD, request);
  },

  /** Update participant slot. Maps to: hairuibo:dbentry:action-participant-update */
  updateActionParticipant: (
    request: ActionParticipantUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-participant-update']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_PARTICIPANT_UPDATE, request);
  },

  /** Update participant track. Maps to: hairuibo:dbentry:action-participant-update-track */
  updateActionParticipantTrack: (
    request: ActionParticipantUpdateTrackRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-participant-update-track']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_PARTICIPANT_UPDATE_TRACK, request);
  },

  /** Remove participant from sequence. Maps to: hairuibo:dbentry:action-participant-remove */
  removeActionParticipant: (
    request: ActionParticipantRemoveRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-participant-remove']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_PARTICIPANT_REMOVE, request);
  },

  /** List participants in sequence. Maps to: hairuibo:dbentry:action-participant-list */
  listActionParticipants: (
    request: ActionParticipantListRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-participant-list']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_PARTICIPANT_LIST, request);
  },

  /** List participant tracks in sequence. Maps to: hairuibo:dbentry:action-participant-list-tracks */
  listActionParticipantTracks: (
    request: ActionParticipantListTracksRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-participant-list-tracks']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_PARTICIPANT_LIST_TRACKS, request);
  },

  // ---- Action Phase (M08) ----

  /** Create a phase. Maps to: hairuibo:dbentry:action-phase-create */
  createActionPhase: (
    request: ActionPhaseCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-phase-create']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_PHASE_CREATE, request);
  },

  /** Update a phase. Maps to: hairuibo:dbentry:action-phase-update */
  updateActionPhase: (
    request: ActionPhaseUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-phase-update']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_PHASE_UPDATE, request);
  },

  /** Remove a phase. Maps to: hairuibo:dbentry:action-phase-remove */
  removeActionPhase: (
    request: ActionPhaseRemoveRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-phase-remove']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_PHASE_REMOVE, request);
  },

  /** List phases in sequence. Maps to: hairuibo:dbentry:action-phase-list */
  listActionPhases: (
    request: ActionPhaseListRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-phase-list']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_PHASE_LIST, request);
  },

  /** List phases by time range. Maps to: hairuibo:dbentry:action-phase-list-by-time */
  listActionPhasesByTime: (
    request: ActionPhaseListByTimeRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-phase-list-by-time']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_PHASE_LIST_BY_TIME, request);
  },

  // ---- Action Track Phase (M08) ----

  /** Set track phase data. Maps to: hairuibo:dbentry:action-track-phase-set */
  setActionTrackPhase: (
    request: ActionTrackPhaseSetRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-track-phase-set']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_TRACK_PHASE_SET, request);
  },

  /** Get track phase data. Maps to: hairuibo:dbentry:action-track-phase-get */
  getActionTrackPhase: (
    request: ActionTrackPhaseGetRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-track-phase-get']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_TRACK_PHASE_GET, request);
  },

  /** List track phases. Maps to: hairuibo:dbentry:action-track-phase-list */
  listActionTrackPhases: (
    request: ActionTrackPhaseListRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-track-phase-list']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_TRACK_PHASE_LIST, request);
  },

  // ---- Action Phase Video Range (M08) ----

  /** Add phase video range. Maps to: hairuibo:dbentry:action-phase-video-range-add */
  addActionPhaseVideoRange: (
    request: ActionPhaseVideoRangeAddRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-phase-video-range-add']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_PHASE_VIDEO_RANGE_ADD, request);
  },

  /** Update phase video range. Maps to: hairuibo:dbentry:action-phase-video-range-update */
  updateActionPhaseVideoRange: (
    request: ActionPhaseVideoRangeUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-phase-video-range-update']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_PHASE_VIDEO_RANGE_UPDATE, request);
  },

  /** Remove phase video range. Maps to: hairuibo:dbentry:action-phase-video-range-remove */
  removeActionPhaseVideoRange: (
    request: ActionPhaseVideoRangeRemoveRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-phase-video-range-remove']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_PHASE_VIDEO_RANGE_REMOVE, request);
  },

  /** List phase video ranges. Maps to: hairuibo:dbentry:action-phase-video-range-list */
  listActionPhaseVideoRanges: (
    request: ActionPhaseVideoRangeListRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-phase-video-range-list']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_PHASE_VIDEO_RANGE_LIST, request);
  },

  // ---- Action Interaction (M08) ----

  /** Create an interaction point. Maps to: hairuibo:dbentry:action-interaction-create */
  createActionInteraction: (
    request: ActionInteractionCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-interaction-create']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_INTERACTION_CREATE, request);
  },

  /** Get an interaction point. Maps to: hairuibo:dbentry:action-interaction-get */
  getActionInteraction: (
    request: ActionInteractionGetRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-interaction-get']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_INTERACTION_GET, request);
  },

  /** List interactions in sequence. Maps to: hairuibo:dbentry:action-interaction-list */
  listActionInteractions: (
    request: ActionInteractionListRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-interaction-list']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_INTERACTION_LIST, request);
  },

  /** Update an interaction point. Maps to: hairuibo:dbentry:action-interaction-update */
  updateActionInteraction: (
    request: ActionInteractionUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-interaction-update']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_INTERACTION_UPDATE, request);
  },

  /** Delete an interaction point. Maps to: hairuibo:dbentry:action-interaction-delete */
  deleteActionInteraction: (
    request: ActionInteractionDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-interaction-delete']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_INTERACTION_DELETE, request);
  },

  /** Count interactions in sequence. Maps to: hairuibo:dbentry:action-interaction-count */
  countActionInteractions: (
    request: ActionInteractionCountRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:action-interaction-count']> => {
    return invokeChannel(IPC_CHANNELS.DB_ACTION_INTERACTION_COUNT, request);
  },

  // ---- Dialogue Case (M08) ----

  /** List dialogue cases. Maps to: hairuibo:dbentry:dialogue-case-list */
  listDialogueCases: (
    request: DialogueCaseListRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:dialogue-case-list']> => {
    return invokeChannel(IPC_CHANNELS.DB_DIALOGUE_CASE_LIST, request);
  },

  /** Get a dialogue case. Maps to: hairuibo:dbentry:dialogue-case-get */
  getDialogueCase: (
    request: DialogueCaseGetRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:dialogue-case-get']> => {
    return invokeChannel(IPC_CHANNELS.DB_DIALOGUE_CASE_GET, request);
  },

  /** Get dialogue case by entry ID. Maps to: hairuibo:dbentry:dialogue-case-get-by-entry-id */
  getDialogueCaseByEntryId: (
    request: DialogueCaseGetByEntryIdRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:dialogue-case-get-by-entry-id']> => {
    return invokeChannel(IPC_CHANNELS.DB_DIALOGUE_CASE_GET_BY_ENTRY_ID, request);
  },

  /** Create a dialogue case. Maps to: hairuibo:dbentry:dialogue-case-create */
  createDialogueCase: (
    request: DialogueCaseCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:dialogue-case-create']> => {
    return invokeChannel(IPC_CHANNELS.DB_DIALOGUE_CASE_CREATE, request);
  },

  /** Update a dialogue case. Maps to: hairuibo:dbentry:dialogue-case-update */
  updateDialogueCase: (
    request: DialogueCaseUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:dialogue-case-update']> => {
    return invokeChannel(IPC_CHANNELS.DB_DIALOGUE_CASE_UPDATE, request);
  },

  /** Delete a dialogue case. Maps to: hairuibo:dbentry:dialogue-case-delete */
  deleteDialogueCase: (
    request: DialogueCaseDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:dialogue-case-delete']> => {
    return invokeChannel(IPC_CHANNELS.DB_DIALOGUE_CASE_DELETE, request);
  },

  // ---- Dialogue Participant Slot (M08) ----

  /** Add participant slot. Maps to: hairuibo:dbentry:dialogue-participant-slot-add */
  addDialogueParticipantSlot: (
    request: DialogueParticipantSlotAddRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:dialogue-participant-slot-add']> => {
    return invokeChannel(IPC_CHANNELS.DB_DIALOGUE_PARTICIPANT_SLOT_ADD, request);
  },

  /** Get participant slot. Maps to: hairuibo:dbentry:dialogue-participant-slot-get */
  getDialogueParticipantSlot: (
    request: DialogueParticipantSlotGetRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:dialogue-participant-slot-get']> => {
    return invokeChannel(IPC_CHANNELS.DB_DIALOGUE_PARTICIPANT_SLOT_GET, request);
  },

  /** List participant slots. Maps to: hairuibo:dbentry:dialogue-participant-slot-list */
  listDialogueParticipantSlots: (
    request: DialogueParticipantSlotListRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:dialogue-participant-slot-list']> => {
    return invokeChannel(IPC_CHANNELS.DB_DIALOGUE_PARTICIPANT_SLOT_LIST, request);
  },

  /** Update participant slot. Maps to: hairuibo:dbentry:dialogue-participant-slot-update */
  updateDialogueParticipantSlot: (
    request: DialogueParticipantSlotUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:dialogue-participant-slot-update']> => {
    return invokeChannel(IPC_CHANNELS.DB_DIALOGUE_PARTICIPANT_SLOT_UPDATE, request);
  },

  /** Remove participant slot. Maps to: hairuibo:dbentry:dialogue-participant-slot-remove */
  removeDialogueParticipantSlot: (
    request: DialogueParticipantSlotRemoveRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:dialogue-participant-slot-remove']> => {
    return invokeChannel(IPC_CHANNELS.DB_DIALOGUE_PARTICIPANT_SLOT_REMOVE, request);
  },

  // ---- Dialogue Turn (M08) ----

  /** List dialogue turns. Maps to: hairuibo:dbentry:dialogue-turn-list */
  listDialogueTurns: (
    request: DialogueTurnListRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:dialogue-turn-list']> => {
    return invokeChannel(IPC_CHANNELS.DB_DIALOGUE_TURN_LIST, request);
  },

  /** Get a dialogue turn. Maps to: hairuibo:dbentry:dialogue-turn-get */
  getDialogueTurn: (
    request: DialogueTurnGetRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:dialogue-turn-get']> => {
    return invokeChannel(IPC_CHANNELS.DB_DIALOGUE_TURN_GET, request);
  },

  /** Create a dialogue turn. Maps to: hairuibo:dbentry:dialogue-turn-create */
  createDialogueTurn: (
    request: DialogueTurnCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:dialogue-turn-create']> => {
    return invokeChannel(IPC_CHANNELS.DB_DIALOGUE_TURN_CREATE, request);
  },

  /** Update a dialogue turn. Maps to: hairuibo:dbentry:dialogue-turn-update */
  updateDialogueTurn: (
    request: DialogueTurnUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:dialogue-turn-update']> => {
    return invokeChannel(IPC_CHANNELS.DB_DIALOGUE_TURN_UPDATE, request);
  },

  /** Delete a dialogue turn. Maps to: hairuibo:dbentry:dialogue-turn-delete */
  deleteDialogueTurn: (
    request: DialogueTurnDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:dialogue-turn-delete']> => {
    return invokeChannel(IPC_CHANNELS.DB_DIALOGUE_TURN_DELETE, request);
  },

  /** Count dialogue turns. Maps to: hairuibo:dbentry:dialogue-turn-count */
  countDialogueTurns: (
    request: DialogueTurnCountRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:dialogue-turn-count']> => {
    return invokeChannel(IPC_CHANNELS.DB_DIALOGUE_TURN_COUNT, request);
  },

  /** Reorder dialogue turns. Maps to: hairuibo:dbentry:dialogue-turn-reorder */
  reorderDialogueTurns: (
    request: DialogueTurnReorderRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:dialogue-turn-reorder']> => {
    return invokeChannel(IPC_CHANNELS.DB_DIALOGUE_TURN_REORDER, request);
  },

  // ---- Dialogue Timeline (M08) ----

  /** Get dialogue timeline. Maps to: hairuibo:dbentry:dialogue-get-timeline */
  getDialogueTimeline: (
    request: DialogueGetTimelineRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:dialogue-get-timeline']> => {
    return invokeChannel(IPC_CHANNELS.DB_DIALOGUE_GET_TIMELINE, request);
  },

  // ---- Global Scene Template (M08) ----

  /** List global scene templates. Maps to: hairuibo:dbentry:scene-template-list */
  listGlobalSceneTemplates: (
    request: GlobalSceneTemplateListRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:scene-template-list']> => {
    return invokeChannel(IPC_CHANNELS.DB_GLOBAL_SCENE_TEMPLATE_LIST, request);
  },

  /** Get a global scene template. Maps to: hairuibo:dbentry:scene-template-get */
  getGlobalSceneTemplate: (
    request: GlobalSceneTemplateGetRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:scene-template-get']> => {
    return invokeChannel(IPC_CHANNELS.DB_GLOBAL_SCENE_TEMPLATE_GET, request);
  },

  /** Create a global scene template. Maps to: hairuibo:dbentry:scene-template-create */
  createGlobalSceneTemplate: (
    request: GlobalSceneTemplateCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:scene-template-create']> => {
    return invokeChannel(IPC_CHANNELS.DB_GLOBAL_SCENE_TEMPLATE_CREATE, request);
  },

  /** Update a global scene template. Maps to: hairuibo:dbentry:scene-template-update */
  updateGlobalSceneTemplate: (
    request: GlobalSceneTemplateUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:scene-template-update']> => {
    return invokeChannel(IPC_CHANNELS.DB_GLOBAL_SCENE_TEMPLATE_UPDATE, request);
  },

  /** Delete a global scene template. Maps to: hairuibo:dbentry:scene-template-delete */
  deleteGlobalSceneTemplate: (
    request: GlobalSceneTemplateDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:scene-template-delete']> => {
    return invokeChannel(IPC_CHANNELS.DB_GLOBAL_SCENE_TEMPLATE_DELETE, request);
  },

  /** Copy a global scene template to a project. Maps to: hairuibo:dbentry:scene-template-copy-to-project */
  copyGlobalSceneTemplateToProject: (
    request: GlobalSceneTemplateCopyToProjectRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:scene-template-copy-to-project']> => {
    return invokeChannel(IPC_CHANNELS.DB_GLOBAL_SCENE_TEMPLATE_COPY_TO_PROJECT, request);
  },

  // ---- Global↔Project Binding A07 (M08) ----

  /** Bind a database entry to a project. Maps to: hairuibo:dbentry:bind-to-project */
  bindDbEntryToProject: (
    request: DbEntryBindToProjectRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:bind-to-project']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_BIND_TO_PROJECT, request);
  },

  /** Unbind a database entry from a project. Maps to: hairuibo:dbentry:unbind-from-project */
  unbindDbEntryFromProject: (
    request: DbEntryUnbindFromProjectRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:unbind-from-project']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_UNBIND_FROM_PROJECT, request);
  },

  /** List database entry bindings. Maps to: hairuibo:dbentry:list-bindings */
  listDbEntryBindings: (
    request: DbEntryListBindingsRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:list-bindings']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_LIST_BINDINGS, request);
  },

  /** Check database entry updates. Maps to: hairuibo:dbentry:check-updates */
  checkDbEntryUpdates: (
    request: DbEntryCheckUpdatesRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:check-updates']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_CHECK_UPDATES, request);
  },

  // ---- Version/Source/Compare A07 (M08) ----

  /** Get database entry version info. Maps to: hairuibo:dbentry:get-version-info */
  getDbEntryVersionInfo: (
    request: DbEntryGetVersionInfoRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:get-version-info']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_GET_VERSION_INFO, request);
  },

  /** Get database entry versions. Maps to: hairuibo:dbentry:get-versions */
  getDbEntryVersions: (
    request: DbEntryGetVersionsRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:get-versions']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_GET_VERSIONS, request);
  },

  /** Get database entry latest version. Maps to: hairuibo:dbentry:get-latest-version */
  getDbEntryLatestVersion: (
    request: DbEntryGetLatestVersionRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:get-latest-version']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_GET_LATEST_VERSION, request);
  },

  /** Create a database entry version snapshot. Maps to: hairuibo:dbentry:create-version-snapshot */
  createDbEntryVersionSnapshot: (
    request: DbEntryCreateVersionSnapshotRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:create-version-snapshot']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_CREATE_VERSION_SNAPSHOT, request);
  },

  /** Get database entry update state. Maps to: hairuibo:dbentry:get-update-state */
  getDbEntryUpdateState: (
    request: DbEntryGetUpdateStateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:get-update-state']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_GET_UPDATE_STATE, request);
  },

  /** Fork a database entry. Maps to: hairuibo:dbentry:fork */
  forkDbEntry: (request: DbEntryForkRequest): Promise<IpcResponseMap['hairuibo:dbentry:fork']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_FORK, request);
  },

  /** Guard before deleting a database entry. Maps to: hairuibo:dbentry:delete-guard */
  dbEntryDeleteGuard: (
    request: DbEntryDeleteGuardRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:delete-guard']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_DELETE_GUARD, request);
  },

  // ---- Global↔Project Binding A08 (M08) ----

  /** Copy a database entry to a project. Maps to: hairuibo:dbentry:copy-to-project */
  copyDbEntryToProject: (
    request: DbEntryCopyToProjectRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:copy-to-project']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_COPY_TO_PROJECT, request);
  },

  /** Get database entry binding state. Maps to: hairuibo:dbentry:get-binding-state */
  getDbEntryBindingState: (
    request: DbEntryGetBindingStateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:get-binding-state']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_GET_BINDING_STATE, request);
  },

  /** Refresh database entry binding state. Maps to: hairuibo:dbentry:refresh-binding-state */
  refreshDbEntryBindingState: (
    request: DbEntryRefreshBindingStateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:refresh-binding-state']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_REFRESH_BINDING_STATE, request);
  },

  /** Compare database entry binding. Maps to: hairuibo:dbentry:compare-binding */
  compareDbEntryBinding: (
    request: DbEntryCompareBindingRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:compare-binding']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_COMPARE_BINDING, request);
  },

  /** Fork a database entry binding. Maps to: hairuibo:dbentry:fork-binding */
  forkDbEntryBinding: (
    request: DbEntryForkBindingRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:fork-binding']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_FORK_BINDING, request);
  },

  /** Update database entry from source. Maps to: hairuibo:dbentry:update-from-source */
  updateDbEntryFromSource: (
    request: DbEntryUpdateFromSourceRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:update-from-source']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_UPDATE_FROM_SOURCE, request);
  },

  /** Save a database entry as global. Maps to: hairuibo:dbentry:save-as-global */
  saveDbEntryAsGlobal: (
    request: DbEntrySaveAsGlobalRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:save-as-global']> => {
    return invokeChannel(IPC_CHANNELS.DB_ENTRY_SAVE_AS_GLOBAL, request);
  },

  // ================================================================
  // Location Domain (M08-A)
  // ================================================================

  // ---- Location CRUD ----

  /** List locations for a project. Maps to: hairuibo:location:list */
  listLocations: (
    request: LocationListRequest,
  ): Promise<IpcResponseMap['hairuibo:location:list']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_LIST, request);
  },

  /** Get a location by ID. Maps to: hairuibo:location:get */
  getLocation: (request: LocationGetRequest): Promise<IpcResponseMap['hairuibo:location:get']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_GET, request);
  },

  /** Create a new location. Maps to: hairuibo:location:create */
  createLocation: (
    request: LocationCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:location:create']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_CREATE, request);
  },

  /** Update a location. Maps to: hairuibo:location:update */
  updateLocation: (
    request: LocationUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:location:update']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_UPDATE, request);
  },

  /** Check if a location can be deleted. Maps to: hairuibo:location:delete-guard */
  locationDeleteGuard: (
    request: LocationDeleteGuardRequest,
  ): Promise<IpcResponseMap['hairuibo:location:delete-guard']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_DELETE_GUARD, request);
  },

  /** Delete a location. Maps to: hairuibo:location:delete */
  deleteLocation: (
    request: LocationDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:location:delete']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_DELETE, request);
  },

  /** Search locations by name. Maps to: hairuibo:location:search */
  searchLocations: (
    request: LocationSearchRequest,
  ): Promise<IpcResponseMap['hairuibo:location:search']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_SEARCH, request);
  },

  // ---- Scene Environment State ----

  /** List environment states. Maps to: hairuibo:location:environment-state-list */
  listEnvironmentStates: (
    request: EnvironmentStateListRequest,
  ): Promise<IpcResponseMap['hairuibo:location:environment-state-list']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_ENVIRONMENT_STATE_LIST, request);
  },

  /** Get an environment state. Maps to: hairuibo:location:environment-state-get */
  getEnvironmentState: (
    request: EnvironmentStateGetRequest,
  ): Promise<IpcResponseMap['hairuibo:location:environment-state-get']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_ENVIRONMENT_STATE_GET, request);
  },

  /** Create an environment state. Maps to: hairuibo:location:environment-state-create */
  createEnvironmentState: (
    request: EnvironmentStateCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:location:environment-state-create']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_ENVIRONMENT_STATE_CREATE, request);
  },

  /** Update an environment state. Maps to: hairuibo:location:environment-state-update */
  updateEnvironmentState: (
    request: EnvironmentStateUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:location:environment-state-update']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_ENVIRONMENT_STATE_UPDATE, request);
  },

  /** Set default environment state. Maps to: hairuibo:location:environment-state-set-default */
  setDefaultEnvironmentState: (
    request: EnvironmentStateSetDefaultRequest,
  ): Promise<IpcResponseMap['hairuibo:location:environment-state-set-default']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_ENVIRONMENT_STATE_SET_DEFAULT, request);
  },

  /** Delete an environment state. Maps to: hairuibo:location:environment-state-delete */
  deleteEnvironmentState: (
    request: EnvironmentStateDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:location:environment-state-delete']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_ENVIRONMENT_STATE_DELETE, request);
  },

  // ---- Spatial Anchor ----

  /** List spatial anchors. Maps to: hairuibo:location:spatial-anchor-list */
  listSpatialAnchors: (
    request: SpatialAnchorListRequest,
  ): Promise<IpcResponseMap['hairuibo:location:spatial-anchor-list']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_SPATIAL_ANCHOR_LIST, request);
  },

  /** Get a spatial anchor. Maps to: hairuibo:location:spatial-anchor-get */
  getSpatialAnchor: (
    request: SpatialAnchorGetRequest,
  ): Promise<IpcResponseMap['hairuibo:location:spatial-anchor-get']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_SPATIAL_ANCHOR_GET, request);
  },

  /** Create a spatial anchor. Maps to: hairuibo:location:spatial-anchor-create */
  createSpatialAnchor: (
    request: SpatialAnchorCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:location:spatial-anchor-create']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_SPATIAL_ANCHOR_CREATE, request);
  },

  /** Update a spatial anchor. Maps to: hairuibo:location:spatial-anchor-update */
  updateSpatialAnchor: (
    request: SpatialAnchorUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:location:spatial-anchor-update']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_SPATIAL_ANCHOR_UPDATE, request);
  },

  /** Delete a spatial anchor. Maps to: hairuibo:location:spatial-anchor-delete */
  deleteSpatialAnchor: (
    request: SpatialAnchorDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:location:spatial-anchor-delete']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_SPATIAL_ANCHOR_DELETE, request);
  },

  // ---- Blocking Preset ----

  /** List blocking presets. Maps to: hairuibo:location:blocking-preset-list */
  listBlockingPresets: (
    request: BlockingPresetListRequest,
  ): Promise<IpcResponseMap['hairuibo:location:blocking-preset-list']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_BLOCKING_PRESET_LIST, request);
  },

  /** Get a blocking preset. Maps to: hairuibo:location:blocking-preset-get */
  getBlockingPreset: (
    request: BlockingPresetGetRequest,
  ): Promise<IpcResponseMap['hairuibo:location:blocking-preset-get']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_BLOCKING_PRESET_GET, request);
  },

  /** Create a blocking preset. Maps to: hairuibo:location:blocking-preset-create */
  createBlockingPreset: (
    request: BlockingPresetCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:location:blocking-preset-create']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_BLOCKING_PRESET_CREATE, request);
  },

  /** Update a blocking preset. Maps to: hairuibo:location:blocking-preset-update */
  updateBlockingPreset: (
    request: BlockingPresetUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:location:blocking-preset-update']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_BLOCKING_PRESET_UPDATE, request);
  },

  /** Set default blocking preset. Maps to: hairuibo:location:blocking-preset-set-default */
  setDefaultBlockingPreset: (
    request: BlockingPresetSetDefaultRequest,
  ): Promise<IpcResponseMap['hairuibo:location:blocking-preset-set-default']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_BLOCKING_PRESET_SET_DEFAULT, request);
  },

  /** Delete a blocking preset. Maps to: hairuibo:location:blocking-preset-delete */
  deleteBlockingPreset: (
    request: BlockingPresetDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:location:blocking-preset-delete']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_BLOCKING_PRESET_DELETE, request);
  },

  // ---- Location Context / Detail ----

  /** Get location context for a scene. Maps to: hairuibo:location:get-context */
  getLocationContext: (
    request: LocationGetContextRequest,
  ): Promise<IpcResponseMap['hairuibo:location:get-context']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_GET_CONTEXT, request);
  },

  /** Get location detail for a scene. Maps to: hairuibo:location:get-detail */
  getLocationDetail: (
    request: LocationGetDetailRequest,
  ): Promise<IpcResponseMap['hairuibo:location:get-detail']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_GET_DETAIL, request);
  },

  // ---- Scene Location Binding ----

  /** Bind a location to a scene. Maps to: hairuibo:location:scene-bind */
  bindSceneLocation: (
    request: SceneLocationBindRequest,
  ): Promise<IpcResponseMap['hairuibo:location:scene-bind']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_SCENE_BIND, request);
  },

  /** Unbind a location from a scene. Maps to: hairuibo:location:scene-unbind */
  unbindSceneLocation: (
    request: SceneLocationUnbindRequest,
  ): Promise<IpcResponseMap['hairuibo:location:scene-unbind']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_SCENE_UNBIND, request);
  },

  /** Get scene-location binding. Maps to: hairuibo:location:scene-get-binding */
  getSceneLocationBinding: (
    request: SceneLocationGetBindingRequest,
  ): Promise<IpcResponseMap['hairuibo:location:scene-get-binding']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_SCENE_GET_BINDING, request);
  },

  // ---- Location Asset Binding ----

  /** List asset references for a location. Maps to: hairuibo:location:asset-list */
  listLocationAssets: (
    request: LocationAssetListRequest,
  ): Promise<IpcResponseMap['hairuibo:location:asset-list']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_ASSET_LIST, request);
  },

  /** Bind an asset to a location. Maps to: hairuibo:location:asset-bind */
  bindLocationAsset: (
    request: LocationAssetBindRequest,
  ): Promise<IpcResponseMap['hairuibo:location:asset-bind']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_ASSET_BIND, request);
  },

  /** Unbind an asset from a location. Maps to: hairuibo:location:asset-unbind */
  unbindLocationAsset: (
    request: LocationAssetUnbindRequest,
  ): Promise<IpcResponseMap['hairuibo:location:asset-unbind']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_ASSET_UNBIND, request);
  },

  // ---- Location Global↔Project Binding ----

  /** Bind a global entry to a project. Maps to: hairuibo:location:global-bind */
  bindLocationGlobal: (
    request: LocationGlobalBindRequest,
  ): Promise<IpcResponseMap['hairuibo:location:global-bind']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_GLOBAL_BIND, request);
  },

  /** Unbind a global entry from a project. Maps to: hairuibo:location:global-unbind */
  unbindLocationGlobal: (
    request: LocationGlobalUnbindRequest,
  ): Promise<IpcResponseMap['hairuibo:location:global-unbind']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_GLOBAL_UNBIND, request);
  },

  /** Copy a global template to project. Maps to: hairuibo:location:global-copy-to-project */
  copyLocationToProject: (
    request: LocationGlobalCopyToProjectRequest,
  ): Promise<IpcResponseMap['hairuibo:location:global-copy-to-project']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_GLOBAL_COPY_TO_PROJECT, request);
  },

  /** Copy a project location to global. Maps to: hairuibo:location:global-copy-to-global */
  copyLocationToGlobal: (
    request: LocationGlobalCopyToGlobalRequest,
  ): Promise<IpcResponseMap['hairuibo:location:global-copy-to-global']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_GLOBAL_COPY_TO_GLOBAL, request);
  },

  /** List global links for a location. Maps to: hairuibo:location:global-list-links */
  listLocationGlobalLinks: (
    request: LocationGlobalListLinksRequest,
  ): Promise<IpcResponseMap['hairuibo:location:global-list-links']> => {
    return invokeChannel(IPC_CHANNELS.LOCATION_GLOBAL_LIST_LINKS, request);
  },

  // ================================================================
  // WorkScope Binding (M08-A31) — 12 methods
  // ================================================================

  /** Bind a global entry to a work scope. Maps to: hairuibo:dbentry:workscope-bind */
  workScopeBind: (
    request: WorkScopeBindRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:workscope-bind']> => {
    return invokeChannel(IPC_CHANNELS.WORKSCOPE_BIND, request);
  },

  /** Unbind a global entry from a work scope. Maps to: hairuibo:dbentry:workscope-unbind */
  workScopeUnbind: (
    request: WorkScopeUnbindRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:workscope-unbind']> => {
    return invokeChannel(IPC_CHANNELS.WORKSCOPE_UNBIND, request);
  },

  /** Copy a global entry to a work scope. Maps to: hairuibo:dbentry:workscope-copy */
  workScopeCopy: (
    request: WorkScopeCopyRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:workscope-copy']> => {
    return invokeChannel(IPC_CHANNELS.WORKSCOPE_COPY, request);
  },

  /** Get binding for a global entry in a work scope. Maps to: hairuibo:dbentry:workscope-get-binding */
  workScopeGetBinding: (
    request: WorkScopeGetBindingRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:workscope-get-binding']> => {
    return invokeChannel(IPC_CHANNELS.WORKSCOPE_GET_BINDING, request);
  },

  /** Refresh binding state for a global entry. Maps to: hairuibo:dbentry:workscope-refresh-binding */
  workScopeRefreshBinding: (
    request: WorkScopeRefreshBindingRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:workscope-refresh-binding']> => {
    return invokeChannel(IPC_CHANNELS.WORKSCOPE_REFRESH_BINDING, request);
  },

  /** Compare source entry with project snapshot. Maps to: hairuibo:dbentry:workscope-compare-binding */
  workScopeCompareBinding: (
    request: WorkScopeCompareBindingRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:workscope-compare-binding']> => {
    return invokeChannel(IPC_CHANNELS.WORKSCOPE_COMPARE_BINDING, request);
  },

  /** Fork a binding to make it independent. Maps to: hairuibo:dbentry:workscope-fork-binding */
  workScopeForkBinding: (
    request: WorkScopeForkBindingRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:workscope-fork-binding']> => {
    return invokeChannel(IPC_CHANNELS.WORKSCOPE_FORK_BINDING, request);
  },

  /** Update project snapshot from global source. Maps to: hairuibo:dbentry:workscope-update-from-source */
  workScopeUpdateFromSource: (
    request: WorkScopeUpdateFromSourceRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:workscope-update-from-source']> => {
    return invokeChannel(IPC_CHANNELS.WORKSCOPE_UPDATE_FROM_SOURCE, request);
  },

  /** List bindings for a work scope. Maps to: hairuibo:dbentry:workscope-list-bindings */
  workScopeListBindings: (
    request: WorkScopeListBindingsRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:workscope-list-bindings']> => {
    return invokeChannel(IPC_CHANNELS.WORKSCOPE_LIST_BINDINGS, request);
  },

  /** Get binding with source entry data. Maps to: hairuibo:dbentry:workscope-get-binding-with-source */
  workScopeGetBindingWithSource: (
    request: WorkScopeGetBindingWithSourceRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:workscope-get-binding-with-source']> => {
    return invokeChannel(IPC_CHANNELS.WORKSCOPE_GET_BINDING_WITH_SOURCE, request);
  },

  /** Get entry with asset references. Maps to: hairuibo:dbentry:workscope-get-entry-with-asset-refs */
  workScopeGetEntryWithAssetRefs: (
    request: WorkScopeGetEntryWithAssetRefsRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:workscope-get-entry-with-asset-refs']> => {
    return invokeChannel(IPC_CHANNELS.WORKSCOPE_GET_ENTRY_WITH_ASSET_REFS, request);
  },

  /** Count active bindings for an entry. Maps to: hairuibo:dbentry:workscope-count-active-bindings */
  workScopeCountActiveBindings: (
    request: WorkScopeCountActiveBindingsRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:workscope-count-active-bindings']> => {
    return invokeChannel(IPC_CHANNELS.WORKSCOPE_COUNT_ACTIVE_BINDINGS, request);
  },

  // ================================================================
  // Explicit Sync (M08-A32 PART-1) — 5 methods
  // ================================================================

  /** Resolve sync status for a binding. Maps to: hairuibo:dbentry:sync-resolve-status */
  syncResolveStatus: (
    request: SyncResolveStatusRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:sync-resolve-status']> => {
    return invokeChannel(IPC_CHANNELS.SYNC_RESOLVE_STATUS, request);
  },

  /** Compare source with project snapshot. Maps to: hairuibo:dbentry:sync-compare */
  syncCompare: (
    request: SyncCompareRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:sync-compare']> => {
    return invokeChannel(IPC_CHANNELS.SYNC_COMPARE, request);
  },

  /** Execute an explicit sync decision. Maps to: hairuibo:dbentry:sync-execute-decision */
  syncExecuteDecision: (
    request: SyncExecuteDecisionRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:sync-execute-decision']> => {
    return invokeChannel(IPC_CHANNELS.SYNC_EXECUTE_DECISION, request);
  },

  /** Handle SOURCE_MISSING state. Maps to: hairuibo:dbentry:sync-handle-source-missing */
  syncHandleSourceMissing: (
    request: SyncHandleSourceMissingRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:sync-handle-source-missing']> => {
    return invokeChannel(IPC_CHANNELS.SYNC_HANDLE_SOURCE_MISSING, request);
  },

  /** Batch resolve sync status for all bindings. Maps to: hairuibo:dbentry:sync-batch-resolve-status */
  syncBatchResolveStatus: (
    request: SyncBatchResolveStatusRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:sync-batch-resolve-status']> => {
    return invokeChannel(IPC_CHANNELS.SYNC_BATCH_RESOLVE_STATUS, request);
  },

  // ================================================================
  // Database Import (M08-A32 PART-2) — 6 methods
  // ================================================================

  /** Import from archive file. Maps to: hairuibo:dbentry:import-from-archive */
  importFromArchive: (
    request: ImportFromArchiveRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:import-from-archive']> => {
    return invokeChannel(IPC_CHANNELS.IMPORT_FROM_ARCHIVE, request);
  },

  /** Import from staging directory. Maps to: hairuibo:dbentry:import-from-staging */
  importFromStaging: (
    request: ImportFromStagingRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:import-from-staging']> => {
    return invokeChannel(IPC_CHANNELS.IMPORT_FROM_STAGING, request);
  },

  /** Selective update of entries. Maps to: hairuibo:dbentry:import-selective-update */
  importSelectiveUpdate: (
    request: ImportSelectiveUpdateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:import-selective-update']> => {
    return invokeChannel(IPC_CHANNELS.IMPORT_SELECTIVE_UPDATE, request);
  },

  /** Check schema compatibility. Maps to: hairuibo:dbentry:import-check-schema-compatibility */
  importCheckSchemaCompatibility: (
    request: ImportCheckSchemaCompatibilityRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:import-check-schema-compatibility']> => {
    return invokeChannel(IPC_CHANNELS.IMPORT_CHECK_SCHEMA_COMPATIBILITY, request);
  },

  /** Generate conflict plan. Maps to: hairuibo:dbentry:import-generate-conflict-plan */
  importGenerateConflictPlan: (
    request: ImportGenerateConflictPlanRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:import-generate-conflict-plan']> => {
    return invokeChannel(IPC_CHANNELS.IMPORT_GENERATE_CONFLICT_PLAN, request);
  },

  /** Verify package integrity. Maps to: hairuibo:dbentry:import-verify-integrity */
  importVerifyIntegrity: (
    request: ImportVerifyIntegrityRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:import-verify-integrity']> => {
    return invokeChannel(IPC_CHANNELS.IMPORT_VERIFY_INTEGRITY, request);
  },

  // ================================================================
  // Delete Guard (M08-A33) — 7 methods
  // ================================================================

  /** Check delete guard for a database entry. Maps to: hairuibo:dbentry:delete-guard-check-entry */
  deleteGuardCheckEntry: (
    request: DeleteGuardCheckEntryRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:delete-guard-check-entry']> => {
    return invokeChannel(IPC_CHANNELS.DELETE_GUARD_CHECK_ENTRY, request);
  },

  /** Check delete guard for an expression. Maps to: hairuibo:dbentry:delete-guard-check-expression */
  deleteGuardCheckExpression: (
    request: DeleteGuardCheckExpressionRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:delete-guard-check-expression']> => {
    return invokeChannel(IPC_CHANNELS.DELETE_GUARD_CHECK_EXPRESSION, request);
  },

  /** Check delete guard for an action. Maps to: hairuibo:dbentry:delete-guard-check-action */
  deleteGuardCheckAction: (
    request: DeleteGuardCheckActionRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:delete-guard-check-action']> => {
    return invokeChannel(IPC_CHANNELS.DELETE_GUARD_CHECK_ACTION, request);
  },

  /** Check delete guard for a FACS extension set. Maps to: hairuibo:dbentry:delete-guard-check-facs-extension-set */
  deleteGuardCheckFacsExtensionSet: (
    request: DeleteGuardCheckFacsExtensionSetRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:delete-guard-check-facs-extension-set']> => {
    return invokeChannel(IPC_CHANNELS.DELETE_GUARD_CHECK_FACS_EXTENSION_SET, request);
  },

  /** Check delete guard for a dialogue case. Maps to: hairuibo:dbentry:delete-guard-check-dialogue-case */
  deleteGuardCheckDialogueCase: (
    request: DeleteGuardCheckDialogueCaseRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:delete-guard-check-dialogue-case']> => {
    return invokeChannel(IPC_CHANNELS.DELETE_GUARD_CHECK_DIALOGUE_CASE, request);
  },

  /** Check delete guard for a scene template. Maps to: hairuibo:dbentry:delete-guard-check-scene-template */
  deleteGuardCheckSceneTemplate: (
    request: DeleteGuardCheckSceneTemplateRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:delete-guard-check-scene-template']> => {
    return invokeChannel(IPC_CHANNELS.DELETE_GUARD_CHECK_SCENE_TEMPLATE, request);
  },

  /** Get reference graph for an entity type. Maps to: hairuibo:dbentry:delete-guard-get-reference-graph */
  deleteGuardGetReferenceGraph: (
    request: DeleteGuardGetReferenceGraphRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:delete-guard-get-reference-graph']> => {
    return invokeChannel(IPC_CHANNELS.DELETE_GUARD_GET_REFERENCE_GRAPH, request);
  },

  // ================================================================
  // World Map (M08-B16) — 23 methods, all typed, none carry a file path
  // ================================================================

  /** List the project world maps. Maps to: hairuibo:worldmap:list */
  listWorldMaps: (
    request: WorldMapListRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:list']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_LIST, request);
  },

  /** Get a world map. Maps to: hairuibo:worldmap:get */
  getWorldMap: (request: WorldMapGetRequest): Promise<IpcResponseMap['hairuibo:worldmap:get']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_GET, request);
  },

  /** Create a world map. Maps to: hairuibo:worldmap:create */
  createWorldMap: (
    request: WorldMapCreateRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:create']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_CREATE, request);
  },

  /** List places of a map. Maps to: hairuibo:worldmap:place-list */
  listWorldMapPlaces: (
    request: WorldMapPlaceListRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:place-list']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_PLACE_LIST, request);
  },

  /** Search places. Maps to: hairuibo:worldmap:place-search */
  searchWorldMapPlaces: (
    request: WorldMapPlaceSearchRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:place-search']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_PLACE_SEARCH, request);
  },

  /** List routes (with ETA) of a map. Maps to: hairuibo:worldmap:route-list */
  listWorldMapRoutes: (
    request: WorldMapRouteListRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:route-list']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_ROUTE_LIST, request);
  },

  /** Get a route with ETA and passability. Maps to: hairuibo:worldmap:route-get */
  getWorldMapRoute: (
    request: WorldMapRouteGetRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:route-get']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_ROUTE_GET, request);
  },

  /** Terrain regions (read only). Maps to: hairuibo:worldmap:terrain-regions */
  listWorldMapTerrainRegions: (
    request: WorldMapTerrainRegionsRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:terrain-regions']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_TERRAIN_REGIONS, request);
  },

  /** Resource limits enforced by the main process. Maps to: hairuibo:worldmap:limits */
  getWorldMapLimits: (
    request: WorldMapLimitsRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:limits']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_LIMITS, request);
  },

  /** Project transport speed table. Maps to: hairuibo:worldmap:transport-table */
  getWorldMapTransportTable: (
    request: WorldMapTransportTableRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:transport-table']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_TRANSPORT_TABLE, request);
  },

  /** Set a transport speed. Maps to: hairuibo:worldmap:transport-set */
  setWorldMapTransportSpeed: (
    request: WorldMapTransportSetRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:transport-set']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_TRANSPORT_SET, request);
  },

  /** Reset a transport speed to the default. Maps to: hairuibo:worldmap:transport-reset */
  resetWorldMapTransportSpeed: (
    request: WorldMapTransportResetRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:transport-reset']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_TRANSPORT_RESET, request);
  },

  /** Edit session state (autosave / undo / redo). Maps to: hairuibo:worldmap:edit-state */
  getWorldMapEditState: (
    request: WorldMapEditScopeRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:edit-state']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_EDIT_STATE, request);
  },

  /** Commit an edit (persists, one undo step). Maps to: hairuibo:worldmap:edit-apply */
  applyWorldMapEdit: (
    request: WorldMapEditApplyRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:edit-apply']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_EDIT_APPLY, request);
  },

  /** Undo the last edit. Maps to: hairuibo:worldmap:edit-undo */
  undoWorldMapEdit: (
    request: WorldMapEditScopeRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:edit-undo']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_EDIT_UNDO, request);
  },

  /** Redo the last undone edit. Maps to: hairuibo:worldmap:edit-redo */
  redoWorldMapEdit: (
    request: WorldMapEditScopeRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:edit-redo']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_EDIT_REDO, request);
  },

  /** End the edit session (history dropped, data untouched). Maps to: hairuibo:worldmap:edit-reset */
  resetWorldMapEditSession: (
    request: WorldMapEditScopeRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:edit-reset']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_EDIT_RESET, request);
  },

  /** Export a map as JSON text. Maps to: hairuibo:worldmap:export */
  exportWorldMap: (
    request: WorldMapExportRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:export']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_EXPORT, request);
  },

  /** Stage an import package (JSON text). Maps to: hairuibo:worldmap:import-stage */
  stageWorldMapImport: (
    request: WorldMapImportStageRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:import-stage']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_IMPORT_STAGE, request);
  },

  /** First step of an overwrite. Maps to: hairuibo:worldmap:import-confirm-overwrite */
  confirmWorldMapOverwrite: (
    request: WorldMapImportStagingRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:import-confirm-overwrite']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_IMPORT_CONFIRM_OVERWRITE, request);
  },

  /** Commit an import decision. Maps to: hairuibo:worldmap:import-commit */
  commitWorldMapImport: (
    request: WorldMapImportCommitRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:import-commit']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_IMPORT_COMMIT, request);
  },

  /** Discard a staged import. Maps to: hairuibo:worldmap:import-cancel */
  cancelWorldMapImport: (
    request: WorldMapImportStagingRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:import-cancel']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_IMPORT_CANCEL, request);
  },

  /** CR-08 L3: save the package of an overwritten map as a file (native save dialog). Maps to: hairuibo:worldmap:backup-save */
  saveWorldMapBackup: (
    request: WorldMapBackupSaveRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:backup-save']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_BACKUP_SAVE, request);
  },

  /** Copy the Location of a Place to the Global database (one-time). Maps to: hairuibo:worldmap:place-copy-to-global */
  copyWorldMapPlaceToGlobal: (
    request: WorldMapPlaceCopyToGlobalRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:place-copy-to-global']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_PLACE_COPY_TO_GLOBAL, request);
  },

  /** Copy a Global scene template onto the map (one-time). Maps to: hairuibo:worldmap:place-copy-from-global */
  copyGlobalTemplateToWorldMapPlace: (
    request: WorldMapPlaceCopyFromGlobalRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:place-copy-from-global']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_PLACE_COPY_FROM_GLOBAL, request);
  },

  /** Pre-M14: Renderer load: map, frames, terrain metadata, capabilities (3D = NOT_IMPLEMENTED). Maps to: hairuibo:worldmap:renderer-load */
  loadWorldMapRendererView: (
    request: WorldMapRendererLoadRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:renderer-load']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_RENDERER_LOAD, request);
  },

  /** CR-07: the persisted spatial scene of one map (read-only). Maps to: hairuibo:worldmap:spatial-load */
  loadWorldMapSpatialScene: (
    request: WorldMapSpatialLoadRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:spatial-load']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_SPATIAL_LOAD, request);
  },

  /** CR-07: explicit Save of the whole spatial scene (revision-checked, refused in read-only projects). Maps to: hairuibo:worldmap:spatial-save */
  saveWorldMapSpatialScene: (
    request: WorldMapSpatialSaveRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:spatial-save']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_SPATIAL_SAVE, request);
  },

  /** Pre-M14: Terrain metadata, placement, versions and pinned provenance (no mesh data). Maps to: hairuibo:worldmap:terrain-get */
  getWorldMapTerrain: (
    request: WorldMapTerrainGetRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:terrain-get']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_TERRAIN_GET, request);
  },

  /** Pre-M14: Validate terrain sources (re-reads files: size + SHA-256). Maps to: hairuibo:worldmap:terrain-validate */
  validateWorldMapTerrain: (
    request: WorldMapTerrainValidateRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:terrain-validate']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_TERRAIN_VALIDATE, request);
  },

  /** Pre-M14: Store / clear the map ↔ terrain placement. Maps to: hairuibo:worldmap:terrain-placement-set */
  setWorldMapTerrainPlacement: (
    request: WorldMapTerrainPlacementSetRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:terrain-placement-set']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_TERRAIN_PLACEMENT_SET, request);
  },

  /** Pre-M14: Selection: MapFeatureId (= PlaceId) → canonical entity + relations. Maps to: hairuibo:worldmap:feature-resolve */
  resolveWorldMapFeature: (
    request: WorldMapFeatureResolveRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:feature-resolve']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_FEATURE_RESOLVE, request);
  },

  /** Pre-M14: Location → map anchors in the map and terrain frames. Maps to: hairuibo:worldmap:location-transform */
  getWorldMapLocationTransform: (
    request: WorldMapLocationTransformRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:location-transform']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_LOCATION_TRANSFORM, request);
  },

  /** Pre-M14: Link a map to a Portfolio work (t_story). Maps to: hairuibo:worldmap:work-link-set */
  linkWorldMapToWork: (
    request: WorldMapWorkLinkSetRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:work-link-set']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_WORK_LINK_SET, request);
  },

  /** Pre-M14: Remove the Portfolio work link of a map. Maps to: hairuibo:worldmap:work-link-clear */
  unlinkWorldMapFromWork: (
    request: WorldMapWorkLinkClearRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:work-link-clear']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_WORK_LINK_CLEAR, request);
  },

  /** Pre-M14: Maps owned by a Portfolio work (no copies). Maps to: hairuibo:worldmap:list-by-work */
  listWorldMapsByWork: (
    request: WorldMapListByWorkRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:list-by-work']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_LIST_BY_WORK, request);
  },

  /** Pre-M14: Validate an imported Asset as a terrain source (re-reads the file). Maps to: hairuibo:worldmap:source-inspect */
  inspectWorldMapTerrainSource: (
    request: WorldMapSourceInspectRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:source-inspect']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_SOURCE_INSPECT, request);
  },

  /** Pre-M14: Bind an imported Asset to a map as its 3D / heightmap source. Maps to: hairuibo:worldmap:source-bind */
  bindWorldMapTerrainSource: (
    request: WorldMapSourceBindRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:source-bind']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_SOURCE_BIND, request);
  },

  /** Pre-M14: Remove a source binding (Asset and pinned versions untouched). Maps to: hairuibo:worldmap:source-unbind */
  unbindWorldMapTerrainSource: (
    request: WorldMapSourceUnbindRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:source-unbind']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_SOURCE_UNBIND, request);
  },

  /** Pre-M14: Current bindings with exact versions, content and pin state. Maps to: hairuibo:worldmap:source-list */
  listWorldMapTerrainSources: (
    request: WorldMapSourceListRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:source-list']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_SOURCE_LIST, request);
  },

  /** Pre-M14: Metadata normalization into a TerrainVersion (no geometry). Maps to: hairuibo:worldmap:terrain-normalize */
  normalizeWorldMapTerrain: (
    request: WorldMapTerrainNormalizeRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:terrain-normalize']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_TERRAIN_NORMALIZE, request);
  },

  /** Pre-M14 R-6: read the heightmap elevation mapping. Maps to: hairuibo:worldmap:elevation-mapping-get */
  getWorldMapElevationMapping: (
    request: WorldMapElevationMappingGetRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:elevation-mapping-get']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_ELEVATION_MAPPING_GET, request);
  },

  /** Pre-M14 R-6: set the heightmap elevation mapping (pixel value to meters). Maps to: hairuibo:worldmap:elevation-mapping-set */
  setWorldMapElevationMapping: (
    request: WorldMapElevationMappingSetRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:elevation-mapping-set']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_ELEVATION_MAPPING_SET, request);
  },

  /** Pre-M14 R-6: clear the heightmap elevation mapping. Maps to: hairuibo:worldmap:elevation-mapping-clear */
  clearWorldMapElevationMapping: (
    request: WorldMapElevationMappingClearRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:elevation-mapping-clear']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_ELEVATION_MAPPING_CLEAR, request);
  },

  /** Pre-M14 R-13: read the 2D background image binding. Maps to: hairuibo:worldmap:background-get */
  getWorldMapBackground: (
    request: WorldMapBackgroundGetRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:background-get']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_BACKGROUND_GET, request);
  },

  /** Pre-M14 R-13: bind a project image Asset as the 2D background. Maps to: hairuibo:worldmap:background-set */
  setWorldMapBackground: (
    request: WorldMapBackgroundSetRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:background-set']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_BACKGROUND_SET, request);
  },

  /** Pre-M14 R-13: unbind the 2D background (the Asset is kept). Maps to: hairuibo:worldmap:background-clear */
  clearWorldMapBackground: (
    request: WorldMapBackgroundClearRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:background-clear']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_BACKGROUND_CLEAR, request);
  },

  /** Pre-M14 R-13: list reference images. Maps to: hairuibo:worldmap:reference-list */
  listWorldMapReferenceImages: (
    request: WorldMapReferenceListRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:reference-list']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_REFERENCE_LIST, request);
  },

  /** Pre-M14 R-13: add a reference image Asset. Maps to: hairuibo:worldmap:reference-add */
  addWorldMapReferenceImage: (
    request: WorldMapReferenceAddRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:reference-add']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_REFERENCE_ADD, request);
  },

  /** Pre-M14 R-13: remove a reference image binding (the Asset is kept). Maps to: hairuibo:worldmap:reference-remove */
  removeWorldMapReferenceImage: (
    request: WorldMapReferenceRemoveRequest,
  ): Promise<IpcResponseMap['hairuibo:worldmap:reference-remove']> => {
    return invokeChannel(IPC_CHANNELS.WORLD_MAP_REFERENCE_REMOVE, request);
  },

  /** Pre-M14 G-03 settings. Maps to: hairuibo:settings:prompt-api-get */
  getPromptApiConfig: (
    request: SettingsPromptApiGetRequest,
  ): Promise<IpcResponseMap['hairuibo:settings:prompt-api-get']> => {
    return invokeChannel(IPC_CHANNELS.SETTINGS_PROMPT_API_GET, request);
  },

  /** Pre-M14 G-03 settings. Maps to: hairuibo:settings:prompt-api-save */
  savePromptApiConfig: (
    request: SettingsPromptApiSaveRequest,
  ): Promise<IpcResponseMap['hairuibo:settings:prompt-api-save']> => {
    return invokeChannel(IPC_CHANNELS.SETTINGS_PROMPT_API_SAVE, request);
  },

  /** Pre-M14 G-03 settings. Maps to: hairuibo:settings:prompt-api-clear */
  clearPromptApiConfig: (
    request: SettingsPromptApiClearRequest,
  ): Promise<IpcResponseMap['hairuibo:settings:prompt-api-clear']> => {
    return invokeChannel(IPC_CHANNELS.SETTINGS_PROMPT_API_CLEAR, request);
  },

  /** Pre-M14 G-03 settings. Maps to: hairuibo:settings:provider-list */
  listAiProviders: (
    request: SettingsProviderListRequest,
  ): Promise<IpcResponseMap['hairuibo:settings:provider-list']> => {
    return invokeChannel(IPC_CHANNELS.SETTINGS_PROVIDER_LIST, request);
  },

  /** Pre-M14 G-03 settings. Maps to: hairuibo:settings:provider-save */
  saveAiVideoProvider: (
    request: SettingsProviderSaveRequest,
  ): Promise<IpcResponseMap['hairuibo:settings:provider-save']> => {
    return invokeChannel(IPC_CHANNELS.SETTINGS_PROVIDER_SAVE, request);
  },

  /** Pre-M14 G-03 settings. Maps to: hairuibo:settings:provider-set-enabled */
  setAiProviderEnabled: (
    request: SettingsProviderSetEnabledRequest,
  ): Promise<IpcResponseMap['hairuibo:settings:provider-set-enabled']> => {
    return invokeChannel(IPC_CHANNELS.SETTINGS_PROVIDER_SET_ENABLED, request);
  },

  /** Pre-M14 G-03 settings. Maps to: hairuibo:settings:provider-set-default */
  setAiDefaultVideoProvider: (
    request: SettingsProviderIdRequest,
  ): Promise<IpcResponseMap['hairuibo:settings:provider-set-default']> => {
    return invokeChannel(IPC_CHANNELS.SETTINGS_PROVIDER_SET_DEFAULT, request);
  },

  /** Pre-M14 G-03 settings. Maps to: hairuibo:settings:provider-delete */
  deleteAiProvider: (
    request: SettingsProviderDeleteRequest,
  ): Promise<IpcResponseMap['hairuibo:settings:provider-delete']> => {
    return invokeChannel(IPC_CHANNELS.SETTINGS_PROVIDER_DELETE, request);
  },

  /** Pre-M14 G-03 settings. Maps to: hairuibo:settings:provider-test */
  testAiProvider: (
    request: SettingsProviderIdRequest,
  ): Promise<IpcResponseMap['hairuibo:settings:provider-test']> => {
    return invokeChannel(IPC_CHANNELS.SETTINGS_PROVIDER_TEST, request);
  },

  /** Pre-M14 G-03 settings. Maps to: hairuibo:settings:model-list */
  listAiModels: (
    request: SettingsProviderIdRequest,
  ): Promise<IpcResponseMap['hairuibo:settings:model-list']> => {
    return invokeChannel(IPC_CHANNELS.SETTINGS_MODEL_LIST, request);
  },

  /** Pre-M14 G-03 settings. Maps to: hairuibo:settings:model-save */
  saveAiModel: (
    request: SettingsModelSaveRequest,
  ): Promise<IpcResponseMap['hairuibo:settings:model-save']> => {
    return invokeChannel(IPC_CHANNELS.SETTINGS_MODEL_SAVE, request);
  },

  /** Pre-M14 G-03 settings. Maps to: hairuibo:settings:model-set-enabled */
  setAiModelEnabled: (
    request: SettingsModelSetEnabledRequest,
  ): Promise<IpcResponseMap['hairuibo:settings:model-set-enabled']> => {
    return invokeChannel(IPC_CHANNELS.SETTINGS_MODEL_SET_ENABLED, request);
  },

  /** Pre-M14 G-03 settings. Maps to: hairuibo:settings:model-set-default */
  setAiDefaultModel: (
    request: SettingsModelSetDefaultRequest,
  ): Promise<IpcResponseMap['hairuibo:settings:model-set-default']> => {
    return invokeChannel(IPC_CHANNELS.SETTINGS_MODEL_SET_DEFAULT, request);
  },

  /** Pre-M14 G-03 settings. Maps to: hairuibo:settings:model-delete */
  deleteAiModel: (
    request: SettingsModelIdRequest,
  ): Promise<IpcResponseMap['hairuibo:settings:model-delete']> => {
    return invokeChannel(IPC_CHANNELS.SETTINGS_MODEL_DELETE, request);
  },

  /** Pre-M14 G-03 settings. Maps to: hairuibo:settings:credential-set */
  setAiCredential: (
    request: SettingsCredentialSetRequest,
  ): Promise<IpcResponseMap['hairuibo:settings:credential-set']> => {
    return invokeChannel(IPC_CHANNELS.SETTINGS_CREDENTIAL_SET, request);
  },

  /** Pre-M14 G-03 settings. Maps to: hairuibo:settings:credential-clear */
  clearAiCredential: (
    request: SettingsProviderIdRequest,
  ): Promise<IpcResponseMap['hairuibo:settings:credential-clear']> => {
    return invokeChannel(IPC_CHANNELS.SETTINGS_CREDENTIAL_CLEAR, request);
  },

  /** Pre-M14 G-03 settings. Maps to: hairuibo:settings:credential-status */
  getAiCredentialStatus: (
    request: SettingsProviderIdRequest,
  ): Promise<IpcResponseMap['hairuibo:settings:credential-status']> => {
    return invokeChannel(IPC_CHANNELS.SETTINGS_CREDENTIAL_STATUS, request);
  },

  /** Pre-M14 G-03 settings. Maps to: hairuibo:settings:secure-storage-status */
  getSecureStorageStatus: (
    request: Record<string, never>,
  ): Promise<IpcResponseMap['hairuibo:settings:secure-storage-status']> => {
    return invokeChannel(IPC_CHANNELS.SETTINGS_SECURE_STORAGE_STATUS, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:document-list */
  listScriptDocuments: (
    request: IpcRequestMap['hairuibo:script:document-list'],
  ): Promise<IpcResponseMap['hairuibo:script:document-list']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_DOCUMENT_LIST, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:document-get */
  getScriptDocument: (
    request: IpcRequestMap['hairuibo:script:document-get'],
  ): Promise<IpcResponseMap['hairuibo:script:document-get']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_DOCUMENT_GET, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:document-create */
  createScriptDocument: (
    request: IpcRequestMap['hairuibo:script:document-create'],
  ): Promise<IpcResponseMap['hairuibo:script:document-create']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_DOCUMENT_CREATE, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:document-update */
  updateScriptDocument: (
    request: IpcRequestMap['hairuibo:script:document-update'],
  ): Promise<IpcResponseMap['hairuibo:script:document-update']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_DOCUMENT_UPDATE, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:document-delete */
  deleteScriptDocument: (
    request: IpcRequestMap['hairuibo:script:document-delete'],
  ): Promise<IpcResponseMap['hairuibo:script:document-delete']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_DOCUMENT_DELETE, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:block-add */
  addScriptBlock: (
    request: IpcRequestMap['hairuibo:script:block-add'],
  ): Promise<IpcResponseMap['hairuibo:script:block-add']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_BLOCK_ADD, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:block-update */
  updateScriptBlock: (
    request: IpcRequestMap['hairuibo:script:block-update'],
  ): Promise<IpcResponseMap['hairuibo:script:block-update']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_BLOCK_UPDATE, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:block-remove */
  removeScriptBlock: (
    request: IpcRequestMap['hairuibo:script:block-remove'],
  ): Promise<IpcResponseMap['hairuibo:script:block-remove']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_BLOCK_REMOVE, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:block-reorder */
  reorderScriptBlocks: (
    request: IpcRequestMap['hairuibo:script:block-reorder'],
  ): Promise<IpcResponseMap['hairuibo:script:block-reorder']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_BLOCK_REORDER, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:reference-add */
  addScriptReference: (
    request: IpcRequestMap['hairuibo:script:reference-add'],
  ): Promise<IpcResponseMap['hairuibo:script:reference-add']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_REFERENCE_ADD, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:reference-remove */
  removeScriptReference: (
    request: IpcRequestMap['hairuibo:script:reference-remove'],
  ): Promise<IpcResponseMap['hairuibo:script:reference-remove']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_REFERENCE_REMOVE, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:reference-update */
  updateScriptReference: (
    request: IpcRequestMap['hairuibo:script:reference-update'],
  ): Promise<IpcResponseMap['hairuibo:script:reference-update']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_REFERENCE_UPDATE, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:version-checkpoint */
  createScriptCheckpoint: (
    request: IpcRequestMap['hairuibo:script:version-checkpoint'],
  ): Promise<IpcResponseMap['hairuibo:script:version-checkpoint']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_VERSION_CHECKPOINT, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:version-restore */
  restoreScriptVersion: (
    request: IpcRequestMap['hairuibo:script:version-restore'],
  ): Promise<IpcResponseMap['hairuibo:script:version-restore']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_VERSION_RESTORE, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:version-list */
  listScriptVersions: (
    request: IpcRequestMap['hairuibo:script:version-list'],
  ): Promise<IpcResponseMap['hairuibo:script:version-list']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_VERSION_LIST, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:scene-bind */
  bindScriptScene: (
    request: IpcRequestMap['hairuibo:script:scene-bind'],
  ): Promise<IpcResponseMap['hairuibo:script:scene-bind']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_SCENE_BIND, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:scene-unbind */
  unbindScriptScene: (
    request: IpcRequestMap['hairuibo:script:scene-unbind'],
  ): Promise<IpcResponseMap['hairuibo:script:scene-unbind']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_SCENE_UNBIND, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:scene-get-binding */
  getScriptSceneBinding: (
    request: IpcRequestMap['hairuibo:script:scene-get-binding'],
  ): Promise<IpcResponseMap['hairuibo:script:scene-get-binding']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_SCENE_GET_BINDING, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:sync-evaluate */
  evaluateScriptSync: (
    request: IpcRequestMap['hairuibo:script:sync-evaluate'],
  ): Promise<IpcResponseMap['hairuibo:script:sync-evaluate']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_SYNC_EVALUATE, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:sync-apply */
  applyScriptSync: (
    request: IpcRequestMap['hairuibo:script:sync-apply'],
  ): Promise<IpcResponseMap['hairuibo:script:sync-apply']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_SYNC_APPLY, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:navigator-get-items */
  getScriptNavigatorItems: (
    request: IpcRequestMap['hairuibo:script:navigator-get-items'],
  ): Promise<IpcResponseMap['hairuibo:script:navigator-get-items']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_NAVIGATOR_GET_ITEMS, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:navigator-navigate */
  navigateScriptScene: (
    request: IpcRequestMap['hairuibo:script:navigator-navigate'],
  ): Promise<IpcResponseMap['hairuibo:script:navigator-navigate']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_NAVIGATOR_NAVIGATE, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:search */
  searchScript: (
    request: IpcRequestMap['hairuibo:script:search'],
  ): Promise<IpcResponseMap['hairuibo:script:search']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_SEARCH, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:replace */
  replaceInScript: (
    request: IpcRequestMap['hairuibo:script:replace'],
  ): Promise<IpcResponseMap['hairuibo:script:replace']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_REPLACE, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:metrics-get */
  getScriptMetrics: (
    request: IpcRequestMap['hairuibo:script:metrics-get'],
  ): Promise<IpcResponseMap['hairuibo:script:metrics-get']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_METRICS_GET, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:import */
  importScript: (
    request: IpcRequestMap['hairuibo:script:import'],
  ): Promise<IpcResponseMap['hairuibo:script:import']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_IMPORT, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:script:export */
  exportScript: (
    request: IpcRequestMap['hairuibo:script:export'],
  ): Promise<IpcResponseMap['hairuibo:script:export']> => {
    return invokeChannel(IPC_CHANNELS.SCRIPT_EXPORT, request);
  },

  /** Pre-M14 G-06 screenplay. Maps to: hairuibo:aiwriting:get-capabilities */
  getAiWritingCapabilities: (
    request: IpcRequestMap['hairuibo:aiwriting:get-capabilities'],
  ): Promise<IpcResponseMap['hairuibo:aiwriting:get-capabilities']> => {
    return invokeChannel(IPC_CHANNELS.AI_WRITING_GET_CAPABILITIES, request);
  },

  /** Pre-M14 G-08 character relationships. Maps to: hairuibo:character:relation-list */
  listCharacterRelations: (
    request: IpcRequestMap['hairuibo:character:relation-list'],
  ): Promise<IpcResponseMap['hairuibo:character:relation-list']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_RELATION_LIST, request);
  },

  /** Pre-M14 G-08 character relationships. Maps to: hairuibo:character:relation-create */
  createCharacterRelation: (
    request: IpcRequestMap['hairuibo:character:relation-create'],
  ): Promise<IpcResponseMap['hairuibo:character:relation-create']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_RELATION_CREATE, request);
  },

  /** Pre-M14 G-08 character relationships. Maps to: hairuibo:character:relation-update */
  updateCharacterRelation: (
    request: IpcRequestMap['hairuibo:character:relation-update'],
  ): Promise<IpcResponseMap['hairuibo:character:relation-update']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_RELATION_UPDATE, request);
  },

  /** Pre-M14 G-08 character relationships. Maps to: hairuibo:character:relation-delete */
  deleteCharacterRelation: (
    request: IpcRequestMap['hairuibo:character:relation-delete'],
  ): Promise<IpcResponseMap['hairuibo:character:relation-delete']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_RELATION_DELETE, request);
  },

  /** Pre-M14 G-11 story profile. Maps to: hairuibo:story:profile-get */
  getStoryProfile: (
    request: IpcRequestMap['hairuibo:story:profile-get'],
  ): Promise<IpcResponseMap['hairuibo:story:profile-get']> => {
    return invokeChannel(IPC_CHANNELS.STORY_PROFILE_GET, request);
  },

  /** Pre-M14 G-11 story profile. Maps to: hairuibo:story:profile-set */
  setStoryProfile: (
    request: IpcRequestMap['hairuibo:story:profile-set'],
  ): Promise<IpcResponseMap['hairuibo:story:profile-set']> => {
    return invokeChannel(IPC_CHANNELS.STORY_PROFILE_SET, request);
  },

  /** Pre-M14 G-11 story profile. Maps to: hairuibo:story:scene-purpose-get */
  getScenePurpose: (
    request: IpcRequestMap['hairuibo:story:scene-purpose-get'],
  ): Promise<IpcResponseMap['hairuibo:story:scene-purpose-get']> => {
    return invokeChannel(IPC_CHANNELS.STORY_SCENE_PURPOSE_GET, request);
  },

  /** Pre-M14 G-11 story profile. Maps to: hairuibo:story:scene-purpose-set */
  setScenePurpose: (
    request: IpcRequestMap['hairuibo:story:scene-purpose-set'],
  ): Promise<IpcResponseMap['hairuibo:story:scene-purpose-set']> => {
    return invokeChannel(IPC_CHANNELS.STORY_SCENE_PURPOSE_SET, request);
  },

  /** Pre-M14 G-11 story profile. Maps to: hairuibo:story:beat-title-list */
  listBeatTitles: (
    request: IpcRequestMap['hairuibo:story:beat-title-list'],
  ): Promise<IpcResponseMap['hairuibo:story:beat-title-list']> => {
    return invokeChannel(IPC_CHANNELS.STORY_BEAT_TITLE_LIST, request);
  },

  /** Pre-M14 G-11 story profile. Maps to: hairuibo:story:beat-title-set */
  setBeatTitle: (
    request: IpcRequestMap['hairuibo:story:beat-title-set'],
  ): Promise<IpcResponseMap['hairuibo:story:beat-title-set']> => {
    return invokeChannel(IPC_CHANNELS.STORY_BEAT_TITLE_SET, request);
  },

  /** Pre-M14 G-11 story profile. Maps to: hairuibo:story:cast-list */
  listStoryCast: (
    request: IpcRequestMap['hairuibo:story:cast-list'],
  ): Promise<IpcResponseMap['hairuibo:story:cast-list']> => {
    return invokeChannel(IPC_CHANNELS.STORY_CAST_LIST, request);
  },

  /** Pre-M14 G-11 story profile. Maps to: hairuibo:story:cast-add */
  addStoryCastMember: (
    request: IpcRequestMap['hairuibo:story:cast-add'],
  ): Promise<IpcResponseMap['hairuibo:story:cast-add']> => {
    return invokeChannel(IPC_CHANNELS.STORY_CAST_ADD, request);
  },

  /** Pre-M14 G-11 story profile. Maps to: hairuibo:story:cast-update */
  updateStoryCastMember: (
    request: IpcRequestMap['hairuibo:story:cast-update'],
  ): Promise<IpcResponseMap['hairuibo:story:cast-update']> => {
    return invokeChannel(IPC_CHANNELS.STORY_CAST_UPDATE, request);
  },

  /** Pre-M14 G-11 story profile. Maps to: hairuibo:story:cast-remove */
  removeStoryCastMember: (
    request: IpcRequestMap['hairuibo:story:cast-remove'],
  ): Promise<IpcResponseMap['hairuibo:story:cast-remove']> => {
    return invokeChannel(IPC_CHANNELS.STORY_CAST_REMOVE, request);
  },

  /** Pre-M14 G-11 作品. Maps to: hairuibo:work:list */
  listWorks: (
    request: IpcRequestMap['hairuibo:work:list'],
  ): Promise<IpcResponseMap['hairuibo:work:list']> => {
    return invokeChannel(IPC_CHANNELS.WORK_LIST, request);
  },

  /** Pre-M14 G-11 作品. Maps to: hairuibo:work:create */
  createWork: (
    request: IpcRequestMap['hairuibo:work:create'],
  ): Promise<IpcResponseMap['hairuibo:work:create']> => {
    return invokeChannel(IPC_CHANNELS.WORK_CREATE, request);
  },

  /** Pre-M14 G-11 作品. Maps to: hairuibo:work:set-category */
  setWorkCategory: (
    request: IpcRequestMap['hairuibo:work:set-category'],
  ): Promise<IpcResponseMap['hairuibo:work:set-category']> => {
    return invokeChannel(IPC_CHANNELS.WORK_SET_CATEGORY, request);
  },

  /** Pre-M14 G-11 作品. Maps to: hairuibo:work:rename */
  renameWork: (
    request: IpcRequestMap['hairuibo:work:rename'],
  ): Promise<IpcResponseMap['hairuibo:work:rename']> => {
    return invokeChannel(IPC_CHANNELS.WORK_RENAME, request);
  },

  /** M14 bound deletion of a 作品: what it would remove / what blocks it. Maps to: hairuibo:work:delete-check */
  checkWorkDelete: (
    request: IpcRequestMap['hairuibo:work:delete-check'],
  ): Promise<IpcResponseMap['hairuibo:work:delete-check']> => {
    return invokeChannel(IPC_CHANNELS.WORK_DELETE_CHECK, request);
  },

  /** M14 数据库 › 作品集. Maps to: hairuibo:workentry:bind-work */
  bindWorkFolder: (
    request: IpcRequestMap['hairuibo:workentry:bind-work'],
  ): Promise<IpcResponseMap['hairuibo:workentry:bind-work']> => {
    return invokeChannel(IPC_CHANNELS.WORK_ENTRY_BIND_WORK, request);
  },

  /** M14 数据库 › 作品集. Maps to: hairuibo:workentry:list */
  listWorkEntries: (
    request: IpcRequestMap['hairuibo:workentry:list'],
  ): Promise<IpcResponseMap['hairuibo:workentry:list']> => {
    return invokeChannel(IPC_CHANNELS.WORK_ENTRY_LIST, request);
  },

  /** M14 数据库 › 作品集. Maps to: hairuibo:workentry:counts */
  countWorkEntries: (
    request: IpcRequestMap['hairuibo:workentry:counts'],
  ): Promise<IpcResponseMap['hairuibo:workentry:counts']> => {
    return invokeChannel(IPC_CHANNELS.WORK_ENTRY_COUNTS, request);
  },

  /** M14 数据库 › 作品集. Maps to: hairuibo:workentry:get */
  getWorkEntry: (
    request: IpcRequestMap['hairuibo:workentry:get'],
  ): Promise<IpcResponseMap['hairuibo:workentry:get']> => {
    return invokeChannel(IPC_CHANNELS.WORK_ENTRY_GET, request);
  },

  /** M14 数据库 › 作品集. Maps to: hairuibo:workentry:create */
  createWorkEntry: (
    request: IpcRequestMap['hairuibo:workentry:create'],
  ): Promise<IpcResponseMap['hairuibo:workentry:create']> => {
    return invokeChannel(IPC_CHANNELS.WORK_ENTRY_CREATE, request);
  },

  /** M14 数据库 › 作品集. Maps to: hairuibo:workentry:update */
  updateWorkEntry: (
    request: IpcRequestMap['hairuibo:workentry:update'],
  ): Promise<IpcResponseMap['hairuibo:workentry:update']> => {
    return invokeChannel(IPC_CHANNELS.WORK_ENTRY_UPDATE, request);
  },

  /** M14 数据库 › 作品集. Maps to: hairuibo:workentry:delete */
  deleteWorkEntry: (
    request: IpcRequestMap['hairuibo:workentry:delete'],
  ): Promise<IpcResponseMap['hairuibo:workentry:delete']> => {
    return invokeChannel(IPC_CHANNELS.WORK_ENTRY_DELETE, request);
  },

  /** M14 bound deletion of a 作品 (Story + 作品集 entry + 角色库合集). Maps to: hairuibo:work:delete */
  deleteWork: (
    request: IpcRequestMap['hairuibo:work:delete'],
  ): Promise<IpcResponseMap['hairuibo:work:delete']> => {
    return invokeChannel(IPC_CHANNELS.WORK_DELETE, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:world-list */
  listWritingWorld: (
    request: IpcRequestMap['hairuibo:writing:world-list'],
  ): Promise<IpcResponseMap['hairuibo:writing:world-list']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_WORLD_LIST, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:world-create */
  createWritingWorldEntry: (
    request: IpcRequestMap['hairuibo:writing:world-create'],
  ): Promise<IpcResponseMap['hairuibo:writing:world-create']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_WORLD_CREATE, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:world-update */
  updateWritingWorldEntry: (
    request: IpcRequestMap['hairuibo:writing:world-update'],
  ): Promise<IpcResponseMap['hairuibo:writing:world-update']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_WORLD_UPDATE, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:world-delete */
  deleteWritingWorldEntry: (
    request: IpcRequestMap['hairuibo:writing:world-delete'],
  ): Promise<IpcResponseMap['hairuibo:writing:world-delete']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_WORLD_DELETE, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:world-link-add */
  addWritingWorldLink: (
    request: IpcRequestMap['hairuibo:writing:world-link-add'],
  ): Promise<IpcResponseMap['hairuibo:writing:world-link-add']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_WORLD_LINK_ADD, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:world-link-remove */
  removeWritingWorldLink: (
    request: IpcRequestMap['hairuibo:writing:world-link-remove'],
  ): Promise<IpcResponseMap['hairuibo:writing:world-link-remove']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_WORLD_LINK_REMOVE, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:event-list */
  listWritingEvents: (
    request: IpcRequestMap['hairuibo:writing:event-list'],
  ): Promise<IpcResponseMap['hairuibo:writing:event-list']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_EVENT_LIST, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:event-create */
  createWritingEvent: (
    request: IpcRequestMap['hairuibo:writing:event-create'],
  ): Promise<IpcResponseMap['hairuibo:writing:event-create']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_EVENT_CREATE, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:event-update */
  updateWritingEvent: (
    request: IpcRequestMap['hairuibo:writing:event-update'],
  ): Promise<IpcResponseMap['hairuibo:writing:event-update']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_EVENT_UPDATE, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:event-delete */
  deleteWritingEvent: (
    request: IpcRequestMap['hairuibo:writing:event-delete'],
  ): Promise<IpcResponseMap['hairuibo:writing:event-delete']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_EVENT_DELETE, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:event-link-add */
  addWritingEventLink: (
    request: IpcRequestMap['hairuibo:writing:event-link-add'],
  ): Promise<IpcResponseMap['hairuibo:writing:event-link-add']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_EVENT_LINK_ADD, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:event-link-remove */
  removeWritingEventLink: (
    request: IpcRequestMap['hairuibo:writing:event-link-remove'],
  ): Promise<IpcResponseMap['hairuibo:writing:event-link-remove']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_EVENT_LINK_REMOVE, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:arc-list */
  listWritingArcPoints: (
    request: IpcRequestMap['hairuibo:writing:arc-list'],
  ): Promise<IpcResponseMap['hairuibo:writing:arc-list']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_ARC_LIST, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:arc-create */
  createWritingArcPoint: (
    request: IpcRequestMap['hairuibo:writing:arc-create'],
  ): Promise<IpcResponseMap['hairuibo:writing:arc-create']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_ARC_CREATE, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:arc-update */
  updateWritingArcPoint: (
    request: IpcRequestMap['hairuibo:writing:arc-update'],
  ): Promise<IpcResponseMap['hairuibo:writing:arc-update']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_ARC_UPDATE, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:arc-delete */
  deleteWritingArcPoint: (
    request: IpcRequestMap['hairuibo:writing:arc-delete'],
  ): Promise<IpcResponseMap['hairuibo:writing:arc-delete']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_ARC_DELETE, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:note-list */
  listWritingNotes: (
    request: IpcRequestMap['hairuibo:writing:note-list'],
  ): Promise<IpcResponseMap['hairuibo:writing:note-list']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_NOTE_LIST, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:note-create */
  createWritingNote: (
    request: IpcRequestMap['hairuibo:writing:note-create'],
  ): Promise<IpcResponseMap['hairuibo:writing:note-create']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_NOTE_CREATE, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:note-update */
  updateWritingNote: (
    request: IpcRequestMap['hairuibo:writing:note-update'],
  ): Promise<IpcResponseMap['hairuibo:writing:note-update']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_NOTE_UPDATE, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:note-delete */
  deleteWritingNote: (
    request: IpcRequestMap['hairuibo:writing:note-delete'],
  ): Promise<IpcResponseMap['hairuibo:writing:note-delete']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_NOTE_DELETE, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:note-attach-asset */
  attachWritingNoteAsset: (
    request: IpcRequestMap['hairuibo:writing:note-attach-asset'],
  ): Promise<IpcResponseMap['hairuibo:writing:note-attach-asset']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_NOTE_ATTACH_ASSET, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:note-detach-asset */
  detachWritingNoteAsset: (
    request: IpcRequestMap['hairuibo:writing:note-detach-asset'],
  ): Promise<IpcResponseMap['hairuibo:writing:note-detach-asset']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_NOTE_DETACH_ASSET, request);
  },

  /** Pre-M14 DEC-01 Writing Desk. Maps to: hairuibo:writing:overview-get */
  getWritingOverview: (
    request: IpcRequestMap['hairuibo:writing:overview-get'],
  ): Promise<IpcResponseMap['hairuibo:writing:overview-get']> => {
    return invokeChannel(IPC_CHANNELS.WRITING_OVERVIEW_GET, request);
  },

  /** Pre-M14 DEC-03 Writing Desk workspace state (device-local). Maps to: hairuibo:workspace:writing-get */
  getWritingWorkspaceState: (
    request: IpcRequestMap['hairuibo:workspace:writing-get'],
  ): Promise<IpcResponseMap['hairuibo:workspace:writing-get']> => {
    return invokeChannel(IPC_CHANNELS.WORKSPACE_WRITING_GET, request);
  },

  /** Pre-M14 DEC-03 Writing Desk workspace state (device-local). Maps to: hairuibo:workspace:writing-set */
  setWritingWorkspaceState: (
    request: IpcRequestMap['hairuibo:workspace:writing-set'],
  ): Promise<IpcResponseMap['hairuibo:workspace:writing-set']> => {
    return invokeChannel(IPC_CHANNELS.WORKSPACE_WRITING_SET, request);
  },

  /** Pre-M14 DEC-03 Writing Desk workspace state (device-local). Maps to: hairuibo:workspace:writing-clear */
  clearWritingWorkspaceState: (
    request: IpcRequestMap['hairuibo:workspace:writing-clear'],
  ): Promise<IpcResponseMap['hairuibo:workspace:writing-clear']> => {
    return invokeChannel(IPC_CHANNELS.WORKSPACE_WRITING_CLEAR, request);
  },

  /** Pre-M14 CR-01 exact AssetVersion bytes. Maps to: hairuibo:asset:version-bytes-read */
  readAssetVersionBytes: (
    request: IpcRequestMap['hairuibo:asset:version-bytes-read'],
  ): Promise<IpcResponseMap['hairuibo:asset:version-bytes-read']> => {
    return invokeChannel(IPC_CHANNELS.ASSET_VERSION_BYTES_READ, request);
  },

  /** Pre-M14 G-07 professional library. Maps to: hairuibo:library:overview */
  getLibraryOverview: (
    request: IpcRequestMap['hairuibo:library:overview'],
  ): Promise<IpcResponseMap['hairuibo:library:overview']> => {
    return invokeChannel(IPC_CHANNELS.LIBRARY_OVERVIEW, request);
  },

  /** Pre-M14 G-07 professional library. Maps to: hairuibo:library:category-tree */
  getLibraryCategoryTree: (
    request: IpcRequestMap['hairuibo:library:category-tree'],
  ): Promise<IpcResponseMap['hairuibo:library:category-tree']> => {
    return invokeChannel(IPC_CHANNELS.LIBRARY_CATEGORY_TREE, request);
  },

  /** Pre-M14 G-07 professional library. Maps to: hairuibo:library:category-create */
  createLibraryCategory: (
    request: IpcRequestMap['hairuibo:library:category-create'],
  ): Promise<IpcResponseMap['hairuibo:library:category-create']> => {
    return invokeChannel(IPC_CHANNELS.LIBRARY_CATEGORY_CREATE, request);
  },

  /** Pre-M14 G-07 professional library. Maps to: hairuibo:library:category-rename */
  renameLibraryCategory: (
    request: IpcRequestMap['hairuibo:library:category-rename'],
  ): Promise<IpcResponseMap['hairuibo:library:category-rename']> => {
    return invokeChannel(IPC_CHANNELS.LIBRARY_CATEGORY_RENAME, request);
  },

  /** Pre-M14 G-07 professional library. Maps to: hairuibo:library:category-move */
  moveLibraryCategory: (
    request: IpcRequestMap['hairuibo:library:category-move'],
  ): Promise<IpcResponseMap['hairuibo:library:category-move']> => {
    return invokeChannel(IPC_CHANNELS.LIBRARY_CATEGORY_MOVE, request);
  },

  /** Pre-M14 G-07 professional library. Maps to: hairuibo:library:category-delete */
  deleteLibraryCategory: (
    request: IpcRequestMap['hairuibo:library:category-delete'],
  ): Promise<IpcResponseMap['hairuibo:library:category-delete']> => {
    return invokeChannel(IPC_CHANNELS.LIBRARY_CATEGORY_DELETE, request);
  },

  /** Pre-M14 G-07 professional library. Maps to: hairuibo:library:entry-list */
  listLibraryEntries: (
    request: IpcRequestMap['hairuibo:library:entry-list'],
  ): Promise<IpcResponseMap['hairuibo:library:entry-list']> => {
    return invokeChannel(IPC_CHANNELS.LIBRARY_ENTRY_LIST, request);
  },

  /** Pre-M14 G-07 professional library. Maps to: hairuibo:library:entry-get */
  getLibraryEntry: (
    request: IpcRequestMap['hairuibo:library:entry-get'],
  ): Promise<IpcResponseMap['hairuibo:library:entry-get']> => {
    return invokeChannel(IPC_CHANNELS.LIBRARY_ENTRY_GET, request);
  },

  /** Pre-M14 G-07 professional library. Maps to: hairuibo:library:entry-create */
  createLibraryEntry: (
    request: IpcRequestMap['hairuibo:library:entry-create'],
  ): Promise<IpcResponseMap['hairuibo:library:entry-create']> => {
    return invokeChannel(IPC_CHANNELS.LIBRARY_ENTRY_CREATE, request);
  },

  /** Pre-M14 G-07 professional library. Maps to: hairuibo:library:entry-update */
  updateLibraryEntry: (
    request: IpcRequestMap['hairuibo:library:entry-update'],
  ): Promise<IpcResponseMap['hairuibo:library:entry-update']> => {
    return invokeChannel(IPC_CHANNELS.LIBRARY_ENTRY_UPDATE, request);
  },

  /** Pre-M14 G-07 professional library. Maps to: hairuibo:library:entry-set-category */
  setLibraryEntryCategory: (
    request: IpcRequestMap['hairuibo:library:entry-set-category'],
  ): Promise<IpcResponseMap['hairuibo:library:entry-set-category']> => {
    return invokeChannel(IPC_CHANNELS.LIBRARY_ENTRY_SET_CATEGORY, request);
  },

  /** Pre-M14 G-07 professional library. Maps to: hairuibo:library:entry-delete */
  deleteLibraryEntry: (
    request: IpcRequestMap['hairuibo:library:entry-delete'],
  ): Promise<IpcResponseMap['hairuibo:library:entry-delete']> => {
    return invokeChannel(IPC_CHANNELS.LIBRARY_ENTRY_DELETE, request);
  },
  // ---- FACS Knowledge (IMPLEMENT-E, read-only; Main decides the pack location) ----

  /** Maps to: hairuibo:facsknowledge:get-status */
  facsKnowledgeGetStatus: (): Promise<IpcResponseMap['hairuibo:facsknowledge:get-status']> => {
    return invokeChannel(IPC_CHANNELS.FACS_KNOWLEDGE_GET_STATUS);
  },

  /** Maps to: hairuibo:facsknowledge:search */
  facsKnowledgeSearch: (
    request: FacsKnowledgeSearchRequest,
  ): Promise<IpcResponseMap['hairuibo:facsknowledge:search']> => {
    return invokeChannel(IPC_CHANNELS.FACS_KNOWLEDGE_SEARCH, request);
  },

  /** Maps to: hairuibo:facsknowledge:get-facial-knowledge */
  facsKnowledgeGetFacial: (
    request: FacsKnowledgeAuRequest,
  ): Promise<IpcResponseMap['hairuibo:facsknowledge:get-facial-knowledge']> => {
    return invokeChannel(IPC_CHANNELS.FACS_KNOWLEDGE_GET_FACIAL_KNOWLEDGE, request);
  },

  /** Maps to: hairuibo:facsknowledge:get-anatomy */
  facsKnowledgeGetAnatomy: (
    request: FacsKnowledgeAuRequest,
  ): Promise<IpcResponseMap['hairuibo:facsknowledge:get-anatomy']> => {
    return invokeChannel(IPC_CHANNELS.FACS_KNOWLEDGE_GET_ANATOMY, request);
  },

  /** Maps to: hairuibo:facsknowledge:get-builtin-expression */
  facsKnowledgeGetBuiltInExpression: (
    request: FacsKnowledgeExpressionIdRequest,
  ): Promise<IpcResponseMap['hairuibo:facsknowledge:get-builtin-expression']> => {
    return invokeChannel(IPC_CHANNELS.FACS_KNOWLEDGE_GET_BUILTIN_EXPRESSION, request);
  },

  /** Maps to: hairuibo:facsknowledge:list-builtin-expressions */
  facsKnowledgeListBuiltInExpressions: (
    request: FacsKnowledgeListBuiltInExpressionsRequest,
  ): Promise<IpcResponseMap['hairuibo:facsknowledge:list-builtin-expressions']> => {
    return invokeChannel(IPC_CHANNELS.FACS_KNOWLEDGE_LIST_BUILTIN_EXPRESSIONS, request);
  },

  /** Maps to: hairuibo:facsknowledge:get-performance-profile */
  facsKnowledgeGetPerformanceProfile: (
    request: FacsKnowledgePerformanceProfileRequest,
  ): Promise<IpcResponseMap['hairuibo:facsknowledge:get-performance-profile']> => {
    return invokeChannel(IPC_CHANNELS.FACS_KNOWLEDGE_GET_PERFORMANCE_PROFILE, request);
  },

  /** Maps to: hairuibo:facsknowledge:resolve-performance */
  facsKnowledgeResolvePerformance: (
    request: FacsKnowledgeResolveRequest,
  ): Promise<IpcResponseMap['hairuibo:facsknowledge:resolve-performance']> => {
    return invokeChannel(IPC_CHANNELS.FACS_KNOWLEDGE_RESOLVE_PERFORMANCE, request);
  },

  /** Maps to: hairuibo:facsknowledge:get-runtime-capability */
  facsKnowledgeGetRuntimeCapability: (
    request: FacsKnowledgeRuntimeCapabilityRequest,
  ): Promise<IpcResponseMap['hairuibo:facsknowledge:get-runtime-capability']> => {
    return invokeChannel(IPC_CHANNELS.FACS_KNOWLEDGE_GET_RUNTIME_CAPABILITY, request);
  },

  /** Maps to: hairuibo:facsknowledge:get-provenance-summary */
  facsKnowledgeGetProvenanceSummary: (
    request: FacsKnowledgeProvenanceRequest,
  ): Promise<IpcResponseMap['hairuibo:facsknowledge:get-provenance-summary']> => {
    return invokeChannel(IPC_CHANNELS.FACS_KNOWLEDGE_GET_PROVENANCE_SUMMARY, request);
  },

  // ---- FACS Authoring (AUTHORING-A): atomic whole-expression load / save ----

  /** Load a whole expression draft. Maps to: hairuibo:dbentry:expression-authoring-load */
  expressionAuthoringLoad: (
    request: LoadExpressionDraftRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-authoring-load']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_AUTHORING_LOAD, request);
  },

  /** Save a whole expression draft (create or update a user expression). Maps to: hairuibo:dbentry:expression-authoring-save */
  expressionAuthoringSave: (
    request: SaveExpressionDraftRequest,
  ): Promise<IpcResponseMap['hairuibo:dbentry:expression-authoring-save']> => {
    return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_AUTHORING_SAVE, request);
  },
} as const;

// Expose the minimal API to the Renderer
contextBridge.exposeInMainWorld('hairuiboAPI', hairuiboAPI);

// Window chrome (frameless main window): the shell's own minimise / maximise / close buttons.
contextBridge.exposeInMainWorld('hairuiboWindow', createWindowControlsApi());

// Application preferences shared by every project (readable and editable with no project open).
contextBridge.exposeInMainWorld('hairuiboPreferences', createAppPreferencesApi());

// Export the type for the Renderer to use
export type HairuiboAPI = typeof hairuiboAPI;
