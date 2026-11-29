/**
 * Main-process side of the application preferences & maintenance handlers.
 * Only an application window may call these.
 */
import { app, BrowserWindow, ipcMain, session, shell } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import {
  APP_PREFERENCE_CHANNELS,
  isCacheCategoryKey,
  isStoragePathKey,
} from '../shared/app-preferences';
import type {
  CacheClearResult,
  LogFileContent,
  LogsClearResult,
  LogsOverview,
  OpenStoragePathResult,
  StorageOverview,
} from '../shared/app-preferences';
import { getReferenceLibraryHost } from './ipc/reference-library-handlers';
import { checkNativeDatabase } from './native-database-check';
import { getActiveStorageLocation } from './storage-location';
import {
  buildStorageOverview,
  clearCacheCategory,
  clearLogFiles,
  ensureCreatableDirectory,
  listLogFiles,
  readLogTail,
  type StorageMaintenanceDeps,
} from './storage-maintenance';

function assertApplicationWindow(event: IpcMainInvokeEvent): void {
  const window = BrowserWindow.fromWebContents(event.sender);
  if (!window || window.isDestroyed() || window.webContents !== event.sender) {
    throw new Error('应用设置只接受主窗口的请求。');
  }
}

function defaultStorageDeps(): StorageMaintenanceDeps {
  const loc = getActiveStorageLocation({
    softwareDir: dirname(resolve(app.getPath('exe'))),
    userDataPath: app.getPath('userData'),
  });
  return {
    mode: loc.mode,
    softwareDir: loc.softwareDir,
    userDataDir: loc.userDataPath,
    referenceLibraryDir: getReferenceLibraryHost().resolveDirectory().directory,
    tempDir: tmpdir(),
    clearSessionCache: () => session.defaultSession.clearCache(),
  };
}

export interface AppPreferenceDeps {
  readonly storageDeps?: () => StorageMaintenanceDeps;
  readonly openPath?: (targetPath: string) => Promise<string>;
}

export function registerAppPreferences(deps: AppPreferenceDeps = {}): void {
  for (const channel of Object.values(APP_PREFERENCE_CHANNELS)) ipcMain.removeHandler(channel);

  ipcMain.handle(
    APP_PREFERENCE_CHANNELS.STORAGE_OVERVIEW_GET,
    async (event): Promise<StorageOverview> => {
      assertApplicationWindow(event);
      const storage = (deps.storageDeps ?? defaultStorageDeps)();
      return buildStorageOverview(storage);
    },
  );
  ipcMain.handle(
    APP_PREFERENCE_CHANNELS.STORAGE_OPEN_PATH,
    async (event, key: unknown): Promise<OpenStoragePathResult> => {
      assertApplicationWindow(event);
      if (!isStoragePathKey(key)) throw new Error('无效的存储路径类别。');
      const storage = (deps.storageDeps ?? defaultStorageDeps)();
      const overview = await buildStorageOverview(storage);
      const item = overview.locations.find((entry) => entry.key === key);
      if (!item) throw new Error('未找到对应的存储路径。');
      try {
        ensureCreatableDirectory(key, item.path);
      } catch (error) {
        return {
          ok: false,
          path: item.path,
          error: error instanceof Error ? error.message : '无法创建目录。',
        };
      }
      if (!existsSync(item.path)) {
        return {
          ok: false,
          path: item.path,
          error: '该目录尚不存在，请先配置或生成对应内容。',
        };
      }
      const openDir = deps.openPath ?? ((targetPath: string) => shell.openPath(targetPath));
      const failure = await openDir(item.path);
      return failure === ''
        ? { ok: true, path: item.path }
        : { ok: false, path: item.path, error: failure };
    },
  );
  ipcMain.handle(
    APP_PREFERENCE_CHANNELS.CACHE_CLEAR,
    async (event, key: unknown): Promise<CacheClearResult> => {
      assertApplicationWindow(event);
      if (!isCacheCategoryKey(key)) throw new Error('无效的缓存分类。');
      const storage = (deps.storageDeps ?? defaultStorageDeps)();
      return clearCacheCategory(key, storage);
    },
  );
  ipcMain.handle(
    APP_PREFERENCE_CHANNELS.LOGS_OVERVIEW_GET,
    async (event): Promise<LogsOverview> => {
      assertApplicationWindow(event);
      const storage = (deps.storageDeps ?? defaultStorageDeps)();
      const logsDir = resolve(storage.userDataDir, 'logs');
      const files = await listLogFiles(logsDir);
      const totalBytes = files.reduce((sum, f) => sum + f.sizeBytes, 0);
      const latestFileName = files[0]?.name ?? null;
      let latestTail = '';
      let truncated = false;
      if (latestFileName) {
        try {
          const tail = await readLogTail(logsDir, latestFileName);
          latestTail = tail.content;
          truncated = tail.truncated;
        } catch {
          latestTail = '';
        }
      }
      const nativeDb = checkNativeDatabase();
      const versions = process.versions ?? {};
      return {
        logsDir,
        totalBytes,
        files,
        latestFileName,
        latestTail,
        truncated,
        nativeDb: {
          ok: nativeDb.ok,
          detail: nativeDb.detail,
        },
        runtime: {
          appVersion: typeof app?.getVersion === 'function' ? app.getVersion() : '0.0.0',
          electron: versions.electron ?? '',
          chrome: versions.chrome ?? '',
          node: versions.node ?? '',
          platform: process.platform,
          storageMode: storage.mode,
        },
      };
    },
  );
  ipcMain.handle(
    APP_PREFERENCE_CHANNELS.LOGS_READ_FILE,
    async (event, fileName: unknown): Promise<LogFileContent> => {
      assertApplicationWindow(event);
      if (typeof fileName !== 'string') throw new Error('无效的日志文件名。');
      const storage = (deps.storageDeps ?? defaultStorageDeps)();
      const logsDir = resolve(storage.userDataDir, 'logs');
      return readLogTail(logsDir, fileName);
    },
  );
  ipcMain.handle(
    APP_PREFERENCE_CHANNELS.LOGS_CLEAR,
    async (event): Promise<LogsClearResult> => {
      assertApplicationWindow(event);
      const storage = (deps.storageDeps ?? defaultStorageDeps)();
      const logsDir = resolve(storage.userDataDir, 'logs');
      return clearLogFiles(logsDir);
    },
  );
}
