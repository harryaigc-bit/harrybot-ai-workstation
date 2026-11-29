/**
 * One library, two sources. The 数据库 module shows ONE set of libraries; behind a library there are the entries the
 * delivered package brings (read-only, `builtin`) and the entries the user created in the app database (`local`).
 * This module merges them into one normalized, paged list: the user's own entries come first (they are few and they are
 * the user's), then the package's, and every entry says where it comes from and whether it can be edited.
 *
 * The package is only ever read. The local entries come through a port (the Library Catalog); a view other than the
 * library's first one, and a list with structured filters (which only the package's columns can answer) are
 * package-only. The category tree of a library is ONE tree: the user's categories are merged into the package's by
 * name path.
 */
import type {
  ReferenceCategoryNode,
  ReferenceEntriesPage,
  ReferenceEntrySummary,
  ReferenceFilterSelection,
  ReferenceLibraryId,
  ReferenceLibraryTree,
  ReferenceListPage,
  ReferenceListSource,
  ReferenceTable,
} from '@hairuibo/ipc-contracts';
import { TABLES, TABLE_BY_KEY } from './catalog';
import type { ReferenceLibrary } from './reference-library';

export interface LocalEntrySummary {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly sourceIdentity: string;
}

/** A category of the user's own entries (the Library Catalog's tree). */
export interface LocalCategory {
  readonly id: string;
  readonly name: string;
  /** Entries in this category and everything below it. */
  readonly totalEntryCount: number;
  readonly children: readonly LocalCategory[];
}

/** The user's own entries of a library (the Library Catalog of the app database). */
export interface LocalEntryPort {
  categories(libraryKey: ReferenceLibraryId): readonly LocalCategory[];
  list(request: {
    libraryKey: ReferenceLibraryId;
    /** A Library Catalog category (its sub-categories included). */
    categoryId?: string;
    query?: string;
    limit: number;
    offset: number;
  }): {
    entries: readonly LocalEntrySummary[];
    total: number;
  };
}

/** The first view of a library: the one the user's own entries are listed in. */
export function firstViewOf(library: ReferenceLibraryId): ReferenceTable | null {
  return TABLES.find((table) => table.library === library)?.table ?? null;
}

const identityLabel = (identity: string): string => (identity === 'OFFICIAL' ? '系统' : '我的自建');

function summaryOf(table: ReferenceTable, entry: LocalEntrySummary): ReferenceEntrySummary {
  return {
    table,
    id: 0,
    source: 'local',
    readOnly: false,
    entryId: entry.id,
    title: entry.name,
    subtitle: null,
    tags: [identityLabel(entry.sourceIdentity)],
    snippet: entry.description,
    image: null,
  };
}

export function listFederated(
  reference: ReferenceLibrary,
  local: LocalEntryPort | null,
  request: {
    table: ReferenceTable;
    source?: ReferenceListSource;
    query?: string;
    filters?: readonly ReferenceFilterSelection[];
    page?: number;
    pageSize?: number;
  },
): ReferenceListPage {
  const def = TABLE_BY_KEY.get(request.table);
  const source = request.source ?? 'builtin';
  const pageSize = Math.min(Math.max(request.pageSize ?? 40, 1), 100);
  const page = Math.max(request.page ?? 0, 0);
  const structured = (request.filters ?? []).some((filter) => filter.values.length > 0);
  const query = request.query?.trim() ?? '';

  const packageList = (offset: number, size: number): ReferenceListPage =>
    reference.list({
      table: request.table,
      ...(query !== '' ? { query } : {}),
      ...(request.filters ? { filters: request.filters } : {}),
      page,
      pageSize: size,
      offset,
    });

  const withLocal =
    def !== undefined &&
    local !== null &&
    source !== 'builtin' &&
    firstViewOf(def.library) === request.table &&
    !structured;
  if (!withLocal) {
    if (source === 'local') return { table: request.table, total: 0, page, pageSize, entries: [] };
    return packageList(page * pageSize, pageSize);
  }

  const library = def.library;
  const ask = (limit: number, offset: number): ReturnType<LocalEntryPort['list']> =>
    local.list({ libraryKey: library, ...(query !== '' ? { query } : {}), limit, offset });
  const start = page * pageSize;
  const localTotal = ask(1, 0).total;
  const localTaken = Math.max(0, Math.min(pageSize, localTotal - start));
  const mine =
    localTaken > 0
      ? ask(localTaken, start).entries.map((entry) => summaryOf(request.table, entry))
      : [];
  if (source === 'local')
    return { table: request.table, total: localTotal, page, pageSize, entries: mine };

  // the package's part continues where the user's own entries end
  const builtinStart = Math.max(0, start - localTotal);
  const builtinTake = pageSize - mine.length;
  const builtin = packageList(builtinStart, Math.max(builtinTake, 1));
  return {
    table: request.table,
    total: localTotal + builtin.total,
    page,
    pageSize,
    entries: [...mine, ...builtin.entries.slice(0, builtinTake)],
  };
}

