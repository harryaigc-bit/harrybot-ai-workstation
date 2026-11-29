/**
 * M14+: Google Colab CLI management contracts for the ComfyUI floating overlay.
 *
 * Authentication tokens remain exclusively in OS keyring via official `google-colab-cli`.
 * Non-secret configuration, usage balance, active sessions, SSH tunnel mapping status, and
 * user-safe execution logs cross IPC here to drive the overlay `Colab 算力` panel.
 */

export const COLAB_GPU_TYPES = ['T4', 'L4', 'A100', 'H100', 'G4', 'CPU'] as const;
export type ColabGpuType = (typeof COLAB_GPU_TYPES)[number];

export const COLAB_VIDEO_PRESETS = [
  'minimax_h3_turbo',
  'minimax_h3_standard',
  'minimax_h3_balanced_hd',
  'minimax_h3_quality_hd',
  'minimax_h3_reference_hd',
  'wan22_5b_hd',
  'minimax_h3_compact',
  'none',
] as const;
export type ColabVideoPresetId = (typeof COLAB_VIDEO_PRESETS)[number];

export const COLAB_MODEL_CATEGORIES = [
  'diffusion_models',
  'text_encoders',
  'vae',
  'loras',
  'checkpoints',
  'controlnet',
  'model_patches',
  'embeddings',
  'upscale_models',
  'latent_upscale_models',
] as const;
export type ColabModelCategory = (typeof COLAB_MODEL_CATEGORIES)[number];

export type ColabAuthMode = 'oauth2' | 'adc';

export type ColabConnectionStage =
  | 'IDLE'
  | 'REFRESHING'
  | 'INSTALLING_CLI'
  | 'LOGGING_IN'
  | 'CREATING_SESSION'
  | 'MOUNTING_DRIVE'
  | 'WAITING_DRIVE_AUTH'
  | 'DOWNLOADING_MODELS'
  | 'PREPARING_MODELS'
  | 'STARTING_COMFYUI'
  | 'STARTING_TUNNEL'
  | 'CONNECTING_MIRROR'
  | 'CONNECTED'
  | 'ERROR';

export type ColabErrorKind =
  | 'CAPACITY_BUSY'
  | 'TOO_MANY_SESSIONS'
  | 'QUOTA_DENIED'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'AUTH'
  | 'SSH_LIMIT'
  | 'ENV_MISSING'
  | 'COMFY_START'
  | 'UNKNOWN';

export interface ColabErrorGuide {
  readonly kind: ColabErrorKind;
  readonly title: string;
  readonly reason: string;
  readonly suggestion: string;
  readonly noChargeLikely?: boolean;
  readonly suggestedGpu?: ColabGpuType;
}

export interface ColabCliEnvironment {
  readonly checked: boolean;
  readonly cliInstalled: boolean;
  readonly cliPath: string | null;
  readonly cliVersion: string | null;
  readonly pythonPath: string | null;
  readonly sshAvailable: boolean;
  readonly sshPath: string | null;
}

export interface ColabAuthState {
  readonly mode: ColabAuthMode;
  readonly loggedIn: boolean;
  readonly email: string | null;
  readonly expiresIn: string | null;
  readonly awaitingCode: boolean;
  readonly authUrl: string | null;
}

export interface ColabUsageInfo {
  readonly balance: number | null;
  readonly usageRatePerHour: number | null;
  readonly activeAssignments: number | null;
  readonly updatedAt: string | null;
}

export interface ColabSessionInfo {
  readonly name: string;
  readonly endpoint: string;
  readonly hardware: string;
  readonly shape: string;
  readonly variant: string;
  readonly orphaned: boolean;
}

export interface ColabConfig {
  readonly gpu: ColabGpuType;
  readonly highMem: boolean;
  readonly mountDrive: boolean;
  readonly sessionName: string;
  readonly remoteComfyDir: string;
  readonly remotePort: number;
  readonly extraLaunchArgs: string;
  readonly preStartScript: string;
  readonly authMode: ColabAuthMode;
  readonly customCliPath: string;
  readonly driveModelsDir: string;
  readonly localModelsDir: string;
  readonly videoModelPreset: ColabVideoPresetId;
  readonly autoDownloadMissingModels: boolean;
  readonly syncModelsToLocalSsd: boolean;
}

