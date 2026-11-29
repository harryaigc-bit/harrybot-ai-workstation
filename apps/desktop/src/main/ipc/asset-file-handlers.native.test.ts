/**
 * Pre-M14 G-05: asset file IPC handlers against REAL services, files and database (native)
 *
 * Only Electron's ipcMain and the native dialog's RESULT are faked (a dialog cannot be clicked
 * in a test; the handler still calls chooseFile on the requesting event). Behind the handlers:
 * the real AssetImportService, a file-backed project DB migrated by the production runner, and
 * real external files.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve, sep } from 'node:path';

const handlerMap = new Map<string, (...args: any[]) => any>();
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: any[]) => any) => handlerMap.set(channel, handler),
    on: vi.fn(),
  },
  BrowserWindow: { getAllWindows: () => [], fromWebContents: () => null },
  dialog: { showOpenDialog: vi.fn() },
  app: { getPath: vi.fn().mockReturnValue('/mock/userData'), getVersion: vi.fn() },
}));

import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import { AssetImportService } from '@hairuibo/asset-core';
import { ASSET_ERROR_CODES } from '@hairuibo/error-codes';
import { ASSET_CHANNELS as C } from '@hairuibo/ipc-contracts';
import {
  AssetIpcError,
  registerAssetFileHandlers,
  type AssetFileActiveProject,
  type AssetFileDialogRequest,
} from './asset-file-handlers';
import { notifyProjectClosed } from './project-close-hooks';

const TMP_BASE = resolve('../../.tmp/pre-m14-impl/g05-ipc');
const P = 'p1';
const WINDOW = { id: 'main-window' };
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** Minimal valid PNG (signature + IHDR) of a given width. */
function png(width: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, 10);
  return bytes;
}

async function rejection(
  promise: Promise<unknown>,
): Promise<{ code: string; message: string; context?: unknown }> {
  try {
    await promise;
  } catch (error) {
    if (!(error instanceof AssetIpcError)) throw error;
    return JSON.parse(error.message) as { code: string; message: string };
  }
  throw new Error('expected a rejection');
}

