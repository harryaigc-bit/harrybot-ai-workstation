/** Preload bridge for the application preferences (no project needed). */
import { ipcRenderer } from 'electron';
import { APP_UPDATE_CHANNELS } from '../shared/app-update';
import type { AppUpdateStatus } from '../shared/app-update';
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
  const update = (
    channel: (typeof APP_UPDATE_CHANNELS)[keyof typeof APP_UPDATE_CHANNELS],
    value?: string | boolean,
  ): Promise<AppUpdateStatus> => ipcRenderer.invoke(channel, value) as Promise<AppUpdateStatus>;
  return {
    updates: {
      status: () => update(APP_UPDATE_CHANNELS.status),
      configure: (token) => update(APP_UPDATE_CHANNELS.configure, token),
      forget: () => update(APP_UPDATE_CHANNELS.forget),
      setMirror: (url) => update(APP_UPDATE_CHANNELS.mirror, url),
      check: () => update(APP_UPDATE_CHANNELS.check),
      download: () => update(APP_UPDATE_CHANNELS.download),
      install: () => update(APP_UPDATE_CHANNELS.install),
      update: (useMirror) => update(APP_UPDATE_CHANNELS.update, useMirror),
    },
    getStorageOverview: () =>
      ipcRenderer.invoke(APP_PREFERENCE_CHANNELS.STORAGE_OVERVIEW_GET) as Promise<StorageOverview>,
    openStoragePath: (key: StoragePathKey) =>
      ipcRenderer.invoke(
        APP_PREFERENCE_CHANNELS.STORAGE_OPEN_PATH,
        key,
      ) as Promise<OpenStoragePathResult>,
    clearCacheCategory: (key: CacheCategoryKey) =>
      ipcRenderer.invoke(APP_PREFERENCE_CHANNELS.CACHE_CLEAR, key) as Promise<CacheClearResult>,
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
