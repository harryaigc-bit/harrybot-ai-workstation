import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { WorkflowTemplateInspection } from '@hairuibo/ipc-contracts';
import type { ModuleProviderProps, ShellModuleId } from '../shell/shell-types';
import { publishWorkflowPage } from '../codex/page-context';
import { useVideoPreparation } from './use-video-preparation';
import { EXPORT_MODELS, VIEW_ROWS } from './workflow-view';
import type { AnyWorkflowViewId, WorkflowViewId } from './workflow-view';
import { WorkflowStore } from './workflow-store';
import type { WorkflowUiState } from './workflow-store';

export type InspectionEntry = WorkflowTemplateInspection | 'failed';
export type TaskSection = 'sop' | 'mcp' | 'overview' | 'activity' | 'execution';
export type ProductionTab = 'preparation' | 'activity' | 'execution';
export type ResourcesTab = 'settings' | 'colab';
export type ComfyWorkflowTab = 'export' | 'tpl' | 'rec';
export type McpFilter = 'all' | 'changes' | 'reported' | 'failed';

export interface WorkflowValue {
  readonly preparation: ReturnType<typeof useVideoPreparation>;
  readonly store: WorkflowStore;
  readonly state: WorkflowUiState;
  readonly view: WorkflowViewId;
  readonly setView: (view: AnyWorkflowViewId) => void;
  readonly productionTab: ProductionTab;
  readonly setProductionTab: (tab: ProductionTab) => void;
  readonly resourcesTab: ResourcesTab;
  readonly setResourcesTab: (tab: ResourcesTab) => void;
  readonly comfyTab: ComfyWorkflowTab;
  readonly setComfyTab: (tab: ComfyWorkflowTab) => void;
  readonly selectedSopStageId: string | null;
  readonly setSelectedSopStageId: (stageId: string | null) => void;
  readonly focusedSceneId: string | null;
  readonly scrollToScene: (sceneId: string) => void;
  readonly computeOpen: boolean;
  readonly setComputeOpen: (open: boolean) => void;
  readonly taskSection: TaskSection;
  readonly setTaskSection: (section: TaskSection) => void;
  readonly mcpFilter: McpFilter;
  readonly setMcpFilter: (filter: McpFilter) => void;
  readonly readOnly: boolean;
  readonly project: ModuleProviderProps['project'];
  readonly active: boolean;
  readonly navigate: (target: ShellModuleId, subRoute?: string | null) => void;
  readonly inspections: Readonly<Record<string, InspectionEntry>>;
  readonly cancelled: boolean;
  readonly runExport: () => Promise<void>;
  readonly modelName: (id: string) => string;
}

const WorkflowContext = createContext<WorkflowValue | null>(null);

export const inspectionKey = (template: {
  readonly id: string;
  readonly version: number;
}): string => `${template.id}@${template.version}`;

function resolveRoute(subRoute: string | null | undefined): {
  view: WorkflowViewId;
  comfyTab?: ComfyWorkflowTab;
  redirectSettings?: string;
} | null {
  if (!subRoute) return null;
  const direct = VIEW_ROWS.find((row) => row.id === subRoute)?.id;
  if (direct) return { view: direct };
  switch (subRoute) {
    case 'assistant':
    case 'overview':
      return { view: 'overview' };
    case 'mcp-log':
    case 'production':
    case 'tasks':
      return { view: 'stream' };
    case 'resources':
    case 'assistant-settings':
    case 'colab':
      return { view: 'overview', redirectSettings: 's-api' };
    case 'export':
    case 'tpl':
    case 'rec':
      return { view: 'comfy', comfyTab: subRoute };
    default:
      return null;
  }
}

