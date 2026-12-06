/**
 * 工作流 state shared by U2 and U3: one `WorkflowStore` per open-project session (it holds the
 * selected source, the template choice, the check and the records, all read through the typed
 * Preload workflow service), the page selected in U2, the details of the saved templates, and what
 * happened to the last export request. The store never keeps project facts in device storage.
 */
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
import type { WorkflowViewId } from './workflow-view';
import { WorkflowStore } from './workflow-store';
import type { WorkflowUiState } from './workflow-store';

export type InspectionEntry = WorkflowTemplateInspection | 'failed';
export type TaskSection = 'overview' | 'activity' | 'execution' | 'mcp';
export type McpFilter = 'all' | 'changes' | 'failed';

export interface WorkflowValue {
  readonly preparation: ReturnType<typeof useVideoPreparation>;
  readonly store: WorkflowStore;
  readonly state: WorkflowUiState;
  readonly view: WorkflowViewId;
  readonly setView: (view: WorkflowViewId) => void;
  readonly taskSection: TaskSection;
  readonly setTaskSection: (section: TaskSection) => void;
  readonly mcpFilter: McpFilter;
  readonly setMcpFilter: (filter: McpFilter) => void;
  readonly readOnly: boolean;
  readonly project: ModuleProviderProps['project'];
  readonly active: boolean;
  readonly navigate: (target: ShellModuleId, subRoute?: string | null) => void;
  /** Details of the saved templates by `id@version`; `failed` when they could not be read. */
  readonly inspections: Readonly<Record<string, InspectionEntry>>;
  /** True after an export whose folder choice was cancelled (nothing was written). */
  readonly cancelled: boolean;
  readonly runExport: () => Promise<void>;
  readonly modelName: (id: string) => string;
}

const WorkflowContext = createContext<WorkflowValue | null>(null);

export const inspectionKey = (template: {
  readonly id: string;
  readonly version: number;
}): string => `${template.id}@${template.version}`;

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
  const requestedView = VIEW_ROWS.find((row) => row.id === subRoute)?.id;
  const [view, setViewState] = useState<WorkflowViewId>(requestedView ?? 'assistant');
  const [taskSection, setTaskSection] = useState<TaskSection>('overview');
  const [mcpFilter, setMcpFilter] = useState<McpFilter>('changes');
  const [inspections, setInspections] = useState<Readonly<Record<string, InspectionEntry>>>({});
  const [cancelled, setCancelled] = useState(false);
  const asked = useRef(new Set<string>());
  const initializedTools = useRef<WorkflowStore | null>(null);
  const toolsActive = active && (view === 'export' || view === 'tpl' || view === 'rec');
  const preparation = useVideoPreparation(project, active && (view === 'assistant' || view === 'tasks'));
  const storyId = preparation.selectedWorkId ?? preparation.work?.id;
  useLayoutEffect(() => {
    if (active && project) publishWorkflowPage(project.projectId, storyId);
  }, [active, project, storyId]);


  useEffect(() => {
    if (requestedView) setViewState(requestedView);
  }, [requestedView]);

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

  // The card of every saved template says whether it can be used for an export; that comes from
  // the template's own inspection, read once per version.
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

  // A new source, template, model or check makes a remembered cancellation meaningless.
  useEffect(() => {
    setCancelled(false);
  }, [state.check, state.source, state.templateIds, state.strategy]);

  const setView = useCallback(
    (next: WorkflowViewId) => {
      setViewState(next);
      if (next === 'rec') void store.records();
    },
    [store],
  );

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
    ],
  );
  return <WorkflowContext.Provider value={value}>{children}</WorkflowContext.Provider>;
}

export function useWorkflow(): WorkflowValue {
  const value = useContext(WorkflowContext);
  if (!value) throw new Error('useWorkflow must be used inside WorkflowProvider');
  return value;
}
