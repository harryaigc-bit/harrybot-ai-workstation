/**
 * Pre-M14 G-02 — failure branches of the secure create flow (native)
 *
 * The real ProjectService writes real project folders (production migrations); single
 * collaborators are replaced to force the failure being tested: a broken App Registry
 * (compensation must remove the created folder), an open failure after creation, a path
 * conflict reported by ProjectService, and `openAfterCreate: false`.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const handlers = new Map<string, (...args: any[]) => any>();
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (...args: any[]) => any) => handlers.set(channel, fn),
    removeHandler: (channel: string) => handlers.delete(channel),
  },
  BrowserWindow: { getAllWindows: () => [], fromWebContents: () => null },
  dialog: { showOpenDialog: vi.fn() },
  app: { getPath: () => resolve('../../.tmp/pre-m14-impl/g02-branches/userData') },
}));

import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import { PROJECT_CHANNELS, decodeIpcError } from '@hairuibo/ipc-contracts';
import { ProjectService, type ProjectSessionService } from '@hairuibo/project-core';
import {
  DatabaseClient,
  MigrationRunner,
  getMigrationsForScope,
  DATABASE_SCOPES,
} from '@hairuibo/database';
import { registerProjectEntryHandlers, type ProjectEntryIpcDeps } from './project-entry-handlers';

const BASE = resolve('../../.tmp/pre-m14-impl/g02-branches');
const SENDER = { id: 'window' };

type RegistryDb = ReturnType<DatabaseClient['getDb']>;

/** A real, migrated App Registry database in its own folder. */
function registryDb(migrated = true): RegistryDb {
  const client = new DatabaseClient({
    scope: DATABASE_SCOPES.APP_REGISTRY,
    directoryPath: mkdtempSync(join(BASE, 'registry-')),
  });
  client.connect();
  const db = client.getDb();
  if (migrated) new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY));
  return db;
}

function fakeSession(open: () => Promise<any>): ProjectSessionService {
  return {
    getCurrentContext: () => null,
    close: vi.fn(),
    open: vi.fn(open),
  } as unknown as ProjectSessionService;
}

async function decodedRejection(
  promise: Promise<unknown>,
): Promise<ReturnType<typeof decodeIpcError>> {
  try {
    await promise;
  } catch (error) {
    return decodeIpcError(new Error(`Error invoking remote method 'x': ${String(error)}`));
  }
  throw new Error('expected a rejection');
}

describe('Pre-M14 G-02 secure create — failure branches (native)', () => {
  let parent: string;
  let deps: ProjectEntryIpcDeps;
  const create = (request: unknown): Promise<any> =>
    handlers.get(PROJECT_CHANNELS.CREATE_WITH_DIALOG)!({ sender: SENDER }, request);

  beforeEach(() => {
    mkdirSync(BASE, { recursive: true });
    parent = mkdtempSync(join(BASE, 'parent-'));
    handlers.clear();
    deps = {
      isTrustedSender: (sender) => sender === SENDER,
      chooseParentFolder: async () => parent,
      getRegistryDb: async () => registryDb(),
      getSession: () => fakeSession(async () => ({ context: { sessionId: 's-1' } })),
      createProjectService: () => new ProjectService(),
      onProjectClosed: vi.fn(),
    };
  });

  it('removes the created project folder when it cannot be registered', async () => {
    const broken = registryDb(false); // no t_registered_project table
    registerProjectEntryHandlers({ ...deps, getRegistryDb: async () => broken });
    const error = await decodedRejection(create({ name: '注册失败', type: 'MOVIE' }));
    expect(error.message).toMatch(/[一-鿿]/);
    expect(JSON.stringify(error)).not.toMatch(/no such table|t_registered_project/);
    expect(readdirSync(parent)).toEqual([]);
  });

  it('reports an open failure after creation without losing the created project', async () => {
    const db = registryDb();
    registerProjectEntryHandlers({
      ...deps,
      getRegistryDb: async () => db,
      getSession: () =>
        fakeSession(async () => {
          throw new HairuiboError(PROJECT_ERROR_CODES.PROJECT_DB_CORRUPT, 'corrupt');
        }),
    });
    const error = await decodedRejection(create({ name: '打不开', type: 'MOVIE' }));
    expect(error).toMatchObject({
      code: PROJECT_ERROR_CODES.PROJECT_OPEN_FAILED,
      message: '项目已创建，但打开失败：项目数据库已损坏',
      context: { created: true, openErrorCode: PROJECT_ERROR_CODES.PROJECT_DB_CORRUPT },
    });
    expect(readdirSync(parent)).toHaveLength(1);
    expect(
      (db.prepare('SELECT COUNT(*) AS n FROM t_registered_project').get() as { n: number }).n,
    ).toBe(1);
  });

  it('maps a ProjectService path conflict to Chinese without the path', async () => {
    registerProjectEntryHandlers({
      ...deps,
      createProjectService: () =>
        ({
          create: async () => {
            throw new HairuiboError(
              PROJECT_ERROR_CODES.PROJECT_PATH_CONFLICT,
              `Project directory already exists: ${parent}\\abc`,
              { projectRoot: `${parent}\\abc`, projectId: 'abc' },
            );
          },
        }) as unknown as ProjectService,
    });
    expect(await decodedRejection(create({ name: '冲突', type: 'MOVIE' }))).toEqual({
      code: PROJECT_ERROR_CODES.PROJECT_PATH_CONFLICT,
      message: '目标位置已存在同名项目文件夹',
      context: { projectId: 'abc' },
    });
  });

  it('creates without opening when openAfterCreate is false', async () => {
    const open = vi.fn();
    registerProjectEntryHandlers({
      ...deps,
      getSession: () => fakeSession(open),
    });
    const result = await create({ name: '只创建', type: 'CUSTOM', openAfterCreate: false });
    expect(result).toMatchObject({
      status: 'CREATED',
      opened: false,
      sessionId: null,
      project: { name: '只创建', availability: 'AVAILABLE', isCurrent: false },
    });
    expect(open).not.toHaveBeenCalled();
    expect(readdirSync(parent)).toHaveLength(1);
  });
});
