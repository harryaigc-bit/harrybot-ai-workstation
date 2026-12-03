import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

type Handler = (event: { sender: unknown }, ...args: unknown[]) => unknown;

const electron = vi.hoisted(() => {
  const handlers = new Map<string, Handler>();
  const owners = new Map<unknown, unknown>();
  return {
    handlers,
    owners,
    ipcMain: {
      handle: (channel: string, handler: Handler): void => {
        handlers.set(channel, handler);
      },
      removeHandler: (channel: string): void => {
        handlers.delete(channel);
      },
    },
    BrowserWindow: {
      fromWebContents: (contents: unknown): unknown => owners.get(contents) ?? null,
    },
  };
});

vi.mock('electron', () => ({
  app: { getVersion: () => '0.1.81', getPath: () => tmpdir() },
  session: { defaultSession: { clearCache: vi.fn(async () => undefined) } },
  shell: { openPath: vi.fn(async () => '') },
  ipcMain: electron.ipcMain,
  BrowserWindow: electron.BrowserWindow,
}));
vi.mock('./ipc/reference-library-handlers', () => ({
  getReferenceLibraryHost: () => ({ resolveDirectory: () => ({ directory: tmpdir() }) }),
}));
vi.mock('./native-database-check', () => ({
  checkNativeDatabase: () => ({ ok: true, detail: null }),
}));

import { APP_PREFERENCE_CHANNELS } from '../shared/app-preferences';
import { registerAppPreferences } from './app-preferences';

describe('application preferences (main process)', () => {
  let directory: string;
  const window = { webContents: {}, isDestroyed: () => false };
  const call = (channel: string, sender: unknown, ...args: unknown[]): Promise<unknown> =>
    Promise.resolve(electron.handlers.get(channel)?.({ sender }, ...args));

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'm14-prefs-'));
    electron.handlers.clear();
    electron.owners.clear();
    electron.owners.set(window.webContents, window);
    registerAppPreferences({
      storageDeps: () => ({
        mode: 'portable',
        softwareDir: directory,
        userDataDir: join(directory, 'user-data'),
        referenceLibraryDir: join(directory, 'ref'),
        tempDir: directory,
        clearSessionCache: vi.fn(async () => undefined),
      }),
    });
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('serves storage and log overview to the main application window', async () => {
    const storage = (await call(APP_PREFERENCE_CHANNELS.STORAGE_OVERVIEW_GET, window.webContents)) as {
      mode: string;
    };
    expect(storage.mode).toBe('portable');

    const logs = (await call(APP_PREFERENCE_CHANNELS.LOGS_OVERVIEW_GET, window.webContents)) as {
      nativeDb: { ok: boolean };
    };
    expect(logs.nativeDb.ok).toBe(true);
  });

  it('refuses invalid storage/cache keys and any sender that is not an application window', async () => {
    await expect(
      call(APP_PREFERENCE_CHANNELS.STORAGE_OPEN_PATH, window.webContents, 'unknown'),
    ).rejects.toThrow('无效的存储路径');
    await expect(
      call(APP_PREFERENCE_CHANNELS.CACHE_CLEAR, window.webContents, 'unknown'),
    ).rejects.toThrow('无效的缓存分类');
    await expect(
      call(APP_PREFERENCE_CHANNELS.STORAGE_OVERVIEW_GET, { id: 'mirror' }),
    ).rejects.toThrow('只接受主窗口');
    await expect(
      call(APP_PREFERENCE_CHANNELS.LOGS_OVERVIEW_GET, { id: 'mirror' }),
    ).rejects.toThrow('只接受主窗口');
  });
});
