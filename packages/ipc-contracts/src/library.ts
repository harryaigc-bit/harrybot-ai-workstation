/**
 * Professional library IPC contracts — Pre-M14 G-07.
 *
 * The ten approved libraries (动作 / 表情 / 场景 / 镜头 / 光影 / 服装 / 道具 / 声音 / 俗语 / 对话), a
 * category tree of at most three levels per library, and entries placed in it. Library data
 * lives in the Global database (templates); a work uses an entry through the existing
 * Global → Project binding / copy (project-local snapshot, explicit sync) — never by reference to
 * mutable Global data.
 *
 * Entries of the four dedicated libraries are authored with their M08 domain channels; here they
 * can only be listed and placed in a category. The six generic libraries are authored here with
 * a fixed set of validated professional fields. Nothing is pre-filled with content.
 *
 * Global scope: no Project is needed. Every channel requires an application window as sender,
 * validates its request against an exact schema and answers with Chinese errors.
 */

export const LIBRARY_CHANNELS = {
  OVERVIEW: 'hairuibo:library:overview',
  CATEGORY_TREE: 'hairuibo:library:category-tree',
  CATEGORY_CREATE: 'hairuibo:library:category-create',
  CATEGORY_RENAME: 'hairuibo:library:category-rename',
  CATEGORY_MOVE: 'hairuibo:library:category-move',
  CATEGORY_DELETE: 'hairuibo:library:category-delete',
  ENTRY_LIST: 'hairuibo:library:entry-list',
  ENTRY_GET: 'hairuibo:library:entry-get',
  ENTRY_CREATE: 'hairuibo:library:entry-create',
  ENTRY_UPDATE: 'hairuibo:library:entry-update',
  ENTRY_SET_CATEGORY: 'hairuibo:library:entry-set-category',
  ENTRY_DELETE: 'hairuibo:library:entry-delete',
} as const;

export type LibraryKeyDto =
  | 'ACTION'
  | 'EXPRESSION'
  | 'SCENE'
  | 'SHOT'
  | 'LIGHTING'
  | 'COSTUME'
  | 'PROP'
  | 'SOUND'
  | 'IDIOM'
  | 'DIALOGUE';

export interface LibraryOverviewDto {
  readonly key: LibraryKeyDto;
  readonly nameZh: string;
  /** DEDICATED libraries keep their M08 domain models; GENERIC ones are authored here. */
  readonly kind: 'DEDICATED' | 'GENERIC';
  /** 通用库 + 各作品 navigation applies. */
  readonly hasWorkGroups: boolean;
  readonly categoryCount: number;
  readonly entryCount: number;
}

export interface LibraryCategoryDto {
  readonly id: string;
  readonly libraryKey: LibraryKeyDto;
  readonly parentId: string | null;
  /** 1..3 (the library name itself is not a level). */
  readonly depth: number;
  readonly name: string;
  /** SYSTEM categories are fixed by the approved design and cannot be renamed, moved or deleted. */
  readonly origin: 'SYSTEM' | 'USER';
  readonly sortOrder: number;
  readonly entryCount: number;
  readonly totalEntryCount: number;
  readonly children: readonly LibraryCategoryDto[];
}

export interface LibraryTagDto {
  readonly namespace: string;
  readonly tag: string;
}

