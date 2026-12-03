/**
 * The reference library's state, shared by its U2 rows and U3 pages: whether the delivered package is there, the ten
 * libraries with ONE category tree each (the package's categories and the user's own, merged), where the author is
 * (library → category path), the keyword, the filters and the page, the list, the facets of the category, the open entry
 * and the cross-library search. The Main process also installs the verified downloadable snapshot.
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
  ReferenceCategoryNode,
  ReferenceEntriesPage,
  ReferenceEntryDetail,
  ReferenceFacet,
  ReferenceLibraryDefinition,
  ReferenceLibraryId,
  ReferenceLibraryStatus,
  ReferenceLibraryTree,
  ReferenceLibraryVerification,
  ReferenceListSource,
  ReferenceSearchResult,
  ReferenceTable,
  ReferenceViewDefinition,
} from '@hairuibo/ipc-contracts';
import { describeIpcError } from '../../shell/ipc-error';
import { useDatabase } from '../DatabaseProvider';

export const PAGE_SIZE = 48;
const NAV_KEY = 'hairuibo.database.reference.nav';
const QUERY_DELAY = 250;

export interface ReferenceNav {
  readonly library: ReferenceLibraryId | null;
  /** The category path inside the library, first level first ([] = the whole library). */
  readonly category: readonly string[];
}
const HOME: ReferenceNav = { library: null, category: [] };

/** The node of a library's tree at a category path (null for the root or an unknown path). */
export function nodeAt(
  tree: ReferenceLibraryTree | null,
  path: readonly string[],
): ReferenceCategoryNode | null {
  let level: readonly ReferenceCategoryNode[] = tree?.categories ?? [];
  let found: ReferenceCategoryNode | null = null;
  for (const name of path) {
    found = level.find((item) => item.name === name) ?? null;
    if (found === null) return null;
    level = found.children;
  }
  return found;
}

export type ReferenceFilters = Readonly<Record<string, readonly (string | null)[]>>;

/** The pill of a library: everything, the delivered package only, or the user's own entries only. */
export type SourcePill = ReferenceListSource;

type ReferenceUpdate =
  | { readonly state: 'idle' | 'checking' | 'current' | 'updated' }
  | { readonly state: 'available'; readonly version: string };

export interface ReferenceLibraryValue {
  readonly active: boolean;
  readonly status: ReferenceLibraryStatus | null;
  readonly libraries: readonly ReferenceLibraryDefinition[];
  /** One category tree per library: the package's categories and the user's own, merged. */
  readonly trees: readonly ReferenceLibraryTree[];
  readonly nav: ReferenceNav;
  readonly library: ReferenceLibraryDefinition | null;
  readonly tree: ReferenceLibraryTree | null;
  /** The open category (null at the library's root). */
  readonly node: ReferenceCategoryNode | null;
  /** What the list shows: the open category's table when it is one table, else a generic view over several. */
  readonly view: ReferenceViewDefinition | null;
  /** Whether a package table's entries come with pictures. */
  readonly hasImages: (table: ReferenceTable) => boolean;
  readonly query: string;
  readonly source: SourcePill;
  readonly setSource: (source: SourcePill) => void;
  /** The package rows behind a library, 0 without a package. */
  readonly builtinCount: (library: string) => number;
  /** The package rows plus the user's own entries of a library. */
  readonly totalCount: (library: string) => number;
  /** The category paths that are open (expanded) in the left tree, as `pathKey` keys. */
  readonly expanded: ReadonlySet<string>;
  /** Click on a tree row: a new category is opened (and unfolded); the open one is folded / unfolded. */
  readonly selectNode: (path: readonly string[]) => void;
  /** Fold / unfold a category without opening it (the chevron). */
  readonly toggleNode: (path: readonly string[]) => void;
  readonly filters: ReferenceFilters;
  readonly page: number;
  readonly listing: ReferenceEntriesPage | null;
  readonly facets: readonly ReferenceFacet[];
  readonly loading: boolean;
  readonly downloading: boolean;
  readonly update: ReferenceUpdate;
  readonly message: string | null;
  readonly selected: { readonly table: ReferenceTable; readonly id: number } | null;
  readonly detail: ReferenceEntryDetail | null;
  readonly detailMissing: boolean;
  readonly search: ReferenceSearchResult | null;
  readonly searchQuery: string;
  readonly verification: ReferenceLibraryVerification | null;
  readonly open: (library: ReferenceLibraryId | null, category?: readonly string[]) => void;
  readonly setCategory: (category: readonly string[]) => void;
  readonly setQuery: (query: string) => void;
  readonly setFilter: (column: string, values: readonly (string | null)[]) => void;
  readonly clearFilters: () => void;
  readonly setPage: (page: number) => void;
  readonly openEntry: (table: ReferenceTable, id: number) => void;
  readonly closeEntry: () => void;
  readonly runSearch: (query: string) => void;
  readonly clearSearch: () => void;
  readonly chooseDirectory: () => Promise<void>;
  readonly checkUpdate: () => Promise<void>;
  readonly download: (version?: string) => Promise<void>;
  readonly resetDirectory: () => Promise<void>;
  readonly reload: () => Promise<void>;
  readonly reloadTree: () => void;
  readonly verify: () => Promise<void>;
}

