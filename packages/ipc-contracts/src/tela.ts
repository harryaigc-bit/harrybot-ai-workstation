import type {
  ComfyVideoGenerateRequest,
  ComfyVideoJobResult,
  ComfyVideoJobView,
  ComfyVideoReferenceAsset,
} from './comfyui';
import type { SerializedIpcError } from './ipc-error';

export const TELA_CHANNELS = {
  GET_STATE: 'hairuibo:tela:get-state',
  SAVE_CONFIG: 'hairuibo:tela:save-config',
  PICK_LOCAL_PATH: 'hairuibo:tela:pick-local-path',
  PROBE_DOCTOR: 'hairuibo:tela:probe-doctor',
  INSTALL_LOCAL: 'hairuibo:tela:install-local',
  CANCEL_LOCAL_INSTALL: 'hairuibo:tela:cancel-local-install',
  POST_PROCESS: 'hairuibo:tela:post-process',
  PREPARE_DRIVE_REPO: 'hairuibo:tela:prepare-drive-repo',
  START_RUNTIME: 'hairuibo:tela:start-runtime',
  STOP_RUNTIME: 'hairuibo:tela:stop-runtime',
  FREE_VRAM: 'hairuibo:tela:free-vram',
  CONTINUE_DRIVE_AUTH: 'hairuibo:tela:continue-drive-auth',
  ENQUEUE_JOB: 'hairuibo:tela:enqueue-job',
  JOB_STATUS: 'hairuibo:tela:job-status',
  LIST_JOBS: 'hairuibo:tela:list-jobs',
  CANCEL_JOB: 'hairuibo:tela:cancel-job',
  RETRY_JOB: 'hairuibo:tela:retry-job',
  DELETE_JOB: 'hairuibo:tela:delete-job',
} as const;

export const TELA_EVENTS = {
  STATE_CHANGED: 'hairuibo:tela:state-changed',
  JOBS_CHANGED: 'hairuibo:tela:jobs-changed',
} as const;

export const TELA_WRITE_CHANNELS: readonly string[] = [
  TELA_CHANNELS.ENQUEUE_JOB,
  TELA_CHANNELS.CANCEL_JOB,
  TELA_CHANNELS.RETRY_JOB,
  TELA_CHANNELS.DELETE_JOB,
  TELA_CHANNELS.POST_PROCESS,
];

export type TelaBackendKind = 'COLAB' | 'LOCAL';
export type TelaModelFamily = 'fl2va' | 'ref2va';
export type TelaGenerationMode = 't2v' | 'r2v' | 'fl2v';
export type TelaAudioPolicy = 'none' | 'generate' | 'forced';
export type TelaRecipeId = 'fast_8s_lora' | 'quality_25s';
export type TelaLocalInstallKind = 'runtime' | 'models' | 'pika' | 'upscale';
export interface TelaLocalInstallRequest {
  readonly kind: TelaLocalInstallKind;
  readonly useMirror: boolean;
}
export type TelaVideoPostProcessRequest = TelaJobRequest & (
  | { readonly effect: 'upscale' }
  | { readonly effect: 'face-zoom'; readonly x: number; readonly y: number; readonly zoom: 1.5 | 2 }
);

export const TELA_MAX_SECONDS = 30;
export const TELA_MAX_FRAMES = 719;

export function snapTelaH3Frames(durationSeconds: number): number {
  const clampedSec = Math.min(TELA_MAX_SECONDS, Math.max(1, Number.isFinite(durationSeconds) ? durationSeconds : 5));
  const rawFrames = Math.round(clampedSec * 24);
  const k = Math.max(1, Math.min(42, Math.round((rawFrames - 5) / 17)));
  return k * 17 + 5;
}

export interface TelaConfig {
  readonly backend: TelaBackendKind;
  readonly colabGpu: 'L4' | 'G4';
  readonly colabSessionName: string;
  readonly colabDriveRoot: string;
  readonly reuseExistingComfyDriveModels: boolean;
  readonly autoStopColabOnIdle: boolean;
  readonly enableSpark: boolean;
  readonly localBinaryPath: string;
  readonly localModelsDir: string;
  readonly localPort: number;
  readonly localVramBudgetGb: number | null;
  readonly defaultRecipe: TelaRecipeId;
  readonly defaultAudio: TelaAudioPolicy;
}

