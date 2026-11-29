/**
 * M14 数据库 › 作品集 — the work registry shared with 写作台 / 作品集 / 角色库, same-name binding, and the entries a work
 * owns in the libraries, against REAL services (native): real handlers, a real Project database with the production
 * migrations (including `t_work_entry`).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import {
  CHARACTER_CHANNELS,
  PROJECT_CHANNELS,
  WORK_CHANNELS as W,
  WORK_ENTRY_CHANNELS as E,
} from '@hairuibo/ipc-contracts';
import { registerProjectHandlers } from './project-handlers';
import { registerStoryHandlers } from './story-handlers';
import { registerCharacterHandlers } from './character-handlers';
import { registerPortfolioHandlers } from './portfolio-handlers';
import { registerWorkHandlers } from './work-handlers';
import { registerWorkEntryHandlers } from './work-entry-handlers';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { call, createProject, expectNoLeaks, fail, newBase, usePaths } from './native-harness';

describe('M14 数据库 › 作品集 → real services (native)', () => {
  const base = newBase('m14-work-entry');
  let P: string;

  beforeAll(async () => {
    const { parent } = usePaths(base);
    registerProjectHandlers();
    registerStoryHandlers();
    registerCharacterHandlers();
    registerPortfolioHandlers();
    registerWorkHandlers();
    registerWorkEntryHandlers();
    ({ projectId: P } = await createProject(parent, '数据库作品', 'MOVIE'));
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
  });
  afterAll(async () => {
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    expectNoLeaks(base);
  });

  it('a work folder made in the 数据库 is the work the other modules list (one registry)', async () => {
    const bound = await call(E.BIND_WORK, { projectId: P, title: ' 雾港纪事 ' });
    expect(bound).toMatchObject({ created: true, work: { title: '雾港纪事', category: null } });
    const listed = (await call(W.LIST, { projectId: P })).records as {
      storyId: string;
      title: string;
    }[];
    expect(listed.map((work) => work.title)).toEqual(['雾港纪事']);
    expect(listed[0]?.storyId).toBe(bound.work.storyId);
  });

  it('the same name binds the existing work — whatever module made it — instead of a duplicate', async () => {
    const first = (await call(W.LIST, { projectId: P })).records[0] as { storyId: string };
    for (const title of ['雾港纪事', '  雾港纪事', '　雾港纪事　', '雾港纪事	']) {
      const again = await call(E.BIND_WORK, { projectId: P, title });
      expect(again.created).toBe(false);
      expect(again.work.storyId).toBe(first.storyId);
    }
    // a work made in the 写作台 / 角色库 way (with a category, bound collection) is found too, case-insensitively
    const made = await call(W.CREATE, { projectId: P, title: 'Harbor Light', category: 'MOVIE' });
    const bound = await call(E.BIND_WORK, { projectId: P, title: 'harbor  LIGHT' });
    expect(bound).toMatchObject({ created: false, work: { storyId: made.storyId, locked: true } });
    const collections = (await call(CHARACTER_CHANNELS.COLLECTION_LIST, { projectId: P }))
      .collections as unknown[];
    expect(collections).toHaveLength(1);
    expect((await call(W.LIST, { projectId: P })).records).toHaveLength(2);
    // an empty name is refused, nothing is created
    expect(
      (await fail(E.BIND_WORK, call(E.BIND_WORK, { projectId: P, title: '   ' }))).message,
    ).toContain('作品名称');
    expect((await call(W.LIST, { projectId: P })).records).toHaveLength(2);
  });

  it('a category chosen for a new name creates the work complete: locked, 角色库 collection, 作品集 work', async () => {
    const made = await call(E.BIND_WORK, {
      projectId: P,
      title: '长夜将明',
      category: 'SHORT_DRAMA',
    });
    expect(made).toMatchObject({
      created: true,
      work: { category: 'SHORT_DRAMA', locked: true, inPortfolio: true },
    });
    expect(made.work.collectionId).not.toBeNull();
    // the same name again binds it; a different category is ignored (a locked category never changes)
    const again = await call(E.BIND_WORK, { projectId: P, title: '长夜将明', category: 'MOVIE' });
    expect(again).toMatchObject({
      created: false,
      work: { storyId: made.work.storyId, category: 'SHORT_DRAMA' },
    });
    await call(W.DELETE, { projectId: P, storyId: made.work.storyId, acknowledgeImpact: true });
  });

  it('a work owns entries per library: create, list, filter, count, edit, delete', async () => {
    const work = (await call(W.LIST, { projectId: P })).records[0] as { storyId: string };
    const other = (await call(W.LIST, { projectId: P })).records[1] as { storyId: string };
    const smile = await call(E.CREATE, {
      projectId: P,
      workId: work.storyId,
      libraryKey: 'EXPRESSION',
      entry: {
        name: '克制的笑',
        categoryPath: ['静态表情', '愉悦与微笑'],
        description: '主角收到消息时',
        fields: { facsComposition: 'AU6+AU12 (40%)', promptDescription: '嘴角微扬' },
      },
    });
    await call(E.CREATE, {
      projectId: P,
      workId: work.storyId,
      libraryKey: 'EXPRESSION',
      entry: { name: '失控的哭', categoryPath: ['动态表情'] },
    });
    await call(E.CREATE, {
      projectId: P,
      workId: other.storyId,
      libraryKey: 'EXPRESSION',
      entry: { name: '别的作品的表情' },
    });
    const all = await call(E.LIST, {
      projectId: P,
      workId: work.storyId,
      libraryKey: 'EXPRESSION',
    });
    expect(all.total).toBe(2);
    expect(all.categories).toEqual([
      { name: '静态表情', count: 1 },
      { name: '动态表情', count: 1 },
    ]);
    const inCategory = await call(E.LIST, {
      projectId: P,
      workId: work.storyId,
      libraryKey: 'EXPRESSION',
      categoryPath: ['静态表情'],
    });
    expect(inCategory.entries.map((entry: { name: string }) => entry.name)).toEqual(['克制的笑']);
    const search = await call(E.LIST, {
      projectId: P,
      workId: work.storyId,
      libraryKey: 'EXPRESSION',
      query: 'AU12',
    });
    expect(search.total).toBe(1);
    // other works and other libraries are separate
    expect(
      (await call(E.LIST, { projectId: P, workId: work.storyId, libraryKey: 'COSTUME' })).total,
    ).toBe(0);
    expect((await call(E.COUNTS, { projectId: P, libraryKey: 'EXPRESSION' })).counts).toEqual({
      [work.storyId]: 2,
      [other.storyId]: 1,
    });
    // a name is unique inside its work, library and category
    expect(
      (
        await fail(
          E.CREATE,
          call(E.CREATE, {
            projectId: P,
            workId: work.storyId,
            libraryKey: 'EXPRESSION',
            entry: { name: '克制的笑', categoryPath: ['静态表情', '愉悦与微笑'] },
          }),
        )
      ).message,
    ).toContain('同名条目');
    const edited = await call(E.UPDATE, {
      projectId: P,
      entryId: smile.id,
      entry: {
        name: '克制的笑 · 改',
        categoryPath: ['静态表情'],
        fields: { promptDescription: '更淡' },
      },
    });
    expect(edited).toMatchObject({ name: '克制的笑 · 改', fields: { promptDescription: '更淡' } });
    expect((await call(E.GET, { projectId: P, entryId: smile.id })).categoryPath).toEqual([
      '静态表情',
    ]);
    await call(E.DELETE, { projectId: P, entryId: smile.id });
    expect((await fail(E.GET, call(E.GET, { projectId: P, entryId: smile.id }))).message).toContain(
      '不存在',
    );
  });

  it('refuses malformed requests and entries of a work that is not there', async () => {
    const work = (await call(W.LIST, { projectId: P })).records[0] as { storyId: string };
    await fail(
      E.CREATE,
      call(E.CREATE, {
        projectId: P,
        workId: work.storyId,
        libraryKey: 'NOPE',
        entry: { name: 'x' },
      }),
    );
    await fail(
      E.CREATE,
      call(E.CREATE, {
        projectId: P,
        workId: work.storyId,
        libraryKey: 'PROP',
        entry: { name: 'x', extra: 1 },
      }),
    );
    await fail(
      E.CREATE,
      call(E.CREATE, {
        projectId: P,
        workId: 'no-such-work',
        libraryKey: 'PROP',
        entry: { name: 'x' },
      }),
    );
    await fail(
      E.CREATE,
      call(E.CREATE, {
        projectId: P,
        workId: work.storyId,
        libraryKey: 'PROP',
        entry: { name: 'x', categoryPath: ['a', 'b', 'c', 'd'] },
      }),
    );
    await fail(
      E.LIST,
      call(E.LIST, { projectId: 'other-project', workId: work.storyId, libraryKey: 'PROP' }),
    );
  });

  it('deleting a work takes its 数据库 entries with it', async () => {
    const works = (await call(W.LIST, { projectId: P })).records as { storyId: string }[];
    const doomed = works[1] as { storyId: string };
    await call(E.CREATE, {
      projectId: P,
      workId: doomed.storyId,
      libraryKey: 'PROP',
      entry: { name: '旧怀表' },
    });
    // the delete check names them, and the confirmed deletion removes them with the work
    expect(await call(W.DELETE_CHECK, { projectId: P, storyId: doomed.storyId })).toMatchObject({
      libraryEntries: 2,
    });
    await call(W.DELETE, { projectId: P, storyId: doomed.storyId, acknowledgeImpact: true });
    expect((await call(E.COUNTS, { projectId: P, libraryKey: 'PROP' })).counts).toEqual({});
  });

  it('lifecycle: clone and export → import carry the entries to the copied work (remapped ids)', async () => {
    const made = await call(E.BIND_WORK, { projectId: P, title: '拷贝作品' });
    await call(E.CREATE, {
      projectId: P,
      workId: made.work.storyId,
      libraryKey: 'COSTUME',
      entry: { name: '旧毛衣', categoryPath: ['服装'], fields: { promptDescription: '洗旧' } },
    });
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
      const works = (await call(W.LIST, { projectId: copy.projectId })).records as {
        storyId: string;
        title: string;
      }[];
      const copied = works.find((work) => work.title === '拷贝作品');
      expect(copied?.storyId).not.toBe(made.work.storyId);
      const listed = await call(E.LIST, {
        projectId: copy.projectId,
        workId: copied?.storyId,
        libraryKey: 'COSTUME',
      });
      expect(listed.entries.map((entry: { name: string }) => entry.name)).toEqual(['旧毛衣']);
      expect(listed.entries[0]).toMatchObject({
        projectId: copy.projectId,
        workId: copied?.storyId,
        fields: { promptDescription: '洗旧' },
      });
      await call(PROJECT_CHANNELS.CLOSE);
    }
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
  });
});
