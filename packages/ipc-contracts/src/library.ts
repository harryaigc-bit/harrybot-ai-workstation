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
  readonly kind: 'DEDICATED' | 'GENERIC';
  readonly hasWorkGroups: boolean;
  readonly categoryCount: number;
  readonly entryCount: number;
}
export interface LibraryCategoryDto {
  readonly id: string;
  readonly libraryKey: LibraryKeyDto;
  readonly parentId: string | null;
  readonly depth: number;
  readonly name: string;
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
  readonly missing: boolean;
}
export interface LibraryEntryDetailDto extends LibraryEntrySummaryDto {
  readonly categoryPath: readonly string[];
  readonly fields: Readonly<Record<string, unknown>>;
  readonly tags: readonly LibraryTagDto[];
  readonly expressionRefs: readonly LibraryRefDto[];
  readonly actionRefs: readonly LibraryRefDto[];
}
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
  readonly includeDescendants?: boolean;
  readonly query?: string;
  readonly tag?: string;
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
  readonly confirm: boolean;
}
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
