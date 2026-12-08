import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  WorkCategoryDto,
  WorkDto,
  WritingWorkspacePatchDto,
  WritingWorkspaceStateDto,
} from '@hairuibo/ipc-contracts';
import { describeIpcError } from '../shell/ipc-error';
import type { ModuleProviderProps } from '../shell/shell-types';
import { shellFocus } from '../shell/shell-focus';
import { emitStructureChanged, onStructureChanged } from '../shell/structure-events';
import { workOfRoute } from '../portfolio/overview/jump-to-writing';
import { applyWorkspacePatch } from './workspace-patch';
import { DEFAULT_WRITING_TAB, isWritingTab } from './writing-tabs';
import type { WritingTabId } from './writing-tabs';
import { publishWritingPage } from '../codex/page-context';
export type SaveStatus = 'saved' | 'saving' | 'failed';
export interface WritingDeskValue {
  readonly projectId: string;
  readonly readOnly: boolean;
  readonly phase: 'loading' | 'ready' | 'failed';
  readonly message: string | null;
  readonly works: readonly WorkDto[];
  readonly work: WorkDto | null;
  readonly tab: WritingTabId;
  readonly saveStatus: SaveStatus;
  readonly workspace: WritingWorkspaceStateDto;
  readonly patchWorkspace: (patch: WritingWorkspacePatchDto) => void;
  readonly selectWork: (storyId: string) => void;
  readonly setTab: (tab: WritingTabId) => void;
  readonly reload: () => Promise<void>;
  readonly createWork: (title: string, category?: WorkCategoryDto) => Promise<WorkDto>;
  readonly renameWork: (storyId: string, title: string) => Promise<WorkDto>;
  readonly lockCategory: (storyId: string, category: WorkCategoryDto) => Promise<WorkDto>;
  readonly trackSave: <T>(write: Promise<T>) => Promise<T>;
}
const WritingDeskContext = createContext<WritingDeskValue | null>(null);
const lastWorkKey = (projectId: string): string => `hairuibo.writing.lastWork.${projectId}`;
function readLastWork(projectId: string): string | null {
  try {
    return window.localStorage.getItem(lastWorkKey(projectId));
  } catch {
    return null;
  }
}
function writeLastWork(projectId: string, storyId: string): void {
  try {
    window.localStorage.setItem(lastWorkKey(projectId), storyId);
  } catch {
    // A remembered selection is a convenience only.
  }
}
function readable(error: unknown): Error {
  return new Error(describeIpcError(error));
}
export function WritingDeskProvider({
  project,
  readOnly,
  active,
  subRoute,
  children,
}: ModuleProviderProps): React.ReactElement {
  const projectId = project?.projectId ?? '';
  const [works, setWorks] = useState<readonly WorkDto[]>([]);
  const [phase, setPhase] = useState<WritingDeskValue['phase']>('loading');
  const [message, setMessage] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [tab, setTabState] = useState<WritingTabId>(DEFAULT_WRITING_TAB);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [workspace, setWorkspace] = useState<WritingWorkspaceStateDto>({});
  const [workspaceTick, setWorkspaceTick] = useState(0);
  const pending = useRef(0);
  useEffect(() => {
    publishWritingPage({
      projectId,
      module: 'writing',
      section: tab,
      ...(activeId ? { storyId: activeId } : {}),
      ...(workspace.nodeId ? { nodeId: workspace.nodeId } : {}),
    });
  }, [projectId, activeId, tab, workspace.nodeId]);
  const focusMode = workspace.focusMode === true;
  useEffect(() => {
    shellFocus.set(active && focusMode);
    return () => shellFocus.set(false);
  }, [active, focusMode]);
  const reload = useCallback(async (): Promise<void> => {
    try {
      const list = await window.hairuiboAPI.listWorks({ projectId });
      setWorks(list.records);
      setPhase('ready');
      setMessage(null);
      setActiveId((current) => {
        if (current && list.records.some((item) => item.storyId === current)) return current;
        const remembered = readLastWork(projectId);
        const preferred = list.records.find((item) => item.storyId === remembered);
        return (preferred ?? list.records[0])?.storyId ?? null;
      });
    } catch (error) {
      setPhase('failed');
      setMessage(describeIpcError(error));
    }
  }, [projectId]);
  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(
    () =>
      onStructureChanged((change) => {
        if (
          change.scope === 'work' &&
          change.source !== 'writing' &&
          change.projectId === projectId
        )
          void reload();
      }),
    [projectId, reload],
  );
  useEffect(() => {
    if (!activeId) return undefined;
    let alive = true;
    setTabState(DEFAULT_WRITING_TAB);
    setWorkspace({});
    window.hairuiboAPI
      .getWritingWorkspaceState({ projectId, storyId: activeId })
      .then((saved) => {
        if (!alive) return;
        setWorkspace(saved.state);
        if (isWritingTab(saved.state.tab)) setTabState(saved.state.tab);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [projectId, activeId, workspaceTick]);
  const trackSave = useCallback(<T,>(write: Promise<T>): Promise<T> => {
    pending.current += 1;
    setSaveStatus('saving');
    return write.then(
      (value) => {
        pending.current -= 1;
        if (pending.current === 0) setSaveStatus('saved');
        return value;
      },
      (error: unknown) => {
        pending.current -= 1;
        if (pending.current === 0) setSaveStatus('failed');
        throw readable(error);
      },
    );
  }, []);
  const selectWork = useCallback(
    (storyId: string): void => {
      setActiveId(storyId);
      writeLastWork(projectId, storyId);
    },
    [projectId],
  );
  const handledRoute = useRef<string | null>(null);
  useEffect(() => {
    const target = workOfRoute(subRoute);
    if (target === null || handledRoute.current === subRoute) return;
    if (works.some((item) => item.storyId === target)) {
      handledRoute.current = subRoute;
      selectWork(target);
      setWorkspaceTick((current) => current + 1);
    }
  }, [subRoute, works, selectWork]);
  const patchWorkspace = useCallback(
    (patch: WritingWorkspacePatchDto): void => {
      if (!activeId) return;
      setWorkspace((current) => applyWorkspacePatch(current, patch));
      window.hairuiboAPI
        .setWritingWorkspaceState({ projectId, storyId: activeId, state: patch })
        .then((saved) => setWorkspace(saved.state))
        .catch(() => undefined);
    },
    [projectId, activeId],
  );
  const setTab = useCallback(
    (next: WritingTabId): void => {
      setTabState(next);
      patchWorkspace({ tab: next });
    },
    [patchWorkspace],
  );
  const createWork = useCallback(
    async (title: string, category?: WorkCategoryDto): Promise<WorkDto> => {
      const created = await trackSave(
        window.hairuiboAPI.createWork({
          projectId,
          title,
          ...(category ? { category } : {}),
        }),
      );
      await reload();
      emitStructureChanged({
        projectId,
        storyId: created.storyId,
        scope: 'work',
        source: 'writing',
      });
      selectWork(created.storyId);
      setTabState('story');
      return created;
    },
    [projectId, reload, selectWork, trackSave],
  );
  const renameWork = useCallback(
    async (storyId: string, title: string): Promise<WorkDto> => {
      const renamed = await trackSave(window.hairuiboAPI.renameWork({ projectId, storyId, title }));
      await reload();
      emitStructureChanged({ projectId, storyId, scope: 'work', source: 'writing' });
      return renamed;
    },
    [projectId, reload, trackSave],
  );
  const lockCategory = useCallback(
    async (storyId: string, category: WorkCategoryDto): Promise<WorkDto> => {
      const locked = await trackSave(
        window.hairuiboAPI.setWorkCategory({ projectId, storyId, category }),
      );
      await reload();
      emitStructureChanged({ projectId, storyId, scope: 'work', source: 'writing' });
      return locked;
    },
    [projectId, reload, trackSave],
  );
  const work = works.find((item) => item.storyId === activeId) ?? null;
  const value = useMemo<WritingDeskValue>(
    () => ({
      projectId,
      readOnly,
      phase,
      message,
      works,
      work,
      tab,
      saveStatus,
      workspace,
      patchWorkspace,
      selectWork,
      setTab,
      reload,
      createWork,
      renameWork,
      lockCategory,
      trackSave,
    }),
    [
      projectId,
      readOnly,
      phase,
      message,
      works,
      work,
      tab,
      saveStatus,
      workspace,
      patchWorkspace,
      selectWork,
      setTab,
      reload,
      createWork,
      renameWork,
      lockCategory,
      trackSave,
    ],
  );
  return <WritingDeskContext.Provider value={value}>{children}</WritingDeskContext.Provider>;
}
export function useWritingDesk(): WritingDeskValue {
  const value = useContext(WritingDeskContext);
  if (!value) throw new Error('useWritingDesk must be used inside WritingDeskProvider');
  return value;
}
