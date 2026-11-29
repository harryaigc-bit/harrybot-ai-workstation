/**
 * 数据库 › 作品集 IPC contracts (M14).
 *
 * The entries a 作品 owns in the professional libraries of the 数据库, and the work registry the 数据库 shares with the
 * 写作台, the 作品集 and the 角色库 (a 作品 is the Story of the open Project). `bind-work` is the 数据库's way to make a
 * work folder: the same name (trimmed, spaces collapsed, NFKC, no case) binds the existing work instead of creating a
 * duplicate. Every request names the Project and must match the open Project; the sender must be an application
 * window; writes are refused for a read-only Project; errors are Chinese.
 */
import type { WorkDto } from './work';

export const WORK_ENTRY_CHANNELS = {
  BIND_WORK: 'hairuibo:workentry:bind-work',
  LIST: 'hairuibo:workentry:list',
  COUNTS: 'hairuibo:workentry:counts',
  GET: 'hairuibo:workentry:get',
  CREATE: 'hairuibo:workentry:create',
  UPDATE: 'hairuibo:workentry:update',
  DELETE: 'hairuibo:workentry:delete',
} as const;

export const WORK_ENTRY_WRITE_CHANNELS: readonly string[] = [
  WORK_ENTRY_CHANNELS.BIND_WORK,
  WORK_ENTRY_CHANNELS.CREATE,
  WORK_ENTRY_CHANNELS.UPDATE,
  WORK_ENTRY_CHANNELS.DELETE,
];

export type WorkEntryLibraryDto =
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

export interface WorkEntryDto {
  readonly id: string;
  readonly projectId: string;
  /** The work (Story) id. */
  readonly workId: string;
  readonly libraryKey: WorkEntryLibraryDto;
  /** The category names, first level first (the names of the 数据库's category tree). */
  readonly categoryPath: readonly string[];
  readonly name: string;
  readonly description: string | null;
  /** Short texts by field key; the labels belong to the library's UI. */
  readonly fields: Readonly<Record<string, string>>;
  readonly tags: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface WorkEntryInputDto {
  readonly categoryPath?: readonly string[];
  readonly name: string;
  readonly description?: string | null;
  readonly fields?: Readonly<Record<string, string>>;
  readonly tags?: readonly string[];
}

export interface WorkEntryBindWorkRequest {
  readonly projectId: string;
  readonly title: string;
  /**
   * Only when the name is new: with a category the work is created complete (Story, locked category, bound 角色库
   * collection and 作品集 work — what the 角色库 and the 作品集 create); without it an empty work like the 写作台's.
   * An existing work with that name is bound as it is.
   */
  readonly category?: 'MOVIE' | 'SHORT_DRAMA';
}
export interface WorkEntryBindWorkResponse {
  readonly work: WorkDto;
  /** false: the work already existed (same name) and was bound; true: a new empty work was created. */
  readonly created: boolean;
}

export interface WorkEntryListRequest {
  readonly projectId: string;
  readonly workId: string;
  readonly libraryKey: WorkEntryLibraryDto;
  readonly categoryPath?: readonly string[];
  readonly query?: string;
  readonly limit?: number;
  readonly offset?: number;
}
export interface WorkEntryListResponse {
  readonly entries: readonly WorkEntryDto[];
  readonly total: number;
  readonly categories: readonly { readonly name: string; readonly count: number }[];
  readonly uncategorized: number;
}

export interface WorkEntryCountsRequest {
  readonly projectId: string;
  readonly libraryKey: WorkEntryLibraryDto;
}
export interface WorkEntryCountsResponse {
  /** Entries per work id (works without entries are absent). */
  readonly counts: Readonly<Record<string, number>>;
}

export interface WorkEntryGetRequest {
  readonly projectId: string;
  readonly entryId: string;
}

export interface WorkEntryCreateRequest {
  readonly projectId: string;
  readonly workId: string;
  readonly libraryKey: WorkEntryLibraryDto;
  readonly entry: WorkEntryInputDto;
}
export interface WorkEntryUpdateRequest {
  readonly projectId: string;
  readonly entryId: string;
  readonly entry: WorkEntryInputDto;
}
export interface WorkEntryDeleteRequest {
  readonly projectId: string;
  readonly entryId: string;
}

export interface WorkEntryIpcRequestMap {
  'hairuibo:workentry:bind-work': WorkEntryBindWorkRequest;
  'hairuibo:workentry:list': WorkEntryListRequest;
  'hairuibo:workentry:counts': WorkEntryCountsRequest;
  'hairuibo:workentry:get': WorkEntryGetRequest;
  'hairuibo:workentry:create': WorkEntryCreateRequest;
  'hairuibo:workentry:update': WorkEntryUpdateRequest;
  'hairuibo:workentry:delete': WorkEntryDeleteRequest;
}

export interface WorkEntryIpcResponseMap {
  'hairuibo:workentry:bind-work': WorkEntryBindWorkResponse;
  'hairuibo:workentry:list': WorkEntryListResponse;
  'hairuibo:workentry:counts': WorkEntryCountsResponse;
  'hairuibo:workentry:get': WorkEntryDto;
  'hairuibo:workentry:create': WorkEntryDto;
  'hairuibo:workentry:update': WorkEntryDto;
  'hairuibo:workentry:delete': Record<string, never>;
}
