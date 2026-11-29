import type {
  ComfyConnectionView,
  ComfyImportOutcome,
  ComfyImportProgress,
  ComfyRect,
} from '@hairuibo/workflow-domain';
import type {
  ExecutionChangedEvent,
  ExecutionDetailView,
  ExecutionSourcesView,
  ExecutionTaskView,
} from './execution';
import type { ColabStateView, ComfyOverlayColabRequest } from './colab';

/**
 * M12 ComfyUI mirror channels used by the main workstation renderer.
 * The remote ComfyUI page has no preload and can invoke none of these.
 */
export const COMFYUI_CHANNELS = {
  STATE: 'hairuibo:workflow:comfyui-state',
  CONNECT: 'hairuibo:workflow:comfyui-connect',
  RECONNECT: 'hairuibo:workflow:comfyui-reconnect',
  LAYOUT: 'hairuibo:workflow:comfyui-layout',
  GENERATE_VIDEO: 'hairuibo:workflow:comfyui-generate-video',
  VIDEO_STATUS: 'hairuibo:workflow:comfyui-video-status',
  CANCEL_VIDEO: 'hairuibo:workflow:comfyui-cancel-video',
  IMPORT_JSON: 'hairuibo:workflow:comfyui-window-import-json',
  IMPORT_PACKAGE: 'hairuibo:workflow:comfyui-window-import-package',
  CANCEL_IMPORT: 'hairuibo:workflow:comfyui-window-cancel-import',
  COLAB: 'hairuibo:workflow:comfyui-window-colab',
} as const;

/** Main → main-renderer push events (never invokable). */
export const COMFYUI_EVENTS = {
  STATE_CHANGED: 'hairuibo:workflow:comfyui-state-changed',
  IMPORT_PROGRESS: 'hairuibo:workflow:comfyui-window-import-progress',
  COLAB_CHANGED: 'hairuibo:workflow:comfyui-window-colab-changed',
} as const;

/**
 * Channels served only to the workstation-owned overlay view (import ball and menu).
 * Main accepts them only from that view's webContents; they are not in the main allowlist.
 */
export const COMFYUI_OVERLAY_CHANNELS = {
  CONTEXT: 'hairuibo:workflow:comfyui-overlay-context',
  FRAME: 'hairuibo:workflow:comfyui-overlay-frame',
  IMPORT_JSON: 'hairuibo:workflow:comfyui-import-json',
  IMPORT_PACKAGE: 'hairuibo:workflow:comfyui-import-package',
  CANCEL_IMPORT: 'hairuibo:workflow:comfyui-cancel-import',
  /** The generation tasks shown in the unified panel; Main forwards each operation to the M13 execution service. */
  TASKS: 'hairuibo:workflow:comfyui-overlay-tasks',
  /** Google Colab CLI management & SSH tunnel mapping for the Colab compute tab. */
  COLAB: 'hairuibo:workflow:comfyui-overlay-colab',
} as const;

/** Main → overlay push events (never invokable). */
export const COMFYUI_OVERLAY_EVENTS = {
  CONTEXT_CHANGED: 'hairuibo:workflow:comfyui-overlay-context-changed',
  PROGRESS: 'hairuibo:workflow:comfyui-import-progress',
  TASKS_CHANGED: 'hairuibo:workflow:comfyui-overlay-tasks-changed',
  COLAB_CHANGED: 'hairuibo:workflow:comfyui-overlay-colab-changed',
} as const;

/** Mirror placement reported by the renderer in window content coordinates. */
export interface ComfyLayoutRequest {
  visible: boolean;
  rect: ComfyRect | null;
  /** The shell's current light / dark theme, so the overlay (a separate document) can follow it. */
  theme?: 'light' | 'dark';
  /** Show only the workstation control overlay over a regular renderer page. */
  overlayOnly?: boolean;
}

/** What the overlay needs: U3 size (overlay coordinates are U3-relative) and connection state. */
export interface ComfyOverlayContext {
  u3: { width: number; height: number };
  connection: ComfyConnectionView;
  importing: boolean;
  theme: 'light' | 'dark';
}

/**
 * RECT: overlay view covers only the given U3-relative rect (ball, or ball plus progress/result
 * card), so all other input reaches ComfyUI. EXPANDED: overlay covers the whole U3 as a
 * transparent mask (drag in progress, open menu).
 */