export type TelaRuntimeStage =
  | 'IDLE'
  | 'PROVISIONING_COLAB'
  | 'WAITING_DRIVE_AUTH'
  | 'SYNCING_MODELS'
  | 'STARTING_SERVER'
  | 'STARTING_TUNNEL'
  | 'READY'
  | 'STOPPING'
  | 'ERROR';

export interface TelaRepoFileStatus {
  readonly key: string;
  readonly relativePath: string;
  readonly sizeGbHint: number;
  readonly inDriveOrSource: boolean;
  readonly inLocalRuntime: boolean;
  readonly reusedFromExistingDrive?: boolean;
}

export interface TelaRuntimeStateView {
  readonly config: TelaConfig;
  readonly stage: TelaRuntimeStage;
  readonly stageLabel: string;
  readonly busy: boolean;
  readonly activeFamily: TelaModelFamily | null;
  readonly maxVideoFrames?: number;
  readonly endpointUrl: string | null;
  readonly gpuName: string | null;
  readonly smArch: string | null;
  readonly vramUsedMb: number | null;
  readonly vramTotalMb: number | null;
  readonly colabRemainingCu?: number | null;
  readonly driveAuthUrl: string | null;
  readonly autoStopCountdownSec: number | null;
  readonly repoFiles: readonly TelaRepoFileStatus[];
  readonly lastError: string | null;
  readonly localInstall?: {
    readonly kind: TelaLocalInstallKind;
    readonly name: string;
    readonly bytes: number;
    readonly totalBytes: number;
  };
  readonly logs: readonly {
    readonly id: number;
    readonly at: string;
    readonly level: 'info' | 'warn' | 'error';
    readonly text: string;
  }[];
}

export type TelaPortfolioScope = 'SEGMENT' | 'RANGE' | 'SCENE' | 'SETUP';

export interface TelaEnqueueJobRequest extends ComfyVideoGenerateRequest {
  readonly mode: TelaGenerationMode;
  readonly audioPolicy?: TelaAudioPolicy;
  readonly recipe?: TelaRecipeId;
  readonly sizePreset?: 'preview' | 'full';
  readonly workId?: string;
  readonly divisionId?: string;
  readonly segmentIds?: readonly string[];
  readonly shotId?: string;
  readonly scope?: TelaPortfolioScope;
}

export interface TelaJobResult extends ComfyVideoJobResult {
  readonly hasAudio?: boolean;
  readonly takeId?: string;
  readonly portfolioClipId?: string;
}

