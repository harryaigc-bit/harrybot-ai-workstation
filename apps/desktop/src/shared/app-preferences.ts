/**
 * Application-level preferences and maintenance utilities that belong to the workstation rather
 * than an open project (storage overview, open directory, cache cleanup, and runtime logs).
 */
export const APP_PREFERENCE_CHANNELS = {
  STORAGE_OVERVIEW_GET: 'hairuibo:app-preferences:storage-overview-get',
  STORAGE_OPEN_PATH: 'hairuibo:app-preferences:storage-open-path',
  CACHE_CLEAR: 'hairuibo:app-preferences:cache-clear',
  LOGS_OVERVIEW_GET: 'hairuibo:app-preferences:logs-overview-get',
  LOGS_READ_FILE: 'hairuibo:app-preferences:logs-read-file',
  LOGS_CLEAR: 'hairuibo:app-preferences:logs-clear',
} as const;

export type StorageMode = 'portable' | 'system' | 'env';

export const STORAGE_PATH_KEYS = [
  'userData',
  'workspaces',
  'referenceLibrary',
  'codexAssistant',
  'voiceprintTts',
  'databases',
  'logs',
  'software',
] as const;

export type StoragePathKey = (typeof STORAGE_PATH_KEYS)[number];

export function isStoragePathKey(value: unknown): value is StoragePathKey {
  return typeof value === 'string' && STORAGE_PATH_KEYS.includes(value as StoragePathKey);
}

export const CACHE_CATEGORY_KEYS = ['chromium', 'codexImages', 'directorTemp'] as const;

export type CacheCategoryKey = (typeof CACHE_CATEGORY_KEYS)[number];

export function isCacheCategoryKey(value: unknown): value is CacheCategoryKey {
  return typeof value === 'string' && CACHE_CATEGORY_KEYS.includes(value as CacheCategoryKey);
}

export interface StorageLocationItem {
  readonly key: StoragePathKey;
  readonly label: string;
  readonly description: string;
  readonly path: string;
  readonly exists: boolean;
  readonly sizeBytes: number;
  readonly fileCount: number;
}

export interface CacheCategoryItem {
  readonly key: CacheCategoryKey;
  readonly label: string;
  readonly description: string;
  readonly path: string;
  readonly exists: boolean;
  readonly sizeBytes: number;
  readonly fileCount: number;
}

export interface StorageOverview {
  readonly mode: StorageMode;
  readonly softwareDir: string;
  readonly userDataDir: string;
  readonly totalUserDataBytes: number;
  readonly locations: readonly StorageLocationItem[];
  readonly caches: readonly CacheCategoryItem[];
}

export interface OpenStoragePathResult {
  readonly ok: boolean;
  readonly path: string;
  readonly error?: string;
}

export interface CacheClearResult {
  readonly key: CacheCategoryKey;
  readonly removedFiles: number;
  readonly freedBytes: number;
  readonly skippedFiles: number;
}

export interface LogFileItem {
  readonly name: string;
  readonly sizeBytes: number;
  readonly updatedAt: string;
}

export interface LogsOverview {
  readonly logsDir: string;
  readonly totalBytes: number;
  readonly files: readonly LogFileItem[];
  readonly latestFileName: string | null;
  readonly latestTail: string;
  readonly truncated: boolean;
  readonly nativeDb: {
    readonly ok: boolean;
    readonly detail: string | null;
  };
  readonly runtime: {
    readonly appVersion: string;
    readonly electron: string;
    readonly chrome: string;
    readonly node: string;
    readonly platform: string;
    readonly storageMode: StorageMode;
  };
}

export interface LogFileContent {
  readonly fileName: string;
  readonly content: string;
  readonly truncated: boolean;
  readonly sizeBytes: number;
}

export interface LogsClearResult {
  readonly removedFiles: number;
  readonly freedBytes: number;
  readonly skippedFiles: number;
}

export interface HairuiboPreferencesApi {
  readonly updates?: import('./app-update').AppUpdateApi;
  readonly getStorageOverview?: () => Promise<StorageOverview>;
  readonly openStoragePath?: (key: StoragePathKey) => Promise<OpenStoragePathResult>;
  readonly clearCacheCategory?: (key: CacheCategoryKey) => Promise<CacheClearResult>;
  readonly getLogsOverview?: () => Promise<LogsOverview>;
  readonly readLogFile?: (fileName: string) => Promise<LogFileContent>;
  readonly clearLogs?: () => Promise<LogsClearResult>;
}