const Context = createContext<ReferenceLibraryValue | null>(null);

export function useReferenceLibrary(): ReferenceLibraryValue {
  const value = useContext(Context);
  if (value === null) throw new Error('useReferenceLibrary needs the ReferenceLibraryProvider');
  return value;
}

function readNav(): ReferenceNav {
  try {
    const raw = window.localStorage.getItem(NAV_KEY);
    if (raw === null) return HOME;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return HOME;
    const record = parsed as Record<string, unknown>;
    const category = Array.isArray(record['category'])
      ? (record['category'] as unknown[]).filter((part): part is string => typeof part === 'string')
      : [];
    const library = record['library'];
    return {
      library:
        typeof library === 'string' && library !== 'FACE' ? (library as ReferenceLibraryId) : null,
      category: category.slice(0, 3),
    };
  } catch {
    return HOME;
  }
}
function writeNav(nav: ReferenceNav): void {
  try {
    window.localStorage.setItem(NAV_KEY, JSON.stringify(nav));
  } catch {
    // remembering the position is a convenience only
  }
}

/** The key of a category path in the set of open tree nodes. */
export const pathKey = (path: readonly string[]): string => path.join('');

const sameStatus = (a: ReferenceLibraryStatus | null, b: ReferenceLibraryStatus): boolean =>
  a !== null && JSON.stringify(a) === JSON.stringify(b);

