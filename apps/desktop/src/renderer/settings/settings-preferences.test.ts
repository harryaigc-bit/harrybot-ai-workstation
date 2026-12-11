import { describe, expect, it } from 'vitest';
import { resolveEffectiveMaxSegmentSeconds, type PromptSegmentationPrefs } from './settings-preferences';

describe('resolveEffectiveMaxSegmentSeconds', () => {
  const basePrefs: PromptSegmentationPrefs = {
    segmentationMode: 'story_beat',
    maxSegmentSecondsMode: 'custom',
    customMaxSegmentSeconds: 20,
    existingSegmentPolicy: 'ask',
  };

  it('follows the fallback model cap when maxSegmentSecondsMode is "model"', () => {
    expect(
      resolveEffectiveMaxSegmentSeconds({ ...basePrefs, maxSegmentSecondsMode: 'model' }, 10),
    ).toBe(10);
    expect(
      resolveEffectiveMaxSegmentSeconds({ ...basePrefs, maxSegmentSecondsMode: 'model' }, 8),
    ).toBe(8);
    expect(
      resolveEffectiveMaxSegmentSeconds({ ...basePrefs, maxSegmentSecondsMode: 'model' }, 45),
    ).toBe(30);
  });

  it('uses clamped customMaxSegmentSeconds when maxSegmentSecondsMode is "custom"', () => {
    expect(
      resolveEffectiveMaxSegmentSeconds(
        { ...basePrefs, maxSegmentSecondsMode: 'custom', customMaxSegmentSeconds: 25 },
        10,
      ),
    ).toBe(25);
    expect(
      resolveEffectiveMaxSegmentSeconds(
        { ...basePrefs, maxSegmentSecondsMode: 'custom', customMaxSegmentSeconds: 2 },
        10,
      ),
    ).toBe(5);
  });
});
