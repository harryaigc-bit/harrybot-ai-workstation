/**
 * 参考资料库 (Reference Library) — the delivered Hairuibo AI 工作站数据库 package (database.db + images/ + manifest.json),
 * installed and read through the Main process. Published snapshots are immutable; rows are mapped by column name.
 */

export const REFERENCE_LIBRARY_CHANNELS = {
  STATUS: 'hairuibo:reflib:status',
  VERIFY: 'hairuibo:reflib:verify',
  CHECK_UPDATE: 'hairuibo:reflib:check-update',
  DOWNLOAD: 'hairuibo:reflib:download',
  CATALOG: 'hairuibo:reflib:catalog',
  FACETS: 'hairuibo:reflib:facets',
  LIST: 'hairuibo:reflib:list',
  TREE: 'hairuibo:reflib:tree',
  ENTRIES: 'hairuibo:reflib:entries',
  GET: 'hairuibo:reflib:get',
  SEARCH: 'hairuibo:reflib:search',
  BRIEF_HITS: 'hairuibo:reflib:brief-hits',
  CHOOSE_DIRECTORY: 'hairuibo:reflib:choose-directory',
  RESET_DIRECTORY: 'hairuibo:reflib:reset-directory',
} as const;

/**
 * The libraries of the 数据库 module, in the module's order: exactly the ten professional libraries (the same keys the
 * Library Catalog uses). There is ONE set of libraries: the delivered package fills them (案例 sits in 对话库, 视觉风格
 * in 光影库, 人物脸参考 in 服装库 → 造型库) next to the user's own entries, in one category tree per library.
 */
export const REFERENCE_LIBRARY_IDS = [
  'ACTION',
  'EXPRESSION',
  'SCENE',
  'SHOT',
  'LIGHTING',
  'COSTUME',
  'PROP',
  'SOUND',
  'IDIOM',
  'DIALOGUE',
] as const;
export type ReferenceLibraryId = (typeof REFERENCE_LIBRARY_IDS)[number];

/** The tables that have a list view (the other tables of the package are shown inside these entries). */
export const REFERENCE_TABLES = [
  'expressions',
  'expression_instances',
  'expression_dynamics',
  'actions',
  'action_sequences',
  'action_links',
  'action_sequence_items',
  'dialogues',
  'scenes',
  'shots',
  'shot_techniques',
  'sounds',
  'visual_styles',
  'props',
  'cases',
  'slang',
  'costumes',
  'face_references',
  'gold_prompt_exemplars',
  'foolproof_scene_packs',
  'director_sensory_recipes',
] as const;
export type ReferenceTable = (typeof REFERENCE_TABLES)[number];

export type ReferenceFormatTrack = 'cinema' | 'short_drama';

export interface ReferenceWorkScope {
  storyId?: string;
  creativeProfile?: 'MOVIE' | 'SHORT_DRAMA';
}

export type ReferenceLibraryState = 'ready' | 'missing' | 'invalid';

export interface ReferenceLibraryStatus {
  state: ReferenceLibraryState;
  /** Where the package is read from. */
  directory: string;
  /** Why this directory: the environment, the saved choice, or the default inside the app data. */
  directorySource: 'environment' | 'saved' | 'default';
  /** The directory used when nothing is chosen (always inside the app data, never the app's own database). */
  defaultDirectory: string;
  /** Package version and schema version, from manifest.json (null without a manifest). */
  version: string | null;
  schemaVersion: string | null;
  releasedAt: string | null;
  /** Row total of the 20 content tables (manifest.json), and whether the FTS5 search table is present. */
  totalRows: number | null;
  searchAvailable: boolean;
  /** Whether the images/ directory sits beside database.db. */
  imagesAvailable: boolean;
  /** Plain-Chinese reason when the state is not ready. */
  message: string | null;
}

export interface ReferenceTableCheck {
  table: string;
  expected: number;
  actual: number | null;
  ok: boolean;
}
export interface ReferenceLibraryVerification {
  /** PRAGMA integrity_check returned `ok`. */
  integrityOk: boolean;
  integrityMessage: string;
  /** database.db size / SHA-256 against manifest.json (null when the manifest has no such entry). */
  databaseHashOk: boolean | null;
  tables: ReferenceTableCheck[];
  /** The search_index row total against manifest.json. */
  searchIndexOk: boolean | null;
  /** Everything above agrees. */
  ok: boolean;
}

/** An image of an entry: a file of the package, or a remote address (opened outside the app, never loaded in it). */
export type ReferenceImage =
  | { kind: 'local'; url: string; path: string; bytes: number | null }
  | { kind: 'remote'; url: string; host: string };

export interface ReferenceFilterDefinition {
  column: string;
  label: string;
}
export interface ReferenceViewDefinition {
  table: ReferenceTable;
  label: string;
  /** Total rows of the table (0 for the tables that are delivered empty). */
  rowCount: number;
  filters: ReferenceFilterDefinition[];
  /** The list shows a picture for each entry (thumbnail first, the full image as the fallback). */
  hasImages: boolean;
  /** Keyword search of this view uses the package's FTS5 table (otherwise a LIKE search). */
  fullText: boolean;
  /** What to say when there is nothing to show. */
  emptyText: string;
}
export interface ReferenceLibraryDefinition {
  id: ReferenceLibraryId;
  name: string;
  views: ReferenceViewDefinition[];
}

