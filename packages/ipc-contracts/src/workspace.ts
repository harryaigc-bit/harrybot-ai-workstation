/**
 * Writing Desk workspace state IPC contracts — Pre-M14 DEC-03.
 *
 * The current tab, scroll positions and collapsed panels are presentation preferences of THIS
 * device, saved per Work (story). They are kept in the application registry, not in the Project:
 * not cloned, not exported or backed up, never part of the story canon or the Director context.
 * The document has a closed shape (see `WritingWorkspaceStateDto`); unknown keys are refused.
 *
 * Requests name the Project and the story and must match the open Project. Saving a preference is
 * allowed for a read-only Project because nothing of the Project is written.
 */

export const WORKSPACE_CHANNELS = {
  WRITING_GET: 'hairuibo:workspace:writing-get',
  WRITING_SET: 'hairuibo:workspace:writing-set',
  WRITING_CLEAR: 'hairuibo:workspace:writing-clear',
} as const;

/** These channels write device-local preferences only, so none counts as a Project write. */
export const WORKSPACE_WRITE_CHANNELS: readonly string[] = [];

/** The approved eight tabs: 故事｜大纲｜剧本｜人物｜世界观｜资料｜时间线｜分析. */
export type WritingWorkspaceTabDto =
  'story' | 'outline' | 'script' | 'cast' | 'world' | 'assets' | 'timeline' | 'analysis';

export interface WritingWorkspaceStateDto {
  readonly tab?: WritingWorkspaceTabDto;
  readonly nodeId?: string;
  readonly subView?: {
    readonly world?: 'rules' | 'factions';
    readonly timeline?: 'events' | 'states';
    readonly assets?: string;
  };
  readonly scroll?: Partial<Record<WritingWorkspaceTabDto, number>>;
  readonly collapsedPanels?: readonly string[];
  readonly sidebarCollapsed?: boolean;
  readonly focusMode?: boolean;
  readonly commentsPanelOpen?: boolean;
}

/** A patch: keys that are not sent keep their value; `null` removes a key (also inside scroll / subView). */
export type WritingWorkspacePatchDto = {
  readonly [K in keyof WritingWorkspaceStateDto]?: WritingWorkspaceStateDto[K] | null;
};

export interface WorkspaceWritingGetRequest {
  readonly projectId: string;
  readonly storyId: string;
}

export interface WorkspaceWritingSetRequest {
  readonly projectId: string;
  readonly storyId: string;
  readonly state: WritingWorkspacePatchDto;
}

export interface WorkspaceWritingClearRequest {
  readonly projectId: string;
  readonly storyId: string;
}

export interface WorkspaceWritingResponse {
  readonly storyId: string;
  /** `{}` when nothing was saved on this device yet. */
  readonly state: WritingWorkspaceStateDto;
  readonly updatedAt: string | null;
}

export interface WorkspaceClearResponse {
  readonly cleared: boolean;
}

export interface WorkspaceIpcRequestMap {
  'hairuibo:workspace:writing-get': WorkspaceWritingGetRequest;
  'hairuibo:workspace:writing-set': WorkspaceWritingSetRequest;
  'hairuibo:workspace:writing-clear': WorkspaceWritingClearRequest;
}

export interface WorkspaceIpcResponseMap {
  'hairuibo:workspace:writing-get': WorkspaceWritingResponse;
  'hairuibo:workspace:writing-set': WorkspaceWritingResponse;
  'hairuibo:workspace:writing-clear': WorkspaceClearResponse;
}