export interface TelaJobView extends ComfyVideoJobView {
  readonly projectId: string;
  readonly backend: TelaBackendKind;
  readonly mode: TelaGenerationMode;
  readonly label: string;
  readonly phase?: 'WAITING_RUNTIME';
  readonly sizePreset?: 'preview' | 'full';
  readonly remoteJobId: string | null;
  readonly cancelRequested: boolean;
  readonly progressPercent: number | null;
  readonly frames: number;
  readonly width: number;
  readonly height: number;
  readonly audioPolicy: TelaAudioPolicy;
  readonly result: TelaJobResult | null;
  readonly workId?: string;
  readonly divisionId?: string;
  readonly segmentIds?: readonly string[];
  readonly shotId?: string;
  readonly scope?: TelaPortfolioScope;
  readonly prompt?: string;
  readonly aspectRatio?: ComfyVideoGenerateRequest['aspectRatio'];
  readonly referenceAssets?: readonly ComfyVideoReferenceAsset[];
  readonly firstFrameAssetId?: string;
  readonly firstFrameAssetVersionId?: string;
  readonly lastFrameAssetId?: string;
  readonly lastFrameAssetVersionId?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface TelaProjectRequest {
  readonly projectId: string;
}
export interface TelaJobRequest extends TelaProjectRequest {
  readonly jobId: string;
}
type TelaEmpty = Record<string, never>;

export interface TelaIpcRequestMap {
  [TELA_CHANNELS.GET_STATE]: TelaEmpty;
  [TELA_CHANNELS.SAVE_CONFIG]: TelaConfig;
  [TELA_CHANNELS.PICK_LOCAL_PATH]: { kind: 'binary' | 'models' };
  [TELA_CHANNELS.PROBE_DOCTOR]: TelaEmpty;
  [TELA_CHANNELS.INSTALL_LOCAL]: TelaLocalInstallRequest;
  [TELA_CHANNELS.CANCEL_LOCAL_INSTALL]: TelaEmpty;
  [TELA_CHANNELS.POST_PROCESS]: TelaVideoPostProcessRequest;
  [TELA_CHANNELS.PREPARE_DRIVE_REPO]: { family: TelaModelFamily };
  [TELA_CHANNELS.START_RUNTIME]: { family: TelaModelFamily };
  [TELA_CHANNELS.STOP_RUNTIME]: TelaEmpty;
  [TELA_CHANNELS.FREE_VRAM]: TelaEmpty;
  [TELA_CHANNELS.CONTINUE_DRIVE_AUTH]: TelaEmpty;
  [TELA_CHANNELS.ENQUEUE_JOB]: TelaEnqueueJobRequest;
  [TELA_CHANNELS.JOB_STATUS]: TelaJobRequest;
  [TELA_CHANNELS.LIST_JOBS]: TelaProjectRequest;
  [TELA_CHANNELS.CANCEL_JOB]: TelaJobRequest;
  [TELA_CHANNELS.RETRY_JOB]: TelaJobRequest;
  [TELA_CHANNELS.DELETE_JOB]: TelaJobRequest;
}

export interface TelaViewMap {
  [TELA_CHANNELS.GET_STATE]: TelaRuntimeStateView;
  [TELA_CHANNELS.SAVE_CONFIG]: TelaRuntimeStateView;
  [TELA_CHANNELS.PICK_LOCAL_PATH]: { path: string | null };
  [TELA_CHANNELS.PROBE_DOCTOR]: TelaRuntimeStateView;
  [TELA_CHANNELS.INSTALL_LOCAL]: TelaRuntimeStateView;
  [TELA_CHANNELS.CANCEL_LOCAL_INSTALL]: TelaRuntimeStateView;
  [TELA_CHANNELS.POST_PROCESS]: TelaJobView;
  [TELA_CHANNELS.PREPARE_DRIVE_REPO]: TelaRuntimeStateView;
  [TELA_CHANNELS.START_RUNTIME]: TelaRuntimeStateView;
  [TELA_CHANNELS.STOP_RUNTIME]: TelaRuntimeStateView;
  [TELA_CHANNELS.FREE_VRAM]: TelaRuntimeStateView;
  [TELA_CHANNELS.CONTINUE_DRIVE_AUTH]: TelaRuntimeStateView;
  [TELA_CHANNELS.ENQUEUE_JOB]: TelaJobView;
  [TELA_CHANNELS.JOB_STATUS]: TelaJobView;
  [TELA_CHANNELS.LIST_JOBS]: TelaJobView[];
  [TELA_CHANNELS.CANCEL_JOB]: TelaJobView;
  [TELA_CHANNELS.RETRY_JOB]: TelaJobView;
  [TELA_CHANNELS.DELETE_JOB]: { readonly deleted: true; readonly jobId: string };
}

export type TelaIpcResponseMap = {
  [TChannel in keyof TelaViewMap]:
    { ok: true; value: TelaViewMap[TChannel] } | { ok: false; error: SerializedIpcError };
};

export type TelaApi = {
  [TOperation in keyof typeof TELA_CHANNELS]: (
    request: TelaIpcRequestMap[(typeof TELA_CHANNELS)[TOperation]],
  ) => Promise<TelaViewMap[(typeof TELA_CHANNELS)[TOperation]]>;
} & {
  onStateChanged(listener: (state: TelaRuntimeStateView) => void): () => void;
  onJobsChanged(listener: (job: TelaJobView) => void): () => void;
};
