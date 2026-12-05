/**
 * Pre-M14 G-11 — 作品 (work): category lock, bound character collection, 作品集 work, name sync
 * against REAL services (native)
 *
 * Real handlers (work, story, character, portfolio), real Project databases (production
 * migrations incl. the G-11 link table and triggers) and the production clone / export → import
 * lifecycle.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  CHARACTER_CHANNELS,
  PORTFOLIO_CHANNELS,
  PROJECT_CHANNELS,
  STORY_CHANNELS,
  WORK_CHANNELS as W,
  WORK_WRITE_CHANNELS,
} from '@hairuibo/ipc-contracts';
import { PROJECT_ERROR_CODES, STORY_ERROR_CODES } from '@hairuibo/error-codes';
import { registerProjectHandlers } from './project-handlers';
import { registerStoryHandlers } from './story-handlers';
import { registerCharacterHandlers } from './character-handlers';
import { registerPortfolioHandlers } from './portfolio-handlers';
import { registerWorkHandlers } from './work-handlers';
import { getSharedProjectSession } from './project-session-access';
import { invokeWriting } from '../agent/writing-tools';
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

describe('Pre-M14 G-11 作品 link → real services (native)', () => {
  const base = newBase('g11-work');
  let parent: string;
  let P: string;
  let Q: string;
  let sessionId: string;

  const collections = async (project: string): Promise<any[]> =>
    (await call(CHARACTER_CHANNELS.COLLECTION_LIST, { projectId: project })).collections as any[];
  const portfolioWorks = async (project: string): Promise<any[]> => {
    const scope = { projectId: project, sessionId, requestId: randomUUID(), revision: 0 };
    const loaded = await call(PORTFOLIO_CHANNELS.LOAD, scope);
    return loaded.production?.state.works ?? [];
  };

  beforeAll(async () => {
    parent = usePaths(base).parent;
    registerProjectHandlers();
    registerStoryHandlers();
    registerCharacterHandlers();
    registerPortfolioHandlers();
    registerWorkHandlers();
    ({ projectId: Q } = await createProject(parent, '作品乙', 'MOVIE'));
    ({ projectId: P } = await createProject(parent, '作品甲', 'MOVIE'));
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    sessionId = (await call(PROJECT_CHANNELS.GET_CURRENT_CONTEXT)).sessionId as string;
  });
  afterAll(async () => {
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    expectNoLeaks(base);
  });

  it('a new 作品 is empty and has no category; the list shows it', async () => {
    expect(await call(W.LIST, { projectId: P })).toEqual({ records: [] });
    const created = await call(W.CREATE, { projectId: P, title: ' 雾港纪事 ' });
    expect(created).toMatchObject({
      title: '雾港纪事',
      category: null,
      locked: false,
      collectionId: null,
      inPortfolio: false,
    });
    expect((await call(W.LIST, { projectId: P })).records).toEqual([created]);
    // nothing was bound yet
    expect(await collections(P)).toEqual([]);
    expect(await portfolioWorks(P)).toEqual([]);
    for (const title of ['', '   ', 'x'.repeat(201)]) {
      expect(await fail(W.CREATE, call(W.CREATE, { projectId: P, title }))).toMatchObject({
        code: STORY_ERROR_CODES.WORK_TITLE_INVALID,
        message: '作品名称不能为空，且不超过 200 个字',
      });
    }
  });

  it('the first category choice locks: collection + 作品集 work are created and bound, names equal', async () => {
    const [work] = (await call(W.LIST, { projectId: P })).records as any[];
    const locked = await call(W.SET_CATEGORY, {
      projectId: P,
      storyId: work.storyId,
      category: 'MOVIE',
    });
    expect(locked).toMatchObject({
      storyId: work.storyId,
      category: 'MOVIE',
      locked: true,
      inPortfolio: true,
    });
    expect(locked.collectionId).toEqual(expect.any(String));
    const bound = (await collections(P)).find((c) => c.id === locked.collectionId);
    expect(bound.name).toBe('雾港纪事');
    const works = await portfolioWorks(P);
    expect(works).toEqual([{ id: work.storyId, projectId: P, kind: 'MOVIE' }]);
    // the 作品集 shows the story title (single store)
    expect(
      (await call(STORY_CHANNELS.STORY_GET, { projectId: P, storyId: work.storyId })).story.title,
    ).toBe('雾港纪事');
  });

  it('the lock is final: a second choice (same or other) is refused and nothing changes', async () => {
    const [work] = (await call(W.LIST, { projectId: P })).records as any[];
    for (const category of ['MOVIE', 'SHORT_DRAMA']) {
      expect(
        await fail(
          W.SET_CATEGORY,
          call(W.SET_CATEGORY, { projectId: P, storyId: work.storyId, category }),
        ),
      ).toMatchObject({
        code: STORY_ERROR_CODES.WORK_CATEGORY_LOCKED,
        message: '作品类别已锁定，不能再修改',
      });
    }
    expect(((await call(W.LIST, { projectId: P })).records as any[])[0].category).toBe('MOVIE');
    expect(await collections(P)).toHaveLength(1);
    expect(await portfolioWorks(P)).toHaveLength(1);
  });

  it('refusals: unknown category (schema), unknown 作品, name already used by another collection', async () => {
    const created = await call(W.CREATE, { projectId: P, title: '新作品' });
    for (const category of ['FILM', '', 5]) {
      expect(
        (
          await fail(
            W.SET_CATEGORY,
            call(W.SET_CATEGORY, { projectId: P, storyId: created.storyId, category }),
          )
        ).code,
      ).toBe(PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID);
    }
    expect(
      await fail(
        W.SET_CATEGORY,
        call(W.SET_CATEGORY, { projectId: P, storyId: 'missing', category: 'MOVIE' }),
      ),
    ).toMatchObject({ code: STORY_ERROR_CODES.STORY_NOT_FOUND });
    // a collection with the same name exists → the lock is refused, nothing is created
    await call(CHARACTER_CHANNELS.COLLECTION_CREATE, { projectId: P, name: '新作品' });
    const before = await collections(P);
    expect(
      await fail(
        W.SET_CATEGORY,
        call(W.SET_CATEGORY, { projectId: P, storyId: created.storyId, category: 'SHORT_DRAMA' }),
      ),
    ).toMatchObject({
      code: STORY_ERROR_CODES.WORK_COLLECTION_NAME_TAKEN,
      message: '角色库中已有同名合集，请先修改作品名称',
    });
    expect(await collections(P)).toEqual(before);
    expect(await portfolioWorks(P)).toHaveLength(1);
    expect(
      ((await call(W.LIST, { projectId: P })).records as any[]).find(
        (w) => w.storyId === created.storyId,
      ).locked,
    ).toBe(false);
    // renaming the work frees the name; then the lock goes through
    await call(W.RENAME, { projectId: P, storyId: created.storyId, title: '新作品·改' });
    const ok = await call(W.SET_CATEGORY, {
      projectId: P,
      storyId: created.storyId,
      category: 'SHORT_DRAMA',
    });
    expect(ok).toMatchObject({ category: 'SHORT_DRAMA', title: '新作品·改' });
    expect((await portfolioWorks(P)).map((w) => w.kind).sort()).toEqual(['MOVIE', 'SHORT_DRAMA']);
  });

  it('rename keeps the three names equal, from the work and from the collection (any code path)', async () => {
    const [first] = (await call(W.LIST, { projectId: P })).records as any[];
    const renamed = await call(W.RENAME, {
      projectId: P,
      storyId: first.storyId,
      title: '雾港纪事 · 终稿',
    });
    expect(renamed.title).toBe('雾港纪事 · 终稿');
    expect((await collections(P)).find((c) => c.id === first.collectionId).name).toBe(
      '雾港纪事 · 终稿',
    );
    // a rename that does not come through the work channels (story update) is synced by the database
    await call(STORY_CHANNELS.STORY_UPDATE, {
      projectId: P,
      storyId: first.storyId,
      title: '雾港纪事 · 三稿',
    });
    expect((await collections(P)).find((c) => c.id === first.collectionId).name).toBe(
      '雾港纪事 · 三稿',
    );
    // renaming the bound collection in the character library renames the work
    await call(CHARACTER_CHANNELS.COLLECTION_UPDATE, {
      projectId: P,
      collectionId: first.collectionId,
      name: '雾港纪事 · 定稿',
    });
    expect((await call(W.LIST, { projectId: P })).records[0].title).toBe('雾港纪事 · 定稿');
    expect(
      (await call(STORY_CHANNELS.STORY_GET, { projectId: P, storyId: first.storyId })).story.title,
    ).toBe('雾港纪事 · 定稿');
    // a work that is not locked yet renames freely and binds nothing
    const free = await call(W.CREATE, { projectId: P, title: '自由作品' });
    expect(
      (await call(W.RENAME, { projectId: P, storyId: free.storyId, title: '自由作品二' })).title,
    ).toBe('自由作品二');
    expect(
      await fail(W.RENAME, call(W.RENAME, { projectId: P, storyId: free.storyId, title: ' ' })),
    ).toMatchObject({ code: STORY_ERROR_CODES.WORK_TITLE_INVALID });
    // a name that another collection already uses is refused with a clear message
    expect(
      await fail(
        W.RENAME,
        call(W.RENAME, { projectId: P, storyId: first.storyId, title: '新作品·改' }),
      ),
    ).toMatchObject({ code: STORY_ERROR_CODES.WORK_COLLECTION_NAME_TAKEN });
    expect((await call(W.LIST, { projectId: P })).records[0].title).toBe('雾港纪事 · 定稿');
  });

  it('the 作品集 creates works through work:create with its platform: Story, collection and 作品集 work at once', async () => {
    const created = await call(W.CREATE, {
      projectId: P,
      title: '都市短剧',
      category: 'SHORT_DRAMA',
    });
    expect(created).toMatchObject({
      title: '都市短剧',
      category: 'SHORT_DRAMA',
      locked: true,
      inPortfolio: true,
    });
    expect(created.collectionId).not.toBeNull();
    expect((await collections(P)).find((c) => c.id === created.collectionId).name).toBe('都市短剧');
    expect((await portfolioWorks(P)).find((w) => w.id === created.storyId)).toMatchObject({
      kind: 'SHORT_DRAMA',
    });
    expect(
      (await call(STORY_CHANNELS.STORY_GET, { projectId: P, storyId: created.storyId })).story
        .title,
    ).toBe('都市短剧');
    // the category is final
    expect(
      await fail(
        W.SET_CATEGORY,
        call(W.SET_CATEGORY, { projectId: P, storyId: created.storyId, category: 'MOVIE' }),
      ),
    ).toMatchObject({ code: STORY_ERROR_CODES.WORK_CATEGORY_LOCKED });
    // a taken collection name writes nothing — no Story, no collection, no 作品集 work
    const stories = ((await call(W.LIST, { projectId: P })).records as any[]).length;
    const names = (await collections(P)).length;
    const works = (await portfolioWorks(P)).length;
    expect(
      await fail(W.CREATE, call(W.CREATE, { projectId: P, title: '都市短剧', category: 'MOVIE' })),
    ).toMatchObject({ code: STORY_ERROR_CODES.WORK_COLLECTION_NAME_TAKEN });
    expect(((await call(W.LIST, { projectId: P })).records as any[]).length).toBe(stories);
    expect((await collections(P)).length).toBe(names);
    expect((await portfolioWorks(P)).length).toBe(works);
    // an invalid category is refused at the boundary
    await expect(
      call(W.CREATE, { projectId: P, title: '无效类别', category: 'SERIES' }),
    ).rejects.toBeDefined();
  });

  it('the 作品集 has no creation command any more: create-work is refused and creates nothing', async () => {
    const scope = () => ({ projectId: P, sessionId, requestId: randomUUID() });
    const loaded = await call(PORTFOLIO_CHANNELS.LOAD, { ...scope(), revision: 0 });
    const before = ((await call(W.LIST, { projectId: P })).records as any[]).length;
    await expect(
      call(PORTFOLIO_CHANNELS.MUTATE, {
        ...scope(),
        revision: loaded.production.revision,
        command: { action: 'create-work', kind: 'SHORT_DRAMA', title: '旧入口' },
      }),
    ).rejects.toBeDefined();
    expect(((await call(W.LIST, { projectId: P })).records as any[]).length).toBe(before);
  });

  it('deleting the bound collection keeps the 作品 and its category', async () => {
    const [first] = (await call(W.LIST, { projectId: P })).records as any[];
    await call(CHARACTER_CHANNELS.COLLECTION_DELETE, {
      projectId: P,
      collectionId: first.collectionId,
      force: true,
    });
    const after = ((await call(W.LIST, { projectId: P })).records as any[]).find(
      (w) => w.storyId === first.storyId,
    );
    expect(after).toMatchObject({ category: 'MOVIE', locked: true, collectionId: null });
    // renaming no longer touches any collection and still works
    expect(
      (await call(W.RENAME, { projectId: P, storyId: first.storyId, title: '雾港纪事 · 孤本' }))
        .title,
    ).toBe('雾港纪事 · 孤本');
  });

  it('bound deletion: check shows the impact, delete needs the confirmation and removes all three together', async () => {
    const made = await call(W.CREATE, { projectId: P, title: '删除用作品', category: 'MOVIE' });
    const check = await call(W.DELETE_CHECK, { projectId: P, storyId: made.storyId });
    expect(check).toMatchObject({
      title: '删除用作品',
      inPortfolio: true,
      characters: 0,
    });
    expect(check.collectionId).toBe(made.collectionId);
    // not confirmed → refused, nothing changes
    await expect(
      call(W.DELETE, { projectId: P, storyId: made.storyId, acknowledgeImpact: false }),
    ).rejects.toBeDefined();
    expect((await call(W.LIST, { projectId: P })).records.map((w: any) => w.storyId)).toContain(
      made.storyId,
    );
    // confirmed → the work, its collection and its 作品集 entry are gone together
    await call(W.DELETE, { projectId: P, storyId: made.storyId, acknowledgeImpact: true });
    expect((await call(W.LIST, { projectId: P })).records.map((w: any) => w.storyId)).not.toContain(
      made.storyId,
    );
    expect((await collections(P)).some((c) => c.id === made.collectionId)).toBe(false);
    expect((await portfolioWorks(P)).some((w) => w.id === made.storyId)).toBe(false);
  });

  it('a work with characters and production content is deleted after the confirmation: nothing is left of it, nothing of another work is touched', async () => {
    const production = async (): Promise<any> =>
      (
        await call(PORTFOLIO_CHANNELS.LOAD, {
          projectId: P,
          sessionId,
          requestId: randomUUID(),
          revision: 0,
        })
      ).production;
    const mutate = async (command: Record<string, unknown>): Promise<void> => {
      const loaded = await production();
      await call(PORTFOLIO_CHANNELS.MUTATE, {
        projectId: P,
        sessionId,
        requestId: randomUUID(),
        revision: loaded?.revision ?? 0,
        command,
      });
    };
    const made = await call(W.CREATE, { projectId: P, title: '有内容的作品', category: 'MOVIE' });
    const other = await call(W.CREATE, { projectId: P, title: '留下的作品', category: 'MOVIE' });
    for (const [work, names] of [
      [made, ['沈昭', '顾远']],
      [other, ['林夏']],
    ] as const) {
      for (const name of names)
        await call(CHARACTER_CHANNELS.CHARACTER_CREATE, {
          projectId: P,
          collectionId: work.collectionId,
          name,
        });
      await mutate({ action: 'create-division', workId: work.storyId, title: '第一幕' });
      const unit = (await production()).state.divisions.find((d: any) => d.workId === work.storyId);
      for (const seconds of [5, 6])
        await mutate({
          action: 'create-segment',
          workId: work.storyId,
          actOrEpisodeId: unit.id,
          durationSeconds: seconds,
        });
    }
    // the impact lists what hangs on the work — and nothing blocks it
    const check = await call(W.DELETE_CHECK, { projectId: P, storyId: made.storyId });
    expect(check).toMatchObject({
      characters: 2,
      content: { timelines: 1, nodes: 3, segments: 2 },
    });
    expect(check.blockers).toBeUndefined();
    // not confirmed → refused, nothing changes
    await expect(
      call(W.DELETE, { projectId: P, storyId: made.storyId, acknowledgeImpact: false }),
    ).rejects.toBeDefined();
    expect((await production()).state.segments).toHaveLength(4);
    // confirmed → all of it goes in one step
    await call(W.DELETE, { projectId: P, storyId: made.storyId, acknowledgeImpact: true });
    expect((await call(W.LIST, { projectId: P })).records.map((w: any) => w.storyId)).not.toContain(
      made.storyId,
    );
    expect((await collections(P)).some((c) => c.id === made.collectionId)).toBe(false);
    const names = (
      (await call(CHARACTER_CHANNELS.CHARACTER_LIST, { projectId: P })).characters as any[]
    ).map((c) => c.name);
    expect(names).not.toContain('沈昭');
    expect(names).not.toContain('顾远');
    expect(names).toContain('林夏');
    const left = (await production()).state;
    for (const key of ['divisions', 'timelines', 'nodes', 'segments'])
      expect(left[key].filter((row: any) => row.workId === made.storyId)).toEqual([]);
    expect(left.works.map((w: any) => w.id)).not.toContain(made.storyId);
    // the other work is exactly as it was
    expect(left.segments.filter((row: any) => row.workId === other.storyId)).toHaveLength(2);
    expect((await collections(P)).some((c) => c.id === other.collectionId)).toBe(true);
  });

  it('guards: foreign sender, other project, read-only', async () => {
    const [first] = (await call(W.LIST, { projectId: P })).records as any[];
    const samples: Array<[string, object]> = [
      [W.LIST, { projectId: P }],
      [W.CREATE, { projectId: P, title: '外部' }],
      [W.SET_CATEGORY, { projectId: P, storyId: first.storyId, category: 'MOVIE' }],
      [W.RENAME, { projectId: P, storyId: first.storyId, title: '外部' }],
      [W.DELETE, { projectId: P, storyId: first.storyId, acknowledgeImpact: true }],
    ];
    const count = ((await call(W.LIST, { projectId: P })).records as any[]).length;
    for (const [channel, body] of samples) {
      expect(await fail(channel, callAs(harness.untrusted, channel, body))).toMatchObject({
        code: PROJECT_ERROR_CODES.PROJECT_IPC_SENDER_INVALID,
      });
      expect(await fail(channel, call(channel, { ...body, projectId: Q }))).toMatchObject({
        code: PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
      });
    }
    expect(((await call(W.LIST, { projectId: P })).records as any[]).length).toBe(count);
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P, readOnly: true });
    expect(((await call(W.LIST, { projectId: P })).records as any[]).length).toBe(count);
    for (const channel of WORK_WRITE_CHANNELS) {
      const body = samples.find(([c]) => c === channel)![1];
      expect(await fail(channel, call(channel, body))).toMatchObject({
        code: PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE,
        message: '当前项目以只读方式打开，不能修改',
      });
    }
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
  });

  it('lifecycle: clone and export → import keep category, binding and sync with remapped ids', async () => {
    // a fresh locked work to copy
    const made = await call(W.CREATE, { projectId: P, title: '拷贝作品' });
    const locked = await call(W.SET_CATEGORY, {
      projectId: P,
      storyId: made.storyId,
      category: 'SHORT_DRAMA',
    });
    const source = (await call(W.LIST, { projectId: P })).records as any[];
    await call(PROJECT_CHANNELS.CLOSE);
    const root = (await call(PROJECT_CHANNELS.RESOLVE_ROOT, { projectId: P })) as string;
    const clones = join(base, 'clones');
    const exports = join(base, 'exports');
    const imports = join(base, 'imports');
    for (const dir of [clones, exports, imports]) mkdirSync(dir, { recursive: true });
    const clone = await call(PROJECT_CHANNELS.DUPLICATE, {
      sourceProjectId: P,
      sourceProjectRoot: root,
      newName: '作品 副本',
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
      newName: '作品 导入',
      appVersion: '0.0.0-test',
    });
    for (const copy of [clone, imported]) {
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: copy.projectId });
      const works = (await call(W.LIST, { projectId: copy.projectId })).records as any[];
      expect(works.map((w) => [w.title, w.category, w.locked])).toEqual(
        source.map((w) => [w.title, w.category, w.locked]),
      );
      const own = new Set((await collections(copy.projectId)).map((c) => c.id));
      const copied = works.find((w) => w.title === '拷贝作品');
      expect(copied.storyId).not.toBe(locked.storyId);
      expect(copied.collectionId).not.toBe(locked.collectionId);
      expect(own.has(copied.collectionId)).toBe(true);
      expect(copied.inPortfolio).toBe(true);
      // the sync still works inside the copy
      await call(W.RENAME, {
        projectId: copy.projectId,
        storyId: copied.storyId,
        title: '拷贝作品·新',
      });
      expect(
        (await collections(copy.projectId)).find((c) => c.id === copied.collectionId).name,
      ).toBe('拷贝作品·新');
      await call(PROJECT_CHANNELS.CLOSE);
    }
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    expect((await call(W.LIST, { projectId: P })).records).toEqual(source);
  });

  it('creates a categorized series work from the assistant and exposes the same work in all three modules', async () => {
    const db = getSharedProjectSession().getDb()!;
    const title = '岁律二十五劫：第07部·立夏榫卯';
    const input = { projectId: P, category: 'MOVIE', fields: { title } };
    const { work } = invokeWriting(db, P, 'write_work', input, false) as {
      work: { storyId: string; collectionId: string };
    };
    expect((await call(W.LIST, { projectId: P })).records).toContainEqual(
      expect.objectContaining({ storyId: work.storyId, title, category: 'MOVIE' }),
    );
    expect(await collections(P)).toContainEqual(
      expect.objectContaining({ id: work.collectionId, name: title }),
    );
    const current = await call(PROJECT_CHANNELS.GET_CURRENT_CONTEXT);
    const loaded = await call(PORTFOLIO_CHANNELS.LOAD, {
      projectId: P,
      sessionId: current.sessionId,
      requestId: randomUUID(),
      revision: 0,
    });
    expect(loaded.production.state.works).toContainEqual({ id: work.storyId, projectId: P, kind: 'MOVIE' });
  });
});
