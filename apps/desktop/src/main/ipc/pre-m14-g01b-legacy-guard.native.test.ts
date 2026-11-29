/**
 * Pre-M14 G-01b — sender and open-project guard in front of the legacy handlers (native)
 *
 * Real Story / Character / Database Entry / Location / Asset / Project handlers with the guard the
 * application configures at startup. Rejected requests must not reach a service: nothing is written.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import {
  ASSET_CHANNELS,
  CHARACTER_CHANNELS,
  DATABASE_ENTRY_CHANNELS as DB,
  LOCATION_CHANNELS,
  PROJECT_CHANNELS,
  STORY_CHANNELS,
} from '@hairuibo/ipc-contracts';
import { PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import { registerProjectHandlers } from './project-handlers';
import { registerStoryHandlers } from './story-handlers';
import { registerCharacterHandlers } from './character-handlers';
import { registerDatabaseEntryHandlers } from './database-entry-handlers';
import { registerAssetHandlers } from './asset-handlers';
import { configureLegacyIpcGuard } from './legacy-ipc-boundary';
import { getActiveProjectRef } from './project-session-access';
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

describe('Pre-M14 G-01b legacy handler guard (native)', () => {
  const base = newBase('g01b');
  let P: string;
  let Q: string;

  beforeAll(async () => {
    const paths = usePaths(base);
    registerProjectHandlers();
    registerStoryHandlers();
    registerCharacterHandlers();
    registerDatabaseEntryHandlers();
    registerAssetHandlers();
    ({ projectId: P } = await createProject(paths.parent, '守卫甲', 'MOVIE'));
    ({ projectId: Q } = await createProject(paths.parent, '守卫乙', 'MOVIE'));
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    configureLegacyIpcGuard({
      isTrustedSender: (sender) =>
        electronMock.BrowserWindow.getAllWindows().some((w) => w.webContents === sender),
      getActiveProjectId: () => getActiveProjectRef()?.projectId ?? null,
    });
  });
  afterAll(async () => {
    configureLegacyIpcGuard(null);
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    expectNoLeaks(base);
  });

  const stories = async (): Promise<number> =>
    (await call(STORY_CHANNELS.STORY_LIST, { projectId: P })).total as number;

  it('an untrusted sender is refused on every legacy module before any service runs', async () => {
    const before = await stories();
    const samples: Array<[string, object]> = [
      [STORY_CHANNELS.STORY_CREATE, { projectId: P, title: '外部写入' }],
      [CHARACTER_CHANNELS.COLLECTION_CREATE, { projectId: P, name: '外部合集' }],
      [ASSET_CHANNELS.GET, { projectId: P, assetId: 'x' }],
      [LOCATION_CHANNELS.LOCATION_CREATE, { projectId: P, name: '外部地点' }],
      [DB.DB_ENTRY_CREATE, { category: 'OTHER', name: '外部条目' }],
      [DB.DB_ENTRY_LIST, {}],
      [PROJECT_CHANNELS.RENAME, { projectId: P, newName: '外部改名' }],
      [PROJECT_CHANNELS.GET_CURRENT_CONTEXT, {}],
    ];
    for (const [channel, body] of samples) {
      expect(await fail(channel, callAs(harness.untrusted, channel, body))).toEqual({
        code: PROJECT_ERROR_CODES.PROJECT_IPC_SENDER_INVALID,
        message: '请求来源无效',
        context: { channel },
      });
    }
    expect(await stories()).toBe(before);
    expect((await call(PROJECT_CHANNELS.GET_CURRENT_CONTEXT)).projectId).toBe(P); // not closed / renamed
  });

  it('a request that names another (or an empty) project never reaches a service', async () => {
    const before = await stories();
    for (const wrong of [Q, '', 'not-a-project']) {
      for (const [channel, body] of [
        [STORY_CHANNELS.STORY_CREATE, { title: '越界写入' }],
        [STORY_CHANNELS.STORY_LIST, {}],
        [CHARACTER_CHANNELS.COLLECTION_CREATE, { name: '越界合集' }],
        [ASSET_CHANNELS.GET, { assetId: 'x' }],
        [LOCATION_CHANNELS.LOCATION_LIST, {}],
        [DB.DB_ENTRY_BIND_TO_PROJECT, { entryId: 'e' }],
      ] as const) {
        expect(await fail(channel, call(channel, { projectId: wrong, ...body }))).toMatchObject({
          code: PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
          message: '请求的项目与当前打开的项目不一致',
        });
      }
    }
    expect(await stories()).toBe(before);
    // and the other project was not written either
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: Q });
    expect((await call(STORY_CHANNELS.STORY_LIST, { projectId: Q })).total).toBe(0);
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
  });

  it('without an open project a named project answers PROJECT_NOT_OPEN', async () => {
    await call(PROJECT_CHANNELS.CLOSE);
    expect(
      await fail(STORY_CHANNELS.STORY_LIST, call(STORY_CHANNELS.STORY_LIST, { projectId: P })),
    ).toMatchObject({
      code: PROJECT_ERROR_CODES.PROJECT_NOT_OPEN,
      message: '当前没有打开的项目，请先打开项目',
    });
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
  });

  it('the right project, global channels and project lifecycle channels keep working', async () => {
    const story = await call(STORY_CHANNELS.STORY_CREATE, { projectId: P, title: '正常写入' });
    expect(story.story.title).toBe('正常写入');
    expect(
      (await call(DB.DB_ENTRY_CREATE, { category: 'OTHER', name: '全局条目' })).entry ?? true,
    ).toBeTruthy();
    // lifecycle channels address projects by id on purpose
    await call(PROJECT_CHANNELS.CLOSE);
    expect((await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: Q })).project.projectId).toBe(Q);
    const rootQ = (await call(PROJECT_CHANNELS.RESOLVE_ROOT, { projectId: Q })) as string;
    expect(
      (
        await call(PROJECT_CHANNELS.RENAME, {
          projectId: Q,
          projectRoot: rootQ,
          newName: '守卫乙改名',
        })
      ).name,
    ).toBe('守卫乙改名');
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
  });

  it('clearing the guard restores the previous behaviour (single-handler unit tests rely on it)', async () => {
    configureLegacyIpcGuard(null);
    // no guard: a foreign project id reaches the service and fails there, in Chinese
    const error = await fail(
      STORY_CHANNELS.STORY_CREATE,
      call(STORY_CHANNELS.STORY_CREATE, { projectId: Q, title: '无守卫' }),
    );
    expect(error.code).not.toBe(PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH);
    expect(error.message).toMatch(/[一-鿿]/);
  });
});
