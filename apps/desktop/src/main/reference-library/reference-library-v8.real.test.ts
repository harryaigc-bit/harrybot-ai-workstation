import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { libraryDatabaseContext } from '@hairuibo/prompt-engine';
import { briefLibraryContext, findBriefHits } from './brief-retrieval';
import { ETIQUETTE_ACTION_CATEGORY, ETIQUETTE_IDIOM_CATEGORY } from './etiquette-retrieval';
import { ReferenceLibrary } from './reference-library';

const directory = process.env['HAIRUIBO_V8_ACCEPTANCE_DIR'];

describe.skipIf(!directory)('v8 etiquette reference library', () => {
  let library: ReferenceLibrary;
  beforeAll(() => {
    library = ReferenceLibrary.open(directory!);
  });
  afterAll(() => library.close());

  it('keeps eight action categories, 100 scene masters and the existing local pictures', async () => {
    expect(library.manifest).toMatchObject({
      version: '8.0.0',
      schema_version: '8.0.0',
      total_rows: 8323,
      fts: { total_rows: 7467 },
    });
    expect(await library.verify()).toMatchObject({
      ok: true,
      integrityOk: true,
      databaseHashOk: true,
      searchIndexOk: true,
    });
    const category = library
      .tree()
      .find((item) => item.id === 'ACTION')
      ?.categories.find((item) => item.name === ETIQUETTE_ACTION_CATEGORY);
    expect(category?.children).toHaveLength(8);
    expect(
      library.listEntries({ library: 'ACTION', category: [ETIQUETTE_ACTION_CATEGORY] }).total,
    ).toBe(80);
    expect(library.listEntries({ library: 'DIALOGUE', category: ['十库场景母版'] }).total).toBe(
      100,
    );
    expect(library.etiquetteEntries().filter(({ table }) => table === 'slang')).toHaveLength(12);
    expect(library.get('slang', 478)?.categoryPath).toContain(ETIQUETTE_IDIOM_CATEGORY);
    expect(library.get('costumes', 2)?.images.some(({ image }) => image?.kind === 'local')).toBe(
      true,
    );
  });

  it.each([
    ['北宋朝堂上百官向天子见礼，随后至园中点茶奉茶。', [750, 755], [478]],
    ['清宫朝会，满洲男臣甩落马蹄袖，后妃向皇后请安。', [759, 760], [478]],
    ['盛唐大婚，女子面前拿着团扇。', [808], []],
    ['古堡里开老钱家族晚宴，侍者倒香槟，宾客起身扣西装。', [771, 772], [475, 479]],
    ['日本财阀跨国谈判时双手递接名片，席间深鞠躬。', [778, 800], []],
    ['中东王室与外宾见面进行跨国谈判。', [783], [481]],
    ['传统江湖会面，双方奉茶后抱拳。', [762], []],
  ])('locates the applicable period, location and practice in %s', (brief, actions, slang) => {
    const hits = findBriefHits(library, brief);
    for (const id of actions)
      expect(hits).toContainEqual(expect.objectContaining({ table: 'actions', id }));
    for (const id of slang)
      expect(hits).toContainEqual(expect.objectContaining({ table: 'slang', id }));
  });

  it('excludes unrelated and negated practices but still allows an explicit reference', () => {
    const neutral = findBriefHits(library, '现代厨房，他打开了一瓶香槟。');
    expect(neutral.some(({ table, id }) => table === 'actions' && id === 771)).toBe(false);
    const contrast = findBriefHits(library, '北宋朝堂行叉手礼。严禁演成清代甩袖打千。');
    expect(contrast).toContainEqual(expect.objectContaining({ table: 'actions', id: 750 }));
    expect(contrast.some(({ table, id }) => table === 'actions' && id === 759)).toBe(false);
    const selected = findBriefHits(library, '女孩望向窗外。', [{ table: 'actions', id: 759 }]);
    expect(selected).toContainEqual(
      expect.objectContaining({ table: 'actions', id: 759, via: 'reference' }),
    );
  });

  it('adds action detail and idiom bans alongside a scene master in the Director Core context', () => {
    const brief = '苏格兰古堡中举行老钱家族晚宴，侍者倒香槟，借席间鱼子酱识破冒牌货。';
    const context = briefLibraryContext(library, brief, [
      { table: 'foolproof_scene_packs', id: 88 },
    ])!;
    expect(context.scenePacks?.some(({ id }) => id === 88)).toBe(true);
    const core = libraryDatabaseContext(context, brief)!;
    expect(core.actions).toContainEqual(
      expect.objectContaining({
        sourceId: 'reflib:actions:771',
        use: expect.stringContaining('已确认的剧本和绑定素材优先'),
        facts: expect.objectContaining({
          礼仪资料分类: expect.stringContaining('老钱'),
          防穿帮禁令: expect.any(String),
          可执行画面提示: expect.any(String),
        }),
      }),
    );
    expect(core.idioms).toContainEqual(
      expect.objectContaining({
        sourceId: 'reflib:slang:475',
        facts: expect.objectContaining({ 防穿帮禁令: expect.any(String) }),
      }),
    );
  });
});
