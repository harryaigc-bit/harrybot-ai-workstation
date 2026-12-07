/**
 * 作品集 state shared by U2 and U3: one production store per open-project session. The shell owns
 * which project is open; the store reads that session, loads the works / divisions / segments and
 * remembers where the author was (workspace state). The video area's position is the application-wide
 * setting, so it is read again whenever the module becomes visible.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { readWorkPackPart } from '../../shared/work-pack';
import { publishPortfolioPage } from '../codex/page-context';
import {
  PORTFOLIO_PROMPT_IMPORTED_EVENT,
  PROMPT_WORKSPACE_EXTERNAL_EVENT,
} from '../prompt-workspace/prompt-handoff';
import { onStructureChanged } from '../shell/structure-events';
import type { ModuleProviderProps } from '../shell/shell-types';
import { PortfolioStore } from './portfolio-store';
import type { PortfolioUiState } from './portfolio-ui-state';

export type PortfolioWallFilter = 'all' | 'started' | 'pending';

export interface PortfolioListMemory {
  readonly wallScrollTop: number;
  readonly u2ScrollTop: number;
  readonly search: string;
  readonly filter: PortfolioWallFilter;
  readonly lastWorkId: string | null;
}

export interface PortfolioListMemoryStore {
  get(scopeKey: string): PortfolioListMemory;
  patch(scopeKey: string, patch: Partial<PortfolioListMemory>): void;
}

const EMPTY_LIST_MEMORY: PortfolioListMemory = {
  wallScrollTop: 0,
  u2ScrollTop: 0,
  search: '',
  filter: 'all',
  lastWorkId: null,
};

interface PortfolioValue {
  readonly store: PortfolioStore;
  readonly state: PortfolioUiState;
  readonly activePackName: string | null;
  setActivePackName(name: string | null): void;
  readonly listMemory: PortfolioListMemoryStore;
}

const PortfolioContext = createContext<PortfolioValue | null>(null);
const ACTIVATION_CHECK_DELAY_MS = 750;

export function PortfolioProvider({
  project,
  active,
  children,
}: ModuleProviderProps): React.ReactElement {
  const sessionId = project?.sessionId ?? null;
  // Single-workspace mode: cross-project switching is disabled.
  const store = useMemo(() => new PortfolioStore(window.hairuiboAPI, null), [sessionId]);
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const listScope = `${sessionId ?? ''}:${state.navigation?.platform ?? ''}`;
  const [pack, setPack] = useState<{ scope: string; name: string } | null>(null);
  const setActivePackName = useCallback((name: string | null) =>
    setPack(name ? { scope: listScope, name } : null), [listScope]);
  const activePackName = pack?.scope === listScope && state.navigation?.route !== 'PLATFORM' ? pack.name : null;
  useEffect(() => {
    if (state.navigation?.route === 'PLATFORM') setPack(null);
    else setPack((current) => current?.scope === listScope ? current : null);
  }, [state.navigation?.route, listScope]);
  const memoryMapRef = useRef<Map<string, PortfolioListMemory>>(new Map());
  useEffect(() => {
    memoryMapRef.current.clear();
  }, [sessionId]);
  const listMemory = useMemo<PortfolioListMemoryStore>(
    () => ({
      get(scopeKey) {
        return memoryMapRef.current.get(scopeKey) ?? EMPTY_LIST_MEMORY;
      },
      patch(scopeKey, patch) {
        const current = memoryMapRef.current.get(scopeKey) ?? EMPTY_LIST_MEMORY;
        memoryMapRef.current.set(scopeKey, { ...current, ...patch });
      },
    }),
    [],
  );
  const currentWorkId = state.navigation?.workId ?? null;
  const currentWorkTitle = currentWorkId
    ? state.sources?.works.find((item) => item.id === currentWorkId)?.title
    : undefined;
  const currentWorkPackName = currentWorkTitle
    ? (readWorkPackPart(currentWorkTitle)?.name ?? null)
    : null;
  const currentPlatform =
    state.navigation?.platform === 'SHORT_DRAMA' ? 'SHORT_DRAMA' : 'MOVIE';
  useEffect(() => {
    const projectId = project?.projectId;
    const route = state.navigation?.route;
    if (!projectId || !currentWorkId || (route !== 'WORK_CONTENT' && route !== 'PRODUCTION')) return;
    if (currentWorkPackName) {
      setPack((current) =>
        current?.scope === listScope && current.name === currentWorkPackName
          ? current
          : { scope: listScope, name: currentWorkPackName },
      );
    }
    listMemory.patch(`${projectId}:${currentPlatform}:${currentWorkPackName ?? ''}`, {
      lastWorkId: currentWorkId,
    });
  }, [
    project?.projectId,
    state.navigation?.route,
    currentWorkId,
    currentPlatform,
    currentWorkPackName,
    listScope,
    listMemory,
  ]);
  const activeRef = useRef(active);
  activeRef.current = active;
  const wasActiveRef = useRef(active);
  const structureDirtyRef = useRef(false);
  const lastRefreshAtRef = useRef(0);

  useEffect(() => {
    structureDirtyRef.current = false;
    lastRefreshAtRef.current = Date.now();
    void store.init().finally(() => {
      lastRefreshAtRef.current = Date.now();
    });
    return () => {
      void store.flushNavigation();
    };
  }, [store]);

  // Mark stale when changes occur off-screen, or refresh immediately if Portfolio is visible.
  useEffect(() => {
    const markOrRefresh = (projectMatch: boolean): void => {
      if (!projectMatch) return;
      if (activeRef.current) {
        structureDirtyRef.current = false;
        lastRefreshAtRef.current = Date.now();
        void store.refreshStructure().catch(() => undefined);
      } else {
        structureDirtyRef.current = true;
      }
    };
    const offStructure = onStructureChanged((change) => {
      markOrRefresh(change.source !== 'portfolio' && change.projectId === project?.projectId);
    });
    const onImported = (): void => markOrRefresh(true);
    window.addEventListener(PORTFOLIO_PROMPT_IMPORTED_EVENT, onImported);
    window.addEventListener(PROMPT_WORKSPACE_EXTERNAL_EVENT, onImported);
    const offAgent = window.hairuiboAgent?.onCreativeChanged?.((change) => {
      markOrRefresh(change.projectId === project?.projectId);
    });
    return () => {
      offStructure();
      window.removeEventListener(PORTFOLIO_PROMPT_IMPORTED_EVENT, onImported);
      window.removeEventListener(PROMPT_WORKSPACE_EXTERNAL_EVENT, onImported);
      offAgent?.();
    };
  }, [project?.projectId, store]);

  useEffect(() => {
    const becameActive = active && !wasActiveRef.current;
    wasActiveRef.current = active;
    if (!becameActive) return;
    if (structureDirtyRef.current) {
      structureDirtyRef.current = false;
      lastRefreshAtRef.current = Date.now();
      void store.refreshStructure().catch(() => undefined);
      return;
    }
    if (Date.now() - lastRefreshAtRef.current <= 5000) return;
    // A quick visit keeps the mounted view. Check persistent changes once it stays visible.
    let current = true;
    const timer = window.setTimeout(() => {
      if (Date.now() - lastRefreshAtRef.current <= 5000) return;
      const checkedAt = Date.now();
      void store
        .refreshStructureIfChanged(() => current)
        .then(() => {
          if (current) lastRefreshAtRef.current = Math.max(lastRefreshAtRef.current, checkedAt);
        })
        .catch(() => undefined);
    }, ACTIVATION_CHECK_DELAY_MS);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [active, store]);
  useEffect(() => {
    if (!project?.projectId) return;
    const nav = state.navigation;
    publishPortfolioPage({
      projectId: project.projectId,
      module: 'portfolio',
      ...(nav?.route ? { section: nav.route } : {}),
      ...(nav?.workId ? { storyId: nav.workId } : {}),
      ...(nav?.actOrEpisodeId ? { actOrEpisodeId: nav.actOrEpisodeId } : {}),
      ...(nav?.selectedSegmentId ? { segmentId: nav.selectedSegmentId } : {}),
      ...(nav?.selectedNodeId ? { nodeId: nav.selectedNodeId } : {}),
    });
  }, [project?.projectId, state.navigation]);
  useEffect(() => {
    const prepare = (event: Event): void => {
      const detail = (
        event as CustomEvent<{ module?: string; waitUntil?: (promise: Promise<void>) => void }>
      ).detail;
      if (detail?.module === 'portfolio' && typeof detail.waitUntil === 'function') {
        detail.waitUntil(store.flushNavigation(true));
      }
    };
    window.addEventListener('hairuibo:agent:prepare-creative', prepare);
    return () => window.removeEventListener('hairuibo:agent:prepare-creative', prepare);
  }, [store]);
  const value = useMemo(
    () => ({ store, state, activePackName, setActivePackName, listMemory }),
    [store, state, activePackName, setActivePackName, listMemory],
  );
  return <PortfolioContext.Provider value={value}>{children}</PortfolioContext.Provider>;
}

export function usePortfolio(): PortfolioValue {
  const value = useContext(PortfolioContext);
  if (!value) throw new Error('usePortfolio must be used inside PortfolioProvider');
  return value;
}
