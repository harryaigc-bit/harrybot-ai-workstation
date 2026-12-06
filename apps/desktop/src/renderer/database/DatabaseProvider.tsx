/**
 * 数据库 state shared by U2 (the page-by-page listing) and U3 (cards, breadcrumbs, entry pages):
 * where the author is (library → 通用库 / 作品集 → categories → entry), the libraries' overview, the
 * category tree and the entries of the current directory, the selected entry and, for the libraries
 * with work groups, what the open project holds. Library data lives in the Global database and needs
 * no project; project facts need one.
 */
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
  /** Category ids from the first level down. */
  readonly categoryPath: readonly string[];
  /** The selected entry (a Global entry id, the source entry id of a project fact, or an entry of a work). */
  readonly selected: string | null;
  /** In the project group: the 作品 whose entries are shown (null = the work directory or a project snapshot). */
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
  /** Categories of the current directory (children of the last category, or the first level). */
  readonly categories: readonly LibraryCategoryDto[];
  /** The categories from the first level to the current one. */
  readonly trail: readonly LibraryCategoryDto[];
  readonly entries: readonly LibraryEntrySummaryDto[];
  readonly entriesTotal: number;
  readonly facts: readonly ProjectFact[];
  readonly factsRead: boolean;
  /** The 作品 of the open project (the registry the 写作台, 作品集 and 角色库 share). */
  readonly works: readonly WorkDto[];
  /** The open 作品 (nav.workId), if any. */
  readonly work: WorkDto | null;
  /** Entries per 作品 in the open library. */
  readonly workCounts: Readonly<Record<string, number>>;
  /** A work folder by name: the same name binds the existing 作品, an unknown one creates it. */
  readonly bindWork: (
    title: string,
    category?: 'MOVIE' | 'SHORT_DRAMA',
  ) => Promise<{ readonly work: WorkDto; readonly created: boolean }>;
  readonly reloadWorks: () => Promise<void>;
  /** Entries per 作品 of the open library, read again. */
  readonly reloadWorkCounts: () => Promise<void>;
  readonly detail: LibraryEntryDetailDto | null;
  readonly phase: 'loading' | 'ready' | 'failed';
  readonly message: string | null;
  /** The 新增条目 dialog (generic libraries). */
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

  // The category tree of the current library.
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

  // A library with a project part opens on its general categories (there is no landing page to choose from).
  useEffect(() => {
    if (nav.key !== null && nav.group === null && LIBRARY_BY_KEY.get(nav.key)?.projectPart === true)
      setNav((current) => ({ ...current, group: 'global' }));
  }, [nav.key, nav.group]);

  // A project group needs the open project; without one the library root is shown instead.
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

  // Entries of the current directory (Global group or a library without work groups).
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

  // The 作品 of the open project: one registry for 写作台, 作品集, 角色库 and this 数据库.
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
  // a work made, renamed or removed in another module is listed here at once (or marked dirty while hidden)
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
  // a work that no longer exists (deleted here or in another module) is never left selected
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
      // a work made here is listed at once by the 写作台, the 作品集 and the 角色库 (they stay mounted)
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

  // Project snapshots are shown only for their own project and library.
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

  // The selected Global entry.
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
