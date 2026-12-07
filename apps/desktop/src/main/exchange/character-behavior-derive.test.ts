import { describe, expect, it } from 'vitest';
import type { CharacterPatchItem } from '@hairuibo/shared-types';
import { normalizeAndDeriveCharacterBehaviors } from './character-behavior-derive';

function basePatch(overrides: Partial<CharacterPatchItem> = {}): CharacterPatchItem {
  return {
    op: 'upsert',
    characterId: null,
    tempCharacterKey: 'shenyan',
    stage: 'formal_archive',
    name: '沈砚',
    characterBehaviors: [
      {
        behaviorKey: 'guard_lamp',
        displayName: '掌心护灯',
        kind: 'HABIT_ACTION',
        triggerContext: '风起时',
        visualAction: '左手虚拢挡在煤油灯罩前',
        applicableLookKeys: [],
      },
      {
        behaviorKey: 'tight_jaw_expr',
        displayName: '紧抿下颌',
        kind: 'MICRO_EXPRESSION',
        triggerContext: '闻讯停顿',
        visualAction: '下颌微收、眼角轻跳一下',
        applicableLookKeys: [],
      },
    ],
    ...overrides,
  };
}

describe('normalizeAndDeriveCharacterBehaviors', () => {
  it('auto-derives behaviorHabits, emotionActions, and signatureActions when omitted', () => {
    const derived = normalizeAndDeriveCharacterBehaviors(basePatch());
    expect(derived.behaviorHabits).toBe(
      '掌心护灯：风起时，左手虚拢挡在煤油灯罩前；紧抿下颌：闻讯停顿，下颌微收、眼角轻跳一下。',
    );
    expect(derived.profileFields?.emotionActions).toBe('紧抿下颌：闻讯停顿，下颌微收、眼角轻跳一下。');
    expect(derived.profileFields?.signatureActions).toBe('掌心护灯：风起时，左手虚拢挡在煤油灯罩前。');
  });

  it('preserves explicit caller behaviorHabits and profileFields without overwriting', () => {
    const derived = normalizeAndDeriveCharacterBehaviors(
      basePatch({
        behaviorHabits: '自定义动作习惯',
        profileFields: {
          face: '瘦削冷峻',
          emotionActions: '自定义微表情',
          signatureActions: '自定义招牌动作',
        },
      }),
    );
    expect(derived.behaviorHabits).toBe('自定义动作习惯');
    expect(derived.profileFields?.face).toBe('瘦削冷峻');
    expect(derived.profileFields?.emotionActions).toBe('自定义微表情');
    expect(derived.profileFields?.signatureActions).toBe('自定义招牌动作');
  });
});
