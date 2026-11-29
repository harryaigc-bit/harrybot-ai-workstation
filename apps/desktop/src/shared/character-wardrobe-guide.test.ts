import { describe, expect, it } from 'vitest';
import {
  CHARACTER_WARDROBE_AGENT_INSTRUCTIONS,
  CHARACTER_WARDROBE_GUIDE,
} from './character-wardrobe-guide';

describe('characterWardrobeGuide', () => {
  it('enforces real-world time calculation, no single default look, and poverty progressive dirt rules', () => {
    expect(CHARACTER_WARDROBE_GUIDE.philosophy).toContain('从头用到尾');
    expect(CHARACTER_WARDROBE_GUIDE.noSingleDefaultRule).toContain('禁止');
    expect(CHARACTER_WARDROBE_GUIDE.timeCalculationRule).toContain('时间跨度');
    expect(CHARACTER_WARDROBE_GUIDE.timeCalculationRule).toContain('同一天');
    expect(CHARACTER_WARDROBE_GUIDE.lifestyleAndWearRule).toContain('贫困');
    expect(CHARACTER_WARDROBE_GUIDE.lifestyleAndWearRule).toContain('渐进脏污');
    expect(CHARACTER_WARDROBE_GUIDE.storage.sceneIndexSource).toContain('read_writing');
    expect(CHARACTER_WARDROBE_GUIDE.storage.sceneIndexSource).toContain('scriptScenes');
    expect(CHARACTER_WARDROBE_GUIDE.storage.metadataRule).toContain('sceneLooks');
  });

  it('requires aligning looks with full screenplay events such as spilled water stains', () => {
    expect(CHARACTER_WARDROBE_GUIDE.scriptEventAlignmentRule).toContain('read_writing');
    expect(CHARACTER_WARDROBE_GUIDE.scriptEventAlignmentRule).toContain('水渍');
    expect(CHARACTER_WARDROBE_AGENT_INSTRUCTIONS).toContain('writing.scriptScenes');
    expect(CHARACTER_WARDROBE_AGENT_INSTRUCTIONS).toContain('read_writing(storyId, documentId)');
    expect(CHARACTER_WARDROBE_AGENT_INSTRUCTIONS).toContain('渐进变脏');
    expect(CHARACTER_WARDROBE_AGENT_INSTRUCTIONS).toContain('水渍');
    expect(CHARACTER_WARDROBE_AGENT_INSTRUCTIONS).toContain('metadata.sceneLooks');
    expect(CHARACTER_WARDROBE_AGENT_INSTRUCTIONS).toContain('characterWardrobeGuide');
  });
});
