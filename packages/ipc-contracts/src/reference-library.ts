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
  directory: string;
  directorySource: 'environment' | 'saved' | 'default';
  defaultDirectory: string;
  version: string | null;
  schemaVersion: string | null;
  releasedAt: string | null;
  totalRows: number | null;
  searchAvailable: boolean;
  imagesAvailable: boolean;
  message: string | null;
}
export interface ReferenceTableCheck {
  table: string;
  expected: number;
  actual: number | null;
  ok: boolean;
}
export interface ReferenceLibraryVerification {
  integrityOk: boolean;
  integrityMessage: string;
  databaseHashOk: boolean | null;
  tables: ReferenceTableCheck[];
  searchIndexOk: boolean | null;
  ok: boolean;
}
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
  rowCount: number;
  filters: ReferenceFilterDefinition[];
  hasImages: boolean;
  fullText: boolean;
  emptyText: string;
}
export interface ReferenceLibraryDefinition {
  id: ReferenceLibraryId;
  name: string;
  views: ReferenceViewDefinition[];
}
export interface ReferenceCategoryNode {
  name: string;
  builtinCount: number;
  localCount: number;
  tables: ReferenceTable[];
  localCategoryId: string | null;
  children: ReferenceCategoryNode[];
}
export interface ReferenceLibraryTree {
  id: ReferenceLibraryId;
  name: string;
  builtinCount: number;
  pagedCount: number;
  localCount: number;
  categories: ReferenceCategoryNode[];
}
export interface ReferenceFacetValue {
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
  values: (string | null)[];
}
export type ReferenceEntrySource = 'builtin' | 'local';
export type ReferenceListSource = 'all' | 'builtin' | 'local';
export interface ReferenceEntrySummary {
  table: ReferenceTable;
  id: number;
  source: ReferenceEntrySource;
  readOnly: boolean;
  entryId: string | null;
  title: string;
  subtitle: string | null;
  tags: string[];
  snippet: string | null;
  image: ReferenceImage | null;
}
export interface ReferenceListPage {
  table: ReferenceTable;
  total: number;
  page: number;
  pageSize: number;
  entries: ReferenceEntrySummary[];
}
export interface ReferenceEntriesPage {
  library: ReferenceLibraryId;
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
  kind: 'text' | 'long' | 'link';
}
export interface ReferenceDetailImage {
  label: string;
  credit: string | null;
  image: ReferenceImage | null;
}
export interface ReferenceDetailFrame {
  order: number;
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
  notice: string | null;
}
export interface ReferenceEntryDetail {
  table: ReferenceTable;
  id: number;
  library: ReferenceLibraryId | null;
  categoryPath: string[];
  title: string;
  subtitle: string | null;
  tags: string[];
  images: ReferenceDetailImage[];
  blocks: ReferenceDetailBlock[];
  provenance: ReferenceProvenance;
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
  mode: 'full-text' | 'like';
  total: number;
  page: number;
  pageSize: number;
  hits: ReferenceSearchHit[];
  perTable: { table: ReferenceTable; count: number }[];
}
export interface ReferenceEntryRef {
  table: ReferenceTable;
  id: number;
}
export interface ReferenceBriefHit {
  table: ReferenceTable;
  id: number;
  library: ReferenceLibraryId;
  title: string;
  via: 'name' | 'full-text' | 'reference';
  matched: string;
}
export interface ReferenceBriefHits {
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
    library?: ReferenceLibraryId;
    category?: string[];
  };
  'hairuibo:reflib:list': {
    table: ReferenceTable;
    source?: ReferenceListSource;
    query?: string;
    filters?: ReferenceFilterSelection[];
    page?: number;
    pageSize?: number;
  };
  'hairuibo:reflib:tree': Record<string, never>;
  'hairuibo:reflib:entries': {
    library: ReferenceLibraryId;
    category?: string[];
    table?: ReferenceTable;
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
  'hairuibo:reflib:choose-directory': ReferenceLibraryStatus | null;
  'hairuibo:reflib:reset-directory': ReferenceLibraryStatus;
}
export type ReferenceLibraryApi = {
  [Key in keyof typeof REFERENCE_LIBRARY_CHANNELS]: (
    request: ReferenceLibraryIpcRequestMap[(typeof REFERENCE_LIBRARY_CHANNELS)[Key]],
  ) => Promise<ReferenceLibraryIpcResponseMap[(typeof REFERENCE_LIBRARY_CHANNELS)[Key]]>;
};
export const REFERENCE_LIBRARY_PROTOCOL = 'hairuibo-reflib';
