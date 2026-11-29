/**
 * Retrieval against the delivered package itself (read-only). Runs only when HAIRUIBO_REFERENCE_LIBRARY_DIR names an
 * unpacked package; otherwise skipped. A brief that names one entry per library must retrieve that entry, and the
 * entry's own details (which the brief does not contain) must reach the prompt context facts.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ReferenceLibrary } from './reference-library';
import { briefLibraryContext, findBriefHits } from './brief-retrieval';

const directory = process.env['HAIRUIBO_REFERENCE_LIBRARY_DIR'];

export const VERIFICATION_BRIEF =
  '雨夜的海港码头。主角身穿风衣，提着一台安德伍德打字机及机箱走到岸边，放下后打出一式白鹤亮翅，' +
  '然后露出真诚喜悦（杜兴微笑）。镜头：中景推镜（缓慢）。整体视觉风格：黑色电影。' +
  '音效：洗衣房窗外雨水槽雨声。台词：引用《教父》里桑尼（SONNY）对黑根（HAGEN）说的第一句话。' +
  '叙事参考《教父2》的处理。旁白里用一个网络词：躺平。';

/** library → [table:id the brief names, details only that entry holds] */
export const FINGERPRINTS: Record<string, [string, string[]]> = {
  EXPRESSION: ['expression_instances:2', ['鱼尾纹']],
  ACTION: ['actions:308', ['右额头前方']],
  SCENE: ['scenes:172', ['船只停泊']],
  SHOT: ['shots:11', ['停在人物面部一侧']],
  PROP: ['props:209', ['拳击馆']],
  DIALOGUE: ['dialogues:1', ['老头子先轻松几个星期']],
  CASE: ['cases:46', ['同景别同速度']],
  LIGHTING: ['visual_styles:1', ['百叶窗']],
  SOUND: ['sounds:12', ['屋檐排水']],
  COSTUME: ['costumes:32', ['双排扣']],
  IDIOM: ['slang:227', ['不争不抢']],
};

describe.skipIf(directory === undefined || directory === '')(
  'brief retrieval on the delivered package',
  () => {
    let library: ReferenceLibrary;
    beforeAll(() => {
      library = ReferenceLibrary.open(directory as string);
    });
    afterAll(() => library.close());

    it('retrieves the entry the brief names in every library, and its own details reach the context', () => {
      const hits = findBriefHits(library, VERIFICATION_BRIEF);
      const keys = hits.map((hit) => `${hit.table}:${hit.id}`);
      const context = briefLibraryContext(library, VERIFICATION_BRIEF);
      const text = JSON.stringify(context);
      for (const [name, [key, details]] of Object.entries(FINGERPRINTS)) {
        expect(keys, `${name}: ${key} retrieved`).toContain(key);
        for (const detail of details) expect(text, `${name}: ${detail}`).toContain(detail);
      }
    });
  },
);
