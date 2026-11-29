/** Preload bridge for the application preferences (no project needed). */
import { ipcRenderer } from 'electron';
import { APP_PREFERENCE_CHANNELS } from '../shared/app-preferences';
import type {
  CacheCategoryKey,
  CacheClearResult,
  HairuiboPreferencesApi,
  LogFileContent,
  LogsClearResult,
  LogsOverview,
  OpenStoragePathResult,
  StorageOverview,
  StoragePathKey,
} from '../shared/app-preferences';

export function createAppPreferencesApi(): HairuiboPreferencesApi {
  return {
    getStorageOverview: () =>
      ipcRenderer.invoke(
        APP_PREFERENCE_CHANNELS.STORAGE_OVERVIEW_GET,
      ) as Promise<StorageOverview>,
    openStoragePath: (key: StoragePathKey) =>
      ipcRenderer.invoke(
        APP_PREFERENCE_CHANNELS.STORAGE_OPEN_PATH,
        key,
      ) as Promise<OpenStoragePathResult>,
    clearCacheCategory: (key: CacheCategoryKey) =>
      ipcRenderer.invoke(
        APP_PREFERENCE_CHANNELS.CACHE_CLEAR,
        key,
      ) as Promise<CacheClearResult>,
    getLogsOverview: () =>
      ipcRenderer.invoke(APP_PREFERENCE_CHANNELS.LOGS_OVERVIEW_GET) as Promise<LogsOverview>,
    readLogFile: (fileName: string) =>
      ipcRenderer.invoke(
        APP_PREFERENCE_CHANNELS.LOGS_READ_FILE,
        fileName,
      ) as Promise<LogFileContent>,
    clearLogs: () =>
      ipcRenderer.invoke(APP_PREFERENCE_CHANNELS.LOGS_CLEAR) as Promise<LogsClearResult>,
  };
}
