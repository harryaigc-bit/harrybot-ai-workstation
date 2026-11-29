import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WORLD_MAP_V2_CHANNELS as C } from '@hairuibo/ipc-contracts';

type Handler = (event: unknown, raw: unknown) => Promise<unknown>;
const handlers = new Map<string, Handler>();

vi.mock('electron', () => ({
  app: { getPath: () => '', on: vi.fn(), quit: vi.fn() },
  BrowserWindow: { getAllWindows: () => [], fromWebContents: () => null },
  dialog: { showOpenDialog: vi.fn() },
  ipcMain: {
    handle: (channel: string, fn: Handler) => handlers.set(channel, fn),
    removeHandler: (channel: string) => handlers.delete(channel),
  },
}));

const { registerWorldMapV2Host } = await import('./handlers');
const { WorldMapV2ExitGuard } = await import('./exit-guard');

const PROJECT = '11111111-1111-4111-8111-111111111111';
const OTHER = '66666666-6666-4666-8666-666666666666';
const WORK = '22222222-2222-4222-8222-222222222222';

let base: string;
let projectRoot: string;
let active: { projectId: string; sessionId: string; readOnly: boolean; projectRoot: string } | null;
let trusted = true;
let dispose: () => void;
const guard = new WorldMapV2ExitGuard(
  { on: () => undefined, quit: () => undefined },
  () => undefined,
);

const event = { sender: { id: 7, isDestroyed: () => false } };
const call = (channel: string, raw: unknown): Promise<unknown> => {
  const fn = handlers.get(channel);
  if (!fn) throw new Error(`no handler for ${channel}`);
  return fn(event, raw);
};

beforeEach(() => {
  handlers.clear();
  trusted = true;
  base = mkdtempSync(join(tmpdir(), 'wmv2-host-'));
  projectRoot = join(base, 'project');
  mkdirSync(projectRoot);
  active = { projectId: PROJECT, sessionId: 's1', readOnly: false, projectRoot };
  dispose = registerWorldMapV2Host({
    runtime: {
      userDataPath: join(base, 'user'),
      workerFile: join(base, 'no-worker.cjs'),
      nativeBinding: '',
    },
    getActiveProject: () => active,
    isTrustedSender: () => trusted,
    chooseFolder: async () => null,
    sendToRenderer: () => undefined,
    exitGuard: guard,
  });
});
afterEach(() => {
  dispose();
  rmSync(base, { recursive: true, force: true });
});