export type ComfyOverlayFrameRequest = { mode: 'RECT'; rect: ComfyRect } | { mode: 'EXPANDED' };
export interface ComfyOverlayFrameView {
  /** Applied overlay view rect in U3-relative coordinates after clamping. */
  frame: ComfyRect;
  u3: { width: number; height: number };
}

export interface ComfyVideoReferenceAsset {
  readonly assetId: string;
  readonly assetVersionId?: string;
  readonly label: string;
}

export interface ComfyVideoGenerateRequest {
  readonly projectId: string;
  readonly jobId?: string;
  readonly label: string;
  readonly prompt: string;
  readonly durationSeconds: number;
  readonly aspectRatio?: '16:9' | '9:16' | '21:9' | '4:3' | '3:4' | '1:1';
  readonly firstFrameAssetId?: string;
  readonly firstFrameAssetVersionId?: string;
  readonly lastFrameAssetId?: string;
  readonly lastFrameAssetVersionId?: string;
  readonly referenceAssets?: readonly ComfyVideoReferenceAsset[];
  readonly preferTurbo?: boolean;
  readonly seed?: number;
}

export interface ComfyVideoJobResult {
  readonly assetId: string;
  readonly assetVersionId: string;
  readonly mimeType: string;
  readonly fileName: string;
  readonly sizeBytes: number;
}

export interface ComfyVideoJobView {
  readonly jobId: string;
  readonly status:
    'QUEUED' | 'PREPARING' | 'EXECUTING' | 'COLLECTING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
  readonly stageLabel: string;
  readonly promptId: string | null;
  readonly errorMessage: string | null;
  readonly result: ComfyVideoJobResult | null;
}

export interface ComfyUiRequestMap {
  'hairuibo:workflow:comfyui-state': Record<string, never>;
  'hairuibo:workflow:comfyui-connect': { address: string };
  'hairuibo:workflow:comfyui-reconnect': Record<string, never>;
  'hairuibo:workflow:comfyui-layout': ComfyLayoutRequest;
  'hairuibo:workflow:comfyui-generate-video': ComfyVideoGenerateRequest;
  'hairuibo:workflow:comfyui-video-status': { jobId: string; projectId?: string };
  'hairuibo:workflow:comfyui-cancel-video': { jobId: string; projectId?: string };
  'hairuibo:workflow:comfyui-window-import-json': Record<string, never>;
  'hairuibo:workflow:comfyui-window-import-package': Record<string, never>;
  'hairuibo:workflow:comfyui-window-cancel-import': Record<string, never>;
  'hairuibo:workflow:comfyui-window-colab': ComfyOverlayColabRequest;
}
export interface ComfyUiViewMap {
  'hairuibo:workflow:comfyui-state': ComfyConnectionView;
  'hairuibo:workflow:comfyui-connect': ComfyConnectionView;
  'hairuibo:workflow:comfyui-reconnect': ComfyConnectionView;
  'hairuibo:workflow:comfyui-layout': { applied: boolean };
  'hairuibo:workflow:comfyui-generate-video': ComfyVideoJobView;
  'hairuibo:workflow:comfyui-video-status': ComfyVideoJobView;
  'hairuibo:workflow:comfyui-cancel-video': ComfyVideoJobView;
  'hairuibo:workflow:comfyui-window-import-json': ComfyImportOutcome;
  'hairuibo:workflow:comfyui-window-import-package': ComfyImportOutcome;
  'hairuibo:workflow:comfyui-window-cancel-import': { cancelled: boolean };
  'hairuibo:workflow:comfyui-window-colab': ColabStateView;
}
/** What the unified panel may do with generation tasks. Scope (project, session) is added by Main. */
export type ComfyOverlayTasksRequest =
  | { op: 'PROJECT' }
  | { op: 'SOURCES' }
  | { op: 'LIST'; offset?: number }
  | { op: 'DETAIL'; taskId: string }
  | { op: 'CREATE'; workflowRecordId: string; generationSegmentId: string }
  | { op: 'CANCEL'; taskId: string }
  | { op: 'RETRY'; taskId: string }
  | { op: 'OPEN_RESULT'; taskId: string; resultId: string };