export interface LibraryEntrySummaryDto {
  readonly id: string;
  readonly libraryKey: LibraryKeyDto;
  readonly entryType: string;
  readonly categoryId: string | null;
  readonly name: string;
  readonly description: string | null;
  readonly sourceIdentity: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface LibraryRefDto {
  readonly id: string;
  readonly name: string | null;
  /** The referenced entry was deleted. */
  readonly missing: boolean;
}

export interface LibraryEntryDetailDto extends LibraryEntrySummaryDto {
  readonly categoryPath: readonly string[];
  readonly fields: Readonly<Record<string, unknown>>;
  readonly tags: readonly LibraryTagDto[];
  readonly expressionRefs: readonly LibraryRefDto[];
  readonly actionRefs: readonly LibraryRefDto[];
}

// ---- Requests ----

export type LibraryOverviewRequest = Record<string, never>;
export interface LibraryCategoryTreeRequest {
  readonly libraryKey: LibraryKeyDto;
}
export interface LibraryCategoryCreateRequest {
  readonly libraryKey: LibraryKeyDto;
  readonly parentId?: string | null;
  readonly name: string;
}
export interface LibraryCategoryRenameRequest {
  readonly categoryId: string;
  readonly name: string;
}
export interface LibraryCategoryMoveRequest {
  readonly categoryId: string;
  readonly newParentId: string | null;
}
export interface LibraryCategoryDeleteRequest {
  readonly categoryId: string;
}
export interface LibraryEntryListRequest {
  readonly libraryKey: LibraryKeyDto;
  readonly categoryId?: string;
  /** Default true: include entries of sub-categories. */
  readonly includeDescendants?: boolean;
  readonly query?: string;
  readonly tag?: string;
  /** 1..200, default 50. */
  readonly limit?: number;
  readonly offset?: number;
}
export interface LibraryEntryGetRequest {
  readonly entryId: string;
}
export interface LibraryEntryCreateRequest {
  readonly libraryKey: LibraryKeyDto;
  readonly categoryId?: string | null;
  readonly name: string;
  readonly description?: string | null;
  readonly fields?: Readonly<Record<string, unknown>>;
  readonly tags?: readonly { readonly namespace?: string; readonly tag: string }[];
}
export interface LibraryEntryUpdateRequest {
  readonly entryId: string;
  readonly name?: string;
  readonly description?: string | null;
  readonly fields?: Readonly<Record<string, unknown>>;
  readonly tags?: readonly { readonly namespace?: string; readonly tag: string }[];
  readonly categoryId?: string | null;
}
export interface LibraryEntrySetCategoryRequest {
  readonly entryId: string;
  readonly categoryId: string | null;
}
export interface LibraryEntryDeleteRequest {
  readonly entryId: string;
  /** Must be `true`. */
  readonly confirm: boolean;
}

// ---- Responses ----

export interface LibraryOverviewResponse {
  readonly libraries: readonly LibraryOverviewDto[];
}
export interface LibraryCategoryTreeResponse {
  readonly libraryKey: LibraryKeyDto;
  readonly categories: readonly LibraryCategoryDto[];
}
export interface LibraryRemovedResponse {
  readonly removed: boolean;
}
export interface LibraryEntryListResponse {
  readonly entries: readonly LibraryEntrySummaryDto[];
  readonly total: number;
}

export interface LibraryIpcRequestMap {
  'hairuibo:library:overview': LibraryOverviewRequest;
  'hairuibo:library:category-tree': LibraryCategoryTreeRequest;
  'hairuibo:library:category-create': LibraryCategoryCreateRequest;
  'hairuibo:library:category-rename': LibraryCategoryRenameRequest;
  'hairuibo:library:category-move': LibraryCategoryMoveRequest;
  'hairuibo:library:category-delete': LibraryCategoryDeleteRequest;
  'hairuibo:library:entry-list': LibraryEntryListRequest;
  'hairuibo:library:entry-get': LibraryEntryGetRequest;
  'hairuibo:library:entry-create': LibraryEntryCreateRequest;
  'hairuibo:library:entry-update': LibraryEntryUpdateRequest;
  'hairuibo:library:entry-set-category': LibraryEntrySetCategoryRequest;
  'hairuibo:library:entry-delete': LibraryEntryDeleteRequest;
}

export interface LibraryIpcResponseMap {
  'hairuibo:library:overview': LibraryOverviewResponse;
  'hairuibo:library:category-tree': LibraryCategoryTreeResponse;
  'hairuibo:library:category-create': LibraryCategoryDto;
  'hairuibo:library:category-rename': LibraryCategoryDto;
  'hairuibo:library:category-move': LibraryCategoryDto;
  'hairuibo:library:category-delete': LibraryRemovedResponse;
  'hairuibo:library:entry-list': LibraryEntryListResponse;
  'hairuibo:library:entry-get': LibraryEntryDetailDto;
  'hairuibo:library:entry-create': LibraryEntryDetailDto;
  'hairuibo:library:entry-update': LibraryEntryDetailDto;
  'hairuibo:library:entry-set-category': LibraryEntryDetailDto;
  'hairuibo:library:entry-delete': LibraryRemovedResponse;
}