describe('Pre-M14 G-05 asset file IPC handlers → real services (native)', () => {
  let caseDir: string;
  let root: string;
  let external: string;
  let client: DatabaseClient;
  let active: AssetFileActiveProject | null;
  let nextFile: string | null;
  let dialogs: AssetFileDialogRequest[];
  let dispose: () => void;

  const call = (channel: string, request: unknown, sender: unknown = WINDOW): Promise<any> =>
    handlerMap.get(channel)!({ sender }, request);
  const rows = (table: string): number =>
    (client.getDb().prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  const staged = (): string[] =>
    existsSync(join(root, 'temp/asset-staging'))
      ? readdirSync(join(root, 'temp/asset-staging'))
      : [];
  const writeExternal = (name: string, bytes: Uint8Array): string => {
    const path = join(external, name);
    writeFileSync(path, bytes);
    return path;
  };

  beforeEach(() => {
    handlerMap.clear();
    mkdirSync(TMP_BASE, { recursive: true });
    caseDir = mkdtempSync(join(TMP_BASE, 'case-'));
    root = join(caseDir, 'project');
    external = join(caseDir, 'user-files');
    mkdirSync(external, { recursive: true });
    client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
    client.connect();
    expect(
      new MigrationRunner().run(client.getDb(), getMigrationsForScope(DATABASE_SCOPES.PROJECT))
        .errors,
    ).toEqual([]);
    client
      .getDb()
      .exec(
        `INSERT INTO t_project (id, name, type, storage_path) VALUES ('${P}', 'P', 'FILM', '/p'), ('p2', 'Q', 'FILM', '/q')`,
      );
    active = { projectId: P, sessionId: 's1', readOnly: false, projectRoot: root };
    nextFile = null;
    dialogs = [];
    dispose = registerAssetFileHandlers({
      getActiveProject: () => active,
      getProjectDb: () => client.getDb(),
      isTrustedSender: (sender) => sender === WINDOW,
      chooseFile: async (event, request) => {
        expect(event.sender).toBe(WINDOW); // the dialog is opened for the requesting window
        dialogs.push(request);
        return nextFile;
      },
      createService: (db, projectRoot) => new AssetImportService(db, { projectRoot }),
    });
  });

  afterEach(() => {
    dispose();
    client.dispose();
    if (!caseDir.startsWith(TMP_BASE + sep)) throw new Error('unsafe cleanup path');
    rmSync(caseDir, { recursive: true, force: true });
  });

  it('registers exactly the five file channels', () => {
    expect([...handlerMap.keys()].sort()).toEqual(
      [C.IMPORT, C.REPLACE, C.RELINK, C.CREATE_TEMPORARY, C.PROMOTE_TEMPORARY].sort(),
    );
  });

  it('import with accept IMAGE opens a pictures-only dialog; any other value is refused before a dialog opens', async () => {
    expect(await call(C.IMPORT, { projectId: P, accept: 'IMAGE' })).toEqual({
      status: 'CANCELLED',
    });
    expect(dialogs).toEqual([{ title: '选择作品海报', buttonLabel: '选择', imageOnly: true }]);
    dialogs.length = 0;
    await expect(call(C.IMPORT, { projectId: P, accept: 'VIDEO' })).rejects.toBeDefined();
    expect(dialogs).toEqual([]);
    expect(rows('t_asset')).toBe(0);
    // a picture chosen that way is imported like any other and can be attached to a work (the poster)
    nextFile = writeExternal('poster.png', png(40));
    const imported = await call(C.IMPORT, { projectId: P, accept: 'IMAGE', tags: ['kind:poster'] });
    expect(imported).toMatchObject({ status: 'IMPORTED', type: 'IMAGE' });
  });

  it('import: cancel → CANCELLED (nothing written); choose → IMPORTED with a verified copy', async () => {
    expect(await call(C.IMPORT, { projectId: P })).toEqual({ status: 'CANCELLED' });
    expect(dialogs).toEqual([{ title: '导入素材', buttonLabel: '导入' }]);
    expect(rows('t_asset')).toBe(0);

    const bytes = png(40);
    nextFile = writeExternal('海报.png', bytes);
    const result = await call(C.IMPORT, { projectId: P, name: '海报', tags: ['kind:poster'] });
    expect(result).toMatchObject({
      status: 'IMPORTED',
      name: '海报',
      type: 'IMAGE',
      storedFile: {
        versionNumber: 1,
        sizeBytes: bytes.length,
        hashSha256: sha256(bytes),
        mimeType: 'image/png',
        width: 40,
        originalName: '海报.png',
      },
    });
    expect(result.storedFile.storagePath).toMatch(/^assets\/objects\//);
    expect(sha256(readFileSync(join(root, result.storedFile.storagePath)))).toBe(sha256(bytes));
    expect(JSON.stringify(result)).not.toContain(external); // no external path crosses back
  });

  it('import duplicate: staged for a decision, resolved by stagingId without a second dialog', async () => {
    const bytes = png(12);
    nextFile = writeExternal('a.png', bytes);
    const first = await call(C.IMPORT, { projectId: P });
    nextFile = writeExternal('b.png', bytes);
    const pending = await call(C.IMPORT, { projectId: P });
    expect(pending).toMatchObject({
      status: 'DUPLICATE_DECISION_REQUIRED',
      duplicateInfo: { existingAssetId: first.assetId },
      originalName: 'b.png',
    });
    expect(staged()).toHaveLength(1);

    const missingDecision = await rejection(
      call(C.IMPORT, { projectId: P, stagingId: pending.stagingId }),
    );
    expect(missingDecision.message).toBe('请求无效：确认重复文件时必须提供 duplicateDecision');
    const dialogCount = dialogs.length;
    const kept = await call(C.IMPORT, {
      projectId: P,
      stagingId: pending.stagingId,
      duplicateDecision: 'KEEP_BOTH',
    });
    expect(kept.status).toBe('IMPORTED');
    expect(dialogs).toHaveLength(dialogCount); // no new dialog
    expect(rows('t_asset')).toBe(2);
    expect(staged()).toEqual([]);

    const stale = await rejection(
      call(C.IMPORT, { projectId: P, stagingId: pending.stagingId, duplicateDecision: 'SKIP' }),
    );
    expect(stale).toMatchObject({
      code: ASSET_ERROR_CODES.ASSET_IMPORT_STAGING_NOT_FOUND,
      message: '待确认的导入已失效，请重新选择文件',
    });
  });

  it('pending staged files are discarded when the project closes or the session changes', async () => {
    const bytes = png(7);
    nextFile = writeExternal('a.png', bytes);
    await call(C.IMPORT, { projectId: P });
    nextFile = writeExternal('b.png', bytes);
    const pending = await call(C.IMPORT, { projectId: P });
    expect(staged()).toHaveLength(1);
    notifyProjectClosed();
    await vi.waitFor(() => expect(staged()).toEqual([]));
    expect(
      (
        await rejection(
          call(C.IMPORT, { projectId: P, stagingId: pending.stagingId, duplicateDecision: 'SKIP' }),
        )
      ).code,
    ).toBe(ASSET_ERROR_CODES.ASSET_IMPORT_STAGING_NOT_FOUND);

    nextFile = writeExternal('c.png', bytes);
    const again = await call(C.IMPORT, { projectId: P });
    expect(again.status).toBe('DUPLICATE_DECISION_REQUIRED');
    active = { ...active!, sessionId: 's2' }; // a new project session
    nextFile = null;
    await call(C.IMPORT, { projectId: P });
    expect(staged()).toEqual([]);
  });

  it('replace and relink go through the dialog and the verified pipeline', async () => {
    const v1 = png(20);
    const v2 = png(21);
    nextFile = writeExternal('v1.png', v1);
    const imported = await call(C.IMPORT, { projectId: P });
    nextFile = null;
    expect(await call(C.REPLACE, { projectId: P, assetId: imported.assetId })).toEqual({
      status: 'CANCELLED',
    });
    nextFile = writeExternal('v2.png', v2);
    const replaced = await call(C.REPLACE, { projectId: P, assetId: imported.assetId });
    expect(replaced).toMatchObject({
      status: 'REPLACED',
      previousVersionId: imported.storedFile.versionId,
      storedFile: { versionNumber: 2 },
    });
    expect(sha256(readFileSync(join(root, imported.storedFile.storagePath)))).toBe(sha256(v1));

    rmSync(join(root, replaced.storedFile.storagePath));
    nextFile = writeExternal('v1-again.png', v1);
    const wrong = await rejection(call(C.RELINK, { projectId: P, assetId: imported.assetId }));
    expect(wrong).toMatchObject({
      code: ASSET_ERROR_CODES.ASSET_RELINK_FAILED,
      message: '所选文件与素材记录的内容不一致，无法重新链接',
    });
    nextFile = writeExternal('v2-found.png', v2);
    expect(await call(C.RELINK, { projectId: P, assetId: imported.assetId })).toMatchObject({
      status: 'RELINKED',
      healthState: 'HEALTHY',
    });
    expect(dialogs.map((d) => d.title)).toContain('重新链接素材文件（必须是同一文件）');
  });

  it('temporary results: inside temp/ only; promotion makes a verified formal asset', async () => {
    const bytes = png(9);
    mkdirSync(join(root, 'temp/gen'), { recursive: true });
    writeFileSync(join(root, 'temp/gen/out.png'), bytes);
    const temp = await call(C.CREATE_TEMPORARY, {
      projectId: P,
      tempPath: 'temp/gen/out.png',
      type: 'IMAGE',
    });
    expect(temp.status).toBe('ACTIVE');
    const outside = await rejection(
      call(C.CREATE_TEMPORARY, {
        projectId: P,
        tempPath: writeExternal('x.png', bytes),
        type: 'IMAGE',
      }),
    );
    expect(outside).toMatchObject({
      code: ASSET_ERROR_CODES.ASSET_PATH_UNSAFE,
      message: '路径不安全：超出项目受控目录',
    });
    const promoted = await call(C.PROMOTE_TEMPORARY, {
      projectId: P,
      tempResultId: temp.tempResultId,
      name: '结果',
    });
    expect(promoted).toMatchObject({
      name: '结果',
      tempResultId: temp.tempResultId,
      storedFile: { hashSha256: sha256(bytes) },
    });
  });

  it('sender, project, read-only and argument checks hold for every file channel', async () => {
    const valid: Record<string, Record<string, unknown>> = {
      [C.IMPORT]: { projectId: P },
      [C.REPLACE]: { projectId: P, assetId: 'a' },
      [C.RELINK]: { projectId: P, assetId: 'a' },
      [C.CREATE_TEMPORARY]: { projectId: P, tempPath: 'temp/x.png', type: 'IMAGE' },
      [C.PROMOTE_TEMPORARY]: { projectId: P, tempResultId: 't', name: 'n' },
    };
    for (const [channel, request] of Object.entries(valid)) {
      expect(await rejection(call(channel, request, { id: 'devtools' }))).toMatchObject({
        code: ASSET_ERROR_CODES.ASSET_IPC_SENDER_INVALID,
        message: '请求来源无效',
      });
      expect(await rejection(call(channel, { ...request, projectId: 'p2' }))).toMatchObject({
        code: ASSET_ERROR_CODES.ASSET_PROJECT_MISMATCH,
        message: '请求的项目不是当前打开的项目',
      });
      for (const bad of [null, 'x', 5, []]) {
        expect((await rejection(call(channel, bad))).code).toBe(
          ASSET_ERROR_CODES.ASSET_REQUEST_INVALID,
        );
      }
    }
    expect((await rejection(call(C.REPLACE, { projectId: P }))).message).toBe(
      '请求无效：缺少字段 assetId',
    );
    expect(
      (await rejection(call(C.IMPORT, { projectId: P, duplicateDecision: 'MERGE' }))).message,
    ).toBe('请求无效：重复文件的处理方式只能是 SKIP、KEEP_BOTH 或 REPLACE');
    expect((await rejection(call(C.IMPORT, { projectId: P, tags: 'x' }))).message).toBe(
      '请求无效：tags 必须是字符串数组',
    );

    active = { ...active!, readOnly: true };
    for (const [channel, request] of Object.entries(valid)) {
      expect(await rejection(call(channel, request))).toMatchObject({
        code: ASSET_ERROR_CODES.ASSET_READ_ONLY,
        message: '当前项目为只读，无法修改素材',
      });
    }
    active = null;
    expect((await rejection(call(C.IMPORT, { projectId: P }))).message).toBe('当前没有打开的项目');
    expect(dialogs).toEqual([]); // no dialog was ever opened for a rejected request
    expect(rows('t_asset')).toBe(0);
  });

  it('file errors reach the Renderer as structured Chinese payloads', async () => {
    nextFile = writeExternal('tool.exe', new Uint8Array([0x4d, 0x5a]));
    expect(await rejection(call(C.IMPORT, { projectId: P }))).toMatchObject({
      code: ASSET_ERROR_CODES.ASSET_TYPE_UNSUPPORTED,
      message: '不支持的文件类型：.exe',
    });
    nextFile = join(external, 'vanished.png');
    expect(await rejection(call(C.IMPORT, { projectId: P }))).toMatchObject({
      code: ASSET_ERROR_CODES.ASSET_FILE_MISSING,
      message: '找不到所选文件，可能已被移动或删除',
    });
    expect(staged()).toEqual([]);
  });
});
