import type {
  PortfolioApi,
  PromptWorkspaceApi,
  PromptWorkspaceDraft,
  PromptWorkspaceView,
  PromptModelOptions,
  PromptSourceOptions,
  ProjectContextResponse,
  RecentProjectEntryResponse,
  ProjectListRecentRequest,
  ProjectOpenRequest,
  IpcResponseMap,
} from '@hairuibo/ipc-contracts';
export interface PromptPageApi {
  promptWorkspace: PromptWorkspaceApi;
  portfolio?: PortfolioApi;
  getCurrentProjectContext(): Promise<ProjectContextResponse | null>;
  listRecentProjects(
    request: ProjectListRecentRequest,
  ): Promise<IpcResponseMap['hairuibo:project:list-recent']>;
  openProject(request: ProjectOpenRequest): Promise<IpcResponseMap['hairuibo:project:open']>;
}
export interface PromptCallLogLine {
  at: string;
  level: 'info' | 'ok' | 'error';
  text: string;
}
export interface PromptCallLogState {
  status: 'idle' | 'running' | 'done' | 'failed' | 'cancelled';
  lines: PromptCallLogLine[];
}
export interface PromptUiState {
  project: ProjectContextResponse | null;
  recent: RecentProjectEntryResponse[];
  view: PromptWorkspaceView | null;
  draft: PromptWorkspaceDraft | null;
  models: PromptModelOptions | null;
  sources: PromptSourceOptions | null;
  planningModelId: string;
  targetModelProfileId: string;
  selectedVersionId: string;
  busy: boolean;
  dirty: boolean;
  error: string | null;
  notice: string | null;
  callLog: PromptCallLogState;
  activeSegment: number;
}
export function draftFromView(view: PromptWorkspaceView): PromptWorkspaceDraft {
  const state = view.state;
  return structuredClone({
    configuration: state.configuration,
    selection: state.selection,
    input: state.input,
    controls: state.controls,
    assetSelections: state.assetSelections ?? [],
    materialPlacements: state.materialPlacements ?? [],
  });
}
export function compilationOnlyChange(
  previous: PromptWorkspaceDraft,
  next: PromptWorkspaceDraft,
): boolean {
  const source = (draft: PromptWorkspaceDraft): unknown => ({
    ...draft,
    configuration: {
      creativeProfile: draft.configuration.creativeProfile,
      generationMode: draft.configuration.generationMode,
      professionalLevel: draft.configuration.professionalLevel,
      tokenMode: draft.configuration.tokenMode,
      outputLanguages: draft.configuration.outputLanguages,
    },
  });
  return JSON.stringify(source(previous)) === JSON.stringify(source(next));
}
