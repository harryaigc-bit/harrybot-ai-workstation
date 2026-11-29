/**
 * Pre-M14 G-02 (residual) — Main-owned location picker and the strict path boundary (native)
 *
 * Real project handlers, real project folders and archives, the application's strict mode. The
 * legacy path-taking lifecycle operations stay available, but a Renderer can only point them at
 * registered projects or at locations the user picked in a Main-owned dialog.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT_CHANNELS, PROJECT_PATH_GRANT_PREFIX } from '@hairuibo/ipc-contracts';
import { PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import { registerProjectHandlers } from './project-handlers';
import { configureLegacyIpcGuard } from './legacy-ipc-boundary';
import { configureProjectPathBoundary } from './project-path-boundary';
import { getActiveProjectRef } from './project-session-access';
import {
  call,
  callAs,
  chooseFile,
  chooseFolder,
  createProject,
  electronMock,
  expectNoLeaks,
  fail,
  harness,
  newBase,
  usePaths,
} from './native-harness';

describe('Pre-M14 G-02 residual: path boundary (native, strict)', () => {
  const base = newBase('g02-boundary');
  let parent: string;
  let A: string;
  let B: string;
  let rootA: string;
  let rootB: string;
  let clock = 1_000_000;
  const dest = (name: string): string => {
    const dir = join(base, name);
    mkdirSync(dir, { recursive: true });
    return dir;
  };
  const pick = async (purpose: string, path: string): Promise<string> => {
    if (purpose.endsWith('ARCHIVE')) chooseFile(path);
    else chooseFolder(path);
    const picked = await call(PROJECT_CHANNELS.PICK_PATH, { purpose });
    expect(picked.status).toBe('SELECTED');
    expect(picked.grant.startsWith(PROJECT_PATH_GRANT_PREFIX)).toBe(true);
    return picked.grant;
  };

  beforeAll(async () => {
    parent = usePaths(base).parent;
    registerProjectHandlers();
    ({ projectId: A } = await createProject(parent, '边界甲', 'MOVIE'));
    ({ projectId: B } = await createProject(parent, '边界乙', 'SHORT_DRAMA'));
    await call(PROJECT_CHANNELS.CLOSE);
    rootA = (await call(PROJECT_CHANNELS.RESOLVE_ROOT, { projectId: A })) as string;
    rootB = (await call(PROJECT_CHANNELS.RESOLVE_ROOT, { projectId: B })) as string;
    configureLegacyIpcGuard({
      isTrustedSender: (sender) =>
        electronMock.BrowserWindow.getAllWindows().some((w) => w.webContents === sender),
      getActiveProjectId: () => getActiveProjectRef()?.projectId ?? null,
    });
    configureProjectPathBoundary({ strict: true, now: () => clock });
  });
  afterAll(async () => {
    configureProjectPathBoundary({ strict: false });
    configureLegacyIpcGuard(null);
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    expectNoLeaks(base);
  });

  it('pick-path: Main shows the dialog, the Renderer gets an opaque grant and a name, never a path', async () => {
    const folder = dest('picked-folder');
    chooseFolder(folder);
    const picked = await call(PROJECT_CHANNELS.PICK_PATH, { purpose: 'EXPORT_DIR' });
    expect(picked).toEqual({
      status: 'SELECTED',
      grant: expect.stringMatching(/^hairuibo-grant:/),
      label: 'picked-folder',
    });
    expect(JSON.stringify(picked)).not.toContain(base);
    // cancel
    harness.dialogQueue.push({ canceled: true, filePaths: [] });
    expect(await call(PROJECT_CHANNELS.PICK_PATH, { purpose: 'EXPORT_DIR' })).toEqual({
      status: 'CANCELLED',
    });
    // shape: exactly one known purpose
    for (const body of [
      {},
      { purpose: 'DELETE_EVERYTHING' },
      { purpose: 'EXPORT_DIR', path: folder },
      { purpose: 5 },
    ]) {
      expect(
        (await fail(PROJECT_CHANNELS.PICK_PATH, call(PROJECT_CHANNELS.PICK_PATH, body))).code,
      ).toBe(PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID);
    }
    // a foreign sender is refused before the dialog opens
    const calls = harness.dialogCalls;
    expect(
      (
        await fail(
          PROJECT_CHANNELS.PICK_PATH,
          callAs(harness.untrusted, PROJECT_CHANNELS.PICK_PATH, { purpose: 'EXPORT_DIR' }),
        )
      ).code,
    ).toBe(PROJECT_ERROR_CODES.PROJECT_IPC_SENDER_INVALID);
    expect(harness.dialogCalls).toBe(calls);
    // a destination folder inside an existing project is refused at pick time
    chooseFolder(rootA);
    expect(
      (
        await fail(
          PROJECT_CHANNELS.PICK_PATH,
          call(PROJECT_CHANNELS.PICK_PATH, { purpose: 'EXPORT_DIR' }),
        )
      ).code,
    ).toBe(PROJECT_ERROR_CODES.PROJECT_PATH_INVALID);
  });

  it('export / backup / duplicate / import / restore: raw paths are refused, grants work once and only for their purpose', async () => {
    const outputs = dest('exports');
    // raw destination
    const raw = await fail(
      PROJECT_CHANNELS.EXPORT,
      call(PROJECT_CHANNELS.EXPORT, {
        projectRoot: rootA,
        outputDir: outputs,
        appVersion: '0.0.0-test',
      }),
    );
    expect(raw).toMatchObject({
      code: PROJECT_ERROR_CODES.PROJECT_PATH_GRANT_REQUIRED,
      message: '请通过“选择位置”选择文件夹或文件',
    });
    expect(readdirSync(outputs)).toEqual([]);
    // a grant for another purpose does not work
    const wrong = await pick('BACKUP_DIR', outputs);
    expect(
      (
        await fail(
          PROJECT_CHANNELS.EXPORT,
          call(PROJECT_CHANNELS.EXPORT, {
            projectRoot: rootA,
            outputDir: wrong,
            appVersion: '0.0.0-test',
          }),
        )
      ).code,
    ).toBe(PROJECT_ERROR_CODES.PROJECT_PATH_GRANT_INVALID);
    // a grant of the right purpose works, once
    const grant = await pick('EXPORT_DIR', outputs);
    const exported = await call(PROJECT_CHANNELS.EXPORT, {
      projectRoot: rootA,
      outputDir: grant,
      appVersion: '0.0.0-test',
    });
    expect(existsSync(exported.exportPath)).toBe(true);
    expect(
      (
        await fail(
          PROJECT_CHANNELS.EXPORT,
          call(PROJECT_CHANNELS.EXPORT, {
            projectRoot: rootA,
            outputDir: grant,
            appVersion: '0.0.0-test',
          }),
        )
      ).code,
    ).toBe(PROJECT_ERROR_CODES.PROJECT_PATH_GRANT_INVALID);
    // expired grant
    const old = await pick('EXPORT_DIR', outputs);
    clock += 11 * 60 * 1000;
    expect(
      (
        await fail(
          PROJECT_CHANNELS.EXPORT,
          call(PROJECT_CHANNELS.EXPORT, {
            projectRoot: rootA,
            outputDir: old,
            appVersion: '0.0.0-test',
          }),
        )
      ).code,
    ).toBe(PROJECT_ERROR_CODES.PROJECT_PATH_GRANT_INVALID);

    // backup
    const backup = await call(PROJECT_CHANNELS.BACKUP, {
      projectId: A,
      projectRoot: rootA,
      outputDir: await pick('BACKUP_DIR', dest('backups')),
      appVersion: '0.0.0-test',
    });
    expect(existsSync(backup.backupPath)).toBe(true);
    // duplicate
    const copy = await call(PROJECT_CHANNELS.DUPLICATE, {
      sourceProjectId: A,
      sourceProjectRoot: rootA,
      newName: '边界甲 副本',
      targetParent: await pick('DUPLICATE_PARENT', dest('copies')),
    });
    expect(copy.name).toBe('边界甲 副本');
    // import (archive file + parent folder, two grants)
    const imported = await call(PROJECT_CHANNELS.IMPORT, {
      archivePath: await pick('IMPORT_ARCHIVE', exported.exportPath),
      targetParent: await pick('IMPORT_PARENT', dest('imports')),
      newName: '边界甲 导入',
      appVersion: '0.0.0-test',
    });
    expect(imported.name).toBe('边界甲 导入');
    // raw archive path is refused as well
    expect(
      (
        await fail(
          PROJECT_CHANNELS.IMPORT,
          call(PROJECT_CHANNELS.IMPORT, {
            archivePath: exported.exportPath,
            targetParent: dest('imports2'),
            newName: 'x',
            appVersion: '0.0.0-test',
          }),
        )
      ).code,
    ).toBe(PROJECT_ERROR_CODES.PROJECT_PATH_GRANT_REQUIRED);
    // restore over the registered project root with a backup archive grant
    const restored = await call(PROJECT_CHANNELS.RESTORE, {
      archivePath: await pick('RESTORE_ARCHIVE', backup.backupPath),
      targetProjectRoot: rootA,
      expectedProjectId: A,
      createPreRestoreBackup: false,
      appVersion: '0.0.0-test',
    });
    expect(restored.projectId).toBe(A);
    // relocate and rebind targets are grants too
    for (const [channel, body] of [
      [
        PROJECT_CHANNELS.RELOCATE,
        { projectId: B, sourceProjectRoot: rootB, targetProjectRoot: dest('moved') },
      ],
      [PROJECT_CHANNELS.REBIND, { projectId: B, newProjectRoot: dest('rebound') }],
    ] as const) {
      expect((await fail(channel, call(channel, body))).code).toBe(
        PROJECT_ERROR_CODES.PROJECT_PATH_GRANT_REQUIRED,
      );
    }
    expect(existsSync(join(base, 'moved', 'project.db'))).toBe(false);
  });

  it('existing projects: the registered root works exactly as the current Renderer uses it; anything else is refused', async () => {
    // as the Prompt / Portfolio / World Map stores do: id + the registered path from the project list
    const opened = await call(PROJECT_CHANNELS.OPEN, { projectId: A, projectRoot: rootA });
    expect(opened.projectId).toBe(A);
    await call(PROJECT_CHANNELS.CLOSE);
    // another project's root for this id, or an unregistered copy of a real project folder
    expect(
      (
        await fail(
          PROJECT_CHANNELS.OPEN,
          call(PROJECT_CHANNELS.OPEN, { projectId: A, projectRoot: rootB }),
        )
      ).code,
    ).toBe(PROJECT_ERROR_CODES.PROJECT_ROOT_NOT_REGISTERED);
    const elsewhere = dest('not-registered');
    writeFileSync(join(elsewhere, 'project.manifest.json'), '{}');
    expect(
      (
        await fail(
          PROJECT_CHANNELS.OPEN,
          call(PROJECT_CHANNELS.OPEN, { projectId: A, projectRoot: elsewhere }),
        )
      ).code,
    ).toBe(PROJECT_ERROR_CODES.PROJECT_ROOT_NOT_REGISTERED);
    // delete / rename / export / backup / duplicate of another project's folder through this id
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: A });
    for (const [channel, body] of [
      [PROJECT_CHANNELS.DELETE, { projectId: A, projectRoot: rootB }],
      [PROJECT_CHANNELS.RENAME, { projectId: A, projectRoot: rootB, newName: '被改名' }],
      [
        PROJECT_CHANNELS.EXPORT,
        { projectRoot: elsewhere, outputDir: 'hairuibo-grant:none', appVersion: '0.0.0-test' },
      ],
      [
        PROJECT_CHANNELS.DUPLICATE,
        {
          sourceProjectId: A,
          sourceProjectRoot: rootB,
          newName: 'x',
          targetParent: 'hairuibo-grant:none',
        },
      ],
    ] as const) {
      expect((await fail(channel, call(channel, body))).code).toBe(
        PROJECT_ERROR_CODES.PROJECT_ROOT_NOT_REGISTERED,
      );
    }
    expect(existsSync(join(rootB, 'project.db'))).toBe(true);
    // a folder the user picked in the dialog can be opened as OPEN_ROOT, once
    await call(PROJECT_CHANNELS.CLOSE);
    const grant = await pick('OPEN_ROOT', rootB);
    const viaGrant = await call(PROJECT_CHANNELS.OPEN, { projectId: B, projectRoot: grant });
    expect(viaGrant.projectId).toBe(B);
    await call(PROJECT_CHANNELS.CLOSE);
  });

  it('hygiene: UNC, device, relative and control-character paths never get past the boundary', async () => {
    for (const root of [
      '\\\\attacker\\share\\p',
      '//attacker/share/p',
      '\\\\?\\C:\\p',
      'relative/p',
      '',
      'C:\\p\u0000x',
    ]) {
      const error = await fail(
        PROJECT_CHANNELS.OPEN,
        call(PROJECT_CHANNELS.OPEN, { projectId: A, projectRoot: root }),
      );
      expect(error.code, JSON.stringify(root)).toBe(PROJECT_ERROR_CODES.PROJECT_PATH_INVALID);
      expect(error.message).toMatch(/[一-鿿]/);
    }
  });

  it('the path-free entry points are untouched: create-with-dialog, list and open-by-id', async () => {
    const created = await createProject(parent, '边界丙', 'MOVIE');
    expect(
      (await call(PROJECT_CHANNELS.LIST, {})).projects.some(
        (p: any) => p.projectId === created.projectId,
      ),
    ).toBe(true);
    await call(PROJECT_CHANNELS.CLOSE);
    expect(
      (await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: created.projectId })).project.projectId,
    ).toBe(created.projectId);
  });
});
