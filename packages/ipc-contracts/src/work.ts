/**
 * 作品 (work) IPC contracts — Pre-M14 G-11.
 *
 * The writing desk's U2 work list and 作品 header. A 作品 is a Story of the open Project; it starts
 * without a category (null = 未选择). The first choice of 电影 (MOVIE) / 短剧 (SHORT_DRAMA) locks
 * it for good, creates a character-library collection with the same name, adds the matching 作品集
 * work, and from then on the three names stay in sync.
 *
 * Every request names the Project and must match the open Project; the sender must be an
 * application window; writes are refused for a read-only Project; errors are Chinese.
 */

export const WORK_CHANNELS = {
  LIST: 'hairuibo:work:list',
  CREATE: 'hairuibo:work:create',
  SET_CATEGORY: 'hairuibo:work:set-category',
  RENAME: 'hairuibo:work:rename',
  DELETE_CHECK: 'hairuibo:work:delete-check',
  DELETE: 'hairuibo:work:delete',
} as const;

export const WORK_WRITE_CHANNELS: readonly string[] = [
  WORK_CHANNELS.CREATE,
  WORK_CHANNELS.SET_CATEGORY,
  WORK_CHANNELS.RENAME,
  WORK_CHANNELS.DELETE,
];

export type WorkCategoryDto = 'MOVIE' | 'SHORT_DRAMA';

export interface WorkDto {
  /** The story id; also the id of the 作品集 work once the category is locked. */
  readonly storyId: string;
  readonly projectId: string;
  readonly title: string;
  /** null = 未选择. */
  readonly category: WorkCategoryDto | null;
  /** true once a category was chosen; a locked category never changes. */
  readonly locked: boolean;
  /** The bound character-library collection (same name). null before the lock. */
  readonly collectionId: string | null;
  /** Whether the 作品集 has this work. */
  readonly inPortfolio: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface WorkListRequest {
  readonly projectId: string;
}

export interface WorkCreateRequest {
  readonly projectId: string;
  readonly title: string;
  /**
   * Optional. With a category the work is created complete in one step — Story, locked category, bound
   * 角色库 collection and 作品集 work (what the 作品集 and the 角色库 use). Without it the 写作台 flow stays:
   * an empty work whose category is chosen later.
   */
  readonly category?: WorkCategoryDto;
}

/**
 * The one-time lock. Refused when the work already has a different category; when it already has this
 * category but no bound collection (an older 作品集 work) the same call completes it by adding the collection.
 */
export interface WorkSetCategoryRequest {
  readonly projectId: string;
  readonly storyId: string;
  readonly category: WorkCategoryDto;
}

export interface WorkRenameRequest {
  readonly projectId: string;
  readonly storyId: string;
  readonly title: string;
}

/** Reads what deleting a work would remove; changes nothing. */
export interface WorkDeleteCheckRequest {
  readonly projectId: string;
  readonly storyId: string;
}

/**
 * Deletes a work as ONE unit: its Story (幕 / 集 / 场), its 作品集 entry, its link and its bound 角色库合集, all or
 * nothing — with all its production content (timelines, nodes, segments …), its characters and its 数据库 entries.
 * `acknowledgeImpact` must be true (the author saw the impact and confirmed); content never blocks the delete.
 */
export interface WorkDeleteRequest {
  readonly projectId: string;
  readonly storyId: string;
  readonly acknowledgeImpact: boolean;
}

export interface WorkDeleteAssessmentDto {
  readonly storyId: string;
  readonly title: string;
  readonly inPortfolio: boolean;
  readonly collectionId: string | null;
  readonly acts: number;
  readonly scenes: number;
  readonly characters: number;
  /** The work's own entries in the 数据库 libraries (作品集); deleted with the work. */
  readonly libraryEntries: number;
  /** Production content per kind (timelines, nodes, segments …); deleted with the work. */
  readonly content: Readonly<Record<string, number>>;
}

export interface WorkListResponse {
  readonly records: readonly WorkDto[];
}

export interface WorkIpcRequestMap {
  'hairuibo:work:list': WorkListRequest;
  'hairuibo:work:create': WorkCreateRequest;
  'hairuibo:work:set-category': WorkSetCategoryRequest;
  'hairuibo:work:rename': WorkRenameRequest;
  'hairuibo:work:delete-check': WorkDeleteCheckRequest;
  'hairuibo:work:delete': WorkDeleteRequest;
}

export interface WorkIpcResponseMap {
  'hairuibo:work:list': WorkListResponse;
  'hairuibo:work:create': WorkDto;
  'hairuibo:work:set-category': WorkDto;
  'hairuibo:work:rename': WorkDto;
  'hairuibo:work:delete-check': WorkDeleteAssessmentDto;
  'hairuibo:work:delete': WorkDeleteAssessmentDto;
}
