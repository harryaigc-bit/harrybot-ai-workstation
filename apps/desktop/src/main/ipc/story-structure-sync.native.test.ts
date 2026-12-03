/**
 * One work-owned hierarchy across the 写作台, the 作品集 and the 角色库 (native, real services and databases):
 * the Story's acts are the canonical units and the 作品集 index follows them; removal of a unit that other
 * libraries depend on needs the user's confirmed impact, and production content is kept, never discarded.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import { randomUUID } from 'node:crypto';
import {
  CHARACTER_CHANNELS,
  PORTFOLIO_CHANNELS,
  PROJECT_CHANNELS,
  STORY_CHANNELS,
  WORK_CHANNELS as W,
} from '@hairuibo/ipc-contracts';
import { STORY_ERROR_CODES } from '@hairuibo/error-codes';
import { DatabaseClient, DATABASE_SCOPES } from '@hairuibo/database';
import { StoryService } from '@hairuibo/story-engine';
import { registerProjectHandlers } from './project-handlers';
import { registerStoryHandlers } from './story-handlers';
import { registerCharacterHandlers } from './character-handlers';
import { registerPortfolioHandlers } from './portfolio-handlers';
import { registerWorkHandlers } from './work-handlers';
import { call, createProject, expectNoLeaks, fail, newBase, usePaths } from './native-harness';

describe('shared acts / episodes: Story ↔ 作品集 ↔ 角色库 (native)', () => {
  const base = newBase('structure-sync');
  let P: string;
  let root: string;
  let sessionId: string;

  const scope = (revision = 0): Record<string, unknown> => ({
    projectId: P,
    sessionId,
    requestId: randomUUID(),
    revision,
  });
  const load = async (): Promise<any> => call(PORTFOLIO_CHANNELS.LOAD, scope());
  const divisionsOf = async (workId: string): Promise<any[]> =>
    ((await load()).production?.state.divisions ?? []).filter((d: any) => d.workId === workId);
  const titlesOf = async (workId: string): Promise<string[]> => {
    const loaded = await load();
    const ids = ((loaded.production?.state.divisions ?? []) as any[])
      .filter((d) => d.workId === workId)
      .map((d) => d.id);
    return ids.map(
      (id: string) => loaded.sources.divisions.find((item: any) => item.id === id)?.title,
    );
  };
  const mutate = async (command: Record<string, unknown>): Promise<any> => {
    const loaded = await load();
    return call(PORTFOLIO_CHANNELS.MUTATE, {
      ...scope(loaded.production?.revision ?? 0),
      command,
    });
  };
  const actsOf = async (storyId: string): Promise<any[]> =>
    (await call(STORY_CHANNELS.ACT_LIST, { projectId: P, storyId })).records as any[];
  const newWork = async (title: string, category: 'MOVIE' | 'SHORT_DRAMA'): Promise<any> => {
    const created = await call(W.CREATE, { projectId: P, title });
    return call(W.SET_CATEGORY, { projectId: P, storyId: created.storyId, category });
  };

  let film: any;
  let drama: any;

  beforeAll(async () => {
    registerProjectHandlers();
    registerStoryHandlers();
    registerCharacterHandlers();
    registerPortfolioHandlers();
    registerWorkHandlers();
    ({ projectId: P, root } = await createProject(usePaths(base).parent, '结构测试', 'MOVIE'));
    sessionId = (await call(PROJECT_CHANNELS.GET_CURRENT_CONTEXT)).sessionId as string;
    film = await newWork('雾港纪事', 'MOVIE');
    drama = await newWork('潮汐短剧', 'SHORT_DRAMA');
  });
  afterAll(async () => {
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    expectNoLeaks(base);
  });

  it('a unit created in the 写作台 is in the 作品集 at once, with the same id and the work’s kind', async () => {
    const act = (
      await call(STORY_CHANNELS.ACT_CREATE, {
        projectId: P,
        storyId: film.storyId,
        title: '第一幕 · 启程',
      })
    ).act;
    const episode = (
      await call(STORY_CHANNELS.ACT_CREATE, {
        projectId: P,
        storyId: drama.storyId,
        title: '第 1 集',
      })
    ).act;
    const filmUnits = await divisionsOf(film.storyId);
    const dramaUnits = await divisionsOf(drama.storyId);
    expect(filmUnits.map((d) => [d.id, d.kind])).toEqual([[act.id, 'ACT']]);
    expect(dramaUnits.map((d) => [d.id, d.kind])).toEqual([[episode.id, 'EPISODE']]);
    expect(await titlesOf(film.storyId)).toEqual(['第一幕 · 启程']);
  });

  it('a unit created in the 作品集 is the Story’s act — exactly one record, no duplicate', async () => {
    await mutate({ action: 'create-division', workId: film.storyId, title: '第二幕 · 风暴' });
    const acts = await actsOf(film.storyId);
    expect(acts.map((a) => a.title)).toEqual(['第一幕 · 启程', '第二幕 · 风暴']);
    expect((await divisionsOf(film.storyId)).map((d) => d.id)).toEqual(acts.map((a) => a.id));
  });

  it('renaming and reordering follow everywhere, identities stay', async () => {
    const [a, b] = await actsOf(film.storyId);
    await call(STORY_CHANNELS.ACT_UPDATE, { projectId: P, actId: a.id, title: '序幕' });
    expect(await titlesOf(film.storyId)).toEqual(['序幕', '第二幕 · 风暴']);
    // swap the order in the Story
    await call(STORY_CHANNELS.ACT_UPDATE, { projectId: P, actId: a.id, sortOrder: 1 });
    await call(STORY_CHANNELS.ACT_UPDATE, { projectId: P, actId: b.id, sortOrder: 0 });
    expect((await divisionsOf(film.storyId)).map((d) => d.id)).toEqual([b.id, a.id]);
    expect((await actsOf(film.storyId)).map((x) => x.id)).toEqual([b.id, a.id]);
  });

  it('syncing again changes nothing (idempotent: no new revision, no duplicate)', async () => {
    const first = (await load()).production.revision;
    expect((await load()).production.revision).toBe(first);
    expect((await load()).production.state.divisions.length).toBe(3);
  });

  it('an older project whose outline and 作品集 disagree is healed additively on load — nothing else is rewritten', async () => {
    // a unit created behind the app’s back (as older versions could): only the Story knows it
    await call(PROJECT_CHANNELS.CLOSE);
    const client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
    client.connect();
    const legacy = new StoryService(client.getDb()).createAct({
      projectId: P,
      storyId: film.storyId,
      title: '第三幕 · 旧数据',
    });
    client.dispose();
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    sessionId = (await call(PROJECT_CHANNELS.GET_CURRENT_CONTEXT)).sessionId as string;
    const before = (await load()).production;
    expect(before.state.divisions.some((d: any) => d.id === legacy.id)).toBe(true);
    expect((await load()).production.revision).toBe(before.revision);
    expect(await titlesOf(film.storyId)).toContain('第三幕 · 旧数据');
    expect(await actsOf(film.storyId)).toHaveLength(3);
  });

  it('a read-only session sees the merged structure without writing it', async () => {
    await call(PROJECT_CHANNELS.CLOSE);
    const client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
    client.connect();
    const extra = new StoryService(client.getDb()).createAct({
      projectId: P,
      storyId: drama.storyId,
      title: '第 2 集',
    });
    client.dispose();
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P, readOnly: true });
    sessionId = (await call(PROJECT_CHANNELS.GET_CURRENT_CONTEXT)).sessionId as string;
    const view = await load();
    expect(view.production.state.divisions.some((d: any) => d.id === extra.id)).toBe(true);
    // reopened writable: the stored revision never moved while it was read-only, the heal happens now
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    sessionId = (await call(PROJECT_CHANNELS.GET_CURRENT_CONTEXT)).sessionId as string;
    expect((await divisionsOf(drama.storyId)).map((d) => d.id)).toContain(extra.id);
  });

  describe('removing a unit', () => {
    it('shows what depends on it, read-only', async () => {
      const unit = (await actsOf(film.storyId))[0];
      const seq = (
        await call(STORY_CHANNELS.SEQUENCE_CREATE, { projectId: P, actId: unit.id, title: '序列' })
      ).sequence;
      const scene = (
        await call(STORY_CHANNELS.SCENE_CREATE, { projectId: P, sequenceId: seq.id, title: '码头' })
      ).scene;
      const hero = (
        await call(CHARACTER_CHANNELS.CHARACTER_CREATE, {
          projectId: P,
          collectionId: film.collectionId,
          name: '林夏',
        })
      ).character;
      await call(STORY_CHANNELS.SCENE_CHARACTER_ADD, {
        projectId: P,
        sceneId: scene.id,
        characterId: hero.id,
      });
      const impact = await call(STORY_CHANNELS.ACT_IMPACT, { projectId: P, actId: unit.id });
      expect(impact).toMatchObject({
        actId: unit.id,
        sceneCount: 1,
        castReferenceCount: 1,
        needsConfirmation: true,
        portfolio: { inPortfolio: true, segmentCount: 0 },
      });
    });

    it('without the user’s confirmation nothing is removed', async () => {
      const actsBefore = await actsOf(film.storyId);
      const divisionsBefore = await divisionsOf(film.storyId);
      const unit = actsBefore[0];
      expect(
        await fail(
          STORY_CHANNELS.ACT_DELETE,
          call(STORY_CHANNELS.ACT_DELETE, { projectId: P, actId: unit.id }),
        ),
      ).toMatchObject({ code: STORY_ERROR_CODES.ACT_IMPACT_UNCONFIRMED });
      expect((await actsOf(film.storyId)).map((act) => act.id).sort()).toEqual(
        actsBefore.map((act) => act.id).sort(),
      );
      expect((await divisionsOf(film.storyId)).map((division) => division.id).sort()).toEqual(
        divisionsBefore.map((division) => division.id).sort(),
      );
    });

    it('confirmed: the unit and its scenes go, the character stays, an empty unit leaves the 作品集 too', async () => {
      const unit = (await actsOf(film.storyId))[0];
      await call(STORY_CHANNELS.ACT_DELETE, {
        projectId: P,
        actId: unit.id,
        acknowledgeImpact: true,
      });
      expect(await actsOf(film.storyId)).toHaveLength(2);
      expect((await divisionsOf(film.storyId)).map((d) => d.id)).not.toContain(unit.id);
      const characters = await call(CHARACTER_CHANNELS.CHARACTER_LIST, { projectId: P });
      expect(JSON.stringify(characters)).toContain('林夏');
    });

    it('Cancel (no confirmation) keeps the unit AND its production history untouched', async () => {
      const unit = (await actsOf(film.storyId))[0];
      await mutate({
        action: 'create-segment',
        workId: film.storyId,
        actOrEpisodeId: unit.id,
        durationSeconds: 5,
      });
      const before = (await load()).production;
      const impact = await call(STORY_CHANNELS.ACT_IMPACT, { projectId: P, actId: unit.id });
      expect(impact.portfolio.segmentCount).toBeGreaterThan(0);
      expect(impact.needsConfirmation).toBe(true);
      await expect(
        call(STORY_CHANNELS.ACT_DELETE, { projectId: P, actId: unit.id }),
      ).rejects.toBeTruthy();
      expect(await actsOf(film.storyId)).toHaveLength(2);
      const after = (await load()).production;
      expect(after.revision).toBe(before.revision);
      expect(after.state.divisions.find((d: any) => d.id === unit.id).detachedAt).toBeUndefined();
    });

    it('confirmed: the unit leaves the active navigation and its history is archived, labelled and read-only', async () => {
      const unit = (await actsOf(film.storyId))[0];
      const name = unit.title;
      await call(STORY_CHANNELS.ACT_DELETE, {
        projectId: P,
        actId: unit.id,
        acknowledgeImpact: true,
      });
      expect(await actsOf(film.storyId)).toHaveLength(1);
      const loaded = await load();
      const state = loaded.production.state;
      const archived = state.divisions.find((d: any) => d.id === unit.id);
      // detached, with the title it had — never an unlabelled orphan
      expect(archived).toMatchObject({ detachedTitle: name });
      expect(typeof archived.detachedAt).toBe('string');
      expect(loaded.sources.divisions.find((d: any) => d.id === unit.id)).toMatchObject({
        title: name,
        sourceGap: true,
      });
      // the history itself is intact and still readable
      expect(state.segments.some((s: any) => s.actOrEpisodeId === unit.id)).toBe(true);
      const segment = state.segments.find((s: any) => s.actOrEpisodeId === unit.id);
      const view = await call(PORTFOLIO_CHANNELS.SEGMENT_VIEW, {
        ...scope(loaded.production.revision),
        workId: film.storyId,
        actOrEpisodeId: unit.id,
        segmentId: segment.id,
      });
      expect(view).toBeTruthy();
      // ... but it is archived: no write may target it
      await expect(
        mutate({
          action: 'create-segment',
          workId: film.storyId,
          actOrEpisodeId: unit.id,
          durationSeconds: 3,
        }),
      ).rejects.toBeTruthy();
      // the live part of the 作品集 stays writable and does not list the archived unit as active
      await mutate({ action: 'create-division', workId: film.storyId, title: '新的一幕' });
      expect(await titlesOf(film.storyId)).toContain('新的一幕');
      // syncing never resurrects, duplicates or drops it
      const revision = (await load()).production.revision;
      expect((await load()).production.revision).toBe(revision);
      expect(
        (await load()).production.state.divisions.filter((d: any) => d.id === unit.id),
      ).toHaveLength(1);
    });

    it('a work the 作品集 holds is not deleted from the Story directly', async () => {
      await expect(
        call(STORY_CHANNELS.STORY_DELETE, { projectId: P, storyId: film.storyId }),
      ).rejects.toBeTruthy();
      expect(await actsOf(film.storyId)).toHaveLength(2);
    });
  });
});
