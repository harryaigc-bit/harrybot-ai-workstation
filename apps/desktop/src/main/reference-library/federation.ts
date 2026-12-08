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
export interface LocalCategory {
  readonly id: string;
  readonly name: string;
  readonly totalEntryCount: number;
  readonly children: readonly LocalCategory[];
}
export interface LocalEntryPort {
  categories(libraryKey: ReferenceLibraryId): readonly LocalCategory[];
  list(request: {
    libraryKey: ReferenceLibraryId;
    categoryId?: string;
    query?: string;
    limit: number;
    offset: number;
  }): {
    entries: readonly LocalEntrySummary[];
    total: number;
  };
}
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
