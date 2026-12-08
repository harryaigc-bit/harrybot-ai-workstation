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
  readonly storyId: string;
  readonly projectId: string;
  readonly title: string;
  readonly category: WorkCategoryDto | null;
  readonly locked: boolean;
  readonly collectionId: string | null;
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
  readonly category?: WorkCategoryDto;
}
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
export interface WorkDeleteCheckRequest {
  readonly projectId: string;
  readonly storyId: string;
}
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
  readonly libraryEntries: number;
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
