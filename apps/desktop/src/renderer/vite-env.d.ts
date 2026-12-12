/// <reference types="vite/client" />

// CSS module type declarations
declare module '*.css' {
  const content: string;
  export default content;
}

/** One Preload call typed from the sealed IPC contract: request and response come from the channel name. */
type HairuiboCall<
  TChannel extends keyof import('@hairuibo/ipc-contracts').IpcRequestMap &
    keyof import('@hairuibo/ipc-contracts').IpcResponseMap,
> = (
  request: import('@hairuibo/ipc-contracts').IpcRequestMap[TChannel],
) => Promise<import('@hairuibo/ipc-contracts').IpcResponseMap[TChannel]>;

/** One AI-settings Preload call, typed from the sealed IPC contract (Pre-M14 G-03). */
type HairuiboSettingsCall<
  TChannel extends keyof import('@hairuibo/ipc-contracts').SettingsIpcRequestMap,
> = (
  request: import('@hairuibo/ipc-contracts').SettingsIpcRequestMap[TChannel],
) => Promise<import('@hairuibo/ipc-contracts').SettingsIpcResponseMap[TChannel]>;

/**
 * Type declaration for the preload-exposed API (window.hairuiboAPI)
 *
 * A36: Declares the subset of methods used by the renderer.
 * Full type is exported from preload as HairuiboAPI.
 * For the complete API surface, see apps/desktop/src/preload/index.ts
 */
