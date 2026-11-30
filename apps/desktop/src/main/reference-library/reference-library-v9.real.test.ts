import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ReferenceEntryRef, ReferenceFormatTrack } from '@hairuibo/ipc-contracts';
import { briefLibraryContext, findBriefHits } from './brief-retrieval';
import { ReferenceLibrary } from './reference-library';

const directory = process.env['HAIRUIBO_V9_ACCEPTANCE_DIR'];

describe.skipIf(!directory)('v9 reference library track isolation', () => {
  let library: ReferenceLibrary;
  beforeAll(() => { library = ReferenceLibrary.open(directory!); });
  afterAll(() => library.close());

  it('checks the real package and filters ordinary search before pagination', async () => {
    expect(await library.verify()).toMatchObject({ ok: true, databaseHashOk: true, searchIndexOk: true });
    const findScene = (query: string, track: ReferenceFormatTrack) =>
      library.search({ query, library: 'SCENE', pageSize: 1, track });
    expect(findScene('中式双层复式豪宅', 'cinema').hits[0]?.id).toBe(713);
    expect(findScene('中式双层复式豪宅', 'short_drama').total).toBe(0);
    expect(findScene('末日极寒钛合金', 'short_drama').hits[0]?.id).toBe(714);
    expect(findScene('末日极寒钛合金', 'cinema').total).toBe(0);
    for (const track of ['cinema', 'short_drama'] as const) {
      expect(findScene('百层摩天楼', track).hits[0]?.id).toBe(712);
    }
  });

  it.each([
    ['cinema', 713, 120, 714, 114],
    ['short_drama', 714, 114, 713, 120],
  ] as const)('scopes explicit references, scene masters and director context for %s',
    (track, chosenScene, chosenPack, omittedScene, omittedPack) => {
      const refs: ReferenceEntryRef[] = [
        ...[712, 713, 714].map((id) => ({ table: 'scenes' as const, id })),
        ...[100, 114, 120].map((id) => ({ table: 'foolproof_scene_packs' as const, id })),
      ];
      const brief = '现代豪门进入庭院，宴席上角色对话。';
      const hits = findBriefHits(library, brief, refs, track);
      for (const [table, id] of [
        ['scenes', chosenScene], ['scenes', 712], ['foolproof_scene_packs', chosenPack], ['foolproof_scene_packs', 100],
      ]) expect(hits).toContainEqual(expect.objectContaining({ table, id, via: 'reference' }));
      expect(hits).not.toContainEqual(expect.objectContaining({ table: 'scenes', id: omittedScene }));
      const context = briefLibraryContext(library, brief, refs, { track });
      expect(context?.scenePacks?.map((pack) => pack.id)).toEqual(expect.arrayContaining([chosenPack, 100]));
      expect(context?.scenePacks?.map((pack) => pack.id)).not.toContain(omittedPack);
      expect(context?.spatialSceneAnchors?.some((value) => value.includes('鸟瞰机位'))).toBe(true);
    });
});
