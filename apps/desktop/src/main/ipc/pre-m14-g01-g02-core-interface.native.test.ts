/**
 * Pre-M14 G-01 + G-02 — legacy IPC errors and secure project entry against REAL services (native)
 *
 * Only Electron is faked (ipcMain registry, one BrowserWindow sender, the native dialog's
 * return value, app paths under .tmp/). Behind it everything is production code: the real
 * Project / Story / Character / Database Entry / Asset / World Map handler modules, the
 * shared ProjectSessionService, ProjectService.create with the production migrations, the
 * real App Registry and Global databases, real project folders and files.
 *
 * Every rejection is checked the way the Renderer receives it: Electron's
 * "Error invoking remote method '<ch>': <String(error)>" string, decoded by decodeIpcError.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

const h = vi.hoisted(() => {
  const paths: Record<string, string> = {};
  return {
    handlers: new Map<string, (...args: any[]) => any>(),
    paths,
    dialogQueue: [] as Array<{ canceled: boolean; filePaths: string[] }>,
    dialogCalls: 0,
    sender: { id: 'main-window-webcontents' },
  };
});

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (...args: any[]) => any) => h.handlers.set(channel, fn),
    removeHandler: (channel: string) => h.handlers.delete(channel),
    on: vi.fn(),
  },
  BrowserWindow: {
    getAllWindows: () => [{ isDestroyed: () => false, webContents: h.sender }],
    fromWebContents: () => null,
  },
  dialog: {
    showOpenDialog: async () => {
      h.dialogCalls += 1;
      return h.dialogQueue.shift() ?? { canceled: true, filePaths: [] };
    },
  },
  app: {
    getPath: (name: string) => h.paths[name] ?? h.paths['userData'],
    getVersion: () => '0.0.0-test',
    on: vi.fn(),
  },
}));

import { DatabaseClient, DATABASE_SCOPES, getMigrationsForScope } from '@hairuibo/database';
import { StoryService } from '@hairuibo/story-engine';
import {
  ASSET_ERROR_CODES,
  CHARACTER_ERROR_CODES,
  DB_ERROR_CODES,
  LOCATION_ERROR_CODES,
  PROJECT_ERROR_CODES,
  STORY_ERROR_CODES,
} from '@hairuibo/error-codes';
import {
  ASSET_CHANNELS,
  CHARACTER_CHANNELS,
  DATABASE_ENTRY_CHANNELS,
  LOCATION_CHANNELS,
  PROJECT_CHANNELS,
  STORY_CHANNELS,
  WORLD_MAP_CHANNELS as WM,
  decodeIpcError,
  type IpcErrorPayload,
} from '@hairuibo/ipc-contracts';
import { registerProjectHandlers } from './project-handlers';
import { registerStoryHandlers } from './story-handlers';
import { registerCharacterHandlers } from './character-handlers';
import { registerDatabaseEntryHandlers } from './database-entry-handlers';
import { registerAssetHandlers } from './asset-handlers';
import { registerWorldMapHandlers } from './world-map-handlers';
import { getRegistryDatabase } from './project-session-access';

const BASE = resolve('../../.tmp/pre-m14-impl/g01-g02', `run-${Date.now().toString(36)}`);
const PARENT = join(BASE, 'user-chosen-parent');
const USER_DATA = join(BASE, 'userData');
const DOCUMENTS = join(BASE, 'documents');
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const UNTRUSTED = { id: 'devtools-or-foreign-frame' };
const seenMessages: string[] = [];

function call(channel: string, ...args: unknown[]): Promise<any> {
  const handler = h.handlers.get(channel);
  if (!handler) throw new Error(`no handler for ${channel}`);
  return Promise.resolve(handler({ sender: h.sender }, ...args));
}
function callAs(sender: unknown, channel: string, request: unknown): Promise<any> {
  return Promise.resolve(h.handlers.get(channel)!({ sender }, request));
}

/** Reject as the Renderer sees it (Electron string → decodeIpcError). */
async function fail(channel: string, promise: Promise<unknown>): Promise<IpcErrorPayload> {
  let thrown: unknown;
  try {
    await promise;
  } catch (error) {
    thrown = error;
  }
  if (thrown === undefined) throw new Error(`${channel}: expected a rejection`);
  expect(thrown).toBeInstanceOf(Error);
  const wire = `Error invoking remote method '${channel}': ${String(thrown)}`;
  expect(wire).not.toContain('[object Object]');
  const decoded = decodeIpcError(new Error(wire));
  seenMessages.push(decoded.message, JSON.stringify(decoded));
  return decoded;
}
const choose = (folder: string): void => {
  h.dialogQueue.push({ canceled: false, filePaths: [folder] });
};