interface Window {
  hairuiboTeam?: import('../shared/team').TeamApi;
  hairuiboCodex?: import('../shared/codex').HairuiboCodexApi;
  hairuiboGemini?: import('../shared/codex').HairuiboCodexApi;
  hairuiboOllama?: import('../shared/codex').HairuiboCodexApi;
  hairuiboAgent?: import('../shared/agent').HairuiboAgentApi;
  hairuiboExchange?: import('../shared/gemini-exchange').HairuiboExchangeApi;
  /** Application preferences shared by every project; absent outside the Electron preload. */
  hairuiboPreferences?: import('../shared/app-preferences').HairuiboPreferencesApi;
  /** Frameless-window controls; absent outside the Electron preload (plain browser, component tests). */
  hairuiboWindow?: import('../shared/window-controls').HairuiboWindowApi;
  hairuiboAPI: HairuiboWritingApi &
    HairuiboCharacterApi &
    HairuiboDatabaseApi & {
      readModelAsset: (
        request: import('@hairuibo/ipc-contracts').AssetReadModelRequest,
      ) => Promise<import('@hairuibo/ipc-contracts').AssetReadModelResponse>;
      getCurrentProjectId: () => Promise<string | null>;
      listAssets: (
        request: import('@hairuibo/ipc-contracts').AssetListRequest,
      ) => Promise<import('@hairuibo/ipc-contracts').AssetListResponse>;
      promptWorkspace: import('@hairuibo/ipc-contracts').PromptWorkspaceApi;
      referenceLibrary: import('@hairuibo/ipc-contracts').ReferenceLibraryApi;
      portfolio: import('@hairuibo/ipc-contracts').PortfolioApi;
      workflow: import('@hairuibo/ipc-contracts').WorkflowApi;
      comfyui: import('@hairuibo/ipc-contracts').ComfyUiApi;
      tela?: import('@hairuibo/ipc-contracts').TelaApi;
      seriesBible?: import('@hairuibo/ipc-contracts').SeriesBibleApi;
      getSeriesBible?: HairuiboCall<'hairuibo:series:get'>;
      saveSeriesBible?: HairuiboCall<'hairuibo:series:save'>;
      materializeSeriesParts?: HairuiboCall<'hairuibo:series:materialize-parts'>;
      execution: import('@hairuibo/ipc-contracts').ExecutionApi;
      getStory: (
        request: import('@hairuibo/ipc-contracts').StoryGetRequest,
      ) => Promise<import('@hairuibo/ipc-contracts').StoryGetResponse>;
      listActs: (
        request: import('@hairuibo/ipc-contracts').StoryActListRequest,
      ) => Promise<import('@hairuibo/ipc-contracts').StoryActListResponse>;
      // App
      getAppVersion: () => Promise<import('@hairuibo/shared-types').AppVersionInfo>;
      // Project entry (Pre-M14 G-02): no filesystem path crosses the bridge
      /** Pre-M14 G-05: the main process opens the native file dialog; the Renderer never sends a path. */
      importAsset: HairuiboCall<'hairuibo:asset:import'>;
      getAsset: HairuiboCall<'hairuibo:asset:get'>;
      listAssetReferences: HairuiboCall<'hairuibo:asset:list-references'>;
      updateAsset: HairuiboCall<'hairuibo:asset:update'>;
      /** Exact bytes of one AssetVersion (CR-01): how an imported picture is shown without any file path. */
      readAssetVersionBytes: HairuiboCall<'hairuibo:asset:version-bytes-read'>;
      getCurrentProjectContext: () => Promise<
        import('@hairuibo/ipc-contracts').ProjectContextResponse | null
      >;
      listRecentProjects: HairuiboCall<'hairuibo:project:list-recent'>;
      openProject: HairuiboCall<'hairuibo:project:open'>;
      listProjects: (
        request: import('@hairuibo/ipc-contracts').ProjectListRequest,
      ) => Promise<import('@hairuibo/ipc-contracts').ProjectListResponse>;
      listProjectWorks: (
        request: import('@hairuibo/ipc-contracts').ProjectListWorksRequest,
      ) => Promise<import('@hairuibo/ipc-contracts').ProjectListWorksResponse>;
      openProjectById: (
        request: import('@hairuibo/ipc-contracts').ProjectOpenByIdRequest,
      ) => Promise<import('@hairuibo/ipc-contracts').ProjectOpenByIdResponse>;
      createProjectWithDialog: (
        request: import('@hairuibo/ipc-contracts').ProjectCreateWithDialogRequest,
      ) => Promise<import('@hairuibo/ipc-contracts').ProjectCreateWithDialogResponse>;
      closeProject: () => Promise<void>;
      // AI settings (Pre-M14 G-03): write-only credentials, Prompt API and Video API providers
      getPromptApiConfig: HairuiboSettingsCall<'hairuibo:settings:prompt-api-get'>;
      savePromptApiConfig: HairuiboSettingsCall<'hairuibo:settings:prompt-api-save'>;
      clearPromptApiConfig: HairuiboSettingsCall<'hairuibo:settings:prompt-api-clear'>;
      listAiProviders: HairuiboSettingsCall<'hairuibo:settings:provider-list'>;
      saveAiVideoProvider: HairuiboSettingsCall<'hairuibo:settings:provider-save'>;
      setAiProviderEnabled: HairuiboSettingsCall<'hairuibo:settings:provider-set-enabled'>;
      setAiDefaultVideoProvider: HairuiboSettingsCall<'hairuibo:settings:provider-set-default'>;
      deleteAiProvider: HairuiboSettingsCall<'hairuibo:settings:provider-delete'>;
      testAiProvider: HairuiboSettingsCall<'hairuibo:settings:provider-test'>;
      listAiModels: HairuiboSettingsCall<'hairuibo:settings:model-list'>;
      saveAiModel: HairuiboSettingsCall<'hairuibo:settings:model-save'>;
      setAiModelEnabled: HairuiboSettingsCall<'hairuibo:settings:model-set-enabled'>;
      setAiDefaultModel: HairuiboSettingsCall<'hairuibo:settings:model-set-default'>;
      deleteAiModel: HairuiboSettingsCall<'hairuibo:settings:model-delete'>;
      setAiCredential: HairuiboSettingsCall<'hairuibo:settings:credential-set'>;
      clearAiCredential: HairuiboSettingsCall<'hairuibo:settings:credential-clear'>;
      getAiCredentialStatus: HairuiboSettingsCall<'hairuibo:settings:credential-status'>;
      getSecureStorageStatus: HairuiboSettingsCall<'hairuibo:settings:secure-storage-status'>;
      // Database Entry
      listDbEntries: (
        request: import('@hairuibo/ipc-contracts').DbEntryListRequest,
      ) => Promise<import('@hairuibo/ipc-contracts').DbEntryListResponse>;
      getDbEntry: (
        request: import('@hairuibo/ipc-contracts').DbEntryGetRequest,
      ) => Promise<import('@hairuibo/shared-types').DatabaseEntry>;
      // Expression
      listExpressions: (
        request: import('@hairuibo/ipc-contracts').ExpressionListRequest,
      ) => Promise<readonly import('@hairuibo/shared-types').Expression[]>;
      deleteExpression: (
        request: import('@hairuibo/ipc-contracts').ExpressionDeleteRequest,
      ) => Promise<void>;
      // Action
      listActions: (
        request: import('@hairuibo/ipc-contracts').ActionListRequest,
      ) => Promise<readonly import('@hairuibo/shared-types').Action[]>;
      // Dialogue
      listDialogueCases: (
        request: import('@hairuibo/ipc-contracts').DialogueCaseListRequest,
      ) => Promise<readonly import('@hairuibo/shared-types').DialogueCase[]>;
      // Location
      listLocations: (
        request: import('@hairuibo/ipc-contracts').LocationListRequest,
      ) => Promise<{ readonly records: readonly unknown[]; readonly total: number }>;
      getLocation: (
        request: import('@hairuibo/ipc-contracts').LocationGetRequest,
      ) => Promise<unknown>;
      // FACS Authoring (AUTHORING-A)
      expressionAuthoringLoad: (
        request: import('@hairuibo/ipc-contracts').LoadExpressionDraftRequest,
      ) => Promise<
        import('@hairuibo/ipc-contracts').IpcResponseMap['hairuibo:dbentry:expression-authoring-load']
      >;
      expressionAuthoringSave: (
        request: import('@hairuibo/ipc-contracts').SaveExpressionDraftRequest,
      ) => Promise<
        import('@hairuibo/ipc-contracts').IpcResponseMap['hairuibo:dbentry:expression-authoring-save']
      >;
      // FACS Knowledge (read-only; IMPLEMENT-E)
      facsKnowledgeGetStatus: () => Promise<
        import('@hairuibo/ipc-contracts').IpcResponseMap['hairuibo:facsknowledge:get-status']
      >;
      facsKnowledgeSearch: (
        request: import('@hairuibo/ipc-contracts').FacsKnowledgeSearchRequest,
      ) => Promise<
        import('@hairuibo/ipc-contracts').IpcResponseMap['hairuibo:facsknowledge:search']
      >;
      facsKnowledgeGetFacial: (
        request: import('@hairuibo/ipc-contracts').FacsKnowledgeAuRequest,
      ) => Promise<
        import('@hairuibo/ipc-contracts').IpcResponseMap['hairuibo:facsknowledge:get-facial-knowledge']
      >;
      facsKnowledgeGetAnatomy: (
        request: import('@hairuibo/ipc-contracts').FacsKnowledgeAuRequest,
      ) => Promise<
        import('@hairuibo/ipc-contracts').IpcResponseMap['hairuibo:facsknowledge:get-anatomy']
      >;
      facsKnowledgeGetBuiltInExpression: (
        request: import('@hairuibo/ipc-contracts').FacsKnowledgeExpressionIdRequest,
      ) => Promise<
        import('@hairuibo/ipc-contracts').IpcResponseMap['hairuibo:facsknowledge:get-builtin-expression']
      >;
      facsKnowledgeListBuiltInExpressions: (
        request: import('@hairuibo/ipc-contracts').FacsKnowledgeListBuiltInExpressionsRequest,
      ) => Promise<
        import('@hairuibo/ipc-contracts').IpcResponseMap['hairuibo:facsknowledge:list-builtin-expressions']
      >;
      facsKnowledgeGetPerformanceProfile: (
        request: import('@hairuibo/ipc-contracts').FacsKnowledgePerformanceProfileRequest,
      ) => Promise<
        import('@hairuibo/ipc-contracts').IpcResponseMap['hairuibo:facsknowledge:get-performance-profile']
      >;
      facsKnowledgeResolvePerformance: (
        request: import('@hairuibo/ipc-contracts').FacsKnowledgeResolveRequest,
      ) => Promise<
        import('@hairuibo/ipc-contracts').IpcResponseMap['hairuibo:facsknowledge:resolve-performance']
      >;
      facsKnowledgeGetRuntimeCapability: (
        request: import('@hairuibo/ipc-contracts').FacsKnowledgeRuntimeCapabilityRequest,
      ) => Promise<
        import('@hairuibo/ipc-contracts').IpcResponseMap['hairuibo:facsknowledge:get-runtime-capability']
      >;
      facsKnowledgeGetProvenanceSummary: (
        request: import('@hairuibo/ipc-contracts').FacsKnowledgeProvenanceRequest,
      ) => Promise<
        import('@hairuibo/ipc-contracts').IpcResponseMap['hairuibo:facsknowledge:get-provenance-summary']
      >;
    };
}
