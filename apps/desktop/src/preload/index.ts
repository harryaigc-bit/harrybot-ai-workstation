import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { TeamApi } from '../shared/team';
contextBridge.exposeInMainWorld('hairuiboTeam', {
  lobby: (request) => ipcRenderer.invoke('hairuibo:team:lobby', request),
  resume: (request) => ipcRenderer.invoke('hairuibo:team:resume', request),
  read: (request) => ipcRenderer.invoke('hairuibo:team:read', request),
  run: (request) => ipcRenderer.invoke('hairuibo:team:run', request),
} satisfies TeamApi);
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
import { createTelaApi } from './tela-api';
import { createExecutionApi } from './execution-api';
import { createWorldMapV2Api } from './world-map-v2-api';
import {
  COMFYUI_EVENTS,
  TELA_EVENTS,
  EXECUTION_EVENTS,
  FILM_PRODUCTION_EVENTS,
  WORLD_MAP_V2_EVENTS,
  IPC_CHANNELS,
  SERIES_BIBLE_CHANNELS,
  isAllowedChannel,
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
import type {
  IpcChannel,
  IpcRequestMap,
  SeriesBibleApi,
  SeriesBibleGetRequest,
  SeriesBibleMaterializePartsRequest,
  SeriesBibleSaveRequest,
} from '@hairuibo/ipc-contracts';
import type { CharacterStateCopyRequest, CharacterStateSetDefaultRequest, StoryActGetRequest, WorkScopeGetEntryWithAssetRefsRequest, IpcResponseMap, ProjectOpenRequest, ProjectListRecentRequest, ProjectResolveRootRequest, AssetGetRequest, AssetReadModelRequest, AssetListRequest, AssetUpdateRequest, AssetImportRequest, AssetListReferencesRequest, AssetAttachReferenceRequest, AssetDetachReferenceRequest, CharacterCollectionListRequest, CharacterCollectionCreateRequest, CharacterCollectionUpdateRequest, CharacterCollectionDeleteRequest, CharacterListRequest, CharacterGetRequest, CharacterCreateRequest, CharacterUpdateRequest, CharacterRenameRequest, CharacterCopyRequest, CharacterIpTransferRequest, CharacterDeleteGuardRequest, CharacterDeleteRequest, CharacterStateListRequest, CharacterStateGetRequest, CharacterStateCreateRequest, CharacterStateUpdateRequest, CharacterStateDeleteRequest, CharacterEffectiveProfileRequest, CharacterResolveAssetRequest, CharacterTimelineListRequest, CharacterTimelineGetRequest, CharacterTimelineCreateRequest, CharacterTimelineUpdateRequest, CharacterTimelineAddParticipantRequest, CharacterTimelineRemoveParticipantRequest, CharacterStateQueryReferencesRequest, CharacterAIProposalRequest, StoryGetRequest, StoryUpdateRequest, StoryActListRequest, StoryActCreateRequest, StoryActUpdateRequest, StoryActDeleteRequest, StorySequenceListRequest, StorySequenceCreateRequest, StorySceneListRequest, StorySceneGetRequest, StorySceneCreateRequest, StorySceneUpdateRequest, StorySceneDeleteRequest, StoryBeatListRequest, StoryBeatCreateRequest, StoryBeatUpdateRequest, StoryBeatDeleteRequest, StorySceneCharacterListRequest, StorySceneCharacterAddRequest, StorySceneCharacterRemoveRequest, StorySceneAssetListRequest, StorySceneAssetBindRequest, DbEntryCreateRequest, DbEntryUpdateRequest, FacsUnitListRequest, ExpressionListRequest, ExpressionCreateRequest, ExpressionUpdateRequest, ExpressionDeleteRequest, FacsExtensionSetListRequest, FacsExtensionSetDeleteGuardRequest, CharacterExpressionListRequest, CharacterExpressionBindRequest, CharacterExpressionUnbindRequest, CharacterExpressionSetDefaultRequest, CharacterExpressionUpdateReferenceRequest, CharacterExpressionRefreshSyncRequest, ActionListRequest, ActionCreateRequest, ActionUpdateRequest, ActionSequenceCreateRequest, ActionPhaseCreateRequest, DialogueCaseGetByEntryIdRequest, DialogueGetTimelineRequest, GlobalSceneTemplateListRequest, GlobalSceneTemplateCreateRequest, GlobalSceneTemplateUpdateRequest, GlobalSceneTemplateCopyToProjectRequest, DbEntryBindToProjectRequest, DbEntryUnbindFromProjectRequest, DbEntryDeleteGuardRequest, DbEntryCopyToProjectRequest, DbEntryRefreshBindingStateRequest, DbEntryForkBindingRequest, DbEntryUpdateFromSourceRequest, LocationCreateRequest, SceneLocationBindRequest, LocationAssetBindRequest, WorkScopeCopyRequest, WorkScopeCompareBindingRequest, WorkScopeListBindingsRequest, SyncResolveStatusRequest, SyncExecuteDecisionRequest, WorldMapCreateRequest, WorldMapWorkLinkSetRequest, LoadExpressionDraftRequest, SaveExpressionDraftRequest, FacsKnowledgeAuRequest, FacsKnowledgeExpressionIdRequest, FacsKnowledgeListBuiltInExpressionsRequest, FacsKnowledgeSearchRequest } from '@hairuibo/ipc-contracts';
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
function subscribeEvent(channel: string, listener: (payload: unknown) => void): () => void {
  if (
    !(
      [
        ...Object.values(COMFYUI_EVENTS),
        ...Object.values(TELA_EVENTS),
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
const hairuiboAPI = {
  promptWorkspace: createPromptWorkspaceApi(invokeChannel),
  referenceLibrary: createReferenceLibraryApi(invokeChannel),
  portfolio: createPortfolioApi(invokeChannel),
  film: createFilmProductionApi(invokeChannel, subscribeEvent),
  workflow: createWorkflowApi(invokeChannel),
  comfyui: createComfyUiApi(invokeChannel, subscribeEvent),
  tela: createTelaApi(invokeChannel, subscribeEvent),
  seriesBible: {
    LIST: (request) => invokeChannel(SERIES_BIBLE_CHANNELS.LIST, request),
    GET: (request) => invokeChannel(SERIES_BIBLE_CHANNELS.GET, request),
    SAVE: (request) => invokeChannel(SERIES_BIBLE_CHANNELS.SAVE, request),
    MATERIALIZE_PARTS: (request) => invokeChannel(SERIES_BIBLE_CHANNELS.MATERIALIZE_PARTS, request),
  } satisfies SeriesBibleApi,
  execution: createExecutionApi(invokeChannel, subscribeEvent),
  worldMapV2: createWorldMapV2Api(invokeChannel, subscribeEvent),
  getAppVersion: (): Promise<IpcResponseMap['hairuibo:app:get-version']> => { return invokeChannel(IPC_CHANNELS.GET_VERSION); },
  createProjectWithDialog: ( request: IpcRequestMap['hairuibo:project:create-with-dialog'], ): Promise<IpcResponseMap['hairuibo:project:create-with-dialog']> => { return invokeChannel(IPC_CHANNELS.PROJECT_CREATE_WITH_DIALOG, request); },
  listProjects: ( request: IpcRequestMap['hairuibo:project:list'], ): Promise<IpcResponseMap['hairuibo:project:list']> => { return invokeChannel(IPC_CHANNELS.PROJECT_LIST, request); },
  listProjectWorks: ( request: IpcRequestMap['hairuibo:project:list-works'], ): Promise<IpcResponseMap['hairuibo:project:list-works']> => { return invokeChannel(IPC_CHANNELS.PROJECT_LIST_WORKS, request); },
  openProjectById: ( request: IpcRequestMap['hairuibo:project:open-by-id'], ): Promise<IpcResponseMap['hairuibo:project:open-by-id']> => { return invokeChannel(IPC_CHANNELS.PROJECT_OPEN_BY_ID, request); },
  openProject: (request: ProjectOpenRequest): Promise<IpcResponseMap['hairuibo:project:open']> => { return invokeChannel(IPC_CHANNELS.PROJECT_OPEN, request); },
  switchProject: ( request: ProjectOpenRequest, ): Promise<IpcResponseMap['hairuibo:project:switch']> => { return invokeChannel(IPC_CHANNELS.PROJECT_SWITCH, request); },
  getCurrentProjectContext: (): Promise<IpcResponseMap['hairuibo:project:get-current-context']> => { return invokeChannel(IPC_CHANNELS.PROJECT_GET_CURRENT_CONTEXT); },
  getCurrentProjectId: (): Promise<IpcResponseMap['hairuibo:project:get-current-project-id']> => { return invokeChannel(IPC_CHANNELS.PROJECT_GET_CURRENT_PROJECT_ID); },
  listRecentProjects: ( request: ProjectListRecentRequest, ): Promise<IpcResponseMap['hairuibo:project:list-recent']> => { return invokeChannel(IPC_CHANNELS.PROJECT_LIST_RECENT, request); },
  resolveProjectRoot: ( request: ProjectResolveRootRequest, ): Promise<IpcResponseMap['hairuibo:project:resolve-root']> => { return invokeChannel(IPC_CHANNELS.PROJECT_RESOLVE_ROOT, request); },
  readModelAsset: ( request: AssetReadModelRequest, ): Promise<IpcResponseMap['hairuibo:asset:read-model']> => { return invokeChannel(IPC_CHANNELS.ASSET_READ_MODEL, request); },
  getAsset: (request: AssetGetRequest): Promise<IpcResponseMap['hairuibo:asset:get']> => { return invokeChannel(IPC_CHANNELS.ASSET_GET, request); },
  listAssets: (request: AssetListRequest): Promise<IpcResponseMap['hairuibo:asset:list']> => { return invokeChannel(IPC_CHANNELS.ASSET_LIST, request); },
  updateAsset: (request: AssetUpdateRequest): Promise<IpcResponseMap['hairuibo:asset:update']> => { return invokeChannel(IPC_CHANNELS.ASSET_UPDATE, request); },
  importAsset: (request: AssetImportRequest): Promise<IpcResponseMap['hairuibo:asset:import']> => { return invokeChannel(IPC_CHANNELS.ASSET_IMPORT, request); },
  listAssetReferences: ( request: AssetListReferencesRequest, ): Promise<IpcResponseMap['hairuibo:asset:list-references']> => { return invokeChannel(IPC_CHANNELS.ASSET_LIST_REFERENCES, request); },
  attachAssetReference: ( request: AssetAttachReferenceRequest, ): Promise<IpcResponseMap['hairuibo:asset:attach-reference']> => { return invokeChannel(IPC_CHANNELS.ASSET_ATTACH_REFERENCE, request); },
  detachAssetReference: ( request: AssetDetachReferenceRequest, ): Promise<IpcResponseMap['hairuibo:asset:detach-reference']> => { return invokeChannel(IPC_CHANNELS.ASSET_DETACH_REFERENCE, request); },
  listCharacterCollections: ( request: CharacterCollectionListRequest, ): Promise<IpcResponseMap['hairuibo:character:collection-list']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_COLLECTION_LIST, request); },
  createCharacterCollection: ( request: CharacterCollectionCreateRequest, ): Promise<IpcResponseMap['hairuibo:character:collection-create']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_COLLECTION_CREATE, request); },
  updateCharacterCollection: ( request: CharacterCollectionUpdateRequest, ): Promise<IpcResponseMap['hairuibo:character:collection-update']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_COLLECTION_UPDATE, request); },
  deleteCharacterCollection: ( request: CharacterCollectionDeleteRequest, ): Promise<IpcResponseMap['hairuibo:character:collection-delete']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_COLLECTION_DELETE, request); },
  listCharacters: ( request: CharacterListRequest, ): Promise<IpcResponseMap['hairuibo:character:list']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_LIST, request); },
  listCharactersByProject: ( request: CharacterListRequest, ): Promise<IpcResponseMap['hairuibo:character:list-by-project']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_LIST_BY_PROJECT, request); },
  getCharacter: ( request: CharacterGetRequest, ): Promise<IpcResponseMap['hairuibo:character:get']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_GET, request); },
  getCharacterWithStates: ( request: CharacterGetRequest, ): Promise<IpcResponseMap['hairuibo:character:get-with-states']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_GET_WITH_STATES, request); },
  createCharacter: ( request: CharacterCreateRequest, ): Promise<IpcResponseMap['hairuibo:character:create']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_CREATE, request); },
  updateCharacter: ( request: CharacterUpdateRequest, ): Promise<IpcResponseMap['hairuibo:character:update']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_UPDATE, request); },
  renameCharacter: ( request: CharacterRenameRequest, ): Promise<IpcResponseMap['hairuibo:character:rename']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_RENAME, request); },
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
  copyCharacter: ( request: CharacterCopyRequest, ): Promise<IpcResponseMap['hairuibo:character:copy']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_COPY, request); },
  checkCharacterDeleteGuard: ( request: CharacterDeleteGuardRequest, ): Promise<IpcResponseMap['hairuibo:character:delete-guard']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_DELETE_GUARD, request); },
  deleteCharacter: ( request: CharacterDeleteRequest, ): Promise<IpcResponseMap['hairuibo:character:delete']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_DELETE, request); },
  listCharacterStates: ( request: CharacterStateListRequest, ): Promise<IpcResponseMap['hairuibo:character:state-list']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_STATE_LIST, request); },
  getCharacterState: ( request: CharacterStateGetRequest, ): Promise<IpcResponseMap['hairuibo:character:state-get']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_STATE_GET, request); },
  createCharacterState: ( request: CharacterStateCreateRequest, ): Promise<IpcResponseMap['hairuibo:character:state-create']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_STATE_CREATE, request); },
  updateCharacterState: ( request: CharacterStateUpdateRequest, ): Promise<IpcResponseMap['hairuibo:character:state-update']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_STATE_UPDATE, request); },
  deleteCharacterState: ( request: CharacterStateDeleteRequest, ): Promise<IpcResponseMap['hairuibo:character:state-delete']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_STATE_DELETE, request); },
  getEffectiveProfile: ( request: CharacterEffectiveProfileRequest, ): Promise<IpcResponseMap['hairuibo:character:effective-profile']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_EFFECTIVE_PROFILE, request); },
  resolveCharacterPortrait: ( request: CharacterResolveAssetRequest, ): Promise<IpcResponseMap['hairuibo:character:resolve-portrait']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_RESOLVE_PORTRAIT, request); },
  listTimelineEvents: ( request: CharacterTimelineListRequest, ): Promise<IpcResponseMap['hairuibo:character:timeline-list']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_TIMELINE_LIST, request); },
  getTimelineEvent: ( request: CharacterTimelineGetRequest, ): Promise<IpcResponseMap['hairuibo:character:timeline-get']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_TIMELINE_GET, request); },
  createTimelineEvent: ( request: CharacterTimelineCreateRequest, ): Promise<IpcResponseMap['hairuibo:character:timeline-create']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_TIMELINE_CREATE, request); },
  updateTimelineEvent: ( request: CharacterTimelineUpdateRequest, ): Promise<IpcResponseMap['hairuibo:character:timeline-update']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_TIMELINE_UPDATE, request); },
  addTimelineParticipant: ( request: CharacterTimelineAddParticipantRequest, ): Promise<IpcResponseMap['hairuibo:character:timeline-add-participant']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_TIMELINE_ADD_PARTICIPANT, request); },
  removeTimelineParticipant: ( request: CharacterTimelineRemoveParticipantRequest, ): Promise<IpcResponseMap['hairuibo:character:timeline-remove-participant']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_TIMELINE_REMOVE_PARTICIPANT, request); },
  queryCharacterStateReferences: ( request: CharacterStateQueryReferencesRequest, ): Promise<IpcResponseMap['hairuibo:character:query-state-references']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_QUERY_STATE_REFERENCES, request); },
  requestCharacterAIProposal: ( request: CharacterAIProposalRequest, ): Promise<IpcResponseMap['hairuibo:character:ai-proposal-request']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_AI_PROPOSAL_REQUEST, request); },
  getStory: (request: StoryGetRequest): Promise<IpcResponseMap['hairuibo:story:story-get']> => { return invokeChannel(IPC_CHANNELS.STORY_GET, request); },
  updateStory: ( request: StoryUpdateRequest, ): Promise<IpcResponseMap['hairuibo:story:story-update']> => { return invokeChannel(IPC_CHANNELS.STORY_UPDATE, request); },
  listActs: (request: StoryActListRequest): Promise<IpcResponseMap['hairuibo:story:act-list']> => { return invokeChannel(IPC_CHANNELS.STORY_ACT_LIST, request); },
  createAct: ( request: StoryActCreateRequest, ): Promise<IpcResponseMap['hairuibo:story:act-create']> => { return invokeChannel(IPC_CHANNELS.STORY_ACT_CREATE, request); },
  updateAct: ( request: StoryActUpdateRequest, ): Promise<IpcResponseMap['hairuibo:story:act-update']> => { return invokeChannel(IPC_CHANNELS.STORY_ACT_UPDATE, request); },
  getActImpact: ( request: IpcRequestMap['hairuibo:story:act-impact'], ): Promise<IpcResponseMap['hairuibo:story:act-impact']> => { return invokeChannel(IPC_CHANNELS.STORY_ACT_IMPACT, request); },
  deleteAct: ( request: StoryActDeleteRequest, ): Promise<IpcResponseMap['hairuibo:story:act-delete']> => { return invokeChannel(IPC_CHANNELS.STORY_ACT_DELETE, request); },
  listSequences: ( request: StorySequenceListRequest, ): Promise<IpcResponseMap['hairuibo:story:sequence-list']> => { return invokeChannel(IPC_CHANNELS.STORY_SEQUENCE_LIST, request); },
  createSequence: ( request: StorySequenceCreateRequest, ): Promise<IpcResponseMap['hairuibo:story:sequence-create']> => { return invokeChannel(IPC_CHANNELS.STORY_SEQUENCE_CREATE, request); },
  listScenes: ( request: StorySceneListRequest, ): Promise<IpcResponseMap['hairuibo:story:scene-list']> => { return invokeChannel(IPC_CHANNELS.STORY_SCENE_LIST, request); },
  getScene: ( request: StorySceneGetRequest, ): Promise<IpcResponseMap['hairuibo:story:scene-get']> => { return invokeChannel(IPC_CHANNELS.STORY_SCENE_GET, request); },
  createScene: ( request: StorySceneCreateRequest, ): Promise<IpcResponseMap['hairuibo:story:scene-create']> => { return invokeChannel(IPC_CHANNELS.STORY_SCENE_CREATE, request); },
  updateScene: ( request: StorySceneUpdateRequest, ): Promise<IpcResponseMap['hairuibo:story:scene-update']> => { return invokeChannel(IPC_CHANNELS.STORY_SCENE_UPDATE, request); },
  deleteScene: ( request: StorySceneDeleteRequest, ): Promise<IpcResponseMap['hairuibo:story:scene-delete']> => { return invokeChannel(IPC_CHANNELS.STORY_SCENE_DELETE, request); },
  listBeats: ( request: StoryBeatListRequest, ): Promise<IpcResponseMap['hairuibo:story:beat-list']> => { return invokeChannel(IPC_CHANNELS.STORY_BEAT_LIST, request); },
  createBeat: ( request: StoryBeatCreateRequest, ): Promise<IpcResponseMap['hairuibo:story:beat-create']> => { return invokeChannel(IPC_CHANNELS.STORY_BEAT_CREATE, request); },
  updateBeat: ( request: StoryBeatUpdateRequest, ): Promise<IpcResponseMap['hairuibo:story:beat-update']> => { return invokeChannel(IPC_CHANNELS.STORY_BEAT_UPDATE, request); },
  deleteBeat: ( request: StoryBeatDeleteRequest, ): Promise<IpcResponseMap['hairuibo:story:beat-delete']> => { return invokeChannel(IPC_CHANNELS.STORY_BEAT_DELETE, request); },
  listSceneCharacterRefs: ( request: StorySceneCharacterListRequest, ): Promise<IpcResponseMap['hairuibo:story:scene-character-list']> => { return invokeChannel(IPC_CHANNELS.STORY_SCENE_CHARACTER_LIST, request); },
  addCharacterToScene: ( request: StorySceneCharacterAddRequest, ): Promise<IpcResponseMap['hairuibo:story:scene-character-add']> => { return invokeChannel(IPC_CHANNELS.STORY_SCENE_CHARACTER_ADD, request); },
  removeCharacterFromScene: ( request: StorySceneCharacterRemoveRequest, ): Promise<IpcResponseMap['hairuibo:story:scene-character-remove']> => { return invokeChannel(IPC_CHANNELS.STORY_SCENE_CHARACTER_REMOVE, request); },
  listSceneAssets: ( request: StorySceneAssetListRequest, ): Promise<IpcResponseMap['hairuibo:story:scene-asset-list']> => { return invokeChannel(IPC_CHANNELS.STORY_SCENE_ASSET_LIST, request); },
  bindAssetToScene: ( request: StorySceneAssetBindRequest, ): Promise<IpcResponseMap['hairuibo:story:scene-asset-bind']> => { return invokeChannel(IPC_CHANNELS.STORY_SCENE_ASSET_BIND, request); },
  createDbEntry: ( request: DbEntryCreateRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:create']> => { return invokeChannel(IPC_CHANNELS.DB_ENTRY_CREATE, request); },
  updateDbEntry: ( request: DbEntryUpdateRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:update']> => { return invokeChannel(IPC_CHANNELS.DB_ENTRY_UPDATE, request); },
  listFacsUnits: ( request: FacsUnitListRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:facs-unit-list']> => { return invokeChannel(IPC_CHANNELS.DB_FACS_UNIT_LIST, request); },
  listExpressions: ( request: ExpressionListRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:expression-list']> => { return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_LIST, request); },
  createExpression: ( request: ExpressionCreateRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:expression-create']> => { return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_CREATE, request); },
  updateExpression: ( request: ExpressionUpdateRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:expression-update']> => { return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_UPDATE, request); },
  deleteExpression: ( request: ExpressionDeleteRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:expression-delete']> => { return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_DELETE, request); },
  listFacsExtensionSets: ( request: FacsExtensionSetListRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-set-list']> => { return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_SET_LIST, request); },
  facsExtensionSetDeleteGuard: ( request: FacsExtensionSetDeleteGuardRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:facs-extension-set-delete-guard']> => { return invokeChannel(IPC_CHANNELS.DB_FACS_EXTENSION_SET_DELETE_GUARD, request); },
  listCharacterExpressions: ( request: CharacterExpressionListRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:character-expression-list']> => { return invokeChannel(IPC_CHANNELS.DB_CHARACTER_EXPRESSION_LIST, request); },
  bindCharacterExpression: ( request: CharacterExpressionBindRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:character-expression-bind']> => { return invokeChannel(IPC_CHANNELS.DB_CHARACTER_EXPRESSION_BIND, request); },
  unbindCharacterExpression: ( request: CharacterExpressionUnbindRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:character-expression-unbind']> => { return invokeChannel(IPC_CHANNELS.DB_CHARACTER_EXPRESSION_UNBIND, request); },
  setCharacterDefaultExpression: ( request: CharacterExpressionSetDefaultRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:character-expression-set-default']> => { return invokeChannel(IPC_CHANNELS.DB_CHARACTER_EXPRESSION_SET_DEFAULT, request); },
  updateCharacterExpressionReference: ( request: CharacterExpressionUpdateReferenceRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:character-expression-update-reference']> => { return invokeChannel(IPC_CHANNELS.DB_CHARACTER_EXPRESSION_UPDATE_REFERENCE, request); },
  refreshCharacterExpressionSync: ( request: CharacterExpressionRefreshSyncRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:character-expression-refresh-sync']> => { return invokeChannel(IPC_CHANNELS.DB_CHARACTER_EXPRESSION_REFRESH_SYNC, request); },
  listActions: ( request: ActionListRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:action-list']> => { return invokeChannel(IPC_CHANNELS.DB_ACTION_LIST, request); },
  createAction: ( request: ActionCreateRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:action-create']> => { return invokeChannel(IPC_CHANNELS.DB_ACTION_CREATE, request); },
  updateAction: ( request: ActionUpdateRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:action-update']> => { return invokeChannel(IPC_CHANNELS.DB_ACTION_UPDATE, request); },
  createActionSequence: ( request: ActionSequenceCreateRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:action-sequence-create']> => { return invokeChannel(IPC_CHANNELS.DB_ACTION_SEQUENCE_CREATE, request); },
  createActionPhase: ( request: ActionPhaseCreateRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:action-phase-create']> => { return invokeChannel(IPC_CHANNELS.DB_ACTION_PHASE_CREATE, request); },
  getDialogueCaseByEntryId: ( request: DialogueCaseGetByEntryIdRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:dialogue-case-get-by-entry-id']> => { return invokeChannel(IPC_CHANNELS.DB_DIALOGUE_CASE_GET_BY_ENTRY_ID, request); },
  getDialogueTimeline: ( request: DialogueGetTimelineRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:dialogue-get-timeline']> => { return invokeChannel(IPC_CHANNELS.DB_DIALOGUE_GET_TIMELINE, request); },
  listGlobalSceneTemplates: ( request: GlobalSceneTemplateListRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:scene-template-list']> => { return invokeChannel(IPC_CHANNELS.DB_GLOBAL_SCENE_TEMPLATE_LIST, request); },
  createGlobalSceneTemplate: ( request: GlobalSceneTemplateCreateRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:scene-template-create']> => { return invokeChannel(IPC_CHANNELS.DB_GLOBAL_SCENE_TEMPLATE_CREATE, request); },
  updateGlobalSceneTemplate: ( request: GlobalSceneTemplateUpdateRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:scene-template-update']> => { return invokeChannel(IPC_CHANNELS.DB_GLOBAL_SCENE_TEMPLATE_UPDATE, request); },
  copyGlobalSceneTemplateToProject: ( request: GlobalSceneTemplateCopyToProjectRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:scene-template-copy-to-project']> => { return invokeChannel(IPC_CHANNELS.DB_GLOBAL_SCENE_TEMPLATE_COPY_TO_PROJECT, request); },
  bindDbEntryToProject: ( request: DbEntryBindToProjectRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:bind-to-project']> => { return invokeChannel(IPC_CHANNELS.DB_ENTRY_BIND_TO_PROJECT, request); },
  unbindDbEntryFromProject: ( request: DbEntryUnbindFromProjectRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:unbind-from-project']> => { return invokeChannel(IPC_CHANNELS.DB_ENTRY_UNBIND_FROM_PROJECT, request); },
  dbEntryDeleteGuard: ( request: DbEntryDeleteGuardRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:delete-guard']> => { return invokeChannel(IPC_CHANNELS.DB_ENTRY_DELETE_GUARD, request); },
  copyDbEntryToProject: ( request: DbEntryCopyToProjectRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:copy-to-project']> => { return invokeChannel(IPC_CHANNELS.DB_ENTRY_COPY_TO_PROJECT, request); },
  refreshDbEntryBindingState: ( request: DbEntryRefreshBindingStateRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:refresh-binding-state']> => { return invokeChannel(IPC_CHANNELS.DB_ENTRY_REFRESH_BINDING_STATE, request); },
  forkDbEntryBinding: ( request: DbEntryForkBindingRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:fork-binding']> => { return invokeChannel(IPC_CHANNELS.DB_ENTRY_FORK_BINDING, request); },
  updateDbEntryFromSource: ( request: DbEntryUpdateFromSourceRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:update-from-source']> => { return invokeChannel(IPC_CHANNELS.DB_ENTRY_UPDATE_FROM_SOURCE, request); },
  createLocation: ( request: LocationCreateRequest, ): Promise<IpcResponseMap['hairuibo:location:create']> => { return invokeChannel(IPC_CHANNELS.LOCATION_CREATE, request); },
  bindSceneLocation: ( request: SceneLocationBindRequest, ): Promise<IpcResponseMap['hairuibo:location:scene-bind']> => { return invokeChannel(IPC_CHANNELS.LOCATION_SCENE_BIND, request); },
  bindLocationAsset: ( request: LocationAssetBindRequest, ): Promise<IpcResponseMap['hairuibo:location:asset-bind']> => { return invokeChannel(IPC_CHANNELS.LOCATION_ASSET_BIND, request); },
  workScopeCopy: ( request: WorkScopeCopyRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:workscope-copy']> => { return invokeChannel(IPC_CHANNELS.WORKSCOPE_COPY, request); },
  workScopeCompareBinding: ( request: WorkScopeCompareBindingRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:workscope-compare-binding']> => { return invokeChannel(IPC_CHANNELS.WORKSCOPE_COMPARE_BINDING, request); },
  workScopeListBindings: ( request: WorkScopeListBindingsRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:workscope-list-bindings']> => { return invokeChannel(IPC_CHANNELS.WORKSCOPE_LIST_BINDINGS, request); },
  syncResolveStatus: ( request: SyncResolveStatusRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:sync-resolve-status']> => { return invokeChannel(IPC_CHANNELS.SYNC_RESOLVE_STATUS, request); },
  syncExecuteDecision: ( request: SyncExecuteDecisionRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:sync-execute-decision']> => { return invokeChannel(IPC_CHANNELS.SYNC_EXECUTE_DECISION, request); },
  createWorldMap: ( request: WorldMapCreateRequest, ): Promise<IpcResponseMap['hairuibo:worldmap:create']> => { return invokeChannel(IPC_CHANNELS.WORLD_MAP_CREATE, request); },
  linkWorldMapToWork: ( request: WorldMapWorkLinkSetRequest, ): Promise<IpcResponseMap['hairuibo:worldmap:work-link-set']> => { return invokeChannel(IPC_CHANNELS.WORLD_MAP_WORK_LINK_SET, request); },
  getPromptApiConfig: ( request: SettingsPromptApiGetRequest, ): Promise<IpcResponseMap['hairuibo:settings:prompt-api-get']> => { return invokeChannel(IPC_CHANNELS.SETTINGS_PROMPT_API_GET, request); },
  savePromptApiConfig: ( request: SettingsPromptApiSaveRequest, ): Promise<IpcResponseMap['hairuibo:settings:prompt-api-save']> => { return invokeChannel(IPC_CHANNELS.SETTINGS_PROMPT_API_SAVE, request); },
  clearPromptApiConfig: ( request: SettingsPromptApiClearRequest, ): Promise<IpcResponseMap['hairuibo:settings:prompt-api-clear']> => { return invokeChannel(IPC_CHANNELS.SETTINGS_PROMPT_API_CLEAR, request); },
  listAiProviders: ( request: SettingsProviderListRequest, ): Promise<IpcResponseMap['hairuibo:settings:provider-list']> => { return invokeChannel(IPC_CHANNELS.SETTINGS_PROVIDER_LIST, request); },
  saveAiVideoProvider: ( request: SettingsProviderSaveRequest, ): Promise<IpcResponseMap['hairuibo:settings:provider-save']> => { return invokeChannel(IPC_CHANNELS.SETTINGS_PROVIDER_SAVE, request); },
  setAiProviderEnabled: ( request: SettingsProviderSetEnabledRequest, ): Promise<IpcResponseMap['hairuibo:settings:provider-set-enabled']> => { return invokeChannel(IPC_CHANNELS.SETTINGS_PROVIDER_SET_ENABLED, request); },
  setAiDefaultVideoProvider: ( request: SettingsProviderIdRequest, ): Promise<IpcResponseMap['hairuibo:settings:provider-set-default']> => { return invokeChannel(IPC_CHANNELS.SETTINGS_PROVIDER_SET_DEFAULT, request); },
  deleteAiProvider: ( request: SettingsProviderDeleteRequest, ): Promise<IpcResponseMap['hairuibo:settings:provider-delete']> => { return invokeChannel(IPC_CHANNELS.SETTINGS_PROVIDER_DELETE, request); },
  testAiProvider: ( request: SettingsProviderIdRequest, ): Promise<IpcResponseMap['hairuibo:settings:provider-test']> => { return invokeChannel(IPC_CHANNELS.SETTINGS_PROVIDER_TEST, request); },
  listAiModels: ( request: SettingsProviderIdRequest, ): Promise<IpcResponseMap['hairuibo:settings:model-list']> => { return invokeChannel(IPC_CHANNELS.SETTINGS_MODEL_LIST, request); },
  saveAiModel: ( request: SettingsModelSaveRequest, ): Promise<IpcResponseMap['hairuibo:settings:model-save']> => { return invokeChannel(IPC_CHANNELS.SETTINGS_MODEL_SAVE, request); },
  setAiModelEnabled: ( request: SettingsModelSetEnabledRequest, ): Promise<IpcResponseMap['hairuibo:settings:model-set-enabled']> => { return invokeChannel(IPC_CHANNELS.SETTINGS_MODEL_SET_ENABLED, request); },
  setAiDefaultModel: ( request: SettingsModelSetDefaultRequest, ): Promise<IpcResponseMap['hairuibo:settings:model-set-default']> => { return invokeChannel(IPC_CHANNELS.SETTINGS_MODEL_SET_DEFAULT, request); },
  deleteAiModel: ( request: SettingsModelIdRequest, ): Promise<IpcResponseMap['hairuibo:settings:model-delete']> => { return invokeChannel(IPC_CHANNELS.SETTINGS_MODEL_DELETE, request); },
  setAiCredential: ( request: SettingsCredentialSetRequest, ): Promise<IpcResponseMap['hairuibo:settings:credential-set']> => { return invokeChannel(IPC_CHANNELS.SETTINGS_CREDENTIAL_SET, request); },
  clearAiCredential: ( request: SettingsProviderIdRequest, ): Promise<IpcResponseMap['hairuibo:settings:credential-clear']> => { return invokeChannel(IPC_CHANNELS.SETTINGS_CREDENTIAL_CLEAR, request); },
  getAiCredentialStatus: ( request: SettingsProviderIdRequest, ): Promise<IpcResponseMap['hairuibo:settings:credential-status']> => { return invokeChannel(IPC_CHANNELS.SETTINGS_CREDENTIAL_STATUS, request); },
  getSecureStorageStatus: ( request: Record<string, never>, ): Promise<IpcResponseMap['hairuibo:settings:secure-storage-status']> => { return invokeChannel(IPC_CHANNELS.SETTINGS_SECURE_STORAGE_STATUS, request); },
  listScriptDocuments: ( request: IpcRequestMap['hairuibo:script:document-list'], ): Promise<IpcResponseMap['hairuibo:script:document-list']> => { return invokeChannel(IPC_CHANNELS.SCRIPT_DOCUMENT_LIST, request); },
  getScriptDocument: ( request: IpcRequestMap['hairuibo:script:document-get'], ): Promise<IpcResponseMap['hairuibo:script:document-get']> => { return invokeChannel(IPC_CHANNELS.SCRIPT_DOCUMENT_GET, request); },
  createScriptDocument: ( request: IpcRequestMap['hairuibo:script:document-create'], ): Promise<IpcResponseMap['hairuibo:script:document-create']> => { return invokeChannel(IPC_CHANNELS.SCRIPT_DOCUMENT_CREATE, request); },
  updateScriptDocument: ( request: IpcRequestMap['hairuibo:script:document-update'], ): Promise<IpcResponseMap['hairuibo:script:document-update']> => { return invokeChannel(IPC_CHANNELS.SCRIPT_DOCUMENT_UPDATE, request); },
  addScriptBlock: ( request: IpcRequestMap['hairuibo:script:block-add'], ): Promise<IpcResponseMap['hairuibo:script:block-add']> => { return invokeChannel(IPC_CHANNELS.SCRIPT_BLOCK_ADD, request); },
  updateScriptBlock: ( request: IpcRequestMap['hairuibo:script:block-update'], ): Promise<IpcResponseMap['hairuibo:script:block-update']> => { return invokeChannel(IPC_CHANNELS.SCRIPT_BLOCK_UPDATE, request); },
  removeScriptBlock: ( request: IpcRequestMap['hairuibo:script:block-remove'], ): Promise<IpcResponseMap['hairuibo:script:block-remove']> => { return invokeChannel(IPC_CHANNELS.SCRIPT_BLOCK_REMOVE, request); },
  reorderScriptBlocks: ( request: IpcRequestMap['hairuibo:script:block-reorder'], ): Promise<IpcResponseMap['hairuibo:script:block-reorder']> => { return invokeChannel(IPC_CHANNELS.SCRIPT_BLOCK_REORDER, request); },
  createScriptCheckpoint: ( request: IpcRequestMap['hairuibo:script:version-checkpoint'], ): Promise<IpcResponseMap['hairuibo:script:version-checkpoint']> => { return invokeChannel(IPC_CHANNELS.SCRIPT_VERSION_CHECKPOINT, request); },
  restoreScriptVersion: ( request: IpcRequestMap['hairuibo:script:version-restore'], ): Promise<IpcResponseMap['hairuibo:script:version-restore']> => { return invokeChannel(IPC_CHANNELS.SCRIPT_VERSION_RESTORE, request); },
  listScriptVersions: ( request: IpcRequestMap['hairuibo:script:version-list'], ): Promise<IpcResponseMap['hairuibo:script:version-list']> => { return invokeChannel(IPC_CHANNELS.SCRIPT_VERSION_LIST, request); },
  getScriptNavigatorItems: ( request: IpcRequestMap['hairuibo:script:navigator-get-items'], ): Promise<IpcResponseMap['hairuibo:script:navigator-get-items']> => { return invokeChannel(IPC_CHANNELS.SCRIPT_NAVIGATOR_GET_ITEMS, request); },
  replaceInScript: ( request: IpcRequestMap['hairuibo:script:replace'], ): Promise<IpcResponseMap['hairuibo:script:replace']> => { return invokeChannel(IPC_CHANNELS.SCRIPT_REPLACE, request); },
  importScript: ( request: IpcRequestMap['hairuibo:script:import'], ): Promise<IpcResponseMap['hairuibo:script:import']> => { return invokeChannel(IPC_CHANNELS.SCRIPT_IMPORT, request); },
  exportScript: ( request: IpcRequestMap['hairuibo:script:export'], ): Promise<IpcResponseMap['hairuibo:script:export']> => { return invokeChannel(IPC_CHANNELS.SCRIPT_EXPORT, request); },
  listCharacterRelations: ( request: IpcRequestMap['hairuibo:character:relation-list'], ): Promise<IpcResponseMap['hairuibo:character:relation-list']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_RELATION_LIST, request); },
  createCharacterRelation: ( request: IpcRequestMap['hairuibo:character:relation-create'], ): Promise<IpcResponseMap['hairuibo:character:relation-create']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_RELATION_CREATE, request); },
  updateCharacterRelation: ( request: IpcRequestMap['hairuibo:character:relation-update'], ): Promise<IpcResponseMap['hairuibo:character:relation-update']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_RELATION_UPDATE, request); },
  deleteCharacterRelation: ( request: IpcRequestMap['hairuibo:character:relation-delete'], ): Promise<IpcResponseMap['hairuibo:character:relation-delete']> => { return invokeChannel(IPC_CHANNELS.CHARACTER_RELATION_DELETE, request); },
  getStoryProfile: ( request: IpcRequestMap['hairuibo:story:profile-get'], ): Promise<IpcResponseMap['hairuibo:story:profile-get']> => { return invokeChannel(IPC_CHANNELS.STORY_PROFILE_GET, request); },
  setStoryProfile: ( request: IpcRequestMap['hairuibo:story:profile-set'], ): Promise<IpcResponseMap['hairuibo:story:profile-set']> => { return invokeChannel(IPC_CHANNELS.STORY_PROFILE_SET, request); },
  getScenePurpose: ( request: IpcRequestMap['hairuibo:story:scene-purpose-get'], ): Promise<IpcResponseMap['hairuibo:story:scene-purpose-get']> => { return invokeChannel(IPC_CHANNELS.STORY_SCENE_PURPOSE_GET, request); },
  setScenePurpose: ( request: IpcRequestMap['hairuibo:story:scene-purpose-set'], ): Promise<IpcResponseMap['hairuibo:story:scene-purpose-set']> => { return invokeChannel(IPC_CHANNELS.STORY_SCENE_PURPOSE_SET, request); },
  listBeatTitles: ( request: IpcRequestMap['hairuibo:story:beat-title-list'], ): Promise<IpcResponseMap['hairuibo:story:beat-title-list']> => { return invokeChannel(IPC_CHANNELS.STORY_BEAT_TITLE_LIST, request); },
  setBeatTitle: ( request: IpcRequestMap['hairuibo:story:beat-title-set'], ): Promise<IpcResponseMap['hairuibo:story:beat-title-set']> => { return invokeChannel(IPC_CHANNELS.STORY_BEAT_TITLE_SET, request); },
  listStoryCast: ( request: IpcRequestMap['hairuibo:story:cast-list'], ): Promise<IpcResponseMap['hairuibo:story:cast-list']> => { return invokeChannel(IPC_CHANNELS.STORY_CAST_LIST, request); },
  addStoryCastMember: ( request: IpcRequestMap['hairuibo:story:cast-add'], ): Promise<IpcResponseMap['hairuibo:story:cast-add']> => { return invokeChannel(IPC_CHANNELS.STORY_CAST_ADD, request); },
  updateStoryCastMember: ( request: IpcRequestMap['hairuibo:story:cast-update'], ): Promise<IpcResponseMap['hairuibo:story:cast-update']> => { return invokeChannel(IPC_CHANNELS.STORY_CAST_UPDATE, request); },
  removeStoryCastMember: ( request: IpcRequestMap['hairuibo:story:cast-remove'], ): Promise<IpcResponseMap['hairuibo:story:cast-remove']> => { return invokeChannel(IPC_CHANNELS.STORY_CAST_REMOVE, request); },
  listWorks: ( request: IpcRequestMap['hairuibo:work:list'], ): Promise<IpcResponseMap['hairuibo:work:list']> => { return invokeChannel(IPC_CHANNELS.WORK_LIST, request); },
  createWork: ( request: IpcRequestMap['hairuibo:work:create'], ): Promise<IpcResponseMap['hairuibo:work:create']> => { return invokeChannel(IPC_CHANNELS.WORK_CREATE, request); },
  setWorkCategory: ( request: IpcRequestMap['hairuibo:work:set-category'], ): Promise<IpcResponseMap['hairuibo:work:set-category']> => { return invokeChannel(IPC_CHANNELS.WORK_SET_CATEGORY, request); },
  renameWork: ( request: IpcRequestMap['hairuibo:work:rename'], ): Promise<IpcResponseMap['hairuibo:work:rename']> => { return invokeChannel(IPC_CHANNELS.WORK_RENAME, request); },
  checkWorkDelete: ( request: IpcRequestMap['hairuibo:work:delete-check'], ): Promise<IpcResponseMap['hairuibo:work:delete-check']> => { return invokeChannel(IPC_CHANNELS.WORK_DELETE_CHECK, request); },
  bindWorkFolder: ( request: IpcRequestMap['hairuibo:workentry:bind-work'], ): Promise<IpcResponseMap['hairuibo:workentry:bind-work']> => { return invokeChannel(IPC_CHANNELS.WORK_ENTRY_BIND_WORK, request); },
  listWorkEntries: ( request: IpcRequestMap['hairuibo:workentry:list'], ): Promise<IpcResponseMap['hairuibo:workentry:list']> => { return invokeChannel(IPC_CHANNELS.WORK_ENTRY_LIST, request); },
  countWorkEntries: ( request: IpcRequestMap['hairuibo:workentry:counts'], ): Promise<IpcResponseMap['hairuibo:workentry:counts']> => { return invokeChannel(IPC_CHANNELS.WORK_ENTRY_COUNTS, request); },
  getWorkEntry: ( request: IpcRequestMap['hairuibo:workentry:get'], ): Promise<IpcResponseMap['hairuibo:workentry:get']> => { return invokeChannel(IPC_CHANNELS.WORK_ENTRY_GET, request); },
  createWorkEntry: ( request: IpcRequestMap['hairuibo:workentry:create'], ): Promise<IpcResponseMap['hairuibo:workentry:create']> => { return invokeChannel(IPC_CHANNELS.WORK_ENTRY_CREATE, request); },
  updateWorkEntry: ( request: IpcRequestMap['hairuibo:workentry:update'], ): Promise<IpcResponseMap['hairuibo:workentry:update']> => { return invokeChannel(IPC_CHANNELS.WORK_ENTRY_UPDATE, request); },
  deleteWorkEntry: ( request: IpcRequestMap['hairuibo:workentry:delete'], ): Promise<IpcResponseMap['hairuibo:workentry:delete']> => { return invokeChannel(IPC_CHANNELS.WORK_ENTRY_DELETE, request); },
  deleteWork: ( request: IpcRequestMap['hairuibo:work:delete'], ): Promise<IpcResponseMap['hairuibo:work:delete']> => { return invokeChannel(IPC_CHANNELS.WORK_DELETE, request); },
  listWritingWorld: ( request: IpcRequestMap['hairuibo:writing:world-list'], ): Promise<IpcResponseMap['hairuibo:writing:world-list']> => { return invokeChannel(IPC_CHANNELS.WRITING_WORLD_LIST, request); },
  createWritingWorldEntry: ( request: IpcRequestMap['hairuibo:writing:world-create'], ): Promise<IpcResponseMap['hairuibo:writing:world-create']> => { return invokeChannel(IPC_CHANNELS.WRITING_WORLD_CREATE, request); },
  updateWritingWorldEntry: ( request: IpcRequestMap['hairuibo:writing:world-update'], ): Promise<IpcResponseMap['hairuibo:writing:world-update']> => { return invokeChannel(IPC_CHANNELS.WRITING_WORLD_UPDATE, request); },
  deleteWritingWorldEntry: ( request: IpcRequestMap['hairuibo:writing:world-delete'], ): Promise<IpcResponseMap['hairuibo:writing:world-delete']> => { return invokeChannel(IPC_CHANNELS.WRITING_WORLD_DELETE, request); },
  addWritingWorldLink: ( request: IpcRequestMap['hairuibo:writing:world-link-add'], ): Promise<IpcResponseMap['hairuibo:writing:world-link-add']> => { return invokeChannel(IPC_CHANNELS.WRITING_WORLD_LINK_ADD, request); },
  removeWritingWorldLink: ( request: IpcRequestMap['hairuibo:writing:world-link-remove'], ): Promise<IpcResponseMap['hairuibo:writing:world-link-remove']> => { return invokeChannel(IPC_CHANNELS.WRITING_WORLD_LINK_REMOVE, request); },
  listWritingEvents: ( request: IpcRequestMap['hairuibo:writing:event-list'], ): Promise<IpcResponseMap['hairuibo:writing:event-list']> => { return invokeChannel(IPC_CHANNELS.WRITING_EVENT_LIST, request); },
  createWritingEvent: ( request: IpcRequestMap['hairuibo:writing:event-create'], ): Promise<IpcResponseMap['hairuibo:writing:event-create']> => { return invokeChannel(IPC_CHANNELS.WRITING_EVENT_CREATE, request); },
  updateWritingEvent: ( request: IpcRequestMap['hairuibo:writing:event-update'], ): Promise<IpcResponseMap['hairuibo:writing:event-update']> => { return invokeChannel(IPC_CHANNELS.WRITING_EVENT_UPDATE, request); },
  deleteWritingEvent: ( request: IpcRequestMap['hairuibo:writing:event-delete'], ): Promise<IpcResponseMap['hairuibo:writing:event-delete']> => { return invokeChannel(IPC_CHANNELS.WRITING_EVENT_DELETE, request); },
  addWritingEventLink: ( request: IpcRequestMap['hairuibo:writing:event-link-add'], ): Promise<IpcResponseMap['hairuibo:writing:event-link-add']> => { return invokeChannel(IPC_CHANNELS.WRITING_EVENT_LINK_ADD, request); },
  removeWritingEventLink: ( request: IpcRequestMap['hairuibo:writing:event-link-remove'], ): Promise<IpcResponseMap['hairuibo:writing:event-link-remove']> => { return invokeChannel(IPC_CHANNELS.WRITING_EVENT_LINK_REMOVE, request); },
  listWritingArcPoints: ( request: IpcRequestMap['hairuibo:writing:arc-list'], ): Promise<IpcResponseMap['hairuibo:writing:arc-list']> => { return invokeChannel(IPC_CHANNELS.WRITING_ARC_LIST, request); },
  createWritingArcPoint: ( request: IpcRequestMap['hairuibo:writing:arc-create'], ): Promise<IpcResponseMap['hairuibo:writing:arc-create']> => { return invokeChannel(IPC_CHANNELS.WRITING_ARC_CREATE, request); },
  updateWritingArcPoint: ( request: IpcRequestMap['hairuibo:writing:arc-update'], ): Promise<IpcResponseMap['hairuibo:writing:arc-update']> => { return invokeChannel(IPC_CHANNELS.WRITING_ARC_UPDATE, request); },
  deleteWritingArcPoint: ( request: IpcRequestMap['hairuibo:writing:arc-delete'], ): Promise<IpcResponseMap['hairuibo:writing:arc-delete']> => { return invokeChannel(IPC_CHANNELS.WRITING_ARC_DELETE, request); },
  listWritingNotes: ( request: IpcRequestMap['hairuibo:writing:note-list'], ): Promise<IpcResponseMap['hairuibo:writing:note-list']> => { return invokeChannel(IPC_CHANNELS.WRITING_NOTE_LIST, request); },
  createWritingNote: ( request: IpcRequestMap['hairuibo:writing:note-create'], ): Promise<IpcResponseMap['hairuibo:writing:note-create']> => { return invokeChannel(IPC_CHANNELS.WRITING_NOTE_CREATE, request); },
  updateWritingNote: ( request: IpcRequestMap['hairuibo:writing:note-update'], ): Promise<IpcResponseMap['hairuibo:writing:note-update']> => { return invokeChannel(IPC_CHANNELS.WRITING_NOTE_UPDATE, request); },
  deleteWritingNote: ( request: IpcRequestMap['hairuibo:writing:note-delete'], ): Promise<IpcResponseMap['hairuibo:writing:note-delete']> => { return invokeChannel(IPC_CHANNELS.WRITING_NOTE_DELETE, request); },
  attachWritingNoteAsset: ( request: IpcRequestMap['hairuibo:writing:note-attach-asset'], ): Promise<IpcResponseMap['hairuibo:writing:note-attach-asset']> => { return invokeChannel(IPC_CHANNELS.WRITING_NOTE_ATTACH_ASSET, request); },
  detachWritingNoteAsset: ( request: IpcRequestMap['hairuibo:writing:note-detach-asset'], ): Promise<IpcResponseMap['hairuibo:writing:note-detach-asset']> => { return invokeChannel(IPC_CHANNELS.WRITING_NOTE_DETACH_ASSET, request); },
  getWritingOverview: ( request: IpcRequestMap['hairuibo:writing:overview-get'], ): Promise<IpcResponseMap['hairuibo:writing:overview-get']> => { return invokeChannel(IPC_CHANNELS.WRITING_OVERVIEW_GET, request); },
  getWritingWorkspaceState: ( request: IpcRequestMap['hairuibo:workspace:writing-get'], ): Promise<IpcResponseMap['hairuibo:workspace:writing-get']> => { return invokeChannel(IPC_CHANNELS.WORKSPACE_WRITING_GET, request); },
  setWritingWorkspaceState: ( request: IpcRequestMap['hairuibo:workspace:writing-set'], ): Promise<IpcResponseMap['hairuibo:workspace:writing-set']> => { return invokeChannel(IPC_CHANNELS.WORKSPACE_WRITING_SET, request); },
  readAssetVersionBytes: ( request: IpcRequestMap['hairuibo:asset:version-bytes-read'], ): Promise<IpcResponseMap['hairuibo:asset:version-bytes-read']> => { return invokeChannel(IPC_CHANNELS.ASSET_VERSION_BYTES_READ, request); },
  getLibraryOverview: ( request: IpcRequestMap['hairuibo:library:overview'], ): Promise<IpcResponseMap['hairuibo:library:overview']> => { return invokeChannel(IPC_CHANNELS.LIBRARY_OVERVIEW, request); },
  getLibraryCategoryTree: ( request: IpcRequestMap['hairuibo:library:category-tree'], ): Promise<IpcResponseMap['hairuibo:library:category-tree']> => { return invokeChannel(IPC_CHANNELS.LIBRARY_CATEGORY_TREE, request); },
  createLibraryCategory: ( request: IpcRequestMap['hairuibo:library:category-create'], ): Promise<IpcResponseMap['hairuibo:library:category-create']> => { return invokeChannel(IPC_CHANNELS.LIBRARY_CATEGORY_CREATE, request); },
  listLibraryEntries: ( request: IpcRequestMap['hairuibo:library:entry-list'], ): Promise<IpcResponseMap['hairuibo:library:entry-list']> => { return invokeChannel(IPC_CHANNELS.LIBRARY_ENTRY_LIST, request); },
  getLibraryEntry: ( request: IpcRequestMap['hairuibo:library:entry-get'], ): Promise<IpcResponseMap['hairuibo:library:entry-get']> => { return invokeChannel(IPC_CHANNELS.LIBRARY_ENTRY_GET, request); },
  createLibraryEntry: ( request: IpcRequestMap['hairuibo:library:entry-create'], ): Promise<IpcResponseMap['hairuibo:library:entry-create']> => { return invokeChannel(IPC_CHANNELS.LIBRARY_ENTRY_CREATE, request); },
  updateLibraryEntry: ( request: IpcRequestMap['hairuibo:library:entry-update'], ): Promise<IpcResponseMap['hairuibo:library:entry-update']> => { return invokeChannel(IPC_CHANNELS.LIBRARY_ENTRY_UPDATE, request); },
  setLibraryEntryCategory: ( request: IpcRequestMap['hairuibo:library:entry-set-category'], ): Promise<IpcResponseMap['hairuibo:library:entry-set-category']> => { return invokeChannel(IPC_CHANNELS.LIBRARY_ENTRY_SET_CATEGORY, request); },
  facsKnowledgeGetStatus: (): Promise<IpcResponseMap['hairuibo:facsknowledge:get-status']> => { return invokeChannel(IPC_CHANNELS.FACS_KNOWLEDGE_GET_STATUS); },
  facsKnowledgeSearch: ( request: FacsKnowledgeSearchRequest, ): Promise<IpcResponseMap['hairuibo:facsknowledge:search']> => { return invokeChannel(IPC_CHANNELS.FACS_KNOWLEDGE_SEARCH, request); },
  facsKnowledgeGetAnatomy: ( request: FacsKnowledgeAuRequest, ): Promise<IpcResponseMap['hairuibo:facsknowledge:get-anatomy']> => { return invokeChannel(IPC_CHANNELS.FACS_KNOWLEDGE_GET_ANATOMY, request); },
  facsKnowledgeGetBuiltInExpression: ( request: FacsKnowledgeExpressionIdRequest, ): Promise<IpcResponseMap['hairuibo:facsknowledge:get-builtin-expression']> => { return invokeChannel(IPC_CHANNELS.FACS_KNOWLEDGE_GET_BUILTIN_EXPRESSION, request); },
  facsKnowledgeListBuiltInExpressions: ( request: FacsKnowledgeListBuiltInExpressionsRequest, ): Promise<IpcResponseMap['hairuibo:facsknowledge:list-builtin-expressions']> => { return invokeChannel(IPC_CHANNELS.FACS_KNOWLEDGE_LIST_BUILTIN_EXPRESSIONS, request); },
  expressionAuthoringLoad: ( request: LoadExpressionDraftRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:expression-authoring-load']> => { return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_AUTHORING_LOAD, request); },
  expressionAuthoringSave: ( request: SaveExpressionDraftRequest, ): Promise<IpcResponseMap['hairuibo:dbentry:expression-authoring-save']> => { return invokeChannel(IPC_CHANNELS.DB_EXPRESSION_AUTHORING_SAVE, request); },
  copyCharacterState: (request: CharacterStateCopyRequest): Promise<IpcResponseMap['hairuibo:character:state-copy']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_STATE_COPY, request);
  },
  setDefaultCharacterState: (request: CharacterStateSetDefaultRequest): Promise<IpcResponseMap['hairuibo:character:state-set-default']> => {
    return invokeChannel(IPC_CHANNELS.CHARACTER_STATE_SET_DEFAULT, request);
  },
  getAct: (request: StoryActGetRequest): Promise<IpcResponseMap['hairuibo:story:act-get']> => {
    return invokeChannel(IPC_CHANNELS.STORY_ACT_GET, request);
  },
  workScopeGetEntryWithAssetRefs: (request: WorkScopeGetEntryWithAssetRefsRequest): Promise<IpcResponseMap['hairuibo:dbentry:workscope-get-entry-with-asset-refs']> => {
    return invokeChannel(IPC_CHANNELS.WORKSCOPE_GET_ENTRY_WITH_ASSET_REFS, request);
  },
  getSeriesBible: (request: SeriesBibleGetRequest): Promise<IpcResponseMap['hairuibo:series:get']> => {
    return invokeChannel(SERIES_BIBLE_CHANNELS.GET, request);
  },
  saveSeriesBible: (request: SeriesBibleSaveRequest): Promise<IpcResponseMap['hairuibo:series:save']> => {
    return invokeChannel(SERIES_BIBLE_CHANNELS.SAVE, request);
  },
  materializeSeriesParts: (request: SeriesBibleMaterializePartsRequest): Promise<IpcResponseMap['hairuibo:series:materialize-parts']> => {
    return invokeChannel(SERIES_BIBLE_CHANNELS.MATERIALIZE_PARTS, request);
  },
} as const;
contextBridge.exposeInMainWorld('hairuiboAPI', hairuiboAPI);
contextBridge.exposeInMainWorld('hairuiboWindow', createWindowControlsApi());
contextBridge.exposeInMainWorld('hairuiboPreferences', createAppPreferencesApi());
export type HairuiboAPI = typeof hairuiboAPI;
