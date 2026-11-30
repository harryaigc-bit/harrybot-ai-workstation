import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { libraryDatabaseContext } from '@hairuibo/prompt-engine';
import { briefLibraryContext, findBriefHits } from './brief-retrieval';
import { ReferenceLibrary } from './reference-library';

const directory = process.env['HAIRUIBO_V6_ACCEPTANCE_DIR'];

describe.skipIf(!directory)('merged v6 reference library', () => {
  let library: ReferenceLibrary;
  beforeAll(() => {
    library = ReferenceLibrary.open(directory!);
  });
  afterAll(() => library.close());

  it('verifies all content and indexes, and exposes the 82 originals in the dialogue library', async () => {
    expect(library.manifest).toMatchObject({
      version: '6.0.0',
      total_rows: 8098,
      fts: { total_rows: 7294 },
    });
    const verification = await library.verify();
    expect(verification).toMatchObject({
      ok: true,
      integrityOk: true,
      databaseHashOk: true,
      searchIndexOk: true,
    });
    expect(verification.tables).toHaveLength(27);
    expect(library.listEntries({ library: 'DIALOGUE', category: ['十库场景母版'] })).toMatchObject({
      total: 82,
    });
    expect(library.search({ query: '汴京', library: 'DIALOGUE' }).mode).toBe('like');
    expect(
      library
        .search({ query: '雨夜茶坊', library: 'DIALOGUE' })
        .hits.some(({ table }) => table === 'foolproof_scene_packs'),
    ).toBe(true);
  });

  it('keeps the localized images and splits fantasy from traditional costume entries', () => {
    expect(library.get('face_references', 1)?.images[0]?.image).toMatchObject({ kind: 'local' });
    expect(library.get('costumes', 2)).toMatchObject({
      categoryPath: ['服装', '中国传统', '汉服基础通制与内搭冠履'],
      images: expect.arrayContaining([
        expect.objectContaining({ image: expect.objectContaining({ kind: 'local' }) }),
      ]),
    });
    expect(
      library.listEntries({
        library: 'COSTUME',
        category: ['服装', '东方幻想与类型古风', '仙侠修真与东方神话'],
      }).total,
    ).toBe(20);
  });

  it('sends scoped scene packs and the selected entry rules to Core planning', () => {
    const brief = '北宋汴京的雨夜茶坊，文人点茶暗交密信。';
    const refs = [{ table: 'costumes', id: 2 }] as const;
    const libraryContext = briefLibraryContext(library, brief, refs)!;
    expect(libraryContext.scenePacks?.[0]).toMatchObject({
      code: 'FP-MASTER-006',
      world: '中国历史·两宋',
      negative: expect.any(String),
    });
    expect(findBriefHits(library, brief, refs)).toEqual(
      expect.arrayContaining([expect.objectContaining({ table: 'foolproof_scene_packs', id: 6 })]),
    );
    const { actions } = libraryDatabaseContext(libraryContext, brief)!;
    expect(actions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          sourceId: 'reflib:foolproof_scene_packs:6',
          facts: expect.objectContaining({
            防穿帮禁令: expect.any(String),
            服装: expect.any(String),
            场景: expect.any(String),
            道具: expect.any(String),
            三拍表演: expect.any(String),
            动作调度: expect.any(String),
            镜头与焦段: expect.any(String),
            光影与色温: expect.any(String),
            拟音与声景: expect.any(String),
          }),
        }),
        expect.objectContaining({
          sourceId: 'reflib:costumes:2',
          facts: expect.objectContaining({
            防穿帮禁令: expect.any(String),
            可执行画面提示: expect.any(String),
            部门搭配建议: expect.any(String),
          }),
        }),
      ]),
    );
  });

  it('does not apply an exemplar with contradictory era metadata unless the author picks it', () => {
    const brief = '现代都市轻喜剧，咖啡馆泼水石化瞬间。';
    expect(library.matchScenePacks(brief).some((pack) => pack.id === 47)).toBe(false);
    expect(library.matchScenePacks(brief, [47])[0]?.id).toBe(47);
    expect(library.matchScenePacks('女孩望向窗外。')).toEqual([]);
  });
});
