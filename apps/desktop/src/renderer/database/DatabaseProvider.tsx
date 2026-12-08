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
  LibraryCategoryDto,
  LibraryEntryDetailDto,
  LibraryEntrySummaryDto,
  LibraryKeyDto,
  LibraryOverviewDto,
  WorkDto,
} from '@hairuibo/ipc-contracts';
import { describeIpcError } from '../shell/ipc-error';
import type { ModuleProviderProps } from '../shell/shell-types';
import { LIBRARY_BY_KEY } from './library-meta';
import { isPseudoEntry } from './facs-reference';
import { emitStructureChanged, onStructureChanged } from '../shell/structure-events';
import { factOf } from './project-facts';
import type { ProjectFact } from './project-facts';
export type DatabaseGroup = 'global' | 'project';
export interface DatabaseNav {
  readonly key: LibraryKeyDto | null;
  readonly group: DatabaseGroup | null;
  readonly categoryPath: readonly string[];
  readonly selected: string | null;
  readonly workId?: string | null;
}
const HOME: DatabaseNav = { key: null, group: null, categoryPath: [], selected: null };
const NAV_KEY = 'hairuibo.database.nav';
const PAGE_SIZE = 200;
const NO_FACTS: readonly ProjectFact[] = [];
const NO_WORKS: readonly WorkDto[] = [];
export interface DatabaseValue {
  readonly projectId: string | null;
  readonly projectName: string | null;
  readonly readOnly: boolean;
  readonly nav: DatabaseNav;
  readonly overview: readonly LibraryOverviewDto[];
  readonly tree: readonly LibraryCategoryDto[];
  readonly categories: readonly LibraryCategoryDto[];
  readonly trail: readonly LibraryCategoryDto[];
  readonly entries: readonly LibraryEntrySummaryDto[];
  readonly entriesTotal: number;
  readonly facts: readonly ProjectFact[];
  readonly factsRead: boolean;
  readonly works: readonly WorkDto[];
  readonly work: WorkDto | null;
  readonly workCounts: Readonly<Record<string, number>>;
  readonly bindWork: (
    title: string,
    category?: 'MOVIE' | 'SHORT_DRAMA',
  ) => Promise<{ readonly work: WorkDto; readonly created: boolean }>;
  readonly reloadWorks: () => Promise<void>;
  readonly reloadWorkCounts: () => Promise<void>;
  readonly detail: LibraryEntryDetailDto | null;
  readonly phase: 'loading' | 'ready' | 'failed';
  readonly message: string | null;
  readonly newEntryOpen: boolean;
  readonly setNewEntryOpen: (open: boolean) => void;
  readonly go: (next: DatabaseNav, leaveApproved?: boolean) => void;
  readonly registerNavigationGuard: (guard: () => Promise<boolean>) => () => void;
  readonly goUp: () => void;
  readonly reload: () => Promise<void>;
  readonly reloadFacts: () => Promise<void>;
  readonly reloadDetail: () => Promise<void>;
  readonly active: boolean;
}
const DatabaseContext = createContext<DatabaseValue | null>(null);
function readNav(): DatabaseNav {
  try {
    const raw = window.localStorage.getItem(NAV_KEY);
    if (raw === null) return HOME;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return HOME;
    const record = parsed as Record<string, unknown>;
    const key =
      typeof record['key'] === 'string'
        ? LIBRARY_BY_KEY.get(record['key'] as LibraryKeyDto)?.key
        : undefined;
    if (key === undefined) return HOME;
    const group =
      record['group'] === 'global' || record['group'] === 'project' ? record['group'] : null;
    const path = Array.isArray(record['categoryPath'])
      ? (record['categoryPath'] as unknown[]).filter(
          (item): item is string => typeof item === 'string',
        )
      : [];
    return {
      key,
      group,
      categoryPath: path,
      selected: typeof record['selected'] === 'string' ? record['selected'] : null,
      workId: typeof record['workId'] === 'string' ? record['workId'] : null,
    };
  } catch {
    return HOME;
  }
}
function writeNav(nav: DatabaseNav): void {
  try {
    window.localStorage.setItem(NAV_KEY, JSON.stringify(nav));
  } catch {
    // Remembering the position is a convenience only.
  }
}
function findCategory(nodes: readonly LibraryCategoryDto[], id: string): LibraryCategoryDto | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    const inside = findCategory(node.children, id);
    if (inside) return inside;
  }
  return null;
}
export function DatabaseProvider({
  project,
  subRoute,
  active,
  children,
}: ModuleProviderProps): React.ReactElement {
  const projectId = project?.projectId ?? null;
  const [nav, setNav] = useState<DatabaseNav>(() =>
    subRoute === 'expr'
      ? { ...HOME, key: 'EXPRESSION' }
      : subRoute === 'action'
        ? { ...HOME, key: 'ACTION' }
        : readNav(),
  );
  const [overview, setOverview] = useState<readonly LibraryOverviewDto[]>([]);
  const [loadedWorks, setLoadedWorks] = useState<{
    projectId: string;
    records: readonly WorkDto[];
  } | null>(null);
  const worksRead = loadedWorks !== null && loadedWorks.projectId === projectId;
  const works = worksRead ? loadedWorks.records : NO_WORKS;
  const [workCounts, setWorkCounts] = useState<Readonly<Record<string, number>>>({});
  const [tree, setTree] = useState<readonly LibraryCategoryDto[]>([]);
  const [entries, setEntries] = useState<readonly LibraryEntrySummaryDto[]>([]);
  const [entriesTotal, setEntriesTotal] = useState(0);
  const [loadedFacts, setLoadedFacts] = useState<{
    projectId: string;
    libraryKey: LibraryKeyDto;
    records: readonly ProjectFact[];
  } | null>(null);
  const factsRequest = useRef(0);
  const [detail, setDetail] = useState<LibraryEntryDetailDto | null>(null);
  const [phase, setPhase] = useState<DatabaseValue['phase']>('loading');
  const [message, setMessage] = useState<string | null>(null);
  const [newEntryOpen, setNewEntryOpen] = useState(false);
  const ticket = useRef(0);
  const navGuard = useRef<(() => Promise<boolean>) | null>(null);
  const deciding = useRef(false);
  const registerNavigationGuard = useCallback((guard: () => Promise<boolean>) => {
    navGuard.current = guard;
    return () => { if (navGuard.current === guard) navGuard.current = null; };
  }, []);
  const go = useCallback((next: DatabaseNav, leaveApproved = false): void => {
    if (!navGuard.current || leaveApproved) { setNav(next); return; }
    if (deciding.current) return;
    deciding.current = true;
    void navGuard.current().then((allow) => { if (allow) setNav(next); })
      .catch((error: unknown) => setMessage(describeIpcError(error)))
      .finally(() => { deciding.current = false; });
  }, []);
  useEffect(() => {
    if (subRoute === 'expr') go({ ...HOME, key: 'EXPRESSION' });
    else if (subRoute === 'action') go({ ...HOME, key: 'ACTION' });
  }, [subRoute, go]);
  useEffect(() => writeNav(nav), [nav]);
  const fail = useCallback((error: unknown): void => {
    setPhase('failed');
    setMessage(describeIpcError(error));
  }, []);
  const overviewRequest = useRef(0);
  const reloadOverview = useCallback(async (): Promise<void> => {
    const request = ++overviewRequest.current;
    try {
      const answer = await window.hairuiboAPI.getLibraryOverview({});
      if (request !== overviewRequest.current) return;
      setOverview(answer.libraries);
      setPhase('ready');
      setMessage(null);
    } catch (error) {
      if (request !== overviewRequest.current) return;
      fail(error);
    }
  }, [fail]);
  useEffect(() => {
    void reloadOverview();
  }, [reloadOverview]);
  const libraryKey = nav.key;
  const treeRequest = useRef(0);
  const reloadTree = useCallback(async (): Promise<void> => {
    const request = ++treeRequest.current;
    if (libraryKey === null) {
      setTree([]);
      return;
    }
    try {
      const answer = await window.hairuiboAPI.getLibraryCategoryTree({ libraryKey });
      if (request !== treeRequest.current) return;
      setTree(answer.categories);
    } catch (error) {
      if (request !== treeRequest.current) return;
      fail(error);
    }
  }, [libraryKey, fail]);
  useEffect(() => {
    void reloadTree();
  }, [reloadTree]);
  useEffect(() => {
    if (nav.key !== null && nav.group === null && LIBRARY_BY_KEY.get(nav.key)?.projectPart === true)
      setNav((current) => ({ ...current, group: 'global' }));
  }, [nav.key, nav.group]);
  useEffect(() => {
    if (nav.group === 'project' && projectId === null) {
      setNav((current) => ({
        ...current,
        group: null,
        categoryPath: [],
        selected: null,
        workId: null,
      }));
    }
  }, [nav.group, projectId]);
  const currentCategoryId = nav.categoryPath[nav.categoryPath.length - 1] ?? null;
  const showsGlobalEntries =
    libraryKey !== null &&
    nav.group !== 'project' &&
    (nav.group === 'global' ||
      !(
        LIBRARY_BY_KEY.get(libraryKey)?.hasWorkGroups === true &&
        LIBRARY_BY_KEY.get(libraryKey)?.projectPart === true
      ));
  const reloadEntries = useCallback(async (): Promise<void> => {
    const mine = ++ticket.current;
    if (!showsGlobalEntries) {
      setEntries([]);
      setEntriesTotal(0);
      return;
    }
    try {
      const answer = await window.hairuiboAPI.listLibraryEntries({
        libraryKey,
        ...(currentCategoryId !== null ? { categoryId: currentCategoryId } : {}),
        includeDescendants: false,
        limit: PAGE_SIZE,
      });
      if (mine !== ticket.current) return;
      const list =
        currentCategoryId === null
          ? answer.entries.filter((entry) => entry.categoryId === null)
          : answer.entries;
      setEntries(list);
      setEntriesTotal(answer.total);
    } catch (error) {
      if (mine === ticket.current) fail(error);
    }
  }, [showsGlobalEntries, libraryKey, currentCategoryId, fail]);
  useEffect(() => {
    void reloadEntries();
  }, [reloadEntries]);
  const worksLoadedProjectRef = useRef<string | null>(null);
  const worksDirtyRef = useRef(false);
  const worksRequest = useRef(0);
  const worksFetchedAtRef = useRef(0);
  const activeRef = useRef(active);
  activeRef.current = active;
  const reloadWorks = useCallback(async (): Promise<void> => {
    const request = ++worksRequest.current;
    worksDirtyRef.current = false;
    if (projectId === null) {
      worksLoadedProjectRef.current = null;
      worksFetchedAtRef.current = Date.now();
      setLoadedWorks(null);
      return;
    }
    try {
      const answer = await window.hairuiboAPI.listWorks({ projectId });
      if (request !== worksRequest.current) return;
      worksLoadedProjectRef.current = projectId;
      worksFetchedAtRef.current = Date.now();
      setLoadedWorks({ projectId, records: answer.records });
    } catch (error) {
      if (request === worksRequest.current) fail(error);
    }
  }, [projectId, fail]);
  useEffect(() => {
    if (!active) return;
    if (
      worksLoadedProjectRef.current !== projectId ||
      worksDirtyRef.current ||
      Date.now() - worksFetchedAtRef.current > 10_000
    ) {
      void reloadWorks();
    }
  }, [active, projectId, reloadWorks]);
  useEffect(
    () =>
      onStructureChanged((change) => {
        if (
          change.scope === 'work' &&
          change.source !== 'database' &&
          change.projectId === projectId
        ) {
          if (activeRef.current) void reloadWorks();
          else worksDirtyRef.current = true;
        }
      }),
    [projectId, reloadWorks],
  );
  const projectPartLibrary =
    libraryKey !== null && LIBRARY_BY_KEY.get(libraryKey)?.projectPart === true ? libraryKey : null;
  const countsRequest = useRef(0);
  const reloadWorkCounts = useCallback(async (): Promise<void> => {
    const request = ++countsRequest.current;
    if (projectId === null || projectPartLibrary === null) {
      setWorkCounts({});
      return;
    }
    try {
      const answer = await window.hairuiboAPI.countWorkEntries({
        projectId,
        libraryKey: projectPartLibrary,
      });
      if (request !== countsRequest.current) return;
      setWorkCounts(answer.counts);
    } catch (error) {
      if (request !== countsRequest.current) return;
      fail(error);
    }
  }, [projectId, projectPartLibrary, fail]);
  useEffect(() => {
    void reloadWorkCounts();
  }, [reloadWorkCounts, nav.selected, nav.workId]);
  useEffect(
    () =>
      window.hairuiboAgent?.onCreativeChanged?.((change) => {
        if (change.projectId !== projectId) return;
        if (
          change.module === 'database' ||
          [
            'saveCreativeWork',
            'importGeminiReply',
            'generateCharacterVoiceprint',
            'generateWorkReference',
            'refineProductionImage',
          ].includes(change.action)
        ) {
          if (activeRef.current) void reloadWorkCounts();
        }
      }),
    [projectId, reloadWorkCounts],
  );
  useEffect(() => {
    if (!worksRead || nav.workId === null || nav.workId === undefined) return;
    if (works.some((item) => item.storyId === nav.workId)) return;
    setNav((current) => ({
      ...current,
      group: 'global',
      categoryPath: [],
      selected: null,
      workId: null,
    }));
  }, [works, worksRead, nav.workId]);
  const bindWork = useCallback(
    async (title: string, category?: 'MOVIE' | 'SHORT_DRAMA') => {
      if (projectId === null) throw new Error('打开项目后才能新建作品。');
      const answer = await window.hairuiboAPI.bindWorkFolder({
        projectId,
        title,
        ...(category !== undefined ? { category } : {}),
      });
      await reloadWorks();
      if (answer.created)
        emitStructureChanged({
          projectId,
          storyId: answer.work.storyId,
          scope: 'work',
          source: 'database',
        });
      return answer;
    },
    [projectId, reloadWorks],
  );
  const work = useMemo(
    () =>
      nav.workId === null || nav.workId === undefined
        ? null
        : (works.find((item) => item.storyId === nav.workId) ?? null),
    [works, nav.workId],
  );
  const factsRead =
    loadedFacts !== null && loadedFacts.projectId === projectId && loadedFacts.libraryKey === libraryKey;
  const facts = factsRead ? loadedFacts.records : NO_FACTS;
  const reloadFacts = useCallback(async (): Promise<void> => {
    const request = ++factsRequest.current;
    if (
      projectId === null ||
      libraryKey === null ||
      LIBRARY_BY_KEY.get(libraryKey)?.hasWorkGroups !== true
    ) {
      setLoadedFacts(null);
      return;
    }
    try {
      const answer = await window.hairuiboAPI.workScopeListBindings({
        scopeType: 'PROJECT',
        scopeId: projectId,
      });
      if (request !== factsRequest.current) return;
      setLoadedFacts({
        projectId,
        libraryKey,
        records: answer.records.map(factOf).filter((fact) => fact.library === libraryKey),
      });
    } catch (error) {
      if (request === factsRequest.current) fail(error);
    }
  }, [projectId, libraryKey, fail]);
  useEffect(() => {
    void reloadFacts();
  }, [reloadFacts]);
  const selected = nav.selected;
  const detailOfGlobal = nav.group !== 'project' && selected !== null && !isPseudoEntry(selected);
  const detailRequest = useRef(0);
  const reloadDetail = useCallback(async (): Promise<void> => {
    const request = ++detailRequest.current;
    if (!detailOfGlobal) {
      setDetail(null);
      return;
    }
    try {
      const answer = await window.hairuiboAPI.getLibraryEntry({ entryId: selected });
      if (request !== detailRequest.current) return;
      setDetail(answer);
    } catch (error) {
      if (request !== detailRequest.current) return;
      setDetail(null);
      fail(error);
    }
  }, [detailOfGlobal, selected, fail]);
  useEffect(() => {
    void reloadDetail();
  }, [reloadDetail]);
  const goUp = useCallback((): void => {
    if (nav.selected !== null) go({ ...nav, selected: null });
    else if (nav.categoryPath.length) go({ ...nav, categoryPath: nav.categoryPath.slice(0, -1) });
    else if (nav.group !== null) go({ ...nav, group: null, workId: null });
    else go(HOME);
  }, [go, nav]);
  const reload = useCallback(async (): Promise<void> => {
    await Promise.all([
      reloadOverview(),
      reloadTree(),
      reloadEntries(),
      reloadFacts(),
      reloadDetail(),
    ]);
  }, [reloadOverview, reloadTree, reloadEntries, reloadFacts, reloadDetail]);
  const trail = useMemo(
    () =>
      nav.categoryPath
        .map((id) => findCategory(tree, id))
        .filter((node): node is LibraryCategoryDto => node !== null),
    [nav.categoryPath, tree],
  );
  const categories = useMemo(
    () => (trail.length > 0 ? (trail[trail.length - 1]?.children ?? []) : tree),
    [trail, tree],
  );
  const value = useMemo<DatabaseValue>(
    () => ({
      projectId,
      projectName: project?.name ?? null,
      readOnly: project?.readOnly ?? false,
      nav,
      overview,
      tree,
      categories,
      trail,
      entries,
      entriesTotal,
      facts,
      factsRead,
      works,
      work,
      workCounts,
      bindWork,
      reloadWorks,
      reloadWorkCounts,
      detail,
      phase,
      message,
      newEntryOpen,
      setNewEntryOpen,
      go,
      goUp,
      registerNavigationGuard,
      reload,
      reloadFacts,
      reloadDetail,
      active,
    }),
    [
      projectId,
      project?.name,
      project?.readOnly,
      nav,
      overview,
      tree,
      categories,
      trail,
      entries,
      entriesTotal,
      facts,
      factsRead,
      works,
      work,
      workCounts,
      bindWork,
      reloadWorks,
      reloadWorkCounts,
      detail,
      phase,
      message,
      newEntryOpen,
      go,
      goUp,
      registerNavigationGuard,
      reload,
      reloadFacts,
      reloadDetail,
      active,
    ],
  );
  return <DatabaseContext.Provider value={value}>{children}</DatabaseContext.Provider>;
}
export function useDatabase(): DatabaseValue {
  const value = useContext(DatabaseContext);
  if (!value) throw new Error('useDatabase must be used inside DatabaseProvider');
  return value;
}