/**
 * A node of a library's category tree. The package's rows and the user's own entries share ONE tree: a user category
 * with the same name path as a package category is the same node.
 */
export interface ReferenceCategoryNode {
  name: string;
  /** Package rows in this node and everything below it. */
  builtinCount: number;
  /** The user's own entries in this node and everything below it. */
  localCount: number;
  /** The package tables that hold rows of this node (one table = the node can be filtered by that table's columns). */
  tables: ReferenceTable[];
  /** The Library Catalog category of the user's own entries at this path (null: the user has none there). */
  localCategoryId: string | null;
  children: ReferenceCategoryNode[];
}
export interface ReferenceLibraryTree {
  id: ReferenceLibraryId;
  name: string;
  /** Package rows in the category tree. */
  builtinCount: number;
  /** Package rows of the library that have a page of their own, outside the tree (表情库: the FACS units on 2D 资料). */
  pagedCount: number;
  localCount: number;
  categories: ReferenceCategoryNode[];
}

export interface ReferenceFacetValue {
  /** null = the entries without a value. */
  value: string | null;
  label: string;
  count: number;
}
export interface ReferenceFacet {
  column: string;
  label: string;
  values: ReferenceFacetValue[];
}

export interface ReferenceFilterSelection {
  column: string;
  /** null stands for "no value". */
  values: (string | null)[];
}

/** Where an entry comes from: the delivered package (read-only) or the user's own entries in the app database. */
export type ReferenceEntrySource = 'builtin' | 'local';
/** Which sources a list asks for. */
export type ReferenceListSource = 'all' | 'builtin' | 'local';

export interface ReferenceEntrySummary {
  table: ReferenceTable;
  /** The package row id (0 for an entry of the user's own). */
  id: number;
  /** `builtin`: from the package, never editable. `local`: the user's own entry; open it with `entryId`. */
  source: ReferenceEntrySource;
  readOnly: boolean;
  /** The Library Catalog id of a `local` entry (null for `builtin`). */
  entryId: string | null;
  title: string;
  subtitle: string | null;
  tags: string[];
  /** A short extract of the long text (never the long text itself). */
  snippet: string | null;
  /** The list picture: the thumbnail when there is one, else the full image; null when there is none or it is missing. */
  image: ReferenceImage | null;
}

export interface ReferenceListPage {
  table: ReferenceTable;
  total: number;
  page: number;
  pageSize: number;
  entries: ReferenceEntrySummary[];
}

/** One page of a library (or of one of its categories): entries of several package tables and the user's own. */
export interface ReferenceEntriesPage {
  library: ReferenceLibraryId;
  /** The category path that was asked for ([] = the whole library). */
  category: string[];
  total: number;
  page: number;
  pageSize: number;
  entries: ReferenceEntrySummary[];
}

export interface ReferenceDetailField {
  key: string;
  label: string;
  value: string;
  /** `long` text keeps its line breaks (white-space: pre-wrap); `link` is an http(s) address opened outside the app. */
  kind: 'text' | 'long' | 'link';
}
export interface ReferenceDetailImage {
  label: string;
  credit: string | null;
  /** The slot is empty (no value, or the file is not in the package): the page shows nothing, not a broken picture. */
  image: ReferenceImage | null;
}
export interface ReferenceDetailFrame {
  order: number;
  /** 起始 / 转折 / 终点 */
  stage: string;
  label: string | null;
  recipe: { au: string; intensity: string }[];
  hold: string | null;
  image: ReferenceImage | null;
  credit: string | null;
}
export type ReferenceDetailBlock =
  | { kind: 'fields'; title: string | null; fields: ReferenceDetailField[] }
  | { kind: 'recipe'; title: string; recipe: { au: string; intensity: string }[] }
  | { kind: 'frames'; title: string; frames: ReferenceDetailFrame[] }
  | { kind: 'table'; title: string; columns: string[]; rows: string[][] };

export interface ReferenceProvenance {
  source: string | null;
  sourceUrl: string | null;
  credit: string | null;
  license: string | null;
  /** The package's own distribution notice for this table (face references: not to be redistributed). */
  notice: string | null;
}

export interface ReferenceEntryDetail {
  table: ReferenceTable;
  id: number;
  /** The library and category path the entry sits in (null / empty for a package without the taxonomy). */
  library: ReferenceLibraryId | null;
  categoryPath: string[];
  title: string;
  subtitle: string | null;
  tags: string[];
  /** The full-size pictures, in their own slots with their own labels. */
  images: ReferenceDetailImage[];
  blocks: ReferenceDetailBlock[];
  provenance: ReferenceProvenance;
  /** The pictures of this entry may not leave the app (export / share must leave them out). */
  restricted: boolean;
}

