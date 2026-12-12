import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { PromptWorkspaceDraft } from '@hairuibo/ipc-contracts';
import { resolvePromptOutputLanguages } from '@hairuibo/prompt-domain';
import type { ModuleProviderProps } from '../shell/shell-types';
import { createUnsavedSource } from '../shell/exit-coordinator';
import { registerLeaveGuard } from '../shell/leave-guards';
import type { RoleMemory } from './materials';
import { PromptWorkspaceStore } from './promptWorkspaceStore';
import type { PromptUiState } from './promptWorkspaceStore';
import { draftFor, emptySlice, readMemory, sliceOf, writeMemory } from './platform-memory';
import type { PlatformMemory, PlatformSlice } from './platform-memory';
import { platformOf } from './prompt-model';
import type { PromptPlatform } from './prompt-model';
import {
  PORTFOLIO_PROMPT_IMPORTED_EVENT,
  loadPromptPortfolio,
  PROMPT_WORKSPACE_EXTERNAL_EVENT,
  type PortfolioPromptImportedDetail,
} from './prompt-handoff';
import { registerPromptQueueBridge } from './prompt-queue-bridge';
import { promptGenerationBlockedReason } from './generation-availability';
import {
  buildDraftForScriptTask,
  clearPendingScriptTasks,
  enqueueScriptTasks,
  moveScriptTask,
  moveScriptTaskToTop,
  readStoredScriptTasks,
  summarizeScenePortfolioStatus,
  writeStoredScriptTasks,
  type ScriptConversionTask,
  type ScriptTaskDraftInput,
  type ScriptTaskPolicy,
  type ScriptTaskQueueState,
} from './script-task-queue';
import {
  readPromptSegmentationPrefs,
  resolveEffectiveMaxSegmentSeconds,
} from '../settings/settings-preferences';
const AUTOSAVE_MILLISECONDS = 1200;
export type OutputTab = PlatformSlice['tab'];
export interface ActiveScriptSceneMeta {
  readonly storyId: string;
  readonly scriptId: string;
  readonly scriptTitle: string;
  readonly sceneHeadingBlockId: string;
  readonly sceneTitle: string;
  readonly actTitle?: string;
  readonly sceneId?: string | null;
  readonly portfolioUnit?: { readonly id: string; readonly kind: 'SCENE' | 'EPISODE' };
  readonly portfolioSegmentId?: string;
  readonly portfolioSegmentIds?: readonly string[];
  readonly portfolioSegmentOrder?: number;
  readonly portfolioSegmentStartOrder?: number;
  readonly portfolioSegmentEndOrder?: number;
  readonly portfolioSegmentSeconds?: number;
  readonly estimatedSeconds: number | null;
  readonly policy: ScriptTaskPolicy;
  readonly direction: string;
}
export interface ScriptTaskQueueController {
  readonly state: ScriptTaskQueueState;
  readonly enqueue: (items: readonly ScriptTaskDraftInput[]) => {
    readonly addedCount: number;
    readonly skippedCount: number;
  };
  readonly enqueueCurrentScene: () => {
    readonly addedCount: number;
    readonly skippedCount: number;
    readonly sceneTitle?: string;
  };
  readonly remove: (taskId: string) => void;
  readonly move: (taskId: string, direction: 'up' | 'down') => void;
  readonly moveToTop: (taskId: string) => void;
  readonly retryTask: (taskId: string) => void;
  readonly retryAllFailed: () => void;
  readonly clearDone: () => void;
  readonly clearPending: () => void;
  readonly clearAll: () => void;
  readonly setContinueOnError: (value: boolean) => void;
  readonly start: () => Promise<void>;
  readonly togglePauseAfterCurrent: () => void;
  readonly stopImmediately: () => Promise<void>;
}
export interface PromptValue {
  readonly store: PromptWorkspaceStore;
  readonly state: PromptUiState;
  readonly platform: PromptPlatform;
  readonly roles: RoleMemory;
  readonly tab: OutputTab;
  readonly setTab: (tab: OutputTab) => void;
  readonly switchPlatform: (next: PromptPlatform) => void;
  readonly change: (draft: PromptWorkspaceDraft, roles?: RoleMemory) => void;
  readonly generate: () => Promise<void>;
  readonly taskQueue: ScriptTaskQueueController;
  readonly setActiveScriptSceneMeta: (meta: ActiveScriptSceneMeta | null) => void;
}
const PromptContext = createContext<PromptValue | null>(null);
export function PromptProvider({ project, children }: ModuleProviderProps): React.ReactElement {
  const sessionId = project?.sessionId ?? null;
  const projectId = project?.projectId ?? '';
  const store = useMemo(() => new PromptWorkspaceStore(window.hairuiboAPI), [sessionId]);
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const [roles, setRoles] = useState<RoleMemory>({});
  const [tab, setTabState] = useState<OutputTab>('final');
  const memory = useRef<PlatformMemory>({});
  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    const unsaved = createUnsavedSource();
    const sync = (): void => {
      const { dirty, project } = store.getState();
      unsaved.setDirty(dirty && !project?.readOnly);
    };
    const unsubscribe = store.subscribe(sync);
    sync();
    const unregister = registerLeaveGuard(async () => {
      const current = store.getState();
      if (!current.dirty || current.project?.readOnly) return true;
      if (!current.busy) await store.autosave();
      if (!store.getState().dirty) return true;
      return window.confirm('提示词工作区还有未保存的修改。确定放弃这些修改并退出吗？');
    });
    return () => {
      unregister();
      unsubscribe();
      unsaved.release();
    };
  }, [store]);
  useEffect(() => {
    const prepare = (event: Event): void => {
      const detail = (
        event as CustomEvent<{ module: string; waitUntil(promise: Promise<void>): void }>
      ).detail;
      if (detail.module !== 'promptWorkspace') return;
      detail.waitUntil(
        (async () => {
          if (store.getState().busy) throw new Error('提示词正在执行，请等待当前操作完成。');
          if (store.getState().dirty) await store.autosave();
          if (store.getState().dirty) throw new Error('提示词还有未保存的修改，请先保存后重试。');
        })(),
      );
    };
    window.addEventListener('hairuibo:agent:prepare-creative', prepare);
    const onExternalPrompt = (): void => {
      void store.refreshExternal().catch(() => undefined);
    };
    window.addEventListener(PROMPT_WORKSPACE_EXTERNAL_EVENT, onExternalPrompt);
    const unsubscribe = window.hairuiboAgent?.onCreativeChanged?.((change) => {
      if (
        change.projectId === projectId &&
        (change.module === 'promptWorkspace' || change.modules?.includes('promptWorkspace'))
      )
        void store.refreshExternal().catch(() => undefined);
    });
    return () => {
      window.removeEventListener('hairuibo:agent:prepare-creative', prepare);
      window.removeEventListener(PROMPT_WORKSPACE_EXTERNAL_EVENT, onExternalPrompt);
      unsubscribe?.();
    };
  }, [store, projectId]);
  useEffect(() => {
    void store.init();
    return () => {
      void store.dispose();
    };
  }, [store]);
  const platform = state.draft ? platformOf(state.draft) : 'MOVIE';
  const storyId = state.draft?.selection.storyId ?? '';
  const [tasks, setTasks] = useState<readonly ScriptConversionTask[]>([]);
  const [queueRunning, setQueueRunning] = useState(false);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [pauseAfterCurrent, setPauseAfterCurrent] = useState(false);
  const [continueOnError, setContinueOnErrorState] = useState(true);
  const tasksRef = useRef<readonly ScriptConversionTask[]>(tasks);
  const runningRef = useRef(false);
  const pauseAfterCurrentRef = useRef(false);
  const stopImmediateRef = useRef(false);
  const stopped = (): boolean => stopImmediateRef.current;
  const pauseRequested = (): boolean => pauseAfterCurrentRef.current;
  const continueOnErrorRef = useRef(true);
  const runTokenRef = useRef(0);
  const activeScriptSceneMetaRef = useRef<ActiveScriptSceneMeta | null>(null);
  const scopeRef = useRef<{ projectId: string; storyId: string; platform: PromptPlatform }>({
    projectId,
    storyId,
    platform,
  });
  scopeRef.current = { projectId, storyId, platform };
  const commitTasks = useCallback((next: readonly ScriptConversionTask[]): void => {
    tasksRef.current = next;
    setTasks(next);
    const scope = scopeRef.current;
    if (scope.projectId && scope.storyId) {
      writeStoredScriptTasks(scope.projectId, scope.storyId, scope.platform, next);
    }
  }, []);
  const updateTasks = useCallback(
    (updater: (prev: readonly ScriptConversionTask[]) => readonly ScriptConversionTask[]): void => {
      commitTasks(updater(tasksRef.current));
    },
    [commitTasks],
  );
  const setActiveScriptSceneMeta = useCallback((meta: ActiveScriptSceneMeta | null): void => {
    activeScriptSceneMetaRef.current = meta;
  }, []);
  const loadedScopeRef = useRef('');
  useEffect(() => {
    const nextScope = projectId && storyId ? `${projectId}:${storyId}:${platform}` : '';
    if (nextScope === loadedScopeRef.current) return;
    runTokenRef.current += 1;
    stopImmediateRef.current = true;
    runningRef.current = false;
    pauseAfterCurrentRef.current = false;
    setQueueRunning(false);
    setActiveTaskId(null);
    setPauseAfterCurrent(false);
    loadedScopeRef.current = nextScope;
    const restored =
      projectId && storyId ? readStoredScriptTasks(projectId, storyId, platform) : [];
    tasksRef.current = restored;
    setTasks(restored);
  }, [projectId, storyId, platform]);
  useEffect(() => {
    return () => {
      runTokenRef.current += 1;
      stopImmediateRef.current = true;
    };
  }, [sessionId]);
  useEffect(() => {
    const onImported = (event: Event): void => {
      const detail = (event as CustomEvent<PortfolioPromptImportedDetail | null>).detail;
      if (!detail) return;
      const scope = scopeRef.current;
      if (
        !scope.projectId ||
        detail.projectId !== scope.projectId ||
        detail.workId !== scope.storyId
      ) {
        return;
      }
      const now = Date.now();
      const recentDup = tasksRef.current.some((item) => {
        if (item.status !== 'done' || !item.importedToPortfolio || !item.finishedAt) return false;
        const elapsed = now - new Date(item.finishedAt).getTime();
        if (!Number.isFinite(elapsed) || elapsed > 3000) return false;
        return (
          (detail.divisionId && item.portfolioUnit?.id === detail.divisionId) ||
          (detail.segmentId && item.portfolioSegmentId === detail.segmentId)
        );
      });
      if (recentDup) return;
      const nowIso = new Date(now).toISOString();
      const receipt: ScriptConversionTask = {
        id: crypto.randomUUID(),
        storyId: detail.workId,
        scriptId: store.getState().draft?.selection.scriptId ?? 'portfolio-upload',
        scriptTitle: '手动导入作品集',
        sceneHeadingBlockId: detail.divisionId ?? `upload-${now}`,
        sceneTitle: detail.divisionTitle ?? '作品集场次',
        ...(detail.divisionId
          ? { portfolioUnit: { id: detail.divisionId, kind: 'SCENE' as const } }
          : {}),
        ...(detail.segmentId ? { portfolioSegmentId: detail.segmentId } : {}),
        estimatedSeconds: null,
        policy: 'reuse',
        direction: '',
        status: 'done',
        createdAt: nowIso,
        startedAt: nowIso,
        finishedAt: nowIso,
        importedToPortfolio: true,
        ...(typeof detail.segmentCount === 'number' && detail.segmentCount > 0
          ? { generatedSegmentCount: detail.segmentCount }
          : {}),
      };
      updateTasks((prev) => [...prev, receipt]);
    };
    window.addEventListener(PORTFOLIO_PROMPT_IMPORTED_EVENT, onImported);
    return () => window.removeEventListener(PORTFOLIO_PROMPT_IMPORTED_EVENT, onImported);
  }, [store, updateTasks]);
  useEffect(() => {
    if (!state.draft || loadedFor.current === store.getState().project?.sessionId) return;
    loadedFor.current = store.getState().project?.sessionId ?? null;
    memory.current = readMemory(projectId);
    const remembered = memory.current[platform];
    setRoles(remembered?.roles ?? {});
    setTabState(remembered?.tab ?? 'final');
  }, [state.draft, store, projectId, platform]);
  useEffect(() => {
    if (!state.draft || projectId === '' || loadedFor.current === null) return;
    memory.current = { ...memory.current, [platform]: sliceOf(state.draft, roles, tab) };
    writeMemory(projectId, memory.current);
  }, [state.draft, roles, tab, platform, projectId]);
  useEffect(() => {
    if (!state.dirty || state.busy) return undefined;
    const timer = window.setTimeout(() => void store.autosave(), AUTOSAVE_MILLISECONDS);
    return () => window.clearTimeout(timer);
  }, [state.dirty, state.busy, state.draft, store]);
  const change = useCallback(
    (draft: PromptWorkspaceDraft, nextRoles?: RoleMemory): void => {
      store.setDraft(draft);
      if (nextRoles) setRoles(nextRoles);
    },
    [store],
  );
  // Switching platforms must not cancel a portfolio handoff awaiting the new story.
  const currentPane = useRef({ roles, tab });
  currentPane.current = { roles, tab };
  const switchPlatform = useCallback(
    (next: PromptPlatform): void => {
      const draft = store.getState().draft;
      if (!draft || next === platformOf(draft)) return;
      const { roles, tab } = currentPane.current;
      memory.current = { ...memory.current, [platformOf(draft)]: sliceOf(draft, roles, tab) };
      const slice = memory.current[next] ?? emptySlice(draft.configuration.generationMode);
      writeMemory(projectId, memory.current);
      store.setDraft(draftFor(draft, next, slice));
      if (draft.selection.storyId !== slice.selection.storyId) void store.refreshSources();
      setRoles(slice.roles);
      setTabState(slice.tab);
    },
    [store, projectId],
  );
  const enqueue = useCallback(
    (
      items: readonly ScriptTaskDraftInput[],
    ): { readonly addedCount: number; readonly skippedCount: number } => {
      const result = enqueueScriptTasks(tasksRef.current, items);
      if (result.addedCount > 0) {
        commitTasks(result.tasks);
      }
      return { addedCount: result.addedCount, skippedCount: result.skippedCount };
    },
    [commitTasks],
  );
  useEffect(() => {
    if (!projectId) return;
    return registerPromptQueueBridge({
      projectId,
      isRunning: () =>
        runningRef.current ||
        store.getState().busy ||
        tasksRef.current.some((item) => item.status === 'running'),
      enqueueExternal: (item, targetPlatform) => {
        const curScope = scopeRef.current;
        if (curScope.storyId === item.storyId && curScope.platform === targetPlatform) {
          return enqueue([item]);
        }
        const existing = readStoredScriptTasks(projectId, item.storyId, targetPlatform);
        const res = enqueueScriptTasks(existing, [item]);
        if (res.addedCount > 0) {
          writeStoredScriptTasks(projectId, item.storyId, targetPlatform, res.tasks);
        }
        return { addedCount: res.addedCount, skippedCount: res.skippedCount };
      },
    });
  }, [enqueue, projectId, store]);
  const enqueueCurrentScene = useCallback((): {
    readonly addedCount: number;
    readonly skippedCount: number;
    readonly sceneTitle?: string;
  } => {
    const meta = activeScriptSceneMetaRef.current;
    if (!meta || !meta.sceneHeadingBlockId || !meta.scriptId) {
      return { addedCount: 0, skippedCount: 0 };
    }
    const res = enqueue([
      {
        storyId: meta.storyId,
        scriptId: meta.scriptId,
        scriptTitle: meta.scriptTitle,
        sceneHeadingBlockId: meta.sceneHeadingBlockId,
        sceneTitle: meta.sceneTitle,
        ...(meta.actTitle ? { actTitle: meta.actTitle } : {}),
        ...(meta.sceneId ? { sceneId: meta.sceneId } : {}),
        ...(meta.portfolioUnit ? { portfolioUnit: meta.portfolioUnit } : {}),
        ...(meta.portfolioSegmentIds && meta.portfolioSegmentIds.length > 0
          ? {
              portfolioSegmentIds: meta.portfolioSegmentIds,
              ...(meta.portfolioSegmentStartOrder !== undefined
                ? { portfolioSegmentStartOrder: meta.portfolioSegmentStartOrder }
                : {}),
              ...(meta.portfolioSegmentEndOrder !== undefined
                ? { portfolioSegmentEndOrder: meta.portfolioSegmentEndOrder }
                : {}),
              ...(meta.portfolioSegmentSeconds !== undefined
                ? { portfolioSegmentSeconds: meta.portfolioSegmentSeconds }
                : {}),
            }
          : {}),
        ...(meta.portfolioSegmentId
          ? {
              portfolioSegmentId: meta.portfolioSegmentId,
              portfolioSegmentOrder: meta.portfolioSegmentOrder,
              portfolioSegmentSeconds: meta.portfolioSegmentSeconds,
            }
          : {}),
        estimatedSeconds: meta.estimatedSeconds,
        policy: meta.policy,
        direction: meta.direction,
      },
    ]);
    return { ...res, sceneTitle: meta.sceneTitle };
  }, [enqueue]);
  const removeTask = useCallback(
    (taskId: string): void => {
      updateTasks((prev) => prev.filter((item) => item.id !== taskId || item.status === 'running'));
    },
    [updateTasks],
  );
  const moveTask = useCallback(
    (taskId: string, direction: 'up' | 'down'): void => {
      updateTasks((prev) => moveScriptTask(prev, taskId, direction));
    },
    [updateTasks],
  );
  const moveTaskToTop = useCallback(
    (taskId: string): void => {
      updateTasks((prev) => moveScriptTaskToTop(prev, taskId));
    },
    [updateTasks],
  );
  const retryTask = useCallback(
    (taskId: string): void => {
      updateTasks((prev) =>
        prev.map((item) =>
          item.id === taskId && (item.status === 'failed' || item.status === 'cancelled')
            ? {
                ...item,
                status: 'pending',
                startedAt: undefined,
                finishedAt: undefined,
                errorMessage: undefined,
              }
            : item,
        ),
      );
    },
    [updateTasks],
  );
  const retryAllFailed = useCallback((): void => {
    updateTasks((prev) =>
      prev.map((item) =>
        item.status === 'failed' || item.status === 'cancelled'
          ? {
              ...item,
              status: 'pending',
              startedAt: undefined,
              finishedAt: undefined,
              errorMessage: undefined,
            }
          : item,
      ),
    );
  }, [updateTasks]);
  const clearDone = useCallback((): void => {
    updateTasks((prev) => prev.filter((item) => item.status !== 'done'));
  }, [updateTasks]);
  const clearPending = useCallback((): void => {
    updateTasks((prev) => clearPendingScriptTasks(prev));
  }, [updateTasks]);
  const clearAll = useCallback((): void => {
    updateTasks((prev) => prev.filter((item) => item.status === 'running'));
  }, [updateTasks]);
  const setContinueOnError = useCallback((value: boolean): void => {
    continueOnErrorRef.current = value;
    setContinueOnErrorState(value);
  }, []);
  const togglePauseAfterCurrent = useCallback((): void => {
    const next = !pauseAfterCurrentRef.current;
    pauseAfterCurrentRef.current = next;
    setPauseAfterCurrent(next);
  }, []);
  const stopImmediately = useCallback(async (): Promise<void> => {
    stopImmediateRef.current = true;
    pauseAfterCurrentRef.current = false;
    setPauseAfterCurrent(false);
    await store.cancel();
  }, [store]);
  const startQueue = useCallback(async (): Promise<void> => {
    const initialState = store.getState();
    if (runningRef.current || initialState.busy || initialState.project?.readOnly) return;
    if (!tasksRef.current.some((item) => item.status === 'pending')) return;
    const token = ++runTokenRef.current;
    const lockedPlatform = platform;
    runningRef.current = true;
    pauseAfterCurrentRef.current = false;
    stopImmediateRef.current = false;
    setQueueRunning(true);
    setPauseAfterCurrent(false);
    try {
      while (runTokenRef.current === token && !stopped()) {
        const nextTask = tasksRef.current.find((item) => item.status === 'pending');
        if (!nextTask) break;
        const currentState = store.getState();
        // Per-task controls (e.g. a single segment disables smart segmentation)
        // must not become the defaults for the next scene in this queue.
        const baseDraft = initialState.draft;
        const proj = currentState.project;
        if (!baseDraft || !proj || proj.readOnly) {
          updateTasks((prev) =>
            prev.map((item) =>
              item.id === nextTask.id
                ? {
                    ...item,
                    status: 'failed',
                    finishedAt: new Date().toISOString(),
                    errorMessage: '提示词工作区尚未就绪或处于只读模式。',
                  }
                : item,
            ),
          );
          break;
        }
        const portfolio = await loadPromptPortfolio(
          window.hairuiboAPI.portfolio,
          proj.projectId,
          proj.sessionId,
        );
        if (runTokenRef.current !== token || stopped()) break;
        // The user can still remove or reorder pending tasks while LOAD is in flight.
        if (tasksRef.current.find((task) => task.status === 'pending')?.id !== nextTask.id)
          continue;
        const taskDraft = buildDraftForScriptTask(baseDraft, nextTask, {
          platform: lockedPlatform,
          models: currentState.models,
          sources: currentState.sources,
          portfolio,
          segPrefs: readPromptSegmentationPrefs(),
        });
        const resolvedUnitId =
          taskDraft.input.kind === 'SCRIPT'
            ? (taskDraft.input.portfolioUnit?.id ?? taskDraft.selection.sceneId)
            : undefined;
        const taskHasTimeline = Boolean(
          nextTask.portfolioSegmentId ||
          (nextTask.portfolioSegmentIds && nextTask.portfolioSegmentIds.length > 0) ||
          summarizeScenePortfolioStatus(resolvedUnitId, portfolio).totalSegments > 0,
        );
        const blocked = promptGenerationBlockedReason(currentState, taskDraft, {
          scriptSceneHasTimeline: taskHasTimeline,
        });
        if (blocked) {
          updateTasks((prev) =>
            prev.map((item) =>
              item.id === nextTask.id
                ? {
                    ...item,
                    status: 'failed',
                    finishedAt: new Date().toISOString(),
                    errorMessage: blocked,
                  }
                : item,
            ),
          );
          if (
            !taskHasTimeline &&
            taskDraft.controls.smartSegmentation !== true &&
            continueOnErrorRef.current
          ) {
            continue;
          }
          break;
        }
        setActiveTaskId(nextTask.id);
        updateTasks((prev) =>
          prev.map((item) =>
            item.id === nextTask.id
              ? {
                  ...item,
                  status: 'running',
                  startedAt: new Date().toISOString(),
                  finishedAt: undefined,
                  errorMessage: undefined,
                }
              : item,
          ),
        );
        store.setDraft(taskDraft);
        let importedToPortfolio = false;
        try {
          ({ importedToPortfolio } = await store.generate(false));
        } catch {
          /* Failure state and message are recorded in store.getState(). */
        }
        if (runTokenRef.current !== token) break;
        const after = store.getState();
        const finishedAt = new Date().toISOString();
        if (stopped() || after.callLog.status === 'cancelled') {
          updateTasks((prev) =>
            prev.map((item) =>
              item.id === nextTask.id ? { ...item, status: 'cancelled', finishedAt } : item,
            ),
          );
          window.dispatchEvent(new Event(PROMPT_WORKSPACE_EXTERNAL_EVENT));
          break;
        }
        if (after.error !== null || after.callLog.status === 'failed') {
          const message = after.error ?? '生成未完成';
          updateTasks((prev) =>
            prev.map((item) =>
              item.id === nextTask.id
                ? { ...item, status: 'failed', finishedAt, errorMessage: message }
                : item,
            ),
          );
          window.dispatchEvent(new Event(PROMPT_WORKSPACE_EXTERNAL_EVENT));
          if (!continueOnErrorRef.current) break;
        } else {
          const segCount =
            after.view?.state.director?.plannedSegments?.length ??
            after.view?.state.director?.portfolioFill?.targets.length;
          updateTasks((prev) =>
            prev.map((item) =>
              item.id === nextTask.id
                ? {
                    ...item,
                    status: 'done',
                    finishedAt,
                    importedToPortfolio,
                    ...(typeof segCount === 'number' && segCount > 0
                      ? { generatedSegmentCount: segCount }
                      : {}),
                  }
                : item,
            ),
          );
          window.dispatchEvent(new Event(PROMPT_WORKSPACE_EXTERNAL_EVENT));
        }
        if (pauseRequested()) break;
      }
    } finally {
      if (runTokenRef.current === token) {
        runningRef.current = false;
        pauseAfterCurrentRef.current = false;
        setQueueRunning(false);
        setActiveTaskId(null);
        setPauseAfterCurrent(false);
      }
    }
  }, [platform, store, updateTasks]);
  const generate = useCallback(async (): Promise<void> => {
    const draft = store.getState().draft;
    if (draft) {
      store.configure({
        creativeProfile: platform,
        outputLanguages: resolvePromptOutputLanguages(draft.configuration.outputLanguages),
      });
      if (draft.input.kind === 'SCRIPT') {
        const segPrefs = readPromptSegmentationPrefs();
        store.setControls({
          segmentationMode: segPrefs.segmentationMode,
          maxSegmentSeconds: resolveEffectiveMaxSegmentSeconds(segPrefs),
        });
      }
    }
    const latestDraft = store.getState().draft;
    const shouldTrackSingle = Boolean(
      latestDraft &&
      latestDraft.input.kind === 'SCRIPT' &&
      latestDraft.selection.storyId &&
      latestDraft.controls.autoImportPortfolio !== false &&
      !runningRef.current &&
      projectId,
    );
    if (!shouldTrackSingle || !latestDraft || latestDraft.input.kind !== 'SCRIPT') {
      await store.generate();
      return;
    }
    const meta = activeScriptSceneMetaRef.current;
    const draftRangeKey = (latestDraft.input.portfolioSegmentIds ?? []).join(',');
    const metaRangeKey = (meta?.portfolioSegmentIds ?? []).join(',');
    const metaMatches =
      meta !== null &&
      meta.storyId === latestDraft.selection.storyId &&
      meta.sceneHeadingBlockId === latestDraft.input.sceneHeadingBlockId &&
      meta.portfolioSegmentId === latestDraft.input.portfolioSegmentId &&
      metaRangeKey === draftRangeKey;
    const sceneLabel =
      (metaMatches ? meta.sceneTitle : undefined) ??
      store.getState().sources?.scenes.find((s) => s.id === latestDraft.selection.sceneId)?.label ??
      '当前场次';
    const scriptLabel =
      (metaMatches ? meta.scriptTitle : undefined) ??
      store.getState().sources?.scripts.find((s) => s.id === latestDraft.selection.scriptId)
        ?.label ??
      '';
    const policy: ScriptTaskPolicy = latestDraft.controls.resumeFromBreakpoint
      ? 'resume'
      : latestDraft.controls.overwriteExistingSegments
        ? 'overwrite'
        : 'reuse';
    const trackedId = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const trackedTask: ScriptConversionTask = {
      id: trackedId,
      storyId: latestDraft.selection.storyId ?? '',
      scriptId: latestDraft.selection.scriptId ?? '',
      scriptTitle: scriptLabel,
      sceneHeadingBlockId: latestDraft.input.sceneHeadingBlockId ?? '',
      sceneTitle: sceneLabel,
      ...(metaMatches && meta.actTitle ? { actTitle: meta.actTitle } : {}),
      ...(latestDraft.selection.sceneId ? { sceneId: latestDraft.selection.sceneId } : {}),
      ...(latestDraft.input.portfolioUnit
        ? { portfolioUnit: latestDraft.input.portfolioUnit }
        : {}),
      ...(latestDraft.input.portfolioSegmentIds?.length
        ? {
            portfolioSegmentIds: [...latestDraft.input.portfolioSegmentIds],
            ...(metaMatches && meta.portfolioSegmentStartOrder !== undefined
              ? { portfolioSegmentStartOrder: meta.portfolioSegmentStartOrder }
              : {}),
            ...(metaMatches && meta.portfolioSegmentEndOrder !== undefined
              ? { portfolioSegmentEndOrder: meta.portfolioSegmentEndOrder }
              : {}),
          }
        : {}),
      ...(latestDraft.input.portfolioSegmentId
        ? { portfolioSegmentId: latestDraft.input.portfolioSegmentId }
        : {}),
      ...(metaMatches && meta.portfolioSegmentOrder !== undefined
        ? { portfolioSegmentOrder: meta.portfolioSegmentOrder }
        : {}),
      ...(metaMatches && meta.portfolioSegmentSeconds !== undefined
        ? { portfolioSegmentSeconds: meta.portfolioSegmentSeconds }
        : {}),
      estimatedSeconds: metaMatches
        ? meta.estimatedSeconds
        : (latestDraft.controls.targetDuration ?? null),
      policy,
      direction: latestDraft.input.direction ?? '',
      status: 'running',
      createdAt: nowIso,
      startedAt: nowIso,
    };
    const runScopeProject = projectId;
    const runScopeStory = latestDraft.selection.storyId ?? '';
    stopImmediateRef.current = false;
    setActiveTaskId(trackedId);
    updateTasks((prev) => [...prev, trackedTask]);
    let importedToPortfolio = false;
    try {
      ({ importedToPortfolio } = await store.generate(false));
    } finally {
      const after = store.getState();
      const finishedAt = new Date().toISOString();
      if (
        scopeRef.current.projectId === runScopeProject &&
        scopeRef.current.storyId === runScopeStory
      ) {
        setActiveTaskId(null);
        const segCount =
          after.view?.state.director?.plannedSegments?.length ??
          after.view?.state.director?.portfolioFill?.targets.length;
        updateTasks((prev) =>
          prev.map((item) => {
            if (item.id !== trackedId) return item;
            if (after.callLog.status === 'cancelled') {
              return { ...item, status: 'cancelled', finishedAt };
            }
            if (after.error !== null || after.callLog.status === 'failed') {
              return {
                ...item,
                status: 'failed',
                finishedAt,
                errorMessage: after.error ?? '生成未完成',
              };
            }
            return {
              ...item,
              status: 'done',
              finishedAt,
              importedToPortfolio,
              ...(typeof segCount === 'number' && segCount > 0
                ? { generatedSegmentCount: segCount }
                : {}),
            };
          }),
        );
        window.dispatchEvent(new Event(PROMPT_WORKSPACE_EXTERNAL_EVENT));
        if (
          after.callLog.status !== 'cancelled' &&
          !stopped() &&
          !runningRef.current &&
          tasksRef.current.some((item) => item.status === 'pending')
        ) {
          queueMicrotask(() => {
            void startQueue();
          });
        }
      }
    }
  }, [projectId, store, platform, startQueue, updateTasks]);
  const taskQueue = useMemo<ScriptTaskQueueController>(
    () => ({
      state: {
        tasks,
        running: queueRunning,
        activeTaskId,
        pauseAfterCurrent,
        continueOnError,
      },
      enqueue,
      enqueueCurrentScene,
      remove: removeTask,
      move: moveTask,
      moveToTop: moveTaskToTop,
      retryTask,
      retryAllFailed,
      clearDone,
      clearPending,
      clearAll,
      setContinueOnError,
      start: startQueue,
      togglePauseAfterCurrent,
      stopImmediately,
    }),
    [
      tasks,
      queueRunning,
      activeTaskId,
      pauseAfterCurrent,
      continueOnError,
      enqueue,
      enqueueCurrentScene,
      removeTask,
      moveTask,
      moveTaskToTop,
      retryTask,
      retryAllFailed,
      clearDone,
      clearPending,
      clearAll,
      setContinueOnError,
      startQueue,
      togglePauseAfterCurrent,
      stopImmediately,
    ],
  );
  const value = useMemo<PromptValue>(
    () => ({
      store,
      state,
      platform,
      roles,
      tab,
      setTab: setTabState,
      switchPlatform,
      change,
      generate,
      taskQueue,
      setActiveScriptSceneMeta,
    }),
    [
      store,
      state,
      platform,
      roles,
      tab,
      switchPlatform,
      change,
      generate,
      taskQueue,
      setActiveScriptSceneMeta,
    ],
  );
  return <PromptContext.Provider value={value}>{children}</PromptContext.Provider>;
}
export function usePrompt(): PromptValue {
  const value = useContext(PromptContext);
  if (!value) throw new Error('usePrompt must be used inside PromptProvider');
  return value;
}
