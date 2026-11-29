/**
 * M14 C-1 / C-2 — extended 角色库 profile and platform independence against REAL services (native)
 *
 * Real handlers, real Project databases (production migrations incl. M14 C-1 and C-2), and the
 * production clone / export → import lifecycle with the real Character contributors.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  CHARACTER_CHANNELS as C,
  CHARACTER_WRITE_CHANNELS,
  PROJECT_CHANNELS,
} from '@hairuibo/ipc-contracts';
import { CHARACTER_ERROR_CODES, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import { registerProjectHandlers } from './project-handlers';
import { registerCharacterHandlers } from './character-handlers';
import { call, createProject, expectNoLeaks, fail, newBase, usePaths } from './native-harness';

describe('M14 角色库 profile and platforms → real services (native)', () => {
  const base = newBase('m14-char');
  let parent: string;
  let P: string;
  let movieCol: string;
  let dramaCol: string;
  let characterId: string;
  let stateId: string;

  beforeAll(async () => {
    parent = usePaths(base).parent;
    registerProjectHandlers();
    registerCharacterHandlers();
    ({ projectId: P } = await createProject(parent, '角色库 M14', 'MOVIE'));
    movieCol = (
      await call(C.COLLECTION_CREATE, { projectId: P, name: '电影合集', platform: 'MOVIE' })
    ).collection.id as string;
    dramaCol = (
      await call(C.COLLECTION_CREATE, { projectId: P, name: '短剧合集', platform: 'SHORT_DRAMA' })
    ).collection.id as string;
    const created = await call(C.CHARACTER_CREATE, {
      projectId: P,
      collectionId: movieCol,
      name: '林见月',
    });
    characterId = created.character.id as string;
    stateId = created.defaultState.id as string;
  });
  afterAll(async () => {
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    expectNoLeaks(base);
  });

  it('C-2: collections report their platform and stay independent', async () => {
    const listed = (await call(C.COLLECTION_LIST, { projectId: P })).collections as any[];
    expect(Object.fromEntries(listed.map((c) => [c.name, c.platform]))).toEqual({
      电影合集: 'MOVIE',
      短剧合集: 'SHORT_DRAMA',
    });
    const move = await fail(
      C.CHARACTER_MOVE,
      call(C.CHARACTER_MOVE, { projectId: P, characterId, targetCollectionId: dramaCol }),
    );
    expect(move).toMatchObject({
      code: CHARACTER_ERROR_CODES.CHARACTER_PLATFORM_MISMATCH,
      message: '电影台与短剧台的角色互相独立，不能在两者之间移动或复制。',
    });
    const copy = await fail(
      C.CHARACTER_COPY,
      call(C.CHARACTER_COPY, {
        projectId: P,
        sourceCharacterId: characterId,
        targetCollectionId: dramaCol,
      }),
    );
    expect(copy.code).toBe(CHARACTER_ERROR_CODES.CHARACTER_PLATFORM_MISMATCH);
    const still = await call(C.CHARACTER_GET, { projectId: P, characterId });
    expect(still.character.collectionId).toBe(movieCol);
  });

  it('C-2: collection names are shared by both platforms and the refusal is Chinese', async () => {
    const created = await fail(
      C.COLLECTION_CREATE,
      call(C.COLLECTION_CREATE, { projectId: P, name: '短剧合集', platform: 'MOVIE' }),
    );
    expect(created).toMatchObject({
      code: CHARACTER_ERROR_CODES.CHARACTER_COLLECTION_ALREADY_EXISTS,
      message: '已有同名合集「短剧合集」（电影台与短剧台共用合集名称），请换一个名称。',
    });
    const renamed = await fail(
      C.COLLECTION_UPDATE,
      call(C.COLLECTION_UPDATE, { projectId: P, collectionId: movieCol, name: '短剧合集' }),
    );
    expect(renamed.code).toBe(CHARACTER_ERROR_CODES.CHARACTER_COLLECTION_ALREADY_EXISTS);
    expect(renamed.message).toContain('已有同名合集');
  });

  it('C-1: profile fields persist, validate with Chinese messages, and clear', async () => {
    const first = await call(C.STATE_GET, { projectId: P, stateId });
    expect(first.state.profileFields ?? null).toBeNull();

    await call(C.STATE_UPDATE, {
      projectId: P,
      stateId,
      profileFields: { gender: '女', height: '168 cm', catchphrase: '先看证据。' },
    });
    expect((await call(C.STATE_GET, { projectId: P, stateId })).state.profileFields).toEqual({
      gender: '女',
      height: '168 cm',
      catchphrase: '先看证据。',
    });
    const effective = await call(C.EFFECTIVE_PROFILE, { projectId: P, characterId });
    expect(effective.profileFields).toMatchObject({ gender: '女' });

    const tooLong = await fail(
      C.STATE_UPDATE,
      call(C.STATE_UPDATE, { projectId: P, stateId, profileFields: { gender: 'x'.repeat(101) } }),
    );
    expect(tooLong).toMatchObject({
      code: CHARACTER_ERROR_CODES.CHARACTER_PROFILE_INVALID,
      message: '角色资料不符合要求：「性别」最多 100 个字符',
    });
    const unknown = await fail(
      C.STATE_UPDATE,
      call(C.STATE_UPDATE, { projectId: P, stateId, profileFields: { nickname: 'x' } }),
    );
    expect(unknown.code).toBe(CHARACTER_ERROR_CODES.CHARACTER_PROFILE_INVALID);

    await call(C.STATE_UPDATE, { projectId: P, stateId, profileFields: { gender: null } });
    expect((await call(C.STATE_GET, { projectId: P, stateId })).state.profileFields).toEqual({
      height: '168 cm',
      catchphrase: '先看证据。',
    });
  });

  it('C-1: 动作联动 keeps the snapshot, validates, and is refused for bad input', async () => {
    await call(C.STATE_UPDATE, {
      projectId: P,
      stateId,
      actionLinks: { add: [{ actionId: 'a-walk', name: '拖行李行走', category: '行走' }] },
    });
    const links = (await call(C.STATE_GET, { projectId: P, stateId })).state.actionLinks as any[];
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ actionId: 'a-walk', name: '拖行李行走', category: '行走' });
    const bad = await fail(
      C.STATE_UPDATE,
      call(C.STATE_UPDATE, {
        projectId: P,
        stateId,
        actionLinks: { add: [{ actionId: '', name: 'x' }] },
      }),
    );
    expect(bad).toMatchObject({
      code: CHARACTER_ERROR_CODES.CHARACTER_ACTION_LINK_INVALID,
      message: '动作联动不符合要求：缺少动作编号',
    });
  });

  it('C-1: ownership — another project cannot read or change the state', async () => {
    const { projectId: Q } = await createProject(parent, '另一项目', 'MOVIE');
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: Q });
    await fail(
      C.STATE_UPDATE,
      call(C.STATE_UPDATE, { projectId: Q, stateId, profileFields: { gender: '男' } }),
    );
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    expect((await call(C.STATE_GET, { projectId: P, stateId })).state.profileFields.height).toBe(
      '168 cm',
    );
  });

  it('lifecycle: clone and export → import carry profile and platform with remapped ids', async () => {
    await call(PROJECT_CHANNELS.CLOSE);
    const root = (await call(PROJECT_CHANNELS.RESOLVE_ROOT, { projectId: P })) as string;
    const clones = join(base, 'clones');
    const exports = join(base, 'exports');
    const imports = join(base, 'imports');
    for (const dir of [clones, exports, imports]) mkdirSync(dir, { recursive: true });
    const clone = await call(PROJECT_CHANNELS.DUPLICATE, {
      sourceProjectId: P,
      sourceProjectRoot: root,
      newName: '角色库 副本',
      targetParent: clones,
    });
    const exported = await call(PROJECT_CHANNELS.EXPORT, {
      projectRoot: root,
      outputDir: exports,
      appVersion: '0.0.0-test',
    });
    const imported = await call(PROJECT_CHANNELS.IMPORT, {
      archivePath: exported.exportPath,
      targetParent: imports,
      newName: '角色库 导入',
      appVersion: '0.0.0-test',
    });
    for (const copy of [clone, imported]) {
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: copy.projectId });
      const collections = (await call(C.COLLECTION_LIST, { projectId: copy.projectId }))
        .collections as any[];
      expect(Object.fromEntries(collections.map((c) => [c.name, c.platform]))).toEqual({
        电影合集: 'MOVIE',
        短剧合集: 'SHORT_DRAMA',
      });
      const characters = (await call(C.CHARACTER_LIST_BY_PROJECT, { projectId: copy.projectId }))
        .characters as any[];
      expect(characters).toHaveLength(1);
      expect(characters[0].id).not.toBe(characterId);
      const states = (
        await call(C.STATE_LIST, {
          projectId: copy.projectId,
          characterId: characters[0].id,
        })
      ).states as any[];
      expect(states[0].profileFields).toEqual({ height: '168 cm', catchphrase: '先看证据。' });
      expect(states[0].id).not.toBe(stateId);
      expect(states[0].actionLinks.map((link: any) => link.actionId)).toEqual(['a-walk']);
      await call(PROJECT_CHANNELS.CLOSE);
    }
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    expect((await call(C.STATE_GET, { projectId: P, stateId })).state.profileFields).toEqual({
      height: '168 cm',
      catchphrase: '先看证据。',
    });
  });

  it('read-only: a profile write is refused and nothing changes; data survives a restart', async () => {
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P, readOnly: true });
    expect(CHARACTER_WRITE_CHANNELS).toContain(C.STATE_UPDATE);
    expect(CHARACTER_WRITE_CHANNELS).toContain(C.CHARACTER_MOVE);
    const refused = await fail(
      C.STATE_UPDATE,
      call(C.STATE_UPDATE, { projectId: P, stateId, profileFields: { gender: '女' } }),
    );
    expect(refused).toEqual({
      code: PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE,
      message: '当前项目以只读方式打开，不能修改',
    });
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    expect((await call(C.STATE_GET, { projectId: P, stateId })).state.profileFields).toEqual({
      height: '168 cm',
      catchphrase: '先看证据。',
    });
  });
});
