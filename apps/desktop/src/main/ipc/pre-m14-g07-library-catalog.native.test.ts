/**
 * Pre-M14 G-07 — the ten professional libraries against REAL services (native)
 *
 * Real handlers, the real Global database (production GLOBAL migrations incl. the G-07 catalog
 * migration), real Project databases for the Global → Project copy.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import {
  DATABASE_ENTRY_CHANNELS as DB,
  LIBRARY_CHANNELS as L,
  PROJECT_CHANNELS,
} from '@hairuibo/ipc-contracts';
import { DATABASE_ENTRY_ERROR_CODES as E } from '@hairuibo/error-codes';
import { registerProjectHandlers } from './project-handlers';
import { registerDatabaseEntryHandlers } from './database-entry-handlers';
import { registerLibraryHandlers } from './library-handlers';
import { getGlobalDatabase } from './project-session-access';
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

const APPROVED_ORDER = [
  ['ACTION', '动作库'],
  ['EXPRESSION', '表情库'],
  ['SCENE', '场景库'],
  ['SHOT', '镜头库'],
  ['LIGHTING', '光影库'],
  ['COSTUME', '服装库'],
  ['PROP', '道具库'],
  ['SOUND', '声音库'],
  ['IDIOM', '俗语库'],
  ['DIALOGUE', '对话库'],
];

describe('Pre-M14 G-07 professional libraries → real services (native)', () => {
  const base = newBase('g07');
  let parent: string;
  const flatten = (nodes: any[]): any[] => nodes.flatMap((n) => [n, ...flatten(n.children)]);
  const category = async (
    libraryKey: string,
    parentId: string | null,
    name: string,
  ): Promise<any> => call(L.CATEGORY_CREATE, { libraryKey, parentId, name });
  const tree = async (libraryKey: string): Promise<any[]> =>
    (await call(L.CATEGORY_TREE, { libraryKey })).categories;

  beforeAll(() => {
    parent = usePaths(base).parent;
    registerProjectHandlers();
    registerDatabaseEntryHandlers();
    registerLibraryHandlers();
  });
  afterAll(async () => {
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    expectNoLeaks(base);
  });

  it('exactly the ten approved libraries, in the approved order; nothing is pre-filled', async () => {
    const { libraries } = await call(L.OVERVIEW, {});
    expect(libraries.map((l: any) => [l.key, l.nameZh])).toEqual(APPROVED_ORDER);
    expect(
      Object.fromEntries(libraries.map((l: any) => [l.key, [l.kind, l.hasWorkGroups]])),
    ).toEqual({
      ACTION: ['DEDICATED', false],
      EXPRESSION: ['DEDICATED', false],
      SCENE: ['DEDICATED', true],
      SHOT: ['GENERIC', false],
      LIGHTING: ['GENERIC', false],
      COSTUME: ['GENERIC', true],
      PROP: ['GENERIC', true],
      SOUND: ['GENERIC', true],
      IDIOM: ['GENERIC', false],
      DIALOGUE: ['DEDICATED', true],
    });
    // structure fixed by the design: 5 shot + 6 lighting first-level categories, no entries anywhere
    expect(Object.fromEntries(libraries.map((l: any) => [l.key, l.categoryCount]))).toEqual({
      ACTION: 0,
      EXPRESSION: 0,
      SCENE: 0,
      SHOT: 5,
      LIGHTING: 6,
      COSTUME: 0,
      PROP: 0,
      SOUND: 0,
      IDIOM: 0,
      DIALOGUE: 0,
    });
    expect(libraries.every((l: any) => l.entryCount === 0)).toBe(true);
  });

  it('SHOT and LIGHTING carry the fixed first-level categories, which are protected', async () => {
    expect((await tree('SHOT')).map((c) => c.name)).toEqual([
      '景别',
      '焦段',
      '运镜',
      '构图',
      '镜头目的',
    ]);
    expect((await tree('LIGHTING')).map((c) => c.name)).toEqual([
      '布光方案',
      '光位方向',
      '光质',
      '明暗关系',
      '色彩与色温',
      '叙事光影',
    ]);
    const move = (await tree('SHOT')).find((c) => c.name === '运镜');
    expect(move).toMatchObject({ origin: 'SYSTEM', depth: 1, parentId: null });
    for (const [channel, body, message] of [
      [L.CATEGORY_RENAME, { categoryId: move.id, name: '推拉' }, '系统分类不能重命名'],
      [L.CATEGORY_MOVE, { categoryId: move.id, newParentId: null }, '系统分类不能移动'],
      [L.CATEGORY_DELETE, { categoryId: move.id }, '系统分类不能删除'],
    ] as const) {
      expect(await fail(channel, call(channel, body))).toMatchObject({
        code: E.LIBRARY_CATEGORY_PROTECTED,
        message,
      });
    }
    // users add sub-categories below them (up to three levels)
    const push = await category('SHOT', move.id, '推镜头');
    expect(push).toMatchObject({ depth: 2, origin: 'USER', parentId: move.id });
  });

  it('category tree: at most three levels, sibling-unique names, safe move and delete', async () => {
    const a = await category('COSTUME', null, '上装');
    const b = await category('COSTUME', a.id, '衬衫');
    const c = await category('COSTUME', b.id, '短袖衬衫');
    expect([a.depth, b.depth, c.depth]).toEqual([1, 2, 3]);
    expect(await fail(L.CATEGORY_CREATE, category('COSTUME', c.id, '第四级'))).toMatchObject({
      code: E.LIBRARY_CATEGORY_DEPTH_EXCEEDED,
      message: '分类最多三级',
    });
    expect(await fail(L.CATEGORY_CREATE, category('COSTUME', null, ' 上装 '))).toMatchObject({
      code: E.LIBRARY_CATEGORY_ALREADY_EXISTS,
    });
    // the same name is fine under a different parent / in another library
    await category('COSTUME', b.id, '上装');
    await category('PROP', null, '上装');
    // a parent from another library is refused
    expect(await fail(L.CATEGORY_CREATE, category('PROP', a.id, '错误'))).toMatchObject({
      code: E.LIBRARY_CATEGORY_INVALID,
    });
    for (const name of ['', '   ', 'x'.repeat(41)]) {
      expect((await fail(L.CATEGORY_CREATE, category('COSTUME', null, name))).message).toMatch(
        /[\u4e00-\u9fff]/,
      );
    }

    const renamed = await call(L.CATEGORY_RENAME, { categoryId: a.id, name: '上身服装' });
    expect(renamed.name).toBe('上身服装');
    const other = await category('COSTUME', null, '下装');
    // moving the 3-level subtree under a level-2 parent would make 4 levels
    const lower = await category('COSTUME', other.id, '长裤');
    expect(
      await fail(
        L.CATEGORY_MOVE,
        call(L.CATEGORY_MOVE, { categoryId: a.id, newParentId: lower.id }),
      ),
    ).toMatchObject({ code: E.LIBRARY_CATEGORY_DEPTH_EXCEEDED });
    // not into its own descendant, not across libraries
    expect(
      await fail(L.CATEGORY_MOVE, call(L.CATEGORY_MOVE, { categoryId: a.id, newParentId: c.id })),
    ).toMatchObject({ code: E.LIBRARY_CATEGORY_INVALID });
    const prop = (await tree('PROP'))[0];
    expect(
      await fail(
        L.CATEGORY_MOVE,
        call(L.CATEGORY_MOVE, { categoryId: a.id, newParentId: prop.id }),
      ),
    ).toMatchObject({ code: E.LIBRARY_CATEGORY_INVALID });
    // a valid move re-numbers the whole subtree
    const moved = await call(L.CATEGORY_MOVE, { categoryId: b.id, newParentId: other.id });
    expect(moved.depth).toBe(2);
    const costume = flatten(await tree('COSTUME'));
    expect(costume.find((n) => n.id === c.id).depth).toBe(3);
    expect((await call(L.CATEGORY_MOVE, { categoryId: b.id, newParentId: null })).depth).toBe(1);
    expect(flatten(await tree('COSTUME')).find((n) => n.id === c.id).depth).toBe(2);

    // delete: only leaves without entries
    expect(
      await fail(L.CATEGORY_DELETE, call(L.CATEGORY_DELETE, { categoryId: other.id })),
    ).toMatchObject({ code: E.LIBRARY_CATEGORY_NOT_EMPTY });
    expect(await call(L.CATEGORY_DELETE, { categoryId: lower.id })).toEqual({ removed: true });
    expect(await call(L.CATEGORY_DELETE, { categoryId: other.id })).toEqual({ removed: true });
    expect(
      await fail(L.CATEGORY_DELETE, call(L.CATEGORY_DELETE, { categoryId: other.id })),
    ).toMatchObject({ code: E.LIBRARY_CATEGORY_NOT_FOUND });
  });

  it('generic entries: validated professional fields, tags, uniqueness, update, category, delete', async () => {
    const top = await category('SOUND', null, '环境音');
    const sub = await category('SOUND', top.id, '雨声');
    const created = await call(L.ENTRY_CREATE, {
      libraryKey: 'SOUND',
      categoryId: sub.id,
      name: ' 暴雨 ',
      description: '  持续的大雨  ',
      fields: { usageNotes: '用于夜戏', promptDescription: 'heavy rain on tin roof' },
      tags: [
        { namespace: 'mood', tag: '压抑' },
        { namespace: 'space', tag: '室外' },
      ],
    });
    expect(created).toMatchObject({
      libraryKey: 'SOUND',
      entryType: 'SOUND',
      name: '暴雨',
      description: '持续的大雨',
      categoryId: sub.id,
      categoryPath: ['环境音', '雨声'],
      sourceIdentity: 'USER_CREATED',
      fields: { usageNotes: '用于夜戏', promptDescription: 'heavy rain on tin roof' },
      tags: [
        { namespace: 'mood', tag: '压抑' },
        { namespace: 'space', tag: '室外' },
      ],
    });

    // refusals: unknown field, wrong types / sizes, duplicate, bad tags, other library's category
    const bad: Array<[object, string]> = [
      [{ name: '甲', fields: { notAField: 'x' } }, 'ENTRY_INVALID'],
      [{ name: '甲', fields: { usageNotes: 5 } }, 'ENTRY_INVALID'],
      [{ name: '甲', fields: { usageNotes: 'x'.repeat(2001) } }, 'ENTRY_INVALID'],
      [{ name: '甲', fields: 'text' }, 'REQUEST'],
      [{ name: '   ' }, 'REQUEST'],
      [{ name: '暴雨', categoryId: sub.id }, 'ENTRY_ALREADY_EXISTS'],
      [{ name: '乙', tags: [{ tag: '' }] }, 'ENTRY_INVALID'],
      [{ name: '乙', tags: [{ namespace: 'Bad NS', tag: 'x' }] }, 'ENTRY_INVALID'],
      [{ name: '乙', tags: [{ tag: 'x' }, { tag: 'x' }] }, 'ENTRY_INVALID'],
      [{ name: '乙', categoryId: (await tree('PROP'))[0].id }, 'CATEGORY_INVALID'],
    ];
    for (const [body, kind] of bad) {
      const error = await fail(
        L.ENTRY_CREATE,
        call(L.ENTRY_CREATE, { libraryKey: 'SOUND', ...body }),
      );
      expect(error.message, JSON.stringify(body)).toMatch(/[\u4e00-\u9fff]/);
      if (kind !== 'REQUEST') {
        expect(error.code, JSON.stringify(body)).toBe(E[`LIBRARY_${kind}` as keyof typeof E]);
      }
    }
    // the same name in another category is fine; the refused calls created nothing
    await call(L.ENTRY_CREATE, { libraryKey: 'SOUND', name: '暴雨', fields: {} });
    expect((await call(L.ENTRY_LIST, { libraryKey: 'SOUND' })).total).toBe(2);

    // costume parts
    const suit = await call(L.ENTRY_CREATE, {
      libraryKey: 'COSTUME',
      name: '西装',
      fields: { parts: [{ name: '外套' }, { name: '西裤', note: '同色' }, { name: '衬衫' }] },
    });
    expect(suit.fields['parts']).toHaveLength(3);
    expect(
      (
        await fail(
          L.ENTRY_CREATE,
          call(L.ENTRY_CREATE, {
            libraryKey: 'COSTUME',
            name: '坏套装',
            fields: { parts: [{ name: '外套', color: 'red' }] },
          }),
        )
      ).code,
    ).toBe(E.LIBRARY_ENTRY_INVALID);

    const updated = await call(L.ENTRY_UPDATE, {
      entryId: created.id,
      name: '大雨',
      fields: { usageNotes: '改' },
      tags: [{ namespace: 'mood', tag: '紧张' }],
    });
    expect(updated).toMatchObject({
      name: '大雨',
      fields: { usageNotes: '改' },
      tags: [{ namespace: 'mood', tag: '紧张' }],
      categoryId: sub.id,
    });
    expect(updated.updatedAt >= created.updatedAt).toBe(true);
    const placed = await call(L.ENTRY_SET_CATEGORY, { entryId: created.id, categoryId: top.id });
    expect(placed.categoryPath).toEqual(['环境音']);
    expect(
      (await call(L.ENTRY_SET_CATEGORY, { entryId: created.id, categoryId: null })).categoryId,
    ).toBeNull();

    // delete is confirmed and removes it from every listing
    expect(
      await fail(L.ENTRY_DELETE, call(L.ENTRY_DELETE, { entryId: created.id, confirm: false })),
    ).toMatchObject({ message: '删除条目需要二次确认' });
    expect(await call(L.ENTRY_DELETE, { entryId: created.id, confirm: true })).toEqual({
      removed: true,
    });
    expect(await fail(L.ENTRY_GET, call(L.ENTRY_GET, { entryId: created.id }))).toMatchObject({
      code: E.LIBRARY_ENTRY_NOT_FOUND,
      message: '条目不存在',
    });
  });

  it('listing: by category (with / without descendants), text, tag, paging, stable order', async () => {
    const top = await category('PROP', null, '武器');
    const sub = await category('PROP', top.id, '冷兵器');
    const names = ['长剑', '短刀', '长矛'];
    for (const [i, name] of names.entries()) {
      await call(L.ENTRY_CREATE, {
        libraryKey: 'PROP',
        categoryId: i === 2 ? top.id : sub.id,
        name,
        tags: i === 0 ? [{ namespace: 'era', tag: '古代' }] : [],
      });
    }
    const all = await call(L.ENTRY_LIST, { libraryKey: 'PROP' });
    expect(all.total).toBe(3);
    expect(all.entries.map((e: any) => e.name)).toEqual(
      [...names].sort((x, y) => x.localeCompare(y)),
    );
    expect(
      (await call(L.ENTRY_LIST, { libraryKey: 'PROP', categoryId: top.id })).entries,
    ).toHaveLength(3);
    expect(
      (
        await call(L.ENTRY_LIST, {
          libraryKey: 'PROP',
          categoryId: top.id,
          includeDescendants: false,
        })
      ).entries.map((e: any) => e.name),
    ).toEqual(['长矛']);
    expect((await call(L.ENTRY_LIST, { libraryKey: 'PROP', query: '长' })).total).toBe(2);
    expect((await call(L.ENTRY_LIST, { libraryKey: 'PROP', query: '%' })).total).toBe(0); // no wildcard injection
    expect(
      (await call(L.ENTRY_LIST, { libraryKey: 'PROP', tag: '古代' })).entries.map(
        (e: any) => e.name,
      ),
    ).toEqual(['长剑']);
    const page = await call(L.ENTRY_LIST, { libraryKey: 'PROP', limit: 2, offset: 2 });
    expect(page).toMatchObject({ total: 3, entries: [expect.objectContaining({})] });
    // per-category counts in the tree
    const weapons = flatten(await tree('PROP')).find((n) => n.id === top.id);
    expect(weapons).toMatchObject({ entryCount: 1, totalEntryCount: 3 });
    // other libraries do not see them
    expect((await call(L.ENTRY_LIST, { libraryKey: 'COSTUME', query: '长' })).total).toBe(0);
    expect((await fail(L.ENTRY_LIST, call(L.ENTRY_LIST, { libraryKey: 'WEAPONS' }))).message).toBe(
      '请求参数无效：libraryKey 缺失或不符合要求',
    );
  });

  it('IDIOM: references to real Expression / Action entries only; deleted targets are reported', async () => {
    const expression = await call(DB.DB_ENTRY_CREATE, { category: 'EXPRESSION', name: '含泪微笑' });
    const action = await call(DB.DB_ENTRY_CREATE, { category: 'ACTION', name: '捂住胸口' });
    const idiom = await call(L.ENTRY_CREATE, {
      libraryKey: 'IDIOM',
      name: '心如刀割',
      fields: {
        meaning: '极度悲痛',
        coreEmotion: '悲痛',
        gaze: '失焦',
        expressionRefs: [expression.entry?.id ?? expression.id],
        actionRefs: [action.entry?.id ?? action.id],
      },
    });
    expect(idiom.expressionRefs).toEqual([
      { id: expression.entry?.id ?? expression.id, name: '含泪微笑', missing: false },
    ]);
    expect(idiom.actionRefs[0]).toMatchObject({ name: '捂住胸口', missing: false });

    const expressionId = expression.entry?.id ?? expression.id;
    const actionId = action.entry?.id ?? action.id;
    for (const fields of [
      { expressionRefs: [actionId] }, // an action is not an expression
      { actionRefs: [expressionId] },
      { expressionRefs: ['no-such-entry'] },
    ]) {
      expect(
        (
          await fail(
            L.ENTRY_CREATE,
            call(L.ENTRY_CREATE, { libraryKey: 'IDIOM', name: '坏词条', fields }),
          )
        ).code,
      ).toBe(E.LIBRARY_ENTRY_REF_INVALID);
    }
    // the same reference twice is a malformed field, not a missing target
    expect(
      (
        await fail(
          L.ENTRY_CREATE,
          call(L.ENTRY_CREATE, {
            libraryKey: 'IDIOM',
            name: '坏词条',
            fields: { expressionRefs: [expressionId, expressionId] },
          }),
        )
      ).code,
    ).toBe(E.LIBRARY_ENTRY_INVALID);
    // the idiom keeps only references, never a copy of the expression data
    expect(JSON.stringify(idiom.fields)).not.toContain('含泪微笑');

    await call(DB.DB_ENTRY_DELETE, { id: expressionId });
    const after = await call(L.ENTRY_GET, { entryId: idiom.id });
    expect(after.expressionRefs).toEqual([{ id: expressionId, name: null, missing: true }]);
    expect(after.actionRefs[0].missing).toBe(false);
  });

  it('dedicated libraries keep their domain models: place in the tree only', async () => {
    const action = await call(DB.DB_ENTRY_CREATE, { category: 'ACTION', name: '芭蕾舞' });
    const actionId = action.entry?.id ?? action.id;
    expect(
      await fail(L.ENTRY_CREATE, call(L.ENTRY_CREATE, { libraryKey: 'ACTION', name: '新动作' })),
    ).toMatchObject({ code: E.LIBRARY_ENTRY_DEDICATED });
    const big = await category('ACTION', null, '舞蹈动作');
    const placed = await call(L.ENTRY_SET_CATEGORY, { entryId: actionId, categoryId: big.id });
    expect(placed).toMatchObject({ libraryKey: 'ACTION', categoryPath: ['舞蹈动作'] });
    expect(
      (await call(L.ENTRY_LIST, { libraryKey: 'ACTION', categoryId: big.id })).entries.map(
        (e: any) => e.name,
      ),
    ).toEqual(['芭蕾舞']);
    expect(
      (await fail(L.ENTRY_UPDATE, call(L.ENTRY_UPDATE, { entryId: actionId, fields: { x: 1 } })))
        .code,
    ).toBe(E.LIBRARY_ENTRY_DEDICATED);
    expect(
      (await fail(L.ENTRY_DELETE, call(L.ENTRY_DELETE, { entryId: actionId, confirm: true }))).code,
    ).toBe(E.LIBRARY_ENTRY_DEDICATED);
    // into a category of another library: refused
    expect(
      (
        await fail(
          L.ENTRY_SET_CATEGORY,
          call(L.ENTRY_SET_CATEGORY, { entryId: actionId, categoryId: (await tree('PROP'))[0].id }),
        )
      ).code,
    ).toBe(E.LIBRARY_CATEGORY_INVALID);
    // entries that belong to none of the ten libraries are not reachable here
    const other = await call(DB.DB_ENTRY_CREATE, { category: 'OTHER', name: '杂项' });
    expect(
      (await fail(L.ENTRY_GET, call(L.ENTRY_GET, { entryId: other.entry?.id ?? other.id }))).code,
    ).toBe(E.LIBRARY_ENTRY_NOT_FOUND);
  });

  it('a work uses a library entry through the existing Global → Project copy (snapshot, no silent overwrite)', async () => {
    const { projectId } = await createProject(parent, '库复制测试', 'MOVIE');
    const entry = await call(L.ENTRY_CREATE, {
      libraryKey: 'COSTUME',
      name: '婚纱',
      fields: { promptDescription: 'white wedding dress' },
    });
    const copied = await call(DB.DB_ENTRY_COPY_TO_PROJECT, { sourceEntryId: entry.id, projectId });
    expect(copied).toBeDefined();
    const before = await call(DB.DB_ENTRY_COMPARE_BINDING, { sourceEntryId: entry.id, projectId });

    await call(L.ENTRY_UPDATE, {
      entryId: entry.id,
      fields: { promptDescription: 'red wedding dress' },
    });
    const global = await call(L.ENTRY_GET, { entryId: entry.id });
    expect(global.fields['promptDescription']).toBe('red wedding dress');
    // the project's own snapshot still holds the old text until an explicit update
    const compare = await call(DB.DB_ENTRY_COMPARE_BINDING, { sourceEntryId: entry.id, projectId });
    expect(JSON.stringify(compare)).not.toBe(JSON.stringify(before));
    const snapshotText = JSON.stringify(compare);
    expect(snapshotText).toContain('white wedding dress');
    await call(PROJECT_CHANNELS.CLOSE);
  });

  it('the system’s own entries can be left out of a list (the 数据库 never mixes them into the user’s expressions)', async () => {
    const db = await getGlobalDatabase();
    db.prepare(
      `INSERT INTO t_database_entry (id, category, entry_type, name, source_identity, is_built_in)
       VALUES ('sys-expr-1', 'EXPRESSION', 'EXPRESSION', '系统表情甲', 'OFFICIAL', 1)`,
    ).run();
    try {
      const { LibraryCatalogService } = await import('@hairuibo/database-entry-core');
      const service = new LibraryCatalogService(db);
      const all = service.listEntries({ libraryKey: 'EXPRESSION' });
      expect(all.entries.map((entry) => entry.name)).toContain('系统表情甲');
      const mine = service.listEntries({ libraryKey: 'EXPRESSION', excludeOfficial: true });
      expect(mine.entries.map((entry) => entry.name)).not.toContain('系统表情甲');
      expect(mine.total).toBe(all.total - 1);
    } finally {
      db.prepare("DELETE FROM t_database_entry WHERE id = 'sys-expr-1'").run();
    }
  });

  it('security: sender and exact schemas on every channel; survives restart', async () => {
    const some = (await call(L.ENTRY_LIST, { libraryKey: 'PROP' })).entries[0];
    const cat = (await tree('PROP'))[0];
    const samples: Record<string, object> = {
      [L.OVERVIEW]: {},
      [L.CATEGORY_TREE]: { libraryKey: 'PROP' },
      [L.CATEGORY_CREATE]: { libraryKey: 'PROP', name: '新类' },
      [L.CATEGORY_RENAME]: { categoryId: cat.id, name: '改' },
      [L.CATEGORY_MOVE]: { categoryId: cat.id, newParentId: null },
      [L.CATEGORY_DELETE]: { categoryId: cat.id },
      [L.ENTRY_LIST]: { libraryKey: 'PROP' },
      [L.ENTRY_GET]: { entryId: some.id },
      [L.ENTRY_CREATE]: { libraryKey: 'PROP', name: '新道具' },
      [L.ENTRY_UPDATE]: { entryId: some.id, name: '改名' },
      [L.ENTRY_SET_CATEGORY]: { entryId: some.id, categoryId: null },
      [L.ENTRY_DELETE]: { entryId: some.id, confirm: true },
    };
    expect(Object.keys(samples).sort()).toEqual(Object.values(L).sort());
    const before = JSON.stringify(await call(L.ENTRY_LIST, { libraryKey: 'PROP' }));
    for (const [channel, body] of Object.entries(samples)) {
      expect(await fail(channel, callAs(harness.untrusted, channel, body))).toMatchObject({
        message: '请求来源无效',
      });
      expect(await fail(channel, call(channel, { ...body, pathToFile: 'C:\\x' }))).toMatchObject({
        message: '请求参数无效：包含不支持的字段',
      });
      expect((await fail(channel, call(channel, 'x'))).code).toBe('IPC_REQUEST_INVALID');
    }
    expect(JSON.stringify(await call(L.ENTRY_LIST, { libraryKey: 'PROP' }))).toBe(before);

    // a fresh Global database connection (restart) sees the same catalog
    const db = await getGlobalDatabase();
    const persisted = db
      .prepare('SELECT COUNT(*) AS n FROM t_library_category WHERE origin = ?')
      .get('USER') as { n: number };
    expect(persisted.n).toBeGreaterThan(0);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });
});
