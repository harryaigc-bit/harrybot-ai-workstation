import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

type IpcHandler = (event: { sender: unknown }, ...args: unknown[]) => unknown;
const electronMock = vi.hoisted(() => {
  const handlers = new Map<string, IpcHandler>();
  const owners = new Map<unknown, unknown>();
  return {
    handlers,
    owners,
    ipcMain: {
      handle: (channel: string, handler: IpcHandler): void => {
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
  ipcMain: electronMock.ipcMain,
  BrowserWindow: electronMock.BrowserWindow,
  app: { getPath: () => '' },
  session: { defaultSession: { clearCache: vi.fn(async () => {}) } },
  shell: { openPath: vi.fn(async () => '') },
}));

import { APP_PREFERENCE_CHANNELS } from '../shared/app-preferences';
import { registerAppPreferences } from './app-preferences';
import { DIRECTOR_CORE_TEMP_MAX_AGE_MS } from './director-core-temp';
import {
  buildStorageOverview,
  clearCacheCategory,
  clearLogFiles,
  listLogFiles,
  readLogTail,
} from './storage-maintenance';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function seedFile(path: string, bytes: number): void {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, Buffer.alloc(bytes, 65));
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('storage-maintenance', () => {
  it('measures locations and cache categories while excluding userData from softwareDir size', async () => {
    const base = makeTempDir('hrb-maint-');
    const softwareDir = join(base, 'Hairuibo');
    const userDataDir = join(softwareDir, 'user-data');
    const refDir = join(userDataDir, 'reference-library');
    const tempDir = join(base, 'os-temp');
    mkdirSync(tempDir, { recursive: true });

    seedFile(join(softwareDir, 'Hairuibo.exe'), 500);
    seedFile(join(userDataDir, 'workspaces', 'ws-1', 'project.db'), 1200);
    seedFile(join(refDir, 'database.db'), 800);
    seedFile(join(userDataDir, 'data', 'database.db'), 300);
    seedFile(join(userDataDir, 'registry', 'app-registry.db'), 150);
    seedFile(join(userDataDir, 'Cache', 'f_001'), 200);
    seedFile(join(userDataDir, 'GPUCache', 'data_0'), 100);
    seedFile(join(userDataDir, 'codex-assistant', 'conv.json'), 50);
    seedFile(join(userDataDir, 'codex-assistant', 'images', 'img1.png'), 400);
    seedFile(join(userDataDir, 'logs', 'main.log'), 60);
    seedFile(join(tempDir, 'h3-knowledge-abc123', 'pack.json'), 250);
    seedFile(join(tempDir, 'int01-verified-xyz987', 'schema.json'), 150);
    seedFile(join(tempDir, 'unrelated-folder', 'keep.txt'), 999);

    const overview = await buildStorageOverview({
      mode: 'portable',
      softwareDir,
      userDataDir,
      referenceLibraryDir: refDir,
      tempDir,
    });

    expect(overview.mode).toBe('portable');
    const byKey = new Map(overview.locations.map((item) => [item.key, item]));
    expect(byKey.get('software')?.sizeBytes).toBe(500);
    expect(byKey.get('workspaces')?.sizeBytes).toBe(1200);
    expect(byKey.get('referenceLibrary')?.sizeBytes).toBe(800);
    expect(byKey.get('databases')?.sizeBytes).toBe(450);
    expect(byKey.get('codexAssistant')?.sizeBytes).toBe(450);
    expect(byKey.get('logs')?.sizeBytes).toBe(60);
    expect(overview.totalUserDataBytes).toBe(1200 + 800 + 300 + 150 + 200 + 100 + 50 + 400 + 60);

    const cacheByKey = new Map(overview.caches.map((item) => [item.key, item]));
    expect(cacheByKey.get('chromium')?.sizeBytes).toBe(300);
    expect(cacheByKey.get('chromium')?.fileCount).toBe(2);
    expect(cacheByKey.get('codexImages')?.sizeBytes).toBe(400);
    expect(cacheByKey.get('directorTemp')?.sizeBytes).toBe(400);
    expect(cacheByKey.get('directorTemp')?.fileCount).toBe(2);
  });

  it('clears each cache category safely without touching databases or workspaces', async () => {
    const base = makeTempDir('hrb-clear-');
    const softwareDir = join(base, 'Hairuibo');
    const userDataDir = join(softwareDir, 'user-data');
    const refDir = join(userDataDir, 'reference-library');
    const tempDir = join(base, 'os-temp');

    const dbPath = join(userDataDir, 'workspaces', 'ws-1', 'project.db');
    const refDbPath = join(refDir, 'database.db');
    const convPath = join(userDataDir, 'codex-assistant', 'conv.json');
    const unrelatedTemp = join(tempDir, 'other-tool', 'keep.txt');
    seedFile(dbPath, 1000);
    seedFile(refDbPath, 900);
    seedFile(convPath, 80);
    seedFile(unrelatedTemp, 333);
    seedFile(join(userDataDir, 'Cache', 'sub', 'c1'), 220);
    seedFile(join(userDataDir, 'DawnWebGPUCache', 'd1'), 180);
    seedFile(join(userDataDir, 'codex-assistant', 'images', 'preview.png'), 512);
    const oldDirectorFolder = join(tempDir, 'h3-knowledge-123456');
    seedFile(join(oldDirectorFolder, 'a.json'), 140);
    const now = Date.now() + DIRECTOR_CORE_TEMP_MAX_AGE_MS + 60_000;
    const oldTime = new Date(now - DIRECTOR_CORE_TEMP_MAX_AGE_MS - 120_000);
    utimesSync(oldDirectorFolder, oldTime, oldTime);

    const clearSessionCache = vi.fn(async () => {});
    const deps = {
      mode: 'portable' as const,
      softwareDir,
      userDataDir,
      referenceLibraryDir: refDir,
      tempDir,
      directorTempTiming: { now, processStartedAt: now },
      clearSessionCache,
    };

    const r1 = await clearCacheCategory('chromium', deps);
    expect(clearSessionCache).toHaveBeenCalledTimes(1);
    expect(r1).toEqual({ key: 'chromium', removedFiles: 2, freedBytes: 400, skippedFiles: 0 });
    expect(existsSync(join(userDataDir, 'Cache'))).toBe(true);

    const r2 = await clearCacheCategory('codexImages', deps);
    expect(r2).toEqual({ key: 'codexImages', removedFiles: 1, freedBytes: 512, skippedFiles: 0 });
    expect(existsSync(convPath)).toBe(true);

    const r3 = await clearCacheCategory('directorTemp', deps);
    expect(r3).toEqual({ key: 'directorTemp', removedFiles: 1, freedBytes: 140, skippedFiles: 0 });
    expect(existsSync(join(tempDir, 'h3-knowledge-123456'))).toBe(false);
    expect(existsSync(unrelatedTemp)).toBe(true);

    expect(existsSync(dbPath)).toBe(true);
    expect(existsSync(refDbPath)).toBe(true);
  });

  it('keeps both kinds of live Director Core packages during manual cache cleanup', async () => {
    const base = makeTempDir('hrb-active-director-');
    const tempDir = join(base, 'os-temp');
    const packages = ['h3-knowledge-active', 'int01-verified-active'].map((name) => join(tempDir, name));
    const now = Date.now() + DIRECTOR_CORE_TEMP_MAX_AGE_MS + 60_000;
    const oldTime = new Date(now - DIRECTOR_CORE_TEMP_MAX_AGE_MS - 120_000);
    for (const path of packages) {
      seedFile(join(path, 'in-use.json'), 140);
      utimesSync(path, oldTime, oldTime);
    }

    const result = await clearCacheCategory('directorTemp', {
      mode: 'portable',
      softwareDir: base,
      userDataDir: join(base, 'user-data'),
      referenceLibraryDir: join(base, 'reference-library'),
      tempDir,
      directorTempTiming: { now },
    });

    expect(result).toEqual({ key: 'directorTemp', removedFiles: 0, freedBytes: 0, skippedFiles: 2 });
    for (const path of packages) expect(existsSync(join(path, 'in-use.json'))).toBe(true);
  });

  it('serves storage overview, openPath, and cache clear handlers only to main windows', async () => {
    const base = makeTempDir('hrb-ipc-');
    const softwareDir = join(base, 'Hairuibo');
    const userDataDir = join(softwareDir, 'user-data');
    const refDir = join(userDataDir, 'reference-library');
    seedFile(join(userDataDir, 'workspaces', 'w1', 'project.db'), 128);
    seedFile(join(userDataDir, 'codex-assistant', 'images', 'tmp.png'), 256);

    const win = { webContents: {}, isDestroyed: () => false };
    electronMock.handlers.clear();
    electronMock.owners.clear();
    electronMock.owners.set(win.webContents, win);
    const openPath = vi.fn(async () => '');

    registerAppPreferences({
      storageDeps: () => ({
        mode: 'portable',
        softwareDir,
        userDataDir,
        referenceLibraryDir: refDir,
        tempDir: join(base, 'tmp'),
      }),
      openPath,
    });

    const call = (channel: string, sender: unknown, ...args: unknown[]) =>
      Promise.resolve(electronMock.handlers.get(channel)?.({ sender }, ...args));

    await expect(call(APP_PREFERENCE_CHANNELS.STORAGE_OVERVIEW_GET, {})).rejects.toThrow(
      '只接受主窗口',
    );
    const overview = (await call(
      APP_PREFERENCE_CHANNELS.STORAGE_OVERVIEW_GET,
      win.webContents,
    )) as { mode: string; userDataDir: string };
    expect(overview.mode).toBe('portable');
    expect(overview.userDataDir).toBe(userDataDir);

    const openRes = (await call(
      APP_PREFERENCE_CHANNELS.STORAGE_OPEN_PATH,
      win.webContents,
      'logs',
    )) as { ok: boolean; path: string };
    expect(openRes).toEqual({ ok: true, path: join(userDataDir, 'logs') });
    expect(existsSync(join(userDataDir, 'logs'))).toBe(true);
    expect(openPath).toHaveBeenCalledWith(join(userDataDir, 'logs'));

    const cleared = (await call(
      APP_PREFERENCE_CHANNELS.CACHE_CLEAR,
      win.webContents,
      'codexImages',
    )) as { removedFiles: number; freedBytes: number };
    expect(cleared.removedFiles).toBe(1);
    expect(cleared.freedBytes).toBe(256);
  });

  it('includes voiceprintTts storage path and serves logs overview, safe tail read, and clear IPC', async () => {
    const base = makeTempDir('hrb-logs-');
    const softwareDir = join(base, 'Hairuibo');
    const userDataDir = join(softwareDir, 'user-data');
    const refDir = join(userDataDir, 'reference-library');
    const logsDir = join(userDataDir, 'logs');
    seedFile(join(userDataDir, 'voiceprint-tts', 'models', 'kokoro.onnx'), 1024);
    mkdirSync(logsDir, { recursive: true });
    writeFileSync(join(logsDir, 'startup-diagnostics.log'), 'line-1\nline-2\nline-3\n', 'utf8');
    writeFileSync(join(logsDir, 'older.log'), 'older-entry\n', 'utf8');
    writeFileSync(join(base, 'secret.txt'), 'TOP_SECRET', 'utf8');

    const overview = await buildStorageOverview({
      mode: 'portable',
      softwareDir,
      userDataDir,
      referenceLibraryDir: refDir,
      tempDir: join(base, 'tmp'),
    });
    expect(overview.locations.find((item) => item.key === 'voiceprintTts')?.sizeBytes).toBe(1024);

    const listed = await listLogFiles(logsDir);
    expect(listed.map((f) => f.name).sort()).toEqual(['older.log', 'startup-diagnostics.log']);

    await expect(readLogTail(logsDir, '../../secret.txt')).rejects.toThrow('无效的日志文件名');
    await expect(readLogTail(logsDir, 'missing.log')).rejects.toThrow('未找到日志文件');
    const tail = await readLogTail(logsDir, 'startup-diagnostics.log', 2);
    expect(tail.content).toContain('line-3');
    expect(tail.truncated).toBe(true);

    const win = { webContents: {}, isDestroyed: () => false };
    electronMock.handlers.clear();
    electronMock.owners.clear();
    electronMock.owners.set(win.webContents, win);
    registerAppPreferences({
      storageDeps: () => ({
        mode: 'portable',
        softwareDir,
        userDataDir,
        referenceLibraryDir: refDir,
        tempDir: join(base, 'tmp'),
      }),
    });
    const call = (channel: string, sender: unknown, ...args: unknown[]) =>
      Promise.resolve(electronMock.handlers.get(channel)?.({ sender }, ...args));

    const logsOv = (await call(
      APP_PREFERENCE_CHANNELS.LOGS_OVERVIEW_GET,
      win.webContents,
    )) as { files: { name: string }[]; runtime: { storageMode: string } };
    expect(logsOv.files).toHaveLength(2);
    expect(logsOv.runtime.storageMode).toBe('portable');

    const readRes = (await call(
      APP_PREFERENCE_CHANNELS.LOGS_READ_FILE,
      win.webContents,
      'older.log',
    )) as { content: string };
    expect(readRes.content).toContain('older-entry');

    const cleared = (await call(APP_PREFERENCE_CHANNELS.LOGS_CLEAR, win.webContents)) as {
      removedFiles: number;
    };
    expect(cleared.removedFiles).toBe(2);
    expect(await listLogFiles(logsDir)).toHaveLength(0);
    expect(await clearLogFiles(logsDir)).toMatchObject({ removedFiles: 0 });
  });
});