export const DEFAULT_COLAB_CONFIG: ColabConfig = {
  gpu: 'T4',
  highMem: false,
  mountDrive: true,
  sessionName: 'hairuibo-comfy',
  remoteComfyDir: '',
  remotePort: 8188,
  extraLaunchArgs: '',
  preStartScript: '',
  authMode: 'oauth2',
  customCliPath: '',
  driveModelsDir: '',
  localModelsDir: '/content/local-models',
  videoModelPreset: 'minimax_h3_turbo',
  autoDownloadMissingModels: true,
  syncModelsToLocalSsd: true,
};

export interface ColabModelFileStatus {
  readonly category: ColabModelCategory;
  readonly filename: string;
  readonly sizeGbHint: number;
  readonly inDrive: boolean;
  readonly driveBytes: number;
  readonly inLocalSsd: boolean;
  readonly localBytes: number;
  readonly synced: boolean;
}

export interface ColabModelsSummary {
  readonly preset: ColabVideoPresetId;
  readonly driveModelsDir: string;
  readonly localModelsDir: string;
  readonly driveFreeGb: number | null;
  readonly localFreeGb: number | null;
  readonly files: readonly ColabModelFileStatus[];
  readonly readyForVideo: boolean;
  readonly checkedAt: string;
}

export interface ColabTunnelInfo {
  readonly active: boolean;
  readonly sessionName: string | null;
  readonly localPort: number | null;
  readonly remotePort: number | null;
  readonly mappedUrl: string | null;
}

export interface ColabLogEntry {
  readonly id: number;
  readonly at: string;
  readonly level: 'info' | 'warn' | 'error';
  readonly text: string;
}

export interface ColabStateView {
  readonly environment: ColabCliEnvironment;
  readonly auth: ColabAuthState;
  readonly usage: ColabUsageInfo;
  readonly sessions: readonly ColabSessionInfo[];
  readonly config: ColabConfig;
  readonly stage: ColabConnectionStage;
  readonly stageLabel: string;
  readonly busy: boolean;
  readonly lastError: string | null;
  readonly errorGuide?: ColabErrorGuide | null;
  readonly driveAuthUrl: string | null;
  readonly tunnel: ColabTunnelInfo;
  readonly models?: ColabModelsSummary | null;
  readonly logs: readonly ColabLogEntry[];
}

export type ComfyOverlayColabRequest =
  | { readonly op: 'GET_STATE' }
  | { readonly op: 'REFRESH' }
  | { readonly op: 'INSTALL_CLI' }
  | { readonly op: 'START_LOGIN' }
  | { readonly op: 'SUBMIT_AUTH_CODE'; readonly code: string }
  | { readonly op: 'CANCEL_LOGIN' }
  | { readonly op: 'LOGOUT' }
  | { readonly op: 'OPEN_BILLING' }
  | { readonly op: 'OPEN_AUTH_URL' }
  | { readonly op: 'CONTINUE_DRIVE_AUTH' }
  | { readonly op: 'SAVE_CONFIG'; readonly config: Partial<ColabConfig> }
  | { readonly op: 'LAUNCH_AND_CONNECT'; readonly sessionName?: string }
  | { readonly op: 'CONNECT_MIRROR' }
  | { readonly op: 'DISCONNECT_TUNNEL' }
  | { readonly op: 'STOP_SESSION'; readonly sessionName: string }
  | { readonly op: 'STOP_ALL_SESSIONS' }
  | { readonly op: 'OPEN_COLAB_URL'; readonly sessionName: string }
  | { readonly op: 'INSPECT_MODELS'; readonly sessionName?: string }
  | {
      readonly op: 'PREPARE_MODELS';
      readonly sessionName?: string;
      readonly downloadMissing?: boolean;
      readonly syncToLocal?: boolean;
    }
  | {
      readonly op: 'DOWNLOAD_CUSTOM_MODEL';
      readonly sessionName?: string;
      readonly repoId: string;
      readonly remoteFile: string;
      readonly category: ColabModelCategory;
      readonly syncToLocal?: boolean;
    }
  | { readonly op: 'CANCEL_OPERATION' }
  | { readonly op: 'CLEAR_LOGS' };