export interface ReferenceSearchHit {
  table: ReferenceTable;
  library: ReferenceLibraryId;
  id: number;
  title: string;
  subtitle: string | null;
  image: ReferenceImage | null;
}
export interface ReferenceSearchResult {
  query: string;
  /** `full-text` = FTS5; `like` = the 1–2 character fallback (the FTS index holds three-character pieces). */
  mode: 'full-text' | 'like';
  total: number;
  page: number;
  pageSize: number;
  hits: ReferenceSearchHit[];
  /** Hits per table (before paging). */
  perTable: { table: ReferenceTable; count: number }[];
}

/** An entry the author referenced with `@` in the 提示词's 创作需求. */
export interface ReferenceEntryRef {
  table: ReferenceTable;
  id: number;
}
/**
 * One entry of the package found for a creative brief (the 提示词's 数据库命中): its name is in the brief, the full-text
 * index (search_index) matched one of the brief's phrases, or the author referenced it with `@`. The same entries go into
 * the Director Core context when the prompt is generated.
 */
export interface ReferenceBriefHit {
  table: ReferenceTable;
  id: number;
  library: ReferenceLibraryId;
  title: string;
  via: 'name' | 'full-text' | 'reference';
  /** The words of the brief that led to the entry. */
  matched: string;
}
export interface ReferenceBriefHits {
  /** false: no usable package (nothing can be retrieved). */
  available: boolean;
  packageVersion: string | null;
  hits: ReferenceBriefHit[];
}

export interface ReferenceLibraryIpcRequestMap {
  'hairuibo:reflib:status': Record<string, never>;
  'hairuibo:reflib:verify': Record<string, never>;
  'hairuibo:reflib:check-update': Record<string, never>;
  'hairuibo:reflib:download': { version?: string };
  'hairuibo:reflib:catalog': Record<string, never>;
  'hairuibo:reflib:facets': {
    table: ReferenceTable;
    /** Count the values inside one library category only. */
    library?: ReferenceLibraryId;
    category?: string[];
  };
  'hairuibo:reflib:list': {
    table: ReferenceTable;
    /** Default `builtin`. `all` puts the user's own entries of the library (in its first view) before the package's. */
    source?: ReferenceListSource;
    query?: string;
    filters?: ReferenceFilterSelection[];
    page?: number;
    pageSize?: number;
  };
  'hairuibo:reflib:tree': Record<string, never>;
  'hairuibo:reflib:entries': {
    library: ReferenceLibraryId;
    /** Category path, first level first (at most 3 levels). Default: the whole library. */
    category?: string[];
    /** Restrict to one package table (its structured filters need it). */
    table?: ReferenceTable;
    /** Default `builtin`. `all` puts the user's own entries of the node before the package's. */
    source?: ReferenceListSource;
    query?: string;
    filters?: ReferenceFilterSelection[];
    page?: number;
    pageSize?: number;
  };
  'hairuibo:reflib:get': { table: ReferenceTable; id: number };
  'hairuibo:reflib:search': ReferenceWorkScope & {
    query: string;
    library?: ReferenceLibraryId;
    page?: number;
    pageSize?: number;
  };
  'hairuibo:reflib:brief-hits': ReferenceWorkScope & { brief: string; refs?: ReferenceEntryRef[] };
  'hairuibo:reflib:choose-directory': Record<string, never>;
  'hairuibo:reflib:reset-directory': Record<string, never>;
}

export interface ReferenceLibraryIpcResponseMap {
  'hairuibo:reflib:status': ReferenceLibraryStatus;
  'hairuibo:reflib:verify': ReferenceLibraryVerification;
  'hairuibo:reflib:check-update': string | null;
  'hairuibo:reflib:download': ReferenceLibraryStatus;
  'hairuibo:reflib:catalog': { libraries: ReferenceLibraryDefinition[] };
  'hairuibo:reflib:facets': { table: ReferenceTable; facets: ReferenceFacet[] };
  'hairuibo:reflib:list': ReferenceListPage;
  'hairuibo:reflib:tree': { libraries: ReferenceLibraryTree[] };
  'hairuibo:reflib:entries': ReferenceEntriesPage;
  'hairuibo:reflib:get': ReferenceEntryDetail | null;
  'hairuibo:reflib:search': ReferenceSearchResult;
  'hairuibo:reflib:brief-hits': ReferenceBriefHits;
  /** The new status, or null when the choice was cancelled. */
  'hairuibo:reflib:choose-directory': ReferenceLibraryStatus | null;
  'hairuibo:reflib:reset-directory': ReferenceLibraryStatus;
}

export type ReferenceLibraryApi = {
  [Key in keyof typeof REFERENCE_LIBRARY_CHANNELS]: (
    request: ReferenceLibraryIpcRequestMap[(typeof REFERENCE_LIBRARY_CHANNELS)[Key]],
  ) => Promise<ReferenceLibraryIpcResponseMap[(typeof REFERENCE_LIBRARY_CHANNELS)[Key]]>;
};

/** The custom protocol the main process serves the package's images through (read-only, `images/` only). */
export const REFERENCE_LIBRARY_PROTOCOL = 'hairuibo-reflib';
