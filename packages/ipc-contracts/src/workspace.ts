export const WORKSPACE_CHANNELS = {
  WRITING_GET: 'hairuibo:workspace:writing-get',
  WRITING_SET: 'hairuibo:workspace:writing-set',
  WRITING_CLEAR: 'hairuibo:workspace:writing-clear',
} as const;
export const WORKSPACE_WRITE_CHANNELS: readonly string[] = [];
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
