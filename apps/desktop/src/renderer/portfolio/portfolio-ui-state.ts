import type {
  PortfolioApi,
  PortfolioLoadView,
  PortfolioSegmentView,
  PromptModelOptions,
  PromptWorkspaceApi,
  ProjectContextResponse,
  RecentProjectEntryResponse,
  ProjectListRecentRequest,
  ProjectOpenRequest,
  ProjectListWorksRequest,
  ProjectListWorksResponse,
  ProjectWorkEntry,
  WorkCreateRequest,
  WorkDto,
  IpcResponseMap,
} from '@hairuibo/ipc-contracts';
import type { PortfolioWorkspaceState } from '@hairuibo/portfolio-domain';
import type {
  PersistedPortfolioProduction,
  PersistedPortfolioDraft,
} from '@hairuibo/portfolio-production';
export interface PortfolioPageApi {
  portfolio: PortfolioApi;
  promptWorkspace: Pick<PromptWorkspaceApi, 'MODEL_OPTIONS'> &
    Partial<Pick<PromptWorkspaceApi, 'LOAD' | 'CLEAR_VERSIONS'>>;
  getCurrentProjectContext(): Promise<ProjectContextResponse | null>;
  listRecentProjects(
    request: ProjectListRecentRequest,
  ): Promise<IpcResponseMap['hairuibo:project:list-recent']>;
  openProject(request: ProjectOpenRequest): Promise<IpcResponseMap['hairuibo:project:open']>;
  /** Works of the other registered projects (read-only); absent in hosts without the bridge. */
  listProjectWorks?(request: ProjectListWorksRequest): Promise<ProjectListWorksResponse>;
  /** The one work-creation entry (`work:create`); absent in hosts without the bridge. */
  createWork?(request: WorkCreateRequest): Promise<WorkDto>;
}
export interface PortfolioUiState {
  project: ProjectContextResponse | null;
  recent: RecentProjectEntryResponse[];
  production: PersistedPortfolioProduction | null;
  sources: PortfolioLoadView['sources'] | null;
  /** Works of the other internal projects, listed next to the open project's own works. */
  otherWorks: readonly ProjectWorkEntry[];
  /** How many other projects' works could not be read right now. */
  otherUnreadable: number;
  navigation: PortfolioWorkspaceState | null;
  segmentView: PortfolioSegmentView | null;
  draft: PersistedPortfolioDraft | null;
  models: PromptModelOptions | null;
  busy: boolean;
  saveStatus: 'idle' | 'saving' | 'saved' | 'error';
  error: string | null;
}
export function emptyPortfolioUi(): PortfolioUiState {
  return {
    project: null,
    recent: [],
    production: null,
    sources: null,
    otherWorks: [],
    otherUnreadable: 0,
    navigation: null,
    segmentView: null,
    draft: null,
    models: null,
    busy: false,
    saveStatus: 'idle',
    error: null,
  };
}
export function selectedPortfolioScope(
  state: PortfolioUiState,
): import('@hairuibo/ipc-contracts').PortfolioSegmentSelection | null {
  const nav = state.navigation;
  return nav?.workId && nav.actOrEpisodeId && nav.selectedSegmentId
    ? { workId: nav.workId, actOrEpisodeId: nav.actOrEpisodeId, segmentId: nav.selectedSegmentId }
    : null;
}