export interface ComfyOverlayProject {
  projectId: string;
  sessionId: string;
  readOnly: boolean;
}

export interface ComfyOverlayTasksViewMap {
  PROJECT: ComfyOverlayProject | null;
  SOURCES: ExecutionSourcesView;
  LIST: { tasks: ExecutionTaskView[]; hasMore: boolean };
  DETAIL: ExecutionDetailView;
  CREATE: ExecutionTaskView;
  CANCEL: ExecutionTaskView;
  RETRY: ExecutionTaskView;
  OPEN_RESULT: { opened: true };
}
export type ComfyOverlayTasksView = {
  [Op in keyof ComfyOverlayTasksViewMap]: { op: Op; value: ComfyOverlayTasksViewMap[Op] };
}[keyof ComfyOverlayTasksViewMap];

export interface ComfyOverlayRequestMap {
  'hairuibo:workflow:comfyui-overlay-context': Record<string, never>;
  'hairuibo:workflow:comfyui-overlay-frame': ComfyOverlayFrameRequest;
  'hairuibo:workflow:comfyui-import-json': Record<string, never>;
  'hairuibo:workflow:comfyui-import-package': Record<string, never>;
  'hairuibo:workflow:comfyui-cancel-import': Record<string, never>;
  'hairuibo:workflow:comfyui-overlay-tasks': ComfyOverlayTasksRequest;
  'hairuibo:workflow:comfyui-overlay-colab': ComfyOverlayColabRequest;
}
export interface ComfyOverlayViewMap {
  'hairuibo:workflow:comfyui-overlay-context': ComfyOverlayContext;
  'hairuibo:workflow:comfyui-overlay-frame': ComfyOverlayFrameView;
  'hairuibo:workflow:comfyui-import-json': ComfyImportOutcome;
  'hairuibo:workflow:comfyui-import-package': ComfyImportOutcome;
  'hairuibo:workflow:comfyui-cancel-import': { cancelled: boolean };
  'hairuibo:workflow:comfyui-overlay-tasks': ComfyOverlayTasksView;
  'hairuibo:workflow:comfyui-overlay-colab': ColabStateView;
}
export interface ComfyOverlayEventMap {
  'hairuibo:workflow:comfyui-overlay-context-changed': ComfyOverlayContext;
  'hairuibo:workflow:comfyui-import-progress': ComfyImportProgress;
  'hairuibo:workflow:comfyui-overlay-tasks-changed': ExecutionChangedEvent;
  'hairuibo:workflow:comfyui-overlay-colab-changed': ColabStateView;
}

type Envelope<TMap> = {
  [Channel in keyof TMap]:
    { ok: true; value: TMap[Channel] } | { ok: false; error: { code: string; message: string } };
};
export type ComfyUiIpcResponseMap = Envelope<ComfyUiViewMap>;
export type ComfyOverlayIpcResponseMap = Envelope<ComfyOverlayViewMap>;

export type ComfyUiApi = {
  [Key in keyof typeof COMFYUI_CHANNELS]: (
    request: ComfyUiRequestMap[(typeof COMFYUI_CHANNELS)[Key]],
  ) => Promise<ComfyUiViewMap[(typeof COMFYUI_CHANNELS)[Key]]>;
} & {
  /** Subscribe to connection changes; returns an unsubscribe function. */
  onStateChanged: (listener: (view: ComfyConnectionView) => void) => () => void;
  onProgress: (listener: (progress: ComfyImportProgress) => void) => () => void;
  onColabChanged: (listener: (state: ColabStateView) => void) => () => void;
};
export type ComfyOverlayApi = {
  [Key in keyof typeof COMFYUI_OVERLAY_CHANNELS]: (
    request: ComfyOverlayRequestMap[(typeof COMFYUI_OVERLAY_CHANNELS)[Key]],
  ) => Promise<ComfyOverlayViewMap[(typeof COMFYUI_OVERLAY_CHANNELS)[Key]]>;
} & {
  onContextChanged: (listener: (context: ComfyOverlayContext) => void) => () => void;
  onProgress: (listener: (progress: ComfyImportProgress) => void) => () => void;
  onTasksChanged: (listener: (event: ExecutionChangedEvent) => void) => () => void;
  onColabChanged: (listener: (state: ColabStateView) => void) => () => void;
};