// ------------------------------------------------------------------ one tree, one list

/** The Library Catalog category at a name path (null: the user has none there). */
function localCategoryAt(
  categories: readonly LocalCategory[],
  path: readonly string[],
): LocalCategory | null {
  let level = categories;
  let found: LocalCategory | null = null;
  for (const name of path) {
    found = level.find((item) => item.name === name) ?? null;
    if (found === null) return null;
    level = found.children;
  }
  return found;
}

function mergeLevel(
  nodes: ReferenceCategoryNode[],
  local: readonly LocalCategory[],
): ReferenceCategoryNode[] {
  const merged = nodes.map((node) => ({ ...node }));
  for (const category of local) {
    const same = merged.find((node) => node.name === category.name);
    const children = mergeLevel(same?.children ?? [], category.children);
    if (same) {
      same.localCategoryId = category.id;
      same.localCount = category.totalEntryCount;
      same.children = children;
    } else {
      merged.push({
        name: category.name,
        builtinCount: 0,
        localCount: category.totalEntryCount,
        tables: [],
        localCategoryId: category.id,
        children,
      });
    }
  }
  return merged;
}

/** The package's category trees with the user's categories merged in (same name path = same node). */
export function mergedTrees(
  trees: readonly ReferenceLibraryTree[],
  local: LocalEntryPort | null,
): ReferenceLibraryTree[] {
  return trees.map((tree) => {
    if (local === null) return tree;
    const own = local.list({ libraryKey: tree.id, limit: 1, offset: 0 }).total;
    return {
      ...tree,
      localCount: own,
      categories: mergeLevel([...tree.categories], local.categories(tree.id)),
    };
  });
}

/**
 * One page of a library or one of its categories: the user's own entries of that node first, then the package's, each
 * entry saying where it comes from. A single package table (`table`) and structured filters are package-only.
 */
export function listLibraryFederated(
  reference: ReferenceLibrary,
  local: LocalEntryPort | null,
  request: {
    library: ReferenceLibraryId;
    category?: readonly string[];
    table?: ReferenceTable;
    source?: ReferenceListSource;
    query?: string;
    filters?: readonly ReferenceFilterSelection[];
    page?: number;
    pageSize?: number;
  },
): ReferenceEntriesPage {
  const source = request.source ?? 'builtin';
  const category = request.category ?? [];
  const pageSize = Math.min(Math.max(request.pageSize ?? 40, 1), 100);
  const page = Math.max(request.page ?? 0, 0);
  const query = request.query?.trim() ?? '';
  const structured = (request.filters ?? []).some((filter) => filter.values.length > 0);
  const packageList = (offset: number, size: number): ReferenceEntriesPage =>
    reference.listEntries({
      library: request.library,
      category,
      ...(request.table !== undefined ? { table: request.table } : {}),
      ...(query !== '' ? { query } : {}),
      ...(request.filters ? { filters: request.filters } : {}),
      page,
      pageSize: size,
      offset,
    });

  const node =
    local === null || category.length === 0
      ? null
      : localCategoryAt(local.categories(request.library), category);
  const withLocal =
    local !== null &&
    source !== 'builtin' &&
    request.table === undefined &&
    !structured &&
    (category.length === 0 || node !== null);
  if (!withLocal) {
    if (source === 'local')
      return {
        library: request.library,
        category: [...category],
        total: 0,
        page,
        pageSize,
        entries: [],
      };
    return packageList(page * pageSize, pageSize);
  }

  const ask = (limit: number, offset: number): ReturnType<LocalEntryPort['list']> =>
    local.list({
      libraryKey: request.library,
      ...(node !== null ? { categoryId: node.id } : {}),
      ...(query !== '' ? { query } : {}),
      limit,
      offset,
    });
  const start = page * pageSize;
  const localTotal = ask(1, 0).total;
  const localTaken = Math.max(0, Math.min(pageSize, localTotal - start));
  // the user's entries carry no package table: they are shown under the library's first one
  const home =
    reference.catalog().find((item) => item.id === request.library)?.views[0]?.table ??
    firstViewOf(request.library) ??
    undefined;
  const mine =
    localTaken > 0 && home !== undefined
      ? ask(localTaken, start).entries.map((entry) => summaryOf(home, entry))
      : [];
  if (source === 'local')
    return {
      library: request.library,
      category: [...category],
      total: localTotal,
      page,
      pageSize,
      entries: mine,
    };
  const builtinTake = pageSize - mine.length;
  const builtin = packageList(Math.max(0, start - localTotal), Math.max(builtinTake, 1));
  return {
    library: request.library,
    category: [...category],
    total: localTotal + builtin.total,
    page,
    pageSize,
    entries: [...mine, ...builtin.entries.slice(0, builtinTake)],
  };
}
