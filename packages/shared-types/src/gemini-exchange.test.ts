import { describe, expect, it } from 'vitest';
import {
  characterProfileTierFromMetadata,
  creativeMcpBatchPatchesSchema,
  inferCharacterProfileTier,
  withCharacterProfileTier,
} from './gemini-exchange';

describe('gemini-exchange character profile tier helpers', () => {
  it('infers CORE, SUPPORT, and EXTRAS from roleLabel and respects explicit profileTier', () => {
    expect(inferCharacterProfileTier({ roleLabel: '核心' })).toBe('CORE');
    expect(inferCharacterProfileTier({ roleLabel: '男主' })).toBe('CORE');
    expect(inferCharacterProfileTier({ roleLabel: '反派' })).toBe('CORE');
    expect(inferCharacterProfileTier({ roleLabel: '配角' })).toBe('SUPPORT');
    expect(inferCharacterProfileTier({ roleLabel: '导师' })).toBe('SUPPORT');
    expect(inferCharacterProfileTier({ roleLabel: '客串' })).toBe('EXTRAS');
    expect(inferCharacterProfileTier({ roleLabel: '背景' })).toBe('EXTRAS');
    expect(inferCharacterProfileTier({ subtitleTag: '龙套/船客' })).toBe('EXTRAS');
    expect(inferCharacterProfileTier({ profileTier: 'CORE', roleLabel: '客串' })).toBe('CORE');
    expect(inferCharacterProfileTier({})).toBe('SUPPORT');
  });

  it('persists and reads geminiProfileTier inside state metadata without losing existing keys', () => {
    const initial = JSON.stringify({ customKey: 'keep-me' });
    const updated = withCharacterProfileTier(initial, 'CORE');
    expect(characterProfileTierFromMetadata(updated)).toBe('CORE');
    expect(JSON.parse(updated)).toMatchObject({ customKey: 'keep-me', geminiProfileTier: 'CORE' });
    expect(characterProfileTierFromMetadata(null)).toBeNull();
  });

  it('accepts partial sceneLooks updates with stateId and optional profileTier/positioning/goal', () => {
    const parsed = creativeMcpBatchPatchesSchema.parse({
      characterPatches: [
        {
          op: 'upsert',
          characterId: '11111111-1111-4111-8111-111111111111',
          stage: 'formal_archive',
          name: '沈砚',
          profileTier: 'CORE',
          positioning: '核心破局者',
          goal: '追回失物',
          sceneLooks: [
            {
              stateId: '22222222-2222-4222-8222-222222222222',
              lookKey: 'rain_coat',
              label: '雨夜大衣',
              profileFields: { topWear: '深灰湿透长风衣' },
              boundSceneRefs: [],
            },
          ],
        },
      ],
    });
    expect(parsed.characterPatches?.[0]?.profileTier).toBe('CORE');
    expect(parsed.characterPatches?.[0]?.sceneLooks?.[0]?.stateId).toBe(
      '22222222-2222-4222-8222-222222222222',
    );
  });
});