describe('WorldMap V2 host gate', () => {
  it('refuses every channel from a sender that is not the application window', async () => {
    trusted = false;
    for (const channel of [
      C.STATUS,
      C.CATALOG_LIST,
      C.CATALOG_CREATE,
      C.DIRTY_SET,
      C.EXIT_DECISION,
      C.DISCONNECT,
    ])
      await expect(call(channel, { projectId: PROJECT })).rejects.toThrow('请求来源无效');
  });

  it('refuses when no project is open', async () => {
    active = null;
    await expect(call(C.STATUS, { projectId: PROJECT })).rejects.toThrow('没有打开的项目');
  });

  it('only serves the project that is open (the renderer cannot name another one)', async () => {
    await expect(call(C.STATUS, { projectId: OTHER })).rejects.toThrow('不是当前打开的项目');
    await expect(call(C.CATALOG_LIST, { projectId: OTHER, workId: WORK })).rejects.toThrow();
    await expect(call(C.STATUS, { projectId: 42 })).rejects.toThrow();
  });

  it('reports the storage as available for an editable project and creates unlisted maps', async () => {
    const status = (await call(C.STATUS, { projectId: PROJECT })) as {
      available: boolean;
      readOnly: boolean;
    };
    expect(status).toMatchObject({ available: true, readOnly: false });
    const ids = (await call(C.CATALOG_CREATE, {
      projectId: PROJECT,
      workId: WORK,
      name: '雾港',
      origin: 'BLANK',
    })) as { worldMapId: string; documentId: string };
    expect(ids.worldMapId).toMatch(/^[0-9a-f-]{36}$/);
    // no Save yet: the map is not in the work's list
    expect(await call(C.CATALOG_LIST, { projectId: PROJECT, workId: WORK })).toEqual({ maps: [] });
  });

  it('rejects invalid names, origins and work identifiers', async () => {
    await expect(
      call(C.CATALOG_CREATE, { projectId: PROJECT, workId: WORK, name: '', origin: 'BLANK' }),
    ).rejects.toThrow();
    await expect(
      call(C.CATALOG_CREATE, { projectId: PROJECT, workId: WORK, name: 'x', origin: 'HACK' }),
    ).rejects.toThrow('地图来源无效');
    await expect(
      call(C.CATALOG_CREATE, { projectId: PROJECT, workId: '../etc', name: 'x', origin: 'BLANK' }),
    ).rejects.toThrow('作品标识');
  });

  it('never writes in a read-only project, and reads an empty library', async () => {
    active = { projectId: PROJECT, sessionId: 's2', readOnly: true, projectRoot };
    const status = (await call(C.STATUS, { projectId: PROJECT })) as { readOnly: boolean };
    expect(status.readOnly).toBe(true);
    expect(await call(C.CATALOG_LIST, { projectId: PROJECT, workId: WORK })).toEqual({ maps: [] });
    await expect(
      call(C.CATALOG_CREATE, { projectId: PROJECT, workId: WORK, name: 'x', origin: 'BLANK' }),
    ).rejects.toThrow('只读');
    await expect(
      call(C.CATALOG_SAVED, {
        projectId: PROJECT,
        worldMapId: OTHER,
        revision: 1,
        meta: { widthMeters: 1, heightMeters: 1, objectCount: 0 },
        thumbnailPng: null,
      }),
    ).rejects.toThrow('只读');
    await expect(
      call(C.PACKAGE_IMPORT, {
        projectId: PROJECT,
        workId: WORK,
        name: 'x',
        bytes: new Uint8Array([1]),
      }),
    ).rejects.toThrow('只读');
  });

  it('refuses a connect token for a map the catalog does not know', async () => {
    await expect(
      call(C.CONNECT, {
        token: {
          projectId: PROJECT,
          worldMapId: OTHER,
          documentId: OTHER,
          sessionEpoch: OTHER,
        },
      }),
    ).rejects.toThrow('未找到这张地图');
    await expect(
      call(C.CONNECT, {
        token: { projectId: OTHER, worldMapId: OTHER, documentId: OTHER, sessionEpoch: OTHER },
      }),
    ).rejects.toThrow('不是当前打开的项目');
  });

  it('refuses to deliver an export that was never published, and artifact ids that are not ids', async () => {
    await expect(
      call(C.DELIVER, { projectId: PROJECT, artifactId: OTHER, label: '雾港' }),
    ).rejects.toThrow();
    await expect(
      call(C.DELIVER, { projectId: PROJECT, artifactId: '../../secret', label: 'x' }),
    ).rejects.toThrow('导出标识');
  });

  it('only forwards the unsaved flag of a trusted window', async () => {
    expect(await call(C.DIRTY_SET, { dirty: true })).toBe(true);
    trusted = false;
    await expect(call(C.DIRTY_SET, { dirty: false })).rejects.toThrow('请求来源无效');
  });

  it('the window-session channels need no project, validate the sender and touch only the asking window', async () => {
    // no project is open: the unsaved flag, the close answer and the connection release still work
    active = null;
    expect(await call(C.DIRTY_SET, { dirty: true })).toBe(true);
    expect(await call(C.DISCONNECT, {})).toBe(true);
    // the answer to a close question nobody asked is ignored
    expect(await call(C.EXIT_DECISION, { allow: true })).toBe(false);
    // every one of them refuses a caller that is not the application window
    trusted = false;
    for (const channel of [C.DIRTY_SET, C.EXIT_DECISION, C.DISCONNECT])
      await expect(call(channel, {})).rejects.toThrow('请求来源无效');
  });

  it('a disconnect from a window that holds no connection releases nothing', async () => {
    const ids = (await call(C.CATALOG_CREATE, {
      projectId: PROJECT,
      workId: WORK,
      name: '雾港',
      origin: 'BLANK',
    })) as { worldMapId: string; documentId: string };
    const epoch = '33333333-3333-4333-8333-333333333333';
    const token = {
      projectId: PROJECT,
      worldMapId: ids.worldMapId,
      documentId: ids.documentId,
      sessionEpoch: epoch,
    };
    // the asking window (id 7) holds the connection and can read through it
    expect(await call(C.CONNECT, { token })).toBe(true);
    const owner = event; // the very window that connected (same sender object)
    const storage = handlers.get(C.STORAGE)!;
    await expect(storage(owner, { kind: 'LIST', sessionEpoch: epoch })).resolves.toBeDefined();
    // another window disconnecting changes nothing for the owner
    const stranger = { sender: { id: 99, isDestroyed: () => false } };
    await expect(handlers.get(C.DISCONNECT)!(stranger, {})).resolves.toBe(true);
    await expect(storage(owner, { kind: 'LIST', sessionEpoch: epoch })).resolves.toBeDefined();
    // the owner's own disconnect releases it
    await expect(handlers.get(C.DISCONNECT)!(owner, {})).resolves.toBe(true);
    await expect(storage(owner, { kind: 'LIST', sessionEpoch: epoch })).rejects.toThrow(
      'SENDER_REVOKED',
    );
  });

  it('refuses a package that is empty, too large, not bytes, or for a read-only project, before any map exists', async () => {
    const request = (bytes: unknown) =>
      call(C.PACKAGE_IMPORT, { projectId: PROJECT, workId: WORK, name: '导入的地图', bytes });
    await expect(request(new Uint8Array(0))).rejects.toThrow('地图包');
    await expect(request(new Uint8Array(64 * 1024 * 1024 + 1))).rejects.toThrow('地图包');
    await expect(request('maps/a.wmv2')).rejects.toThrow('地图包'); // a path as text is not bytes
    await expect(request(undefined)).rejects.toThrow('地图包');
    // nothing was created by the refused attempts
    expect(await call(C.CATALOG_LIST, { projectId: PROJECT, workId: WORK })).toEqual({ maps: [] });
    active = { ...active!, readOnly: true };
    await expect(request(new Uint8Array([1, 2, 3]))).rejects.toThrow('只读');
  });

  it('a package that is not a map package is refused with a readable reason and leaves no map behind', async () => {
    await expect(
      call(C.PACKAGE_IMPORT, {
        projectId: PROJECT,
        workId: WORK,
        name: '坏包',
        bytes: new Uint8Array([1, 2, 3, 4]),
      }),
    ).rejects.toThrow();
    expect(await call(C.CATALOG_LIST, { projectId: PROJECT, workId: WORK })).toEqual({ maps: [] });
  });
});
