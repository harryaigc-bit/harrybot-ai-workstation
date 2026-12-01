export const APP_UPDATE_CHANNELS = {
  status: 'app-update:status',
  configure: 'app-update:configure',
  forget: 'app-update:forget',
  mirror: 'app-update:mirror',
  check: 'app-update:check',
  download: 'app-update:download',
  install: 'app-update:install',
  update: 'app-update:update',
} as const;

export interface AppUpdateRelease {
  version: string;
  notes: string;
  bytes: number;
}

export type AppUpdatePlatform = 'windows' | 'linux' | 'macos' | 'unsupported';

export interface AppUpdateStatus {
  /** Whether this packaged build supports applying updates in-app. */
  supported: boolean;
  /** Whether this packaged build can check its own platform release channel. */
  checkSupported: boolean;
  platform: AppUpdatePlatform;
  configured: boolean;
  mirror: string | null;
  mirrorAvailable: boolean;
  requiresAuthorization: boolean;
  phase: 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'installing';
  release: AppUpdateRelease | null;
  releaseUrl: string | null;
  downloadedBytes: number;
  error: string | null;
}

export interface AppUpdateApi {
  status(): Promise<AppUpdateStatus>;
  configure(token: string): Promise<AppUpdateStatus>;
  forget(): Promise<AppUpdateStatus>;
  setMirror(url: string): Promise<AppUpdateStatus>;
  check(): Promise<AppUpdateStatus>;
  download(): Promise<AppUpdateStatus>;
  install(): Promise<AppUpdateStatus>;
  update(useMirror: boolean): Promise<AppUpdateStatus>;
}
