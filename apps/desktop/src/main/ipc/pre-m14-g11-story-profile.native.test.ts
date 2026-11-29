/**
 * Pre-M14 G-11 — Story profile (writing-desk fields) against REAL services (native)
 *
 * Real handlers, real Project databases (production migrations). The story's 主题 / 核心冲突 /
 * 目标时长 / 目标集数 / 目标观众 and a scene's 场景目的 persist, validate, merge, stay inside
 * their Project and leave the other `metadata` keys untouched.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import {
  PROJECT_CHANNELS,
  STORY_CHANNELS,
  STORY_PROFILE_CHANNELS as S,
} from '@hairuibo/ipc-contracts';
import { PROJECT_ERROR_CODES, STORY_ERROR_CODES } from '@hairuibo/error-codes';
import { registerProjectHandlers } from './project-handlers';
import { registerStoryHandlers } from './story-handlers';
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

describe('Pre-M14 G-11 story profile → real services (native)', () => {
  const base = newBase('g11');
  let P: string;
  let Q: string;
  let storyId: string;
  let sceneId: string;
  let otherStoryId: string;

  beforeAll(async () => {
    const { parent } = usePaths(base);
    registerProjectHandlers();
    registerStoryHandlers();
    registerStoryProfileHandlers();
    ({ projectId: P } = await createProject(parent, '资料甲', 'MOVIE'));
    ({ projectId: Q } = await createProject(parent, '资料乙', 'SHORT_DRAMA'));
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: Q });
    otherStoryId = (await call(STORY_CHANNELS.STORY_CREATE, { projectId: Q, title: '乙故事' }))
      .story.id;
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    storyId = (
      await call(STORY_CHANNELS.STORY_CREATE, {
        projectId: P,
        title: '雾港',
        metadata: JSON.stringify({ keep: { colour: '灰' } }),
      })
    ).story.id;
    const act = (await call(STORY_CHANNELS.ACT_CREATE, { projectId: P, storyId, title: '第一幕' }))
      .act;
    const seq = (
      await call(STORY_CHANNELS.SEQUENCE_CREATE, { projectId: P, actId: act.id, title: '序列' })
    ).sequence;
    sceneId = (
      await call(STORY_CHANNELS.SCENE_CREATE, { projectId: P, sequenceId: seq.id, title: '码头' })
    ).scene.id;
  });
  afterAll(async () => {
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    expectNoLeaks(base);
  });

  it('starts empty; set merges and persists; null clears one field', async () => {
    const empty = await call(S.GET, { projectId: P, storyId });
    expect(empty).toMatchObject({
      storyId,
      theme: null,
      coreConflict: null,
      targetDurationMinutes: null,
      targetEpisodeCount: null,
      targetAudience: null,
    });
    const first = await call(S.SET, {
      projectId: P,
      storyId,
      theme: ' 人在迷雾里如何选择 ',
      coreConflict: '真相与忠诚',
      targetDurationMinutes: 110,
    });
    expect(first).toMatchObject({
      theme: '人在迷雾里如何选择',
      coreConflict: '真相与忠诚',
      targetDurationMinutes: 110,
      targetEpisodeCount: null,
    });
    const second = await call(S.SET, {
      projectId: P,
      storyId,
      targetEpisodeCount: 12,
      targetAudience: '18-35 岁悬疑爱好者',
    });
    expect(second).toMatchObject({
      theme: '人在迷雾里如何选择',
      targetDurationMinutes: 110,
      targetEpisodeCount: 12,
      targetAudience: '18-35 岁悬疑爱好者',
    });
    const cleared = await call(S.SET, { projectId: P, storyId, coreConflict: null, theme: '  ' });
    expect(cleared).toMatchObject({ theme: null, coreConflict: null, targetEpisodeCount: 12 });
    expect(await call(S.GET, { projectId: P, storyId })).toEqual(cleared);
  });

  it('other metadata keys survive; the story itself is unchanged', async () => {
    const story = (await call(STORY_CHANNELS.STORY_GET, { projectId: P, storyId })).story;
    const metadata = JSON.parse(story.metadata as string);
    expect(metadata.keep).toEqual({ colour: '灰' });
    expect(metadata.profile).toMatchObject({ targetDurationMinutes: 110, targetEpisodeCount: 12 });
    expect(story.title).toBe('雾港');
  });

  it('invalid values are refused in Chinese and write nothing', async () => {
    const before = await call(S.GET, { projectId: P, storyId });
    for (const body of [
      { targetDurationMinutes: 0 },
      { targetAudience: 'x'.repeat(201) },
      { theme: 'x'.repeat(2001) },
    ]) {
      const error = await fail(S.SET, call(S.SET, { projectId: P, storyId, ...body }));
      expect(error.code).toBe(STORY_ERROR_CODES.STORY_PROFILE_INVALID);
      expect(error.message).toBe('故事资料不符合要求');
    }
    // wrong types never reach the service
    for (const body of [
      { theme: 5 },
      { targetEpisodeCount: '12' },
      { targetDurationMinutes: 1.5 },
      { targetEpisodeCount: -3 },
      { unknown: true },
    ]) {
      const error = await fail(S.SET, call(S.SET, { projectId: P, storyId, ...body }));
      expect(error.code).toBe(PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID);
      expect(error.message).toMatch(/[一-鿿]/);
    }
    expect(await call(S.GET, { projectId: P, storyId })).toEqual(before);
  });

  it('a story of another project, or an unknown one, is not found', async () => {
    for (const unknown of [otherStoryId, 'missing']) {
      const error = await fail(S.GET, call(S.GET, { projectId: P, storyId: unknown }));
      expect(error).toMatchObject({
        code: STORY_ERROR_CODES.STORY_NOT_FOUND,
        message: '故事不存在',
      });
    }
  });

  it('scene purpose: set / get / clear; metadata of other keys is kept', async () => {
    expect((await call(S.SCENE_PURPOSE_GET, { projectId: P, sceneId })).purpose).toBeNull();
    const set = await call(S.SCENE_PURPOSE_SET, {
      projectId: P,
      sceneId,
      purpose: ' 让主角第一次怀疑搭档 ',
    });
    expect(set.purpose).toBe('让主角第一次怀疑搭档');
    expect((await call(S.SCENE_PURPOSE_GET, { projectId: P, sceneId })).purpose).toBe(
      '让主角第一次怀疑搭档',
    );
    const tooLong = await fail(
      S.SCENE_PURPOSE_SET,
      call(S.SCENE_PURPOSE_SET, { projectId: P, sceneId, purpose: 'x'.repeat(1001) }),
    );
    expect(tooLong.code).toBe(STORY_ERROR_CODES.STORY_PROFILE_INVALID);
    expect(
      (await call(S.SCENE_PURPOSE_SET, { projectId: P, sceneId, purpose: null })).purpose,
    ).toBeNull();
    const missing = await fail(
      S.SCENE_PURPOSE_GET,
      call(S.SCENE_PURPOSE_GET, { projectId: P, sceneId: 'missing' }),
    );
    expect(missing).toMatchObject({
      code: STORY_ERROR_CODES.STORY_SCENE_NOT_FOUND,
      message: '场景不存在',
    });
  });

  it('legacy free-text metadata is never overwritten', async () => {
    const legacy = (
      await call(STORY_CHANNELS.STORY_CREATE, { projectId: P, title: '旧资料', metadata: '随手记' })
    ).story.id as string;
    const error = await fail(
      S.SET,
      call(S.SET, { projectId: P, storyId: legacy, theme: '不应写入' }),
    );
    expect(error).toMatchObject({
      code: STORY_ERROR_CODES.STORY_PROFILE_METADATA_UNREADABLE,
      message: '扩展资料的格式无法识别，未作任何修改',
    });
    const story = (await call(STORY_CHANNELS.STORY_GET, { projectId: P, storyId: legacy })).story;
    expect(story.metadata).toBe('随手记');
    // reading is still fine: an unreadable value only blocks writes
    const read = await fail(S.GET, call(S.GET, { projectId: P, storyId: legacy }));
    expect(read.code).toBe(STORY_ERROR_CODES.STORY_PROFILE_METADATA_UNREADABLE);
  });

  it('guards: foreign sender, other project, no project, read-only', async () => {
    for (const [channel, body] of [
      [S.GET, { projectId: P, storyId }],
      [S.SET, { projectId: P, storyId, theme: '外部' }],
      [S.SCENE_PURPOSE_SET, { projectId: P, sceneId, purpose: '外部' }],
    ] as const) {
      expect(await fail(channel, callAs(harness.untrusted, channel, body))).toMatchObject({
        code: PROJECT_ERROR_CODES.PROJECT_IPC_SENDER_INVALID,
      });
      expect(await fail(channel, call(channel, { ...body, projectId: Q }))).toMatchObject({
        code: PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
      });
    }
    expect((await call(S.GET, { projectId: P, storyId })).theme).toBeNull();
    // read-only reopen: reads work, writes are refused
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P, readOnly: true });
    expect((await call(S.GET, { projectId: P, storyId })).targetEpisodeCount).toBe(12);
    for (const channel of [S.SET, S.SCENE_PURPOSE_SET]) {
      const body =
        channel === S.SET
          ? { projectId: P, storyId, theme: '只读' }
          : { projectId: P, sceneId, purpose: '只读' };
      expect(await fail(channel, call(channel, body))).toMatchObject({
        code: PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE,
        message: '当前项目以只读方式打开，不能修改',
      });
    }
    await call(PROJECT_CHANNELS.CLOSE);
    expect(await fail(S.GET, call(S.GET, { projectId: P, storyId }))).toMatchObject({
      code: PROJECT_ERROR_CODES.PROJECT_NOT_OPEN,
    });
  });
});