function readProjectDb<T>(root: string, read: (db: ReturnType<DatabaseClient['getDb']>) => T): T {
  const client = new DatabaseClient({
    scope: DATABASE_SCOPES.PROJECT,
    directoryPath: root,
    readonly: true,
  });
  client.connect();
  try {
    return read(client.getDb());
  } finally {
    client.dispose();
  }
}

function stl(header: string): Uint8Array {
  const bytes = new Uint8Array(134);
  for (let i = 0; i < header.length; i++) bytes[i] = header.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  view.setUint32(80, 1, true);
  [0, 1, 0, 0, 0, 0, 10, 0, 0, 0, 0, 10].forEach((f, i) => view.setFloat32(84 + i * 4, f, true));
  return bytes;
}

describe('Pre-M14 G-01 + G-02 core interfaces → real services (native)', () => {
  let projectA: string; // created through create-with-dialog
  let rootA: string; // its folder (an opaque UUID name chosen by ProjectService)
  let legacyRoot: string;
  let legacyProject: string; // created through the legacy create channel

  beforeAll(() => {
    h.paths['userData'] = USER_DATA;
    h.paths['documents'] = DOCUMENTS;
    for (const dir of [USER_DATA, DOCUMENTS, PARENT]) {
      mkdirSync(dir, { recursive: true });
    }
    registerProjectHandlers();
    registerStoryHandlers();
    registerCharacterHandlers();
    registerDatabaseEntryHandlers();
    registerAssetHandlers();
    registerWorldMapHandlers();
  });

  afterAll(async () => {
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    // Nothing a user could read may contain internal detail.
    for (const text of seenMessages) {
      expect(text).not.toContain('[object Object]');
      expect(text).not.toMatch(
        /[A-Za-z]:\\|\/Users\/|\bat \w+ \(|SELECT |INSERT |constraint failed/,
      );
      expect(text).not.toContain(BASE);
    }
  });

  it('G-02 list: empty state before any project is registered', async () => {
    expect(await call(PROJECT_CHANNELS.LIST, {})).toEqual({ projects: [] });
    expect(await call(PROJECT_CHANNELS.LIST)).toEqual({ projects: [] });
    expect(await call(PROJECT_CHANNELS.LIST_RECENT, {})).toEqual({ projects: [] });
  });

  it('G-01: legacy channels without an open project answer PROJECT_NOT_OPEN in Chinese', async () => {
    const someProject = randomUUID();
    for (const [channel, request] of [
      [STORY_CHANNELS.STORY_LIST, { projectId: someProject }],
      [CHARACTER_CHANNELS.CHARACTER_GET, { projectId: someProject, characterId: 'c' }],
      [ASSET_CHANNELS.GET, { projectId: someProject, assetId: 'a' }],
      [LOCATION_CHANNELS.LOCATION_GET, { projectId: someProject, id: 'l' }],
    ] as const) {
      expect(await fail(channel, call(channel, request))).toMatchObject({
        code: PROJECT_ERROR_CODES.PROJECT_NOT_OPEN,
        message: '当前没有打开的项目，请先打开项目',
      });
    }
  });

  it('G-02 create: sender and exact request shape are checked before any dialog opens', async () => {
    const ch = PROJECT_CHANNELS.CREATE_WITH_DIALOG;
    expect(await fail(ch, callAs(UNTRUSTED, ch, { name: 'x', type: 'MOVIE' }))).toMatchObject({
      code: PROJECT_ERROR_CODES.PROJECT_IPC_SENDER_INVALID,
      message: '请求来源无效',
    });
    const cases: Array<[unknown, string]> = [
      [null, '请求参数无效：必须是对象'],
      [['x'], '请求参数无效：必须是对象'],
      ['name', '请求参数无效：必须是对象'],
      [{ type: 'MOVIE' }, '项目名称必须是文字'],
      [{ name: '   ', type: 'MOVIE' }, '项目名称不能为空'],
      [{ name: 'x'.repeat(101), type: 'MOVIE' }, '项目名称不能超过 100 个字符'],
      [{ name: 'a\u0007b', type: 'MOVIE' }, '项目名称包含不允许的控制字符'],
      [{ name: '片子', type: 'NOT_A_TYPE' }, '项目类型无效'],
      [{ name: '片子', type: 'MOVIE', parentDir: PARENT }, '请求参数无效：包含不支持的字段'],
      [{ name: '片子', type: 'MOVIE', projectRoot: PARENT }, '请求参数无效：包含不支持的字段'],
      [{ name: '片子', type: 'MOVIE', openAfterCreate: 'yes' }, 'openAfterCreate 必须是布尔值'],
      [{ name: '片子', type: 'MOVIE', resolutionWidth: -1 }, '数值参数无效'],
      [{ name: '片子', type: 'MOVIE', aspectRatio: '../x' }, '画面比例无效'],
    ];
    for (const [request, message] of cases) {
      expect(await fail(ch, call(ch, request))).toMatchObject({
        code: PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID,
        message,
      });
    }
    expect(await fail(ch, call(ch))).toMatchObject({ message: '请求参数无效：必须是对象' });
    expect(h.dialogCalls).toBe(0);
    expect(readdirSync(PARENT)).toEqual([]);
  });

  it('G-02 create: cancelling the folder dialog is a typed outcome and writes nothing', async () => {
    h.dialogQueue.push({ canceled: true, filePaths: [] });
    expect(
      await call(PROJECT_CHANNELS.CREATE_WITH_DIALOG, { name: '取消的项目', type: 'MOVIE' }),
    ).toEqual({ status: 'CANCELLED' });
    expect(h.dialogCalls).toBe(1);
    expect(readdirSync(PARENT)).toEqual([]);
    expect(await call(PROJECT_CHANNELS.LIST, {})).toEqual({ projects: [] });
  });

  it('G-02 create: unusable folders are refused in Chinese and nothing is created', async () => {
    const ch = PROJECT_CHANNELS.CREATE_WITH_DIALOG;
    const aFile = join(BASE, 'a-file.txt');
    writeFileSync(aFile, 'not a folder');
    const cases: Array<[string, string]> = [
      [join(BASE, 'does-not-exist'), '所选文件夹不存在，请重新选择'],
      [aFile, '所选位置不是文件夹，请重新选择'],
      ['relative/folder', '所选位置无效，请重新选择文件夹'],
    ];
    for (const [folder, message] of cases) {
      choose(folder);
      expect(await fail(ch, call(ch, { name: '坏位置', type: 'MOVIE' }))).toEqual({
        code: PROJECT_ERROR_CODES.PROJECT_PATH_INVALID,
        message,
      });
    }
    expect(readdirSync(PARENT)).toEqual([]);
  });

  it('G-02 create: a real project with production migrations, registered, opened, no path returned', async () => {
    choose(PARENT);
    const created = await call(PROJECT_CHANNELS.CREATE_WITH_DIALOG, {
      name: '  雾港档案  ',
      type: 'SHORT_DRAMA',
      description: '一部短剧',
      aspectRatio: '9:16',
    });
    expect(created).toMatchObject({
      status: 'CREATED',
      opened: true,
      project: {
        name: '雾港档案',
        type: 'SHORT_DRAMA',
        availability: 'AVAILABLE',
        availabilityMessage: null,
        isCurrent: true,
      },
    });
    expect(typeof created.sessionId).toBe('string');
    projectA = created.project.projectId;
    expect(JSON.stringify(created)).not.toContain(BASE);
    expect(JSON.stringify(created)).not.toMatch(/\\\\|project\.db/);

    // On disk: exactly one new folder in the chosen parent, no staging leftovers.
    const folders = readdirSync(PARENT);
    expect(folders).toHaveLength(1);
    expect(folders[0]).not.toMatch(/staging/);
    const root = join(PARENT, folders[0]!);
    rootA = root;
    expect(existsSync(join(root, 'project.db'))).toBe(true);
    expect(JSON.parse(readFileSync(join(root, 'project.manifest.json'), 'utf-8'))).toMatchObject({
      projectId: projectA,
      projectName: '雾港档案',
    });
    // Every production PROJECT migration is applied.
    const expected = getMigrationsForScope(DATABASE_SCOPES.PROJECT).map((m) => m.id);
    const applied = readProjectDb(root, (db) =>
      (db.prepare('SELECT id FROM _migrations').all() as Array<{ id: string }>).map((r) => r.id),
    );
    expect([...applied].sort()).toEqual([...expected].sort());
    const row = readProjectDb(root, (db) =>
      db.prepare('SELECT name, type FROM t_project WHERE id = ?').get(projectA),
    );
    expect(row).toEqual({ name: '雾港档案', type: 'SHORT_DRAMA' });

    const context = await call(PROJECT_CHANNELS.GET_CURRENT_CONTEXT);
    expect(context).toMatchObject({ projectId: projectA, readOnly: false });
    expect((await call(PROJECT_CHANNELS.LIST, {})).projects).toEqual([
      expect.objectContaining({ projectId: projectA, name: '雾港档案', isCurrent: true }),
    ]);
    const recent = await call(PROJECT_CHANNELS.LIST_RECENT, {});
    expect(recent.projects[0]).toMatchObject({ projectId: projectA, displayName: '雾港档案' });
  });

  it('G-02 create: refuses a folder inside an existing project', async () => {
    const ch = PROJECT_CHANNELS.CREATE_WITH_DIALOG;
    for (const folder of [rootA, join(rootA, 'assets')]) {
      expect(existsSync(folder)).toBe(true);
      choose(folder);
      expect(await fail(ch, call(ch, { name: '嵌套', type: 'MOVIE' }))).toEqual({
        code: PROJECT_ERROR_CODES.PROJECT_PATH_INVALID,
        message: '不能在已有项目的文件夹内创建新项目，请选择其他位置',
      });
    }
    expect(readdirSync(PARENT)).toHaveLength(1);
  });

  it('G-01: errors of the five legacy modules reach the Renderer as code + Chinese message', async () => {
    const P = projectA;
    // Success contracts are unchanged.
    const created = await call(STORY_CHANNELS.STORY_CREATE, { projectId: P, title: '第一案' });
    expect(created.story).toMatchObject({ projectId: P, title: '第一案' });
    expect((await call(STORY_CHANNELS.STORY_LIST, { projectId: P })).total).toBe(1);

    const cases: Array<[string, unknown, string, string]> = [
      [
        STORY_CHANNELS.STORY_GET,
        { projectId: P, storyId: 'missing' },
        STORY_ERROR_CODES.STORY_NOT_FOUND,
        '故事不存在',
      ],
      [
        CHARACTER_CHANNELS.CHARACTER_GET,
        { projectId: P, characterId: 'missing' },
        CHARACTER_ERROR_CODES.CHARACTER_NOT_FOUND,
        '角色不存在',
      ],
      [
        LOCATION_CHANNELS.LOCATION_GET,
        { projectId: P, id: 'missing' },
        LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
        '场景地点不存在',
      ],
      [
        ASSET_CHANNELS.GET,
        { projectId: P, assetId: 'missing' },
        ASSET_ERROR_CODES.ASSET_NOT_FOUND,
        '素材不存在',
      ],
    ];
    for (const [channel, request, code, message] of cases) {
      expect(await fail(channel, call(channel, request))).toMatchObject({ code, message });
    }
    // Database entry (Global database) and project module errors are Chinese too.
    const entry = await fail(
      DATABASE_ENTRY_CHANNELS.DB_ENTRY_GET,
      call(DATABASE_ENTRY_CHANNELS.DB_ENTRY_GET, { id: 'missing' }),
    );
    expect(entry.code).toMatch(/^HAIRUIBO_DBENTRY_/);
    expect(entry.message).toMatch(/[\u4e00-\u9fff]/);
    const rename = await fail(
      PROJECT_CHANNELS.RENAME,
      call(PROJECT_CHANNELS.RENAME, { projectId: randomUUID(), newName: '新名' }),
    );
    expect(rename.code).toMatch(/^HAIRUIBO_(PROJECT|DB)_/);
    expect(rename.message).toMatch(/[\u4e00-\u9fff]/);
  });

  it('G-01: invalid requests, internal exceptions and unknown structured errors', async () => {
    const P = projectA;
    for (const [channel, args] of [
      [STORY_CHANNELS.STORY_CREATE, [null]],
      [STORY_CHANNELS.STORY_CREATE, ['story']],
      [STORY_CHANNELS.STORY_CREATE, [[P]]],
      [STORY_CHANNELS.STORY_LIST, []],
      [CHARACTER_CHANNELS.CHARACTER_GET, []],
      [ASSET_CHANNELS.GET, [42]],
    ] as const) {
      expect(await fail(channel, call(channel, ...args))).toEqual({
        code: 'IPC_REQUEST_INVALID',
        message: '请求参数无效',
        context: { channel },
      });
    }

    const spy = vi.spyOn(StoryService.prototype, 'listStories');
    spy.mockImplementationOnce(() => {
      throw new Error('boom: SQLITE internal at C:\\secret\\project.db');
    });
    const internal = await fail(
      STORY_CHANNELS.STORY_LIST,
      call(STORY_CHANNELS.STORY_LIST, { projectId: P }),
    );
    expect(internal).toEqual({ code: 'UNKNOWN_ERROR', message: '操作失败，请稍后重试' });

    spy.mockImplementationOnce(() => {
      // A non-Error structured throw, as some legacy code paths produce.
      // eslint-disable-next-line no-throw-literal
      throw {
        code: 'LEGACY_STRUCTURED',
        message: 'raw english',
        context: { id: '7', projectRoot: 'C:\\x' },
      };
    });
    expect(
      await fail(STORY_CHANNELS.STORY_LIST, call(STORY_CHANNELS.STORY_LIST, { projectId: P })),
    ).toEqual({ code: 'LEGACY_STRUCTURED', message: '操作失败，请稍后重试', context: { id: '7' } });
    spy.mockRestore();

    // A foreign projectId never writes into the open project and never leaks SQL.
    const foreign = await fail(
      STORY_CHANNELS.STORY_CREATE,
      call(STORY_CHANNELS.STORY_CREATE, { projectId: randomUUID(), title: '越界' }),
    );
    expect(foreign.message).toMatch(/[\u4e00-\u9fff]/);
    expect((await call(STORY_CHANNELS.STORY_LIST, { projectId: P })).total).toBe(1);
  });

  it('G-02 open-by-id and G-01 read-only rejection on a real read-only session', async () => {
    const ch = PROJECT_CHANNELS.OPEN_BY_ID;
    await call(PROJECT_CHANNELS.CLOSE);
    expect((await call(PROJECT_CHANNELS.LIST, {})).projects[0].isCurrent).toBe(false);

    const ro = await call(ch, { projectId: projectA, readOnly: true });
    expect(ro).toMatchObject({ readOnly: true, project: { projectId: projectA, isCurrent: true } });
    expect(JSON.stringify(ro)).not.toContain(BASE);
    // Raw SQLITE_READONLY from the story repository → the read-only code and message.
    expect(
      await fail(
        STORY_CHANNELS.STORY_CREATE,
        call(STORY_CHANNELS.STORY_CREATE, { projectId: projectA, title: '只读写入' }),
      ),
    ).toEqual({
      code: PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE,
      message: '当前项目以只读方式打开，不能修改',
    });
    // The character repository wraps every insert failure in its own business code
    // (pre-existing, kept as-is); the user still sees the read-only message, not SQL.
    expect(
      await fail(
        CHARACTER_CHANNELS.COLLECTION_CREATE,
        call(CHARACTER_CHANNELS.COLLECTION_CREATE, { projectId: projectA, name: '只读合集' }),
      ),
    ).toEqual({
      code: CHARACTER_ERROR_CODES.CHARACTER_COLLECTION_NOT_FOUND,
      message: '当前项目以只读方式打开，不能修改',
    });
    expect((await call(STORY_CHANNELS.STORY_LIST, { projectId: projectA })).total).toBe(1);

    const rw = await call(ch, { projectId: projectA });
    expect(rw.readOnly).toBe(false);
    expect(rw.sessionId).not.toBe(ro.sessionId);
    // Same project, same mode: the open session is reused.
    expect((await call(ch, { projectId: projectA })).sessionId).toBe(rw.sessionId);

    expect(await fail(ch, call(ch, { projectId: 'not-a-uuid' }))).toMatchObject({
      code: PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID,
      message: '项目标识无效',
    });
    expect(await fail(ch, call(ch, { projectId: projectA, projectRoot: 'C:\\x' }))).toMatchObject({
      code: PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID,
    });
    expect(await fail(ch, call(ch, { projectId: randomUUID() }))).toMatchObject({
      code: DB_ERROR_CODES.PROJECT_NOT_REGISTERED,
      message: '项目未登记，无法打开',
    });
    expect(await fail(ch, callAs(UNTRUSTED, ch, { projectId: projectA }))).toMatchObject({
      code: PROJECT_ERROR_CODES.PROJECT_IPC_SENDER_INVALID,
    });
  });

  it('G-02: the legacy create channel refuses a Renderer-supplied location', async () => {
    const ch = PROJECT_CHANNELS.CREATE;
    const elsewhere = join(BASE, 'renderer-chosen');
    mkdirSync(elsewhere, { recursive: true });
    expect(
      await fail(ch, call(ch, { name: '旧通道', type: 'MOVIE', parentDir: elsewhere })),
    ).toMatchObject({
      code: PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID,
      message: '不能由界面指定项目保存位置，请通过“新建项目”选择文件夹',
    });
    expect(readdirSync(elsewhere)).toEqual([]);
    expect(await fail(ch, call(ch, { name: '', type: 'MOVIE' }))).toMatchObject({
      message: '项目名称不能为空',
    });
    // Without a location it still works (Main-owned default folder), same response shape.
    const legacy = await call(ch, { name: '旧通道项目', type: 'MOVIE' });
    expect(legacy).toMatchObject({ name: '旧通道项目', type: 'MOVIE' });
    expect(Object.keys(legacy).sort()).toEqual(
      ['name', 'projectDbPath', 'projectId', 'projectRoot', 'type'].sort(),
    );
    expect(readdirSync(DOCUMENTS)).toHaveLength(1);
    legacyProject = legacy.projectId;
    legacyRoot = legacy.projectRoot;
  });

  it('Integration: create → open → import real asset → bind → normalize → close / reopen → verify', async () => {
    choose(PARENT);
    const created = await call(PROJECT_CHANNELS.CREATE_WITH_DIALOG, {
      name: '地形集成项目',
      type: 'MOVIE',
    });
    const P = created.project.projectId as string;
    expect(created.opened).toBe(true);
    const map = await call(WM.WORLD_MAP_CREATE, { projectId: P, name: '集成地图' });
    const external = join(BASE, 'user-files');
    mkdirSync(external, { recursive: true });
    const bytes = stl('g01 g02 integration');
    writeFileSync(join(external, 'terrain.stl'), bytes);
    h.dialogQueue.push({ canceled: false, filePaths: [join(external, 'terrain.stl')] });
    const imported = await call(ASSET_CHANNELS.IMPORT, { projectId: P });
    expect(imported.status).toBe('IMPORTED');
    const versionId = imported.storedFile.versionId as string;

    const bound = await call(WM.WORLD_MAP_SOURCE_BIND, {
      projectId: P,
      worldMapId: map.id,
      assetId: imported.assetId,
    });
    expect(bound.state ?? bound.binding?.state ?? JSON.stringify(bound)).toMatch(/NOT_NORMALIZED/);
    const normalized = await call(WM.WORLD_MAP_TERRAIN_NORMALIZE, {
      projectId: P,
      worldMapId: map.id,
    });
    expect(normalized.operation).toBe('NORMALIZED');
    expect(normalized.terrain.currentVersion.sources[0]).toMatchObject({
      assetVersionId: versionId,
      fileHash: sha256(bytes),
    });

    await call(PROJECT_CHANNELS.CLOSE);
    const reopened = await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    expect(reopened.project).toMatchObject({ projectId: P, name: '地形集成项目' });
    const list = await call(WM.WORLD_MAP_SOURCE_LIST, { projectId: P, worldMapId: map.id });
    expect(list.bindings[0].pin).toMatchObject({
      state: 'PINNED_CURRENT',
      pinnedAssetVersionId: versionId,
      pinnedAssetVersionNumber: 1,
    });
    const validation = await call(WM.WORLD_MAP_TERRAIN_VALIDATE, {
      projectId: P,
      worldMapId: map.id,
    });
    expect(validation).toMatchObject({
      state: 'READY',
      sourceProtection: 'PINNED',
      contentVerified: true,
    });

    await call(PROJECT_CHANNELS.CLOSE);
    const rootP = (await call(PROJECT_CHANNELS.RESOLVE_ROOT, { projectId: P })) as string;
    const facts = readProjectDb(rootP, (db) => ({
      map: db.prepare('SELECT project_id FROM t_world_map WHERE id = ?').get(map.id),
      version: db
        .prepare('SELECT asset_id, hash_sha256 FROM t_asset_version WHERE id = ?')
        .get(versionId),
      fk: db.prepare('PRAGMA foreign_key_check').all(),
    }));
    expect(facts).toEqual({
      map: { project_id: P },
      version: { asset_id: imported.assetId, hash_sha256: sha256(bytes) },
      fk: [],
    });
  });

  it('G-02 list: real names, stable order, cloned / imported, missing / moved / unreadable', async () => {
    // Clone and export → import through the real lifecycle channels.
    const clones = join(BASE, 'clones');
    const exports = join(BASE, 'exports');
    const imports = join(BASE, 'imports');
    for (const dir of [clones, exports, imports]) mkdirSync(dir, { recursive: true });
    const clone = await call(PROJECT_CHANNELS.DUPLICATE, {
      sourceProjectId: projectA,
      sourceProjectRoot: rootA,
      newName: '雾港档案 副本',
      targetParent: clones,
    });
    const exported = await call(PROJECT_CHANNELS.EXPORT, {
      projectRoot: rootA,
      outputDir: exports,
      appVersion: '0.0.0-test',
    });
    const imported = await call(PROJECT_CHANNELS.IMPORT, {
      archivePath: exported.exportPath,
      targetParent: imports,
      newName: '导入的雾港',
      appVersion: '0.0.0-test',
    });

    let list = (await call(PROJECT_CHANNELS.LIST, {})).projects as any[];
    const byId = new Map(list.map((p) => [p.projectId, p]));
    expect(byId.get(projectA)).toMatchObject({ name: '雾港档案', availability: 'AVAILABLE' });
    expect(byId.get(legacyProject)).toMatchObject({
      name: '旧通道项目',
      availability: 'AVAILABLE',
    });
    expect(byId.get(clone.projectId)).toMatchObject({
      name: '雾港档案 副本',
      availability: 'AVAILABLE',
    });
    expect(byId.get(imported.projectId)).toMatchObject({
      name: '导入的雾港',
      availability: 'AVAILABLE',
    });
    expect(list).toHaveLength(5);
    const seen = list.map((p) => p.lastSeenAt);
    expect(seen).toEqual([...seen].sort().reverse());
    expect(JSON.stringify(list)).not.toContain(BASE);
    expect(list.every((p) => !('projectPath' in p) && p.isCurrent === false)).toBe(true);

    // Equal timestamps: the order falls back to projectId and is stable across calls.
    const registry = await getRegistryDatabase();
    registry
      .prepare("UPDATE t_registered_project SET last_seen_at = '2026-10-16T00:00:00.000Z'")
      .run();
    list = (await call(PROJECT_CHANNELS.LIST, {})).projects;
    const ids = list.map((p: any) => p.projectId);
    expect(ids).toEqual([...ids].sort());
    expect(
      (await call(PROJECT_CHANNELS.LIST, { limit: 2 })).projects.map((p: any) => p.projectId),
    ).toEqual(ids.slice(0, 2));
    expect(
      await fail(PROJECT_CHANNELS.LIST, call(PROJECT_CHANNELS.LIST, { limit: 0 })),
    ).toMatchObject({
      code: PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID,
    });

    // Moved away / replaced / corrupted.
    renameSync(legacyRoot, `${legacyRoot}-moved`);
    const cloneManifest = join(clone.projectRoot, 'project.manifest.json');
    const manifest = JSON.parse(readFileSync(cloneManifest, 'utf-8'));
    writeFileSync(cloneManifest, JSON.stringify({ ...manifest, projectId: randomUUID() }));
    writeFileSync(join(imported.projectRoot, 'project.db'), 'this is not a sqlite database');

    const after = new Map(
      ((await call(PROJECT_CHANNELS.LIST, {})).projects as any[]).map((p) => [p.projectId, p]),
    );
    expect(after.get(legacyProject)).toMatchObject({
      availability: 'MISSING',
      availabilityMessage: '项目文件夹不存在或已被移动',
      name: null,
    });
    expect(after.get(clone.projectId)).toMatchObject({
      availability: 'MISMATCH',
      availabilityMessage: '该位置现在不是这个项目，可能已被移动或替换',
    });
    expect(after.get(imported.projectId)).toMatchObject({
      availability: 'UNREADABLE',
      availabilityMessage: '无法读取项目数据',
      name: '导入的雾港',
    });
    expect(after.get(projectA)).toMatchObject({ availability: 'AVAILABLE', name: '雾港档案' });
    expect(
      await fail(
        PROJECT_CHANNELS.OPEN_BY_ID,
        call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: legacyProject }),
      ),
    ).toMatchObject({
      code: PROJECT_ERROR_CODES.PROJECT_PATH_MISSING,
      message: '无法打开项目：项目文件夹不存在或已被移动',
    });
    expect(
      await fail(
        PROJECT_CHANNELS.OPEN_BY_ID,
        call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: clone.projectId }),
      ),
    ).toMatchObject({ code: PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH });
    // Restore the moved folder: the entry becomes available again.
    renameSync(`${legacyRoot}-moved`, legacyRoot);
    const back = ((await call(PROJECT_CHANNELS.LIST, {})).projects as any[]).find(
      (p) => p.projectId === legacyProject,
    );
    expect(back).toMatchObject({ availability: 'AVAILABLE', name: '旧通道项目' });
  });

  it('G-02 restart: a fresh main process lists and reopens the same projects', async () => {
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    const before = ((await call(PROJECT_CHANNELS.LIST, {})).projects as any[]).map((p) => [
      p.projectId,
      p.name,
      p.availability,
    ]);
    vi.resetModules();
    h.handlers.clear();
    const fresh = await import('./project-handlers');
    fresh.registerProjectHandlers();
    const after = ((await call(PROJECT_CHANNELS.LIST, {})).projects as any[]).map((p) => [
      p.projectId,
      p.name,
      p.availability,
    ]);
    expect(after).toEqual(before);
    const reopened = await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: projectA });
    expect(reopened.project).toMatchObject({
      projectId: projectA,
      name: '雾港档案',
      isCurrent: true,
    });
    await call(PROJECT_CHANNELS.CLOSE);
  });
});