export function WorkflowProvider({
  project,
  readOnly,
  active,
  subRoute,
  navigate,
  children,
}: ModuleProviderProps): React.ReactElement {
  const sessionId = project?.sessionId ?? null;
  const store = useMemo(() => new WorkflowStore(window.hairuiboAPI), [sessionId]);
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const initialRoute = resolveRoute(subRoute);
  const [view, setViewState] = useState<WorkflowViewId>(initialRoute?.view ?? 'overview');
  const [productionTab, setProductionTab] = useState<ProductionTab>('preparation');
  const [resourcesTab, setResourcesTab] = useState<ResourcesTab>('settings');
  const [comfyTab, setComfyTabState] = useState<ComfyWorkflowTab>(
    initialRoute?.comfyTab ?? 'export',
  );
  const [selectedSopStageId, setSelectedSopStageId] = useState<string | null>(null);
  const [focusedSceneId, setFocusedSceneId] = useState<string | null>(null);
  const [computeOpen, setComputeOpen] = useState(false);
  const [mcpFilter, setMcpFilter] = useState<McpFilter>('all');
  const [inspections, setInspections] = useState<Readonly<Record<string, InspectionEntry>>>({});
  const [cancelled, setCancelled] = useState(false);
  const asked = useRef(new Set<string>());
  const initializedTools = useRef<WorkflowStore | null>(null);
  const toolsActive = active && view === 'comfy';
  const preparation = useVideoPreparation(project, active);
  const storyId = preparation.selectedWorkId ?? preparation.work?.id;

  useLayoutEffect(() => {
    if (active && project) publishWorkflowPage(project.projectId, storyId);
  }, [active, project, storyId]);

  useEffect(() => {
    setSelectedSopStageId(null);
    setFocusedSceneId(null);
  }, [preparation.work?.id]);

  useEffect(() => {
    const resolved = resolveRoute(subRoute);
    if (!resolved) return;
    if (resolved.redirectSettings) {
      navigate('settings', resolved.redirectSettings);
      return;
    }
    setViewState(resolved.view);
    if (resolved.comfyTab) setComfyTabState(resolved.comfyTab);
  }, [subRoute, navigate]);

  useEffect(() => {
    asked.current = new Set();
    setInspections({});
    setCancelled(false);
    return () => {
      initializedTools.current = null;
      store.dispose();
    };
  }, [store]);

  useEffect(() => {
    if (!toolsActive) return;
    if (initializedTools.current !== store) {
      initializedTools.current = store;
      void store.init();
      return;
    }
    void store.refreshSession().then(() => store.refreshContext());
  }, [toolsActive, store]);

  useEffect(() => {
    const focus = (): void => {
      if (toolsActive) void store.refreshSession();
    };
    window.addEventListener('focus', focus);
    return () => window.removeEventListener('focus', focus);
  }, [toolsActive, store]);

  const templates = state.context?.templates;
  useEffect(() => {
    for (const template of templates ?? []) {
      const key = inspectionKey(template);
      if (asked.current.has(key)) continue;
      asked.current.add(key);
      store.inspectQuietly(template.id).then(
        (inspection) => setInspections((previous) => ({ ...previous, [key]: inspection })),
        () => setInspections((previous) => ({ ...previous, [key]: 'failed' })),
      );
    }
  }, [templates, store]);

  useEffect(() => {
    setCancelled(false);
  }, [state.check, state.source, state.templateIds, state.strategy]);

  const setComfyTab = useCallback(
    (tab: ComfyWorkflowTab) => {
      setComfyTabState(tab);
      if (tab === 'rec') void store.records();
    },
    [store],
  );

  const setView = useCallback(
    (next: AnyWorkflowViewId) => {
      if (next === 'resources' || next === 'assistant-settings') {
        navigate('settings', 's-api');
        return;
      }
      if (next === 'colab') {
        setComputeOpen(true);
        return;
      }
      const resolved = resolveRoute(next);
      if (!resolved) return;
      setViewState(resolved.view);
      if (resolved.comfyTab) setComfyTab(resolved.comfyTab);
      else if (resolved.view === 'comfy' && comfyTab === 'rec') void store.records();
    },
    [comfyTab, navigate, setComfyTab, store],
  );

  const scrollToScene = useCallback((sceneId: string) => {
    setViewState('overview');
    setFocusedSceneId(sceneId);
  }, []);

  const taskSection: TaskSection =
    view === 'overview'
      ? 'sop'
      : productionTab === 'activity'
        ? 'activity'
        : productionTab === 'execution'
          ? 'execution'
          : 'mcp';

  const setTaskSection = useCallback((section: TaskSection) => {
    if (section === 'sop') setViewState('overview');
    else {
      setViewState('stream');
      if (section === 'activity' || section === 'execution') {
        setProductionTab(section);
      }
    }
  }, []);

  const runExport = useCallback(async () => {
    setCancelled(false);
    await store.export();
    const after = store.getState();
    if (after.completed === null && after.error === null && after.status === 'IDLE') {
      setCancelled(true);
    }
  }, [store]);

  const modelName = useCallback(
    (id: string): string =>
      EXPORT_MODELS.find((model) => model.id === id)?.label ??
      store.getState().context?.models.find((model) => model.id === id)?.name ??
      id,
    [store],
  );

  const value = useMemo<WorkflowValue>(
    () => ({
      preparation,
      store,
      state,
      view,
      setView,
      productionTab,
      setProductionTab,
      resourcesTab,
      setResourcesTab,
      comfyTab,
      setComfyTab,
      selectedSopStageId,
      setSelectedSopStageId,
      focusedSceneId,
      scrollToScene,
      computeOpen,
      setComputeOpen,
      taskSection,
      setTaskSection,
      mcpFilter,
      setMcpFilter,
      readOnly,
      project,
      active,
      navigate,
      inspections,
      cancelled,
      runExport,
      modelName,
    }),
    [
      preparation,
      store,
      state,
      view,
      setView,
      productionTab,
      resourcesTab,
      comfyTab,
      setComfyTab,
      selectedSopStageId,
      focusedSceneId,
      scrollToScene,
      computeOpen,
      taskSection,
      setTaskSection,
      mcpFilter,
      readOnly,
      project,
      active,
      navigate,
      inspections,
      cancelled,
      runExport,
      modelName,
    ],
  );
  return <WorkflowContext.Provider value={value}>{children}</WorkflowContext.Provider>;
}

export function useWorkflow(): WorkflowValue {
  const value = useContext(WorkflowContext);
  if (!value) throw new Error('useWorkflow must be used within WorkflowProvider');
  return value;
}
