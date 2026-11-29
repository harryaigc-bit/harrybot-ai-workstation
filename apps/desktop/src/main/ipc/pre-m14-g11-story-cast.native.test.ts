/**
 * Pre-M14 G-11 — Story cast (故事定位 / 在故事中的目标 / 关联场次) and Beat titles against REAL
 * services (native)
 *
 * Real handlers, real Project databases (production migrations incl. the G-11 table) and the
 * production clone / export → import lifecycle (with the real Story and Character contributors).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  CHARACTER_CHANNELS,
  PROJECT_CHANNELS,
  STORY_CHANNELS,
  STORY_PROFILE_CHANNELS as S,
} from '@hairuibo/ipc-contracts';
import {
  CHARACTER_ERROR_CODES,
  PROJECT_ERROR_CODES,
  STORY_ERROR_CODES,
} from '@hairuibo/error-codes';
import { registerProjectHandlers } from './project-handlers';
import { registerStoryHandlers } from './story-handlers';
import { registerCharacterHandlers } from './character-handlers';
import { registerStoryProfileHandlers } from './story-profile-handlers';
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

describe('Pre-M14 G-11 story cast and beat titles → real services (native)', () => {
  const base = newBase('g11-cast');
  let parent: string;
  let P: string;
  let Q: string;
  let storyId: string;
  let sceneA: string;
  let sceneB: string;
  const characters: Record<string, string> = {};
  let outsider: string;
  let otherStoryId: string;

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
    registerStoryHandlers();
    registerCharacterHandlers();
    registerStoryProfileHandlers();

    ({ projectId: Q } = await createProject(parent, '阵容乙', 'SHORT_DRAMA'));
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: Q });
    const colQ = (await call(CHARACTER_CHANNELS.COLLECTION_CREATE, { projectId: Q, name: '甲' }))
      .collection.id as string;
    outsider = await makeCharacter(Q, colQ, '外人');
    otherStoryId = (await call(STORY_CHANNELS.STORY_CREATE, { projectId: Q, title: '乙故事' }))
      .story.id;
    await call(PROJECT_CHANNELS.CLOSE);

    ({ projectId: P } = await createProject(parent, '阵容甲', 'MOVIE'));
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    const col = (await call(CHARACTER_CHANNELS.COLLECTION_CREATE, { projectId: P, name: '主角' }))
      .collection.id as string;
    for (const name of ['林夏', '周叙', '阿岚'])
      characters[name] = await makeCharacter(P, col, name);
    await call(CHARACTER_CHANNELS.CHARACTER_UPDATE, {
      projectId: P,
      characterId: characters['林夏'],
      roleLabel: '女主',
    });

    storyId = (await call(STORY_CHANNELS.STORY_CREATE, { projectId: P, title: '雾港' })).story.id;
    const act = (await call(STORY_CHANNELS.ACT_CREATE, { projectId: P, storyId, title: '第一幕' }))
      .act;
    const seq = (
      await call(STORY_CHANNELS.SEQUENCE_CREATE, { projectId: P, actId: act.id, title: '序列' })
    ).sequence;
    sceneA = (
      await call(STORY_CHANNELS.SCENE_CREATE, { projectId: P, sequenceId: seq.id, title: '码头' })
    ).scene.id;
    sceneB = (
      await call(STORY_CHANNELS.SCENE_CREATE, { projectId: P, sequenceId: seq.id, title: '仓库' })
    ).scene.id;
    for (const [scene, name] of [
      [sceneB, '林夏'],
      [sceneA, '林夏'],
      [sceneA, '周叙'],
    ] as const) {
      await call(STORY_CHANNELS.SCENE_CHARACTER_ADD, {
        projectId: P,
        sceneId: scene,
        characterId: characters[name],
      });
    }
  });
  afterAll(async () => {
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    expectNoLeaks(base);
  });

  it('cast: starts empty; add / list / update / remove; the library keeps name and 身份标签', async () => {
    expect(await call(S.CAST_LIST, { projectId: P, storyId })).toEqual({ records: [] });
    const lin = await call(S.CAST_ADD, {
      projectId: P,
      storyId,
      characterId: characters['林夏'],
      positioning: ' 追查真相的灯塔看守人 ',
      goal: '找回失踪的哥哥',
    });
    expect(lin).toMatchObject({
      storyId,
      characterId: characters['林夏'],
      name: '林夏',
      roleLabel: '女主',
      positioning: '追查真相的灯塔看守人',
      goal: '找回失踪的哥哥',
    });
    await call(S.CAST_ADD, { projectId: P, storyId, characterId: characters['周叙'] });
    const list = (await call(S.CAST_LIST, { projectId: P, storyId })).records as any[];
    expect(list.map((m) => m.name)).toEqual(['林夏', '周叙']);
    expect(list[1]).toMatchObject({ positioning: null, goal: null, roleLabel: null });

    const updated = await call(S.CAST_UPDATE, {
      projectId: P,
      castId: lin.id,
      goal: null,
      positioning: '看守人',
    });
    expect(updated).toMatchObject({ positioning: '看守人', goal: null, name: '林夏' });
    // the untouched field keeps its value
    const onlyGoal = await call(S.CAST_UPDATE, { projectId: P, castId: lin.id, goal: '重回灯塔' });
    expect(onlyGoal).toMatchObject({ positioning: '看守人', goal: '重回灯塔' });
  });

  it('关联场次 is derived from the story’s scene references, in story order', async () => {
    const list = (await call(S.CAST_LIST, { projectId: P, storyId })).records as any[];
    expect(list[0].scenes.map((s: any) => [s.order, s.title])).toEqual([
      [1, '码头'],
      [2, '仓库'],
    ]);
    expect(list[1].scenes.map((s: any) => s.title)).toEqual(['码头']);
  });

  it('refusals: duplicate cast, unknown or foreign character/story, over-long and wrong-typed text', async () => {
    expect(
      await fail(
        S.CAST_ADD,
        call(S.CAST_ADD, { projectId: P, storyId, characterId: characters['林夏'] }),
      ),
    ).toMatchObject({ code: STORY_ERROR_CODES.CAST_MEMBER_EXISTS, message: '该人物已在故事中' });
    for (const characterId of [outsider, 'missing']) {
      expect(
        await fail(S.CAST_ADD, call(S.CAST_ADD, { projectId: P, storyId, characterId })),
      ).toMatchObject({
        code: CHARACTER_ERROR_CODES.CHARACTER_NOT_FOUND,
        message: '角色不存在',
      });
    }
    for (const unknown of [otherStoryId, 'missing']) {
      expect(
        await fail(
          S.CAST_ADD,
          call(S.CAST_ADD, { projectId: P, storyId: unknown, characterId: characters['阿岚'] }),
        ),
      ).toMatchObject({ code: STORY_ERROR_CODES.STORY_NOT_FOUND, message: '故事不存在' });
      expect(
        (await fail(S.CAST_LIST, call(S.CAST_LIST, { projectId: P, storyId: unknown }))).code,
      ).toBe(STORY_ERROR_CODES.STORY_NOT_FOUND);
    }
    const tooLong = await fail(
      S.CAST_ADD,
      call(S.CAST_ADD, {
        projectId: P,
        storyId,
        characterId: characters['阿岚'],
        goal: 'x'.repeat(2001),
      }),
    );
    expect(tooLong.code).toBe(STORY_ERROR_CODES.STORY_PROFILE_INVALID);
    for (const body of [{ goal: 5 }, { unknown: true }]) {
      expect(
        (
          await fail(
            S.CAST_ADD,
            call(S.CAST_ADD, { projectId: P, storyId, characterId: characters['阿岚'], ...body }),
          )
        ).code,
      ).toBe(PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID);
    }
    expect(
      (await fail(S.CAST_UPDATE, call(S.CAST_UPDATE, { projectId: P, castId: 'missing' }))).code,
    ).toBe(STORY_ERROR_CODES.CAST_MEMBER_NOT_FOUND);
    // nothing was written by any refusal
    expect(((await call(S.CAST_LIST, { projectId: P, storyId })).records as any[]).length).toBe(2);
  });

  it('removing a cast member keeps the character and the scene references; deleting a character removes its cast row', async () => {
    const list = (await call(S.CAST_LIST, { projectId: P, storyId })).records as any[];
    const zhou = list.find((m) => m.name === '周叙');
    expect(await call(S.CAST_REMOVE, { projectId: P, castId: zhou.id })).toEqual({
      removed: true,
    });
    expect(
      (
        await call(CHARACTER_CHANNELS.CHARACTER_GET, {
          projectId: P,
          characterId: characters['周叙'],
        })
      ).character.name,
    ).toBe('周叙');
    expect(
      (await call(STORY_CHANNELS.SCENE_CHARACTER_LIST, { projectId: P, sceneId: sceneA })).refs
        ?.length ?? 1,
    ).toBeGreaterThan(0);
    // cast again, then delete the library character: only the cast row goes
    const again = await call(S.CAST_ADD, {
      projectId: P,
      storyId,
      characterId: characters['阿岚'],
    });
    await call(CHARACTER_CHANNELS.CHARACTER_DELETE, {
      projectId: P,
      characterId: characters['阿岚'],
      force: true,
    });
    const after = (await call(S.CAST_LIST, { projectId: P, storyId })).records as any[];
    expect(after.map((m) => m.id)).not.toContain(again.id);
    expect(after.map((m) => m.name)).toEqual(['林夏']);
  });

  it('beat titles: set / list in beat order / clear; the beat content is untouched', async () => {
    const beat = async (content: string) =>
      (
        await call(STORY_CHANNELS.BEAT_CREATE, {
          projectId: P,
          sceneId: sceneA,
          beatType: 'ACTION',
          content,
        })
      ).beat.id as string;
    const b1 = await beat('船靠岸');
    const b2 = await beat('灯塔熄灭');
    expect(
      ((await call(S.BEAT_TITLE_LIST, { projectId: P, sceneId: sceneA })).records as any[]).map(
        (r) => r.title,
      ),
    ).toEqual([null, null]);
    const set = await call(S.BEAT_TITLE_SET, { projectId: P, beatId: b2, title: ' 灯灭 ' });
    expect(set).toMatchObject({ beatId: b2, title: '灯灭' });
    const listed = (await call(S.BEAT_TITLE_LIST, { projectId: P, sceneId: sceneA }))
      .records as any[];
    expect(listed.map((r) => [r.beatId, r.title])).toEqual([
      [b1, null],
      [b2, '灯灭'],
    ]);
    const stored = (await call(STORY_CHANNELS.BEAT_GET, { projectId: P, beatId: b2 })).beat;
    expect(stored.content).toBe('灯塔熄灭');
    expect(JSON.parse(stored.metadata)).toEqual({ title: '灯灭' });
    expect(
      (await call(S.BEAT_TITLE_SET, { projectId: P, beatId: b2, title: null })).title,
    ).toBeNull();
    expect(
      (await call(STORY_CHANNELS.BEAT_GET, { projectId: P, beatId: b2 })).beat.metadata,
    ).toBeNull();
    expect(
      (
        await fail(
          S.BEAT_TITLE_SET,
          call(S.BEAT_TITLE_SET, { projectId: P, beatId: 'x', title: 'a' }),
        )
      ).code,
    ).toBe(STORY_ERROR_CODES.STORY_BEAT_NOT_FOUND);
    expect(
      (
        await fail(
          S.BEAT_TITLE_SET,
          call(S.BEAT_TITLE_SET, { projectId: P, beatId: b1, title: 'x'.repeat(201) }),
        )
      ).code,
    ).toBe(STORY_ERROR_CODES.STORY_PROFILE_INVALID);
    await call(S.BEAT_TITLE_SET, { projectId: P, beatId: b1, title: '靠岸' });
  });

  it('guards: foreign sender, other project, read-only', async () => {
    const lin = ((await call(S.CAST_LIST, { projectId: P, storyId })).records as any[])[0];
    const samples: Array<[string, object]> = [
      [S.CAST_LIST, { projectId: P, storyId }],
      [S.CAST_ADD, { projectId: P, storyId, characterId: characters['周叙'] }],
      [S.CAST_UPDATE, { projectId: P, castId: lin.id, goal: '外部' }],
      [S.CAST_REMOVE, { projectId: P, castId: lin.id }],
      [S.BEAT_TITLE_LIST, { projectId: P, sceneId: sceneA }],
      [S.BEAT_TITLE_SET, { projectId: P, beatId: 'b', title: '外部' }],
    ];
    for (const [channel, body] of samples) {
      expect(await fail(channel, callAs(harness.untrusted, channel, body))).toMatchObject({
        code: PROJECT_ERROR_CODES.PROJECT_IPC_SENDER_INVALID,
      });
      expect(await fail(channel, call(channel, { ...body, projectId: Q }))).toMatchObject({
        code: PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
      });
    }
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P, readOnly: true });
    expect(((await call(S.CAST_LIST, { projectId: P, storyId })).records as any[]).length).toBe(1);
    for (const [channel, body] of samples.filter(
      ([c]) => c !== S.CAST_LIST && c !== S.BEAT_TITLE_LIST,
    )) {
      expect(await fail(channel, call(channel, body))).toMatchObject({
        code: PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE,
        message: '当前项目以只读方式打开，不能修改',
      });
    }
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
  });

  it('lifecycle: clone and export → import carry the cast and titles with remapped ids', async () => {
    const source = (await call(S.CAST_LIST, { projectId: P, storyId })).records as any[];
    const sourceTitles = (await call(S.BEAT_TITLE_LIST, { projectId: P, sceneId: sceneA }))
      .records as any[];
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
      newName: '阵容 副本',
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
      newName: '阵容 导入',
      appVersion: '0.0.0-test',
    });
    for (const copy of [clone, imported]) {
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: copy.projectId });
      const stories = (await call(STORY_CHANNELS.STORY_LIST, { projectId: copy.projectId }))
        .records as any[];
      expect(stories).toHaveLength(1);
      const records = (
        await call(S.CAST_LIST, { projectId: copy.projectId, storyId: stories[0].id })
      ).records as any[];
      expect(records.map((r) => [r.name, r.positioning, r.goal])).toEqual(
        source.map((r) => [r.name, r.positioning, r.goal]),
      );
      expect(records.every((r) => r.projectId === copy.projectId)).toBe(true);
      expect(records.every((r) => r.storyId === stories[0].id)).toBe(true);
      const own = new Set(
        (
          await call(CHARACTER_CHANNELS.CHARACTER_LIST, { projectId: copy.projectId })
        ).characters.map((c: any) => c.id),
      );
      for (const r of records) {
        expect(own.has(r.characterId)).toBe(true);
        expect(Object.values(characters)).not.toContain(r.characterId);
        expect(r.storyId).not.toBe(storyId);
      }
      // 关联场次 still resolves inside the copy
      expect(records[0].scenes.map((s: any) => s.title)).toEqual(
        source[0].scenes.map((s: any) => s.title),
      );
      // beat titles ride along in the beats' own metadata
      const acts = (
        await call(STORY_CHANNELS.ACT_LIST, { projectId: copy.projectId, storyId: stories[0].id })
      ).records as any[];
      const sequences = (
        await call(STORY_CHANNELS.SEQUENCE_LIST, { projectId: copy.projectId, actId: acts[0].id })
      ).records as any[];
      const copiedScenes = (
        await call(STORY_CHANNELS.SCENE_LIST, {
          projectId: copy.projectId,
          sequenceId: sequences[0].id,
        })
      ).records as any[];
      const withBeats = copiedScenes.find((scene) => scene.title === '码头');
      const copiedTitles = (
        await call(S.BEAT_TITLE_LIST, { projectId: copy.projectId, sceneId: withBeats.id })
      ).records as any[];
      expect(copiedTitles.map((r) => r.title)).toEqual(sourceTitles.map((r) => r.title));
      await call(PROJECT_CHANNELS.CLOSE);
    }
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    expect((await call(S.CAST_LIST, { projectId: P, storyId })).records).toEqual(source);
  });
});