export function ReferenceLibraryProvider({
  active,
  children,
}: {
  readonly active: boolean;
  readonly children: React.ReactNode;
}): React.ReactElement {
  const [status, setStatus] = useState<ReferenceLibraryStatus | null>(null);
  const db = useDatabase();
  const [libraries, setLibraries] = useState<readonly ReferenceLibraryDefinition[]>([]);
  const [trees, setTrees] = useState<readonly ReferenceLibraryTree[]>([]);
  const [localStamp, setLocalStamp] = useState(0);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [nav, setNav] = useState<ReferenceNav>(readNav);
  const [query, setQueryState] = useState('');
  const [source, setSourceState] = useState<SourcePill>('all');
  const [debounced, setDebounced] = useState('');
  const [filters, setFilters] = useState<ReferenceFilters>({});
  const [page, setPageState] = useState(0);
  const [listing, setListing] = useState<ReferenceEntriesPage | null>(null);
  const [facets, setFacets] = useState<readonly ReferenceFacet[]>([]);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [update, setUpdate] = useState<ReferenceUpdate>({ state: 'idle' });
  const [message, setMessage] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReferenceLibraryValue['selected']>(null);
  const [detail, setDetail] = useState<ReferenceEntryDetail | null>(null);
  const [detailMissing, setDetailMissing] = useState(false);
  const [search, setSearch] = useState<ReferenceSearchResult | null>(null);
  const searchTicketRef = useRef(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [verification, setVerification] = useState<ReferenceLibraryVerification | null>(null);
  const [epoch, setEpoch] = useState(0);
  const ticket = useRef(0);
  const statusFetchedAtRef = useRef(0);

  useEffect(() => writeNav(nav), [nav]);

  const fail = useCallback((error: unknown): void => {
    setMessage(describeIpcError(error));
    setLoading(false);
  }, []);

  /** Ask for the status; a changed package (or directory) makes everything below load again. */
  const refreshStatus = useCallback(async (): Promise<ReferenceLibraryStatus | null> => {
    try {
      const next = await window.hairuiboAPI.referenceLibrary.STATUS({});
      statusFetchedAtRef.current = Date.now();
      setStatus((current) => {
        if (!sameStatus(current, next)) setEpoch((value) => value + 1);
        return sameStatus(current, next) ? current : next;
      });
      return next;
    } catch (error) {
      fail(error);
      return null;
    }
  }, [fail]);

  useEffect(() => {
    if (!active) return;
    if (statusFetchedAtRef.current === 0 || Date.now() - statusFetchedAtRef.current > 10_000) {
      void refreshStatus();
    }
  }, [active, refreshStatus]);

  const ready = status?.state === 'ready';

  // the catalog (libraries, views, row counts) of the package that is there now
  useEffect(() => {
    if (!ready) {
      setLibraries([]);
      return;
    }
    let current = true;
    window.hairuiboAPI.referenceLibrary
      .CATALOG({})
      .then((answer) => current && setLibraries(answer.libraries))
      .catch((error: unknown) => current && fail(error));
    return () => {
      current = false;
    };
  }, [ready, epoch, fail]);

  // the user's own entries come and go with the Library Catalog: the trees are read again when its overview changes
  const overview = db.overview;
  useEffect(() => setLocalStamp((value) => value + 1), [overview]);

  // one category tree per library (package + the user's own categories)
  useEffect(() => {
    if (!ready) {
      setTrees([]);
      return;
    }
    let current = true;
    window.hairuiboAPI.referenceLibrary
      .TREE({})
      .then((answer) => current && setTrees(answer.libraries))
      .catch((error: unknown) => current && fail(error));
    return () => {
      current = false;
    };
  }, [ready, epoch, localStamp, fail]);

  const library = useMemo(
    () => libraries.find((item) => item.id === nav.library) ?? null,
    [libraries, nav.library],
  );
  const tree = useMemo(
    () => trees.find((item) => item.id === nav.library) ?? null,
    [trees, nav.library],
  );
  const node = useMemo(() => nodeAt(tree, nav.category), [tree, nav.category]);
  const tables = useMemo<readonly ReferenceTable[]>(
    () => (node !== null ? node.tables : (library?.views.map((item) => item.table) ?? [])),
    [node, library],
  );
  /** One package table behind the open category: its columns are the filters of the page. */
  const singleTable = tables.length === 1 ? (tables[0] ?? null) : null;
  const view = useMemo<ReferenceViewDefinition | null>(() => {
    if (library === null) return null;
    const counted =
      node !== null
        ? node.builtinCount + node.localCount
        : (tree?.builtinCount ?? 0) + (tree?.localCount ?? 0);
    const one =
      singleTable === null ? undefined : library.views.find((item) => item.table === singleTable);
    if (one !== undefined) return { ...one, label: node?.name ?? library.name, rowCount: counted };
    return {
      table: tables[0] ?? library.views[0]?.table ?? 'actions',
      label: node?.name ?? library.name,
      rowCount: counted,
      filters: [],
      hasImages: library.views.some((item) => tables.includes(item.table) && item.hasImages),
      fullText: library.views.some((item) => item.fullText),
      emptyText: '这个分类下还没有内容。',
    };
  }, [library, tree, node, tables, singleTable]);
  const hasImages = useCallback(
    (entryTable: ReferenceTable): boolean =>
      libraries.some((item) =>
        item.views.some((candidate) => candidate.table === entryTable && candidate.hasImages),
      ),
    [libraries],
  );
  const categoryKey = JSON.stringify(nav.category);
  // a remembered category is shown opened in the tree
  useEffect(() => {
    if (nav.category.length === 0) return;
    setExpanded((current) => {
      const next = new Set(current);
      nav.category.forEach((_, index) => next.add(pathKey(nav.category.slice(0, index + 1))));
      return next;
    });
  }, [categoryKey]);

  // a keyword is sent after a short pause
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query), QUERY_DELAY);
    return () => window.clearTimeout(timer);
  }, [query]);

  const filtersKey = JSON.stringify(filters);
  useEffect(() => {
    if (!ready || library === null) {
      setListing(null);
      setFacets([]);
      return;
    }
    const mine = ++ticket.current;
    setLoading(true);
    // structured filters need one package table; with one the user's own entries are left out (they have no such columns)
    const selection =
      singleTable === null
        ? []
        : Object.entries(filters)
            .filter(([, values]) => values.length > 0)
            .map(([column, values]) => ({ column, values: [...values] }));
    window.hairuiboAPI.referenceLibrary
      .ENTRIES({
        library: library.id,
        ...(nav.category.length > 0 ? { category: [...nav.category] } : {}),
        ...(selection.length > 0 && singleTable !== null ? { table: singleTable } : {}),
        source,
        ...(debounced.trim() !== '' ? { query: debounced.trim() } : {}),
        ...(selection.length > 0 ? { filters: selection } : {}),
        page,
        pageSize: PAGE_SIZE,
      })
      .then((answer) => {
        if (mine !== ticket.current) return;
        setListing(answer);
        setMessage(null);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (mine === ticket.current) fail(error);
      });
  }, [
    ready,
    library,
    categoryKey,
    singleTable,
    debounced,
    filtersKey,
    page,
    source,
    epoch,
    localStamp,
    fail,
  ]);

  useEffect(() => {
    if (!ready || library === null || singleTable === null) {
      setFacets([]);
      return;
    }
    let current = true;
    window.hairuiboAPI.referenceLibrary
      .FACETS({
        table: singleTable,
        library: library.id,
        ...(nav.category.length > 0 ? { category: [...nav.category] } : {}),
      })
      .then((answer) => current && setFacets(answer.facets))
      .catch((error: unknown) => current && fail(error));
    return () => {
      current = false;
    };
  }, [ready, library, categoryKey, singleTable, epoch, fail]);

  // the open entry
  useEffect(() => {
    if (selected === null || !ready) {
      setDetail(null);
      setDetailMissing(false);
      return;
    }
    let current = true;
    setDetail(null);
    setDetailMissing(false);
    window.hairuiboAPI.referenceLibrary
      .GET({ table: selected.table, id: selected.id })
      .then((answer) => {
        if (!current) return;
        setDetail(answer);
        setDetailMissing(answer === null);
      })
      .catch((error: unknown) => current && fail(error));
    return () => {
      current = false;
    };
  }, [selected, ready, epoch, fail]);

  /** Open a library at a category path: the keyword, the filters and the page start over. */
  const open = useCallback((next: ReferenceLibraryId | null, category: readonly string[] = []) => {
    setNav({ library: next, category: next === null ? [] : [...category] });
    // another library starts at 全部 again (the pill of the library left behind does not follow)
    setSourceState('all');
    setExpanded(new Set(category.map((_, index) => pathKey(category.slice(0, index + 1)))));
    setQueryState('');
    setDebounced('');
    setFilters({});
    setPageState(0);
    setSelected(null);
  }, []);
  const setCategory = useCallback((category: readonly string[]) => {
    setNav((current) => ({ library: current.library, category: [...category] }));
    // the category and its ancestors are open in the tree
    setExpanded((current) => {
      const next = new Set(current);
      category.forEach((_, index) => next.add(pathKey(category.slice(0, index + 1))));
      return next;
    });
    setQueryState('');
    setDebounced('');
    setFilters({});
    setPageState(0);
    setSelected(null);
  }, []);

  // the library the author opened in the 数据库 decides which library's tree and list this provider shows
  const openKey = db.nav.key;
  useEffect(() => {
    if (openKey === null) {
      if (nav.library !== null) open(null);
      return;
    }
    if (nav.library !== openKey && libraries.some((item) => item.id === openKey)) open(openKey);
  }, [openKey, libraries, nav.library, open]);

  const setSource = useCallback((next: SourcePill) => {
    setSourceState(next);
    setPageState(0);
  }, []);

  const builtinCount = useCallback(
    (key: string): number => {
      const found = trees.find((item) => item.id === key);
      return found === undefined ? 0 : found.builtinCount + found.pagedCount;
    },
    [trees],
  );
  const totalCount = useCallback(
    (key: string): number => {
      const found = trees.find((item) => item.id === key);
      return found === undefined ? 0 : found.builtinCount + found.pagedCount + found.localCount;
    },
    [trees],
  );
  const toggleNode = useCallback((path: readonly string[]) => {
    setExpanded((current) => {
      const next = new Set(current);
      const key = pathKey(path);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);
  const selectNode = useCallback(
    (path: readonly string[]) => {
      if (pathKey(path) === pathKey(nav.category)) toggleNode(path);
      else setCategory(path);
    },
    [nav.category, setCategory, toggleNode],
  );

  const setQuery = useCallback((next: string) => {
    setQueryState(next);
    setPageState(0);
  }, []);
  const setFilter = useCallback((column: string, values: readonly (string | null)[]) => {
    setFilters((current) => ({ ...current, [column]: values }));
    setPageState(0);
  }, []);
  const clearFilters = useCallback(() => {
    setFilters({});
    setPageState(0);
  }, []);

  const runSearch = useCallback(
    (next: string) => {
      const ticket = ++searchTicketRef.current;
      const text = next.trim();
      setSearchQuery(next);
      if (text === '') {
        setSearch(null);
        return;
      }
      window.hairuiboAPI.referenceLibrary
        .SEARCH({ query: text, pageSize: 60 })
        .then((result) => {
          if (ticket === searchTicketRef.current) setSearch(result);
        })
        .catch((error: unknown) => {
          if (ticket === searchTicketRef.current) fail(error);
        });
    },
    [fail],
  );

  const chooseDirectory = useCallback(async (): Promise<void> => {
    try {
      const next = await window.hairuiboAPI.referenceLibrary.CHOOSE_DIRECTORY({});
      if (next !== null) {
        setStatus(next);
        setEpoch((value) => value + 1);
        setMessage(null);
        setVerification(null);
        setUpdate({ state: 'idle' });
      }
    } catch (error) {
      fail(error);
    }
  }, [fail]);
  const checkUpdate = useCallback(async (): Promise<void> => {
    setUpdate({ state: 'checking' });
    setMessage(null);
    setVerification(null);
    try {
      const version = await window.hairuiboAPI.referenceLibrary.CHECK_UPDATE({});
      setUpdate(version === null ? { state: 'current' } : { state: 'available', version });
    } catch (error) {
      setUpdate({ state: 'idle' });
      fail(error);
    }
  }, [fail]);
  const download = useCallback(async (version?: string): Promise<void> => {
    setDownloading(true);
    setMessage(null);
    setVerification(null);
    try {
      const next = await window.hairuiboAPI.referenceLibrary.DOWNLOAD(
        version === undefined ? {} : { version },
      );
      setStatus(next);
      setEpoch((value) => value + 1);
      setUpdate({ state: version !== undefined && next.version === version ? 'updated' : 'idle' });
    } catch (error) {
      fail(error);
    } finally {
      setDownloading(false);
    }
  }, [fail]);
  const resetDirectory = useCallback(async (): Promise<void> => {
    try {
      setStatus(await window.hairuiboAPI.referenceLibrary.RESET_DIRECTORY({}));
      setEpoch((value) => value + 1);
      setMessage(null);
      setVerification(null);
      setUpdate({ state: 'idle' });
    } catch (error) {
      fail(error);
    }
  }, [fail]);
  const reload = useCallback(async (): Promise<void> => {
    await refreshStatus();
    setEpoch((value) => value + 1);
    setVerification(null);
    setUpdate({ state: 'idle' });
  }, [refreshStatus]);
  const reloadTree = useCallback((): void => setLocalStamp((value) => value + 1), []);
  const verify = useCallback(async (): Promise<void> => {
    setMessage(null);
    try {
      setVerification(await window.hairuiboAPI.referenceLibrary.VERIFY({}));
    } catch (error) {
      fail(error);
    }
  }, [fail]);

  const value = useMemo<ReferenceLibraryValue>(
    () => ({
      active,
      status,
      libraries,
      trees,
      nav,
      library,
      tree,
      node,
      view,
      hasImages,
      query,
      source,
      setSource,
      builtinCount,
      totalCount,
      expanded,
      selectNode,
      toggleNode,
      filters,
      page,
      listing,
      facets,
      loading,
      downloading,
      update,
      message,
      selected,
      detail,
      detailMissing,
      search,
      searchQuery,
      verification,
      open,
      setCategory,
      setQuery,
      setFilter,
      clearFilters,
      setPage: setPageState,
      openEntry: (entryTable, id) => setSelected({ table: entryTable, id }),
      closeEntry: () => setSelected(null),
      runSearch,
      clearSearch: () => {
        setSearch(null);
        setSearchQuery('');
      },
      chooseDirectory,
      checkUpdate,
      download,
      resetDirectory,
      reload,
      reloadTree,
      verify,
    }),
    [
      active,
      status,
      libraries,
      trees,
      nav,
      library,
      tree,
      node,
      view,
      hasImages,
      query,
      source,
      setSource,
      builtinCount,
      totalCount,
      expanded,
      selectNode,
      toggleNode,
      filters,
      page,
      listing,
      facets,
      loading,
      downloading,
      update,
      message,
      selected,
      detail,
      detailMissing,
      search,
      searchQuery,
      verification,
      open,
      setCategory,
      setQuery,
      setFilter,
      clearFilters,
      runSearch,
      chooseDirectory,
      checkUpdate,
      download,
      resetDirectory,
      reload,
      reloadTree,
      verify,
    ],
  );

  return <Context.Provider value={value}>{children}</Context.Provider>;
}
