/**
 * Pre-M14 G-08 — Character relationships against REAL services (native)
 *
 * Real handlers, real Project databases (production migrations incl. the G-08 table), and the
 * production clone / export → import lifecycle (with the real Character contributors).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  CHARACTER_CHANNELS,
  CHARACTER_RELATION_CHANNELS as R,
  CHARACTER_RELATION_WRITE_CHANNELS,
  PROJECT_CHANNELS,
} from '@hairuibo/ipc-contracts';
import { CHARACTER_ERROR_CODES, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import { registerProjectHandlers } from './project-handlers';
import { registerCharacterHandlers } from './character-handlers';
import { registerCharacterRelationHandlers } from './character-relation-handlers';
import {
  call,
  callAs,
  createProject,
  expectNoLeaks,
  fail,
  harness,
  newBase,
  usePaths,
} from './native-harness';

describe('Pre-M14 G-08 character relationships → real services (native)', () => {
  const base = newBase('g08');
  let parent: string;
  let P: string;
  let Q: string; // a second project, to prove isolation
  const ids: Record<string, string> = {};

  const makeCharacter = async (
    project: string,
    collectionId: string,
    name: string,
  ): Promise<string> =>
    (await call(CHARACTER_CHANNELS.CHARACTER_CREATE, { projectId: project, collectionId, name }))
      .character.id as string;

  beforeAll(async () => {
    parent = usePaths(base).parent;
    registerProjectHandlers();
    registerCharacterHandlers();
    registerCharacterRelationHandlers();

    ({ projectId: P } = await createProject(parent, '关系图 A', 'SHORT_DRAMA'));
    const colP = (await call(CHARACTER_CHANNELS.COLLECTION_CREATE, { projectId: P, name: '主角' }))
      .collection.id as string;
    for (const name of ['林见月', '陆沉舟', '周叙', '阿岚'])
      ids[name] = await makeCharacter(P, colP, name);

    ({ projectId: Q } = await createProject(parent, '关系图 B', 'MOVIE'));
    const colQ = (await call(CHARACTER_CHANNELS.COLLECTION_CREATE, { projectId: Q, name: '甲' }))
      .collection.id as string;
    ids['外人'] = await makeCharacter(Q, colQ, '外人');
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
  });
  afterAll(async () => {
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    expectNoLeaks(base);
  });

  const create = (from: string, to: string, label: string, extra: object = {}): Promise<any> =>
    call(R.CREATE, {
      projectId: P,
      fromCharacterId: ids[from],
      toCharacterId: ids[to],
      label,
      ...extra,
    });

  it('starts empty; create / list (project and per character) / update / delete', async () => {
    expect(await call(R.LIST, { projectId: P })).toEqual({ records: [] });

    const a = await create('林见月', '陆沉舟', ' 同盟 ', {
      tone: 'POSITIVE',
      note: '  共同调查  ',
    });
    expect(a).toMatchObject({
      fromName: '林见月',
      toName: '陆沉舟',
      label: '同盟',
      tone: 'POSITIVE',
      note: '共同调查',
      projectId: P,
    });
    const b = await create('林见月', '周叙', '对立', { tone: 'NEGATIVE' });
    const c = await create('阿岚', '林见月', '旧识');
    expect(c.tone).toBe('NEUTRAL');
    expect(c.note).toBeNull();

    expect((await call(R.LIST, { projectId: P })).records.map((r: any) => r.label)).toEqual([
      '同盟',
      '对立',
      '旧识',
    ]);
    // both directions of one character
    const ofLin = (await call(R.LIST, { projectId: P, characterId: ids['林见月'] })).records;
    expect(ofLin.map((r: any) => r.id).sort()).toEqual([a.id, b.id, c.id].sort());
    expect(
      (await call(R.LIST, { projectId: P, characterId: ids['周叙'] })).records.map(
        (r: any) => r.id,
      ),
    ).toEqual([b.id]);

    const updated = await call(R.UPDATE, {
      projectId: P,
      relationId: a.id,
      label: '盟友',
      tone: 'POSITIVE',
      note: null,
    });
    expect(updated).toMatchObject({ label: '盟友', note: null, fromCharacterId: ids['林见月'] });
    expect(updated.updatedAt >= a.updatedAt).toBe(true);

    expect(await call(R.DELETE, { projectId: P, relationId: c.id })).toEqual({ removed: true });
    expect((await call(R.LIST, { projectId: P })).records).toHaveLength(2);
    expect(await fail(R.DELETE, call(R.DELETE, { projectId: P, relationId: c.id }))).toMatchObject({
      code: CHARACTER_ERROR_CODES.CHARACTER_RELATION_NOT_FOUND,
      message: '人物关系不存在',
    });
  });

  it('validation: self relation, duplicates, unknown / foreign characters, label / tone / note limits', async () => {
    expect(await fail(R.CREATE, create('林见月', '林见月', '自己'))).toMatchObject({
      code: CHARACTER_ERROR_CODES.CHARACTER_RELATION_INVALID,
      message: '角色不能与自己建立关系',
    });
    expect(await fail(R.CREATE, create('林见月', '周叙', '对立'))).toMatchObject({
      code: CHARACTER_ERROR_CODES.CHARACTER_RELATION_ALREADY_EXISTS,
      message: '这两个角色之间已存在同名关系',
    });
    // a character of another project is "not found" in this one, in either position
    expect(await fail(R.CREATE, create('林见月', '外人', '同盟'))).toMatchObject({
      code: CHARACTER_ERROR_CODES.CHARACTER_NOT_FOUND,
      message: '角色不存在',
    });
    expect(
      await fail(
        R.CREATE,
        call(R.CREATE, {
          projectId: P,
          fromCharacterId: 'ghost',
          toCharacterId: ids['周叙'],
          label: 'x',
        }),
      ),
    ).toMatchObject({ code: CHARACTER_ERROR_CODES.CHARACTER_NOT_FOUND });
    for (const body of [
      { label: '   ' },
      { label: 'x'.repeat(41) },
      { label: '合作', tone: 'LOVE' },
      { label: '合作', note: 'n'.repeat(501) },
    ]) {
      const error = await fail(R.CREATE, create('周叙', '阿岚', '合作', body));
      expect(error.message).toMatch(/[一-鿿]/);
    }
    expect((await call(R.LIST, { projectId: P })).records).toHaveLength(2);

    // renaming into an existing label of the same pair is refused; endpoints cannot be edited
    const x = await create('周叙', '阿岚', '合作');
    await create('周叙', '阿岚', '竞争');
    expect(
      await fail(R.UPDATE, call(R.UPDATE, { projectId: P, relationId: x.id, label: '竞争' })),
    ).toMatchObject({ code: CHARACTER_ERROR_CODES.CHARACTER_RELATION_ALREADY_EXISTS });
    expect(
      (
        await fail(
          R.UPDATE,
          call(R.UPDATE, { projectId: P, relationId: x.id, toCharacterId: ids['林见月'] }),
        )
      ).message,
    ).toBe('请求参数无效：包含不支持的字段');
    await call(R.DELETE, { projectId: P, relationId: x.id });
  });

  it('creates both directions together and rolls back when the reverse label already exists', async () => {
    const input = { reverseLabel: '受教于', note: '共同学习' };
    const first = await create('林见月', '阿岚', '教导', input);
    const read = async () => (await call(R.LIST, { projectId: P })).records;
    const initial = await read();
    expect(initial).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: first.id, label: '教导' }),
        expect.objectContaining({
          fromCharacterId: ids['阿岚'],
          toCharacterId: ids['林见月'],
          label: '受教于',
          note: '共同学习',
        }),
      ]),
    );
    expect(await fail(R.CREATE, create('林见月', '阿岚', '辅导', input))).toMatchObject({
      code: CHARACTER_ERROR_CODES.CHARACTER_RELATION_ALREADY_EXISTS,
    });
    expect(await read()).toEqual(initial);
  });

  it('a relation of one project is invisible and untouchable from another', async () => {
    const own = (await call(R.LIST, { projectId: P })).records[0];
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: Q });
    expect(await call(R.LIST, { projectId: Q })).toEqual({ records: [] });
    expect(
      await fail(R.UPDATE, call(R.UPDATE, { projectId: Q, relationId: own.id, label: '劫持' })),
    ).toMatchObject({ code: CHARACTER_ERROR_CODES.CHARACTER_RELATION_NOT_FOUND });
    expect(
      await fail(R.DELETE, call(R.DELETE, { projectId: Q, relationId: own.id })),
    ).toMatchObject({ code: CHARACTER_ERROR_CODES.CHARACTER_RELATION_NOT_FOUND });
    // a request that names project P while Q is open never reaches a service
    expect(await fail(R.LIST, call(R.LIST, { projectId: P }))).toMatchObject({
      code: PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
    });
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    expect((await call(R.LIST, { projectId: P })).records.map((r: any) => r.id)).toContain(own.id);
  });

  it('deleting a character removes only its relations; archiving keeps them', async () => {
    const before = (await call(R.LIST, { projectId: P })).records as any[];
    await call(CHARACTER_CHANNELS.CHARACTER_ARCHIVE, { projectId: P, characterId: ids['阿岚'] });
    expect((await call(R.LIST, { projectId: P })).records).toHaveLength(before.length);
    await call(CHARACTER_CHANNELS.CHARACTER_RESTORE, { projectId: P, characterId: ids['阿岚'] });

    await create('阿岚', '周叙', '搭档');
    const withName = (await call(R.LIST, { projectId: P })).records as any[];
    await call(CHARACTER_CHANNELS.CHARACTER_ARCHIVE, { projectId: P, characterId: ids['阿岚'] });
    await call(CHARACTER_CHANNELS.CHARACTER_DELETE, { projectId: P, characterId: ids['阿岚'] });
    const after = (await call(R.LIST, { projectId: P })).records as any[];
    expect(
      after.every((r) => r.fromCharacterId !== ids['阿岚'] && r.toCharacterId !== ids['阿岚']),
    ).toBe(true);
    expect(after.length).toBe(
      withName.filter((r) => r.fromName !== '阿岚' && r.toName !== '阿岚').length,
    );
    // the other characters are untouched
    expect(
      (await call(CHARACTER_CHANNELS.CHARACTER_GET, { projectId: P, characterId: ids['周叙'] }))
        .character.name,
    ).toBe('周叙');
  });

  it('lifecycle: clone and export → import carry the graph with remapped character ids', async () => {
    const source = (await call(R.LIST, { projectId: P })).records as any[];
    expect(source.length).toBeGreaterThan(0);
    await call(PROJECT_CHANNELS.CLOSE);
    const root = (await call(PROJECT_CHANNELS.RESOLVE_ROOT, { projectId: P })) as string;
    const clones = join(base, 'clones');
    const exports = join(base, 'exports');
    const imports = join(base, 'imports');
    for (const dir of [clones, exports, imports]) mkdirSync(dir, { recursive: true });

    const clone = await call(PROJECT_CHANNELS.DUPLICATE, {
      sourceProjectId: P,
      sourceProjectRoot: root,
      newName: '关系图 副本',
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
      newName: '关系图 导入',
      appVersion: '0.0.0-test',
    });

    for (const copy of [clone, imported]) {
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: copy.projectId });
      const records = (await call(R.LIST, { projectId: copy.projectId })).records as any[];
      expect(records.map((r) => [r.fromName, r.toName, r.label, r.tone]).sort()).toEqual(
        source.map((r) => [r.fromName, r.toName, r.label, r.tone]).sort(),
      );
      expect(records.every((r) => r.projectId === copy.projectId)).toBe(true);
      // endpoints are the copy's own characters, never the source's
      const own = new Set(
        (
          await call(CHARACTER_CHANNELS.CHARACTER_LIST, { projectId: copy.projectId })
        ).characters.map((c: any) => c.id),
      );
      for (const r of records) {
        expect(own.has(r.fromCharacterId) && own.has(r.toCharacterId)).toBe(true);
        expect(Object.values(ids)).not.toContain(r.fromCharacterId);
        expect(Object.values(ids)).not.toContain(r.toCharacterId);
      }
      await call(PROJECT_CHANNELS.CLOSE);
    }
    // the source graph is unchanged
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    expect((await call(R.LIST, { projectId: P })).records).toEqual(source);
  });

  it('security: sender, project, exact schema and read-only on every channel; survives restart', async () => {
    const some = (await call(R.LIST, { projectId: P })).records[0];
    const samples: Record<string, object> = {
      [R.LIST]: {},
      [R.CREATE]: { fromCharacterId: ids['林见月'], toCharacterId: ids['周叙'], label: '新关系' },
      [R.UPDATE]: { relationId: some.id, label: '改名' },
      [R.DELETE]: { relationId: some.id },
    };
    expect(Object.keys(samples).sort()).toEqual(Object.values(R).sort());
    for (const [channel, body] of Object.entries(samples)) {
      expect(
        await fail(channel, callAs(harness.untrusted, channel, { projectId: P, ...body })),
      ).toEqual({
        code: PROJECT_ERROR_CODES.PROJECT_IPC_SENDER_INVALID,
        message: '请求来源无效',
      });
      expect(await fail(channel, call(channel, { ...body }))).toMatchObject({
        code: PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID,
      });
      expect(await fail(channel, call(channel, { projectId: P, ...body, extra: 1 }))).toMatchObject(
        { message: '请求参数无效：包含不支持的字段' },
      );
      expect((await fail(channel, call(channel, null))).code).toBe('IPC_REQUEST_INVALID');
    }
    const before = (await call(R.LIST, { projectId: P })).records;

    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P, readOnly: true });
    for (const channel of CHARACTER_RELATION_WRITE_CHANNELS) {
      expect(await fail(channel, call(channel, { projectId: P, ...samples[channel] }))).toEqual({
        code: PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE,
        message: '当前项目以只读方式打开，不能修改',
        context: { channel },
      });
    }
    expect((await call(R.LIST, { projectId: P })).records).toEqual(before);
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    expect((await call(R.LIST, { projectId: P })).records).toEqual(before);
  });
});
