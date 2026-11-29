/**
 * Pre-M14 integration candidate — CR-01 exact AssetVersion bytes WITH the Writing Desk line
 * (native: real project handlers, real SQLite project databases, real files)
 *
 * The CR-01 suite proves the byte API on its own. This file exercises the one boundary the merge
 * creates: the CR-01 production handler running next to the Writing Desk / workspace handlers,
 * while Writing Desk's STRICT project path boundary and the legacy sender/project guard are
 * active, exactly as `registerIpcHandlers()` configures them. Only Electron is faked.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AssetImportService, AssetService } from '@hairuibo/asset-core';
import { ASSET_ERROR_CODES, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import {
  ASSET_VERSION_BYTES_CHANNELS as CH,
  PROJECT_CHANNELS,
  WORKSPACE_CHANNELS,
  WRITING_CHANNELS,
} from '@hairuibo/ipc-contracts';
import { registerProjectHandlers } from './project-handlers';
import { registerAssetVersionBytesHandlers } from './asset-version-bytes-handlers';
import { registerWritingHandlers } from './writing-handlers';
import { registerWorkspaceHandlers } from './workspace-handlers';
import { configureLegacyIpcGuard } from './legacy-ipc-boundary';
import { configureProjectPathBoundary, isProjectPathBoundaryStrict } from './project-path-boundary';
import { getActiveProjectRef, getSharedProjectSession } from './project-session-access';
import {
  call,
  callAs,
  createProject,
  electronMock,
  expectNoLeaks,
  fail,
  harness,
  newBase,
  usePaths,
} from './native-harness';

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const E = ASSET_ERROR_CODES;

describe('CR-01 + Writing Desk integration (native, strict path boundary active)', () => {
  const base = newBase('cr01-wd-integration');
  let P: string;
  let Q: string;
  let Proot: string;
  let disposers: Array<() => void> = [];
  let counter = 0;
  const db = () => getSharedProjectSession().getDb();
  const read = (assetId: string, assetVersionId: string, projectId: string = P): Promise<any> =>
    call(CH.READ, { projectId, assetId, assetVersionId });

  async function importTxt(label: string) {
    counter += 1;
    const bytes = Buffer.from(`${label}-${counter}-${randomUUID()}`);
    const file = join(base, `${label}-${counter}.txt`);
    writeFileSync(file, bytes);
    const out = await new AssetImportService(db(), { projectRoot: Proot }).importFile(P, file);
    if (out.status !== 'IMPORTED') throw new Error('import failed');
    return { assetId: out.assetId, versionId: out.storedFile.versionId, bytes };
  }
  async function replaceTxt(assetId: string, label: string) {
    counter += 1;
    const bytes = Buffer.from(`${label}-${counter}-${randomUUID()}`);
    const file = join(base, `${label}-${counter}.txt`);
    writeFileSync(file, bytes);
    const out = await new AssetImportService(db(), { projectRoot: Proot }).replaceFromFile(
      P,
      assetId,
      file,
    );
    if (out.status !== 'REPLACED') throw new Error('replace failed');
    return { versionId: out.storedFile.versionId, bytes };
  }

  beforeAll(async () => {
    const paths = usePaths(base);
    mkdirSync(base, { recursive: true });
    // exactly what registerIpcHandlers() configures before registering anything
    configureLegacyIpcGuard({
      isTrustedSender: (sender) =>
        electronMock.BrowserWindow.getAllWindows().some((w) => w.webContents === sender),
      getActiveProjectId: () => getActiveProjectRef()?.projectId ?? null,
    });
    configureProjectPathBoundary({ strict: true });
    registerProjectHandlers();
    disposers = [
      registerWritingHandlers(),
      registerWorkspaceHandlers(),
      registerAssetVersionBytesHandlers(),
    ];
    ({ projectId: Q } = await createProject(paths.parent, '整合乙', 'MOVIE'));
    ({ projectId: P, root: Proot } = await createProject(paths.parent, '整合甲', 'MOVIE'));
  });
  afterAll(async () => {
    configureProjectPathBoundary({ strict: false });
    configureLegacyIpcGuard(null);
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    for (const dispose of disposers) dispose();
    expectNoLeaks(base);
  });

  it('both lines are registered side by side: Writing Desk, workspace and CR-01 channels', () => {
    expect(isProjectPathBoundaryStrict()).toBe(true);
    for (const channel of [
      ...Object.values(WRITING_CHANNELS),
      ...Object.values(WORKSPACE_CHANNELS),
      CH.READ,
    ]) {
      expect(harness.handlers.has(channel), channel).toBe(true);
    }
  });

  it('Writing Desk handlers still answer through their own project guards next to CR-01', async () => {
    const unknownStory = randomUUID();
    const error = await fail(
      WRITING_CHANNELS.WORLD_LIST,
      call(WRITING_CHANNELS.WORLD_LIST, { projectId: P, storyId: unknownStory }),
    );
    expect(error.code).toEqual(expect.any(String));
    // a foreign project is refused by the same registrar contract that protects CR-01
    expect(
      (
        await fail(
          WRITING_CHANNELS.WORLD_LIST,
          call(WRITING_CHANNELS.WORLD_LIST, { projectId: Q, storyId: unknownStory }),
        )
      ).code,
    ).toBe(PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH);
  });

  it('the strict path boundary is really active (raw destination refused) while CR-01 stays path-free', async () => {
    const raw = await fail(
      PROJECT_CHANNELS.EXPORT,
      call(PROJECT_CHANNELS.EXPORT, {
        projectRoot: Proot,
        outputDir: base,
        appVersion: '0.0.0-test',
      }),
    );
    expect(raw.code).toBe(PROJECT_ERROR_CODES.PROJECT_PATH_GRANT_REQUIRED);
    const a = await importTxt('strict');
    for (const extra of [{ path: base }, { outputDir: base }, { grant: 'hairuibo-grant:x' }]) {
      const error = await fail(
        CH.READ,
        call(CH.READ, { projectId: P, assetId: a.assetId, assetVersionId: a.versionId, ...extra }),
      );
      expect(error.code).toBe(PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID);
    }
  });

  it('current and historical exact versions are returned with the strict boundary active', async () => {
    const v1 = await importTxt('hist');
    const v2 = await replaceTxt(v1.assetId, 'hist-v2');
    const old = await read(v1.assetId, v1.versionId);
    const current = await read(v1.assetId, v2.versionId);
    expect(Buffer.from(old.bytes).equals(v1.bytes)).toBe(true);
    expect(old.hashSha256).toBe(sha256(v1.bytes));
    expect(Buffer.from(current.bytes).equals(v2.bytes)).toBe(true);
    expect(old.assetVersionId).not.toBe(current.assetVersionId);
  });

  it('read-only project: authorized bytes are returned', async () => {
    const a = await importTxt('ro');
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P, readOnly: true });
    try {
      expect(getActiveProjectRef()).toMatchObject({ projectId: P, readOnly: true });
      expect(Buffer.from((await read(a.assetId, a.versionId)).bytes).equals(a.bytes)).toBe(true);
    } finally {
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P, readOnly: false });
    }
  });

  it('invalid sender and cross-project requests are rejected', async () => {
    const a = await importTxt('sender');
    expect(
      (
        await fail(
          CH.READ,
          callAs(harness.untrusted, CH.READ, {
            projectId: P,
            assetId: a.assetId,
            assetVersionId: a.versionId,
          }),
        )
      ).code,
    ).toBe(PROJECT_ERROR_CODES.PROJECT_IPC_SENDER_INVALID);
    expect((await fail(CH.READ, read(a.assetId, a.versionId, Q))).code).toBe(
      PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
    );
    expect((await fail(CH.READ, read(randomUUID(), randomUUID()))).code).toBe(E.ASSET_NOT_FOUND);
  });

  it('asset recycle and purge withdraw the bytes', async () => {
    const v1 = await importTxt('life');
    const service = new AssetService(db());
    service.recycle(P, v1.assetId);
    expect((await fail(CH.READ, read(v1.assetId, v1.versionId))).code).toBe(E.ASSET_INVALID_STATE);
    service.restoreFromRecycle(P, v1.assetId);
    expect(Buffer.from((await read(v1.assetId, v1.versionId)).bytes).equals(v1.bytes)).toBe(true);
    service.recycle(P, v1.assetId);
    service.purge(P, v1.assetId);
    expect((await fail(CH.READ, read(v1.assetId, v1.versionId))).code).toBe(
      E.ASSET_VERSION_NOT_AVAILABLE,
    );
  });

  it('project close and project switch end the session binding', async () => {
    const a = await importTxt('session');
    const sessionBefore = getActiveProjectRef()!.sessionId;
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: Q });
    expect((await fail(CH.READ, read(a.assetId, a.versionId))).code).toBe(
      PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
    );
    await call(PROJECT_CHANNELS.CLOSE);
    expect((await fail(CH.READ, read(a.assetId, a.versionId))).code).toBe(
      PROJECT_ERROR_CODES.PROJECT_NOT_OPEN,
    );
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    expect(getActiveProjectRef()!.sessionId).not.toBe(sessionBefore);
    expect(Buffer.from((await read(a.assetId, a.versionId)).bytes).equals(a.bytes)).toBe(true);
  });
});
