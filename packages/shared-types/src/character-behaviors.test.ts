import { describe, expect, it } from 'vitest';
import {
  characterBehaviors,
  collectCharacterBehaviors,
  composeBehaviorVideoPrompt,
  describeBehaviorLookBinding,
  expandPromptWithCharacterBehaviors,
  isBehaviorActiveForContext,
  matchCharacterBehaviorsInText,
  orderCharacterStatesChronologically,
  resolveBehaviorBoundStateIds,
  resolveEffectiveBehaviorsForState,
  withCharacterBehaviors,
  type CharacterBehavior,
  type CharacterBehaviorTimelineContext,
} from './character-behaviors';
import {
  characterLookNotes,
  characterLookScenes,
  withCharacterLookNotes,
  withCharacterLookScenes,
} from './character-looks';

const SAMPLE_TRANSFORM: CharacterBehavior = {
  id: 'beh-transform',
  kind: 'SIGNATURE_SEQUENCE',
  name: '炎龙铠甲变身',
  triggers: ['变身', '召唤炎龙铠甲'],
  triggerContext: '遭遇异能兽危机时',
  beats: [
    {
      id: 'b1',
      title: '亮出召唤器',
      durationHint: '1.5秒',
      action: '右手抬至胸前激活炎龙召唤器，火晶石旋转发出炽红光芒',
      cameraOrVfx: '特写推镜，火星四溅',
    },
    {
      id: 'b2',
      title: '烈焰合体',
      durationHint: '2.5秒',
      action: '太极炎龙印在身前展开，赤红烈焰螺旋包裹全身并凝结为金属甲胄',
      cameraOrVfx: '360度环绕跟拍，火光爆闪',
    },
  ],
  videoPrompt:
    '男子抬手激活胸前炎龙召唤器，火晶石旋转迸发赤红烈焰包裹全身，金属赤红铠甲逐片扣合完成合体摆出战斗起手式',
  targetStateId: 'state-armor',
};

const SAMPLE_HABIT: CharacterBehavior = {
  id: 'beh-habit',
  kind: 'HABIT_ACTION',
  name: '转动火晶石手环',
  triggers: ['思考'],
  alwaysActive: true,
  triggerContext: '沉思或对峙前',
  videoPrompt: '右手拇指轻拨左手腕红晶石手环一圈，眼神沉静锐利',
};

describe('characterBehaviors metadata & prompt expansion', () => {
  it('preserves sceneLooks and appearanceNotes during metadata roundtrips', () => {
    const scriptId = '11111111-1111-4111-8111-111111111111';
    const headingBlockId = '22222222-2222-4222-8222-222222222222';
    const base = withCharacterLookNotes(
      withCharacterLookScenes(null, [{ scriptId, headingBlockId }]),
      '左肩旧伤未愈',
    );
    const updated = withCharacterBehaviors(base, [SAMPLE_TRANSFORM, SAMPLE_HABIT]);

    expect(characterLookScenes(updated)).toEqual([{ scriptId, headingBlockId }]);
    expect(characterLookNotes(updated)).toBe('左肩旧伤未愈');
    expect(characterBehaviors(updated)).toHaveLength(2);
    expect(characterBehaviors(updated)[0]?.beats).toHaveLength(2);
    expect(characterBehaviors(updated)[1]?.alwaysActive).toBe(true);
  });

  it('rejects malformed or over-limit characterBehaviors payloads', () => {
    expect(() =>
      withCharacterBehaviors(null, [
        {
          id: 'bad',
          kind: 'SIGNATURE_SEQUENCE',
          name: '   ',
          triggers: [],
          videoPrompt: '',
        },
      ]),
    ).toThrow('特征行为名称');

    expect(() =>
      characterBehaviors(
        JSON.stringify({
          characterBehaviors: [{ id: 'a', kind: 'UNKNOWN', name: 'x', triggers: [], videoPrompt: '' }],
        }),
      ),
    ).toThrow('特征行为类型无效');
  });

  it('composes numbered beat prompts when beats are authored', () => {
    const composed = composeBehaviorVideoPrompt(SAMPLE_TRANSFORM);
    expect(composed).toContain('第1拍 · 亮出召唤器（1.5秒）');
    expect(composed).toContain('镜头/特效：特写推镜，火星四溅');
    expect(composed).toContain('第2拍 · 烈焰合体（2.5秒）');
  });

  it('matches triggers first, then name, and supports alwaysActive toggle', () => {
    const matches = matchCharacterBehaviorsInText('第3场 李炘南在仓库门前大喊：召唤炎龙铠甲！', [
      SAMPLE_TRANSFORM,
      SAMPLE_HABIT,
    ]);
    expect(matches.map((m) => [m.behavior.id, m.via, m.matched])).toEqual([
      ['beh-transform', 'trigger', '召唤炎龙铠甲'],
      ['beh-habit', 'alwaysActive', '沉思或对峙前'],
    ]);

    const explicitOnly = matchCharacterBehaviorsInText('李炘南在仓库门前准备变身。', [
      SAMPLE_TRANSFORM,
      SAMPLE_HABIT,
    ], { includeAlwaysActive: false });
    expect(explicitOnly.map((m) => [m.behavior.id, m.via, m.matched])).toEqual([
      ['beh-transform', 'trigger', '变身'],
    ]);
  });

  it('expands terse triggers idempotently with visual steps and target look info', () => {
    const expanded = expandPromptWithCharacterBehaviors('近景，李炘南握拳大喝一声完成变身。', [
      {
        characterName: '李炘南',
        behavior: SAMPLE_TRANSFORM,
        matched: '变身',
        targetStateName: '炎龙铠甲形态',
        targetLookSummary: '红银相间重甲，龙首肩甲',
      },
    ]);
    expect(expanded.applied).toEqual(['李炘南 · 炎龙铠甲变身']);
    expect(expanded.expandedText).toContain('【特征行为展开 · 李炘南「炎龙铠甲变身」】');
    expect(expanded.expandedText).toContain('男子抬手激活胸前炎龙召唤器');
    expect(expanded.expandedText).toContain('第1拍 · 亮出召唤器');
    expect(expanded.expandedText).toContain('切换至「炎龙铠甲形态」（红银相间重甲，龙首肩甲）');

    // Re-running on already expanded prompt is a no-op
    const second = expandPromptWithCharacterBehaviors(expanded.expandedText, [
      {
        characterName: '李炘南',
        behavior: SAMPLE_TRANSFORM,
        matched: '变身',
        targetStateName: '炎龙铠甲形态',
      },
    ]);
    expect(second.applied).toEqual([]);
    expect(second.expandedText).toBe(expanded.expandedText);
  });

  it('handles null sceneLooks gracefully and rejects malformed sceneLooks', () => {
    expect(characterLookScenes(JSON.stringify({ sceneLooks: null }))).toEqual([]);
    expect(() => characterLookScenes(JSON.stringify({ sceneLooks: ['第1场'] }))).toThrow(
      '适用场次',
    );
  });
});

describe('behavior-first lookBinding & timeline-forward inheritance', () => {
  const SCRIPT_ID = '11111111-1111-4111-8111-111111111111';
  const BLOCK_1 = '22222222-2222-4222-8222-222222222221';
  const BLOCK_2 = '22222222-2222-4222-8222-222222222222';
  const BLOCK_5 = '22222222-2222-4222-8222-222222222225';
  const BLOCK_8 = '22222222-2222-4222-8222-222222222228';

  const mkSceneMeta = (headingBlockIds: string[]) =>
    withCharacterLookScenes(
      null,
      headingBlockIds.map((headingBlockId) => ({ scriptId: SCRIPT_ID, headingBlockId })),
    );

  const scriptScenes = [
    { scriptId: SCRIPT_ID, headingBlockId: BLOCK_1, title: '第1场 街头日常' },
    { scriptId: SCRIPT_ID, headingBlockId: BLOCK_2, title: '第2场 雨夜暗巷' },
    { scriptId: SCRIPT_ID, headingBlockId: BLOCK_5, title: '第5场 医院急救（断腿）' },
    { scriptId: SCRIPT_ID, headingBlockId: BLOCK_8, title: '第8场 半年后回家' },
  ] as const;

  it('validates and roundtrips ALL, SPECIFIC, and FROM_TIMELINE lookBindings', () => {
    const behaviors: CharacterBehavior[] = [
      {
        ...SAMPLE_HABIT,
        lookBinding: { mode: 'ALL' },
      },
      {
        id: 'beh-rain',
        kind: 'MICRO_EXPRESSION',
        name: '雨夜眯眼护火',
        triggers: ['眯眼'],
        videoPrompt: '雨水打湿睫毛，他微眯双眼抬手挡风',
        lookBinding: { mode: 'SPECIFIC', stateIds: ['st-rain', 'st-rain'] },
      },
      {
        id: 'beh-limp',
        kind: 'HABIT_ACTION',
        name: '右腿跛行步态',
        triggers: ['走路', '起身'],
        alwaysActive: true,
        videoPrompt: '右腿落地重心明显偏左，步伐一高一低略微拖行',
        lookBinding: {
          mode: 'FROM_TIMELINE',
          anchorKind: 'SCENE',
          fromScene: { scriptId: SCRIPT_ID, headingBlockId: BLOCK_5 },
          anchorLabel: '第5场 医院急救（断腿）',
        },
      },
    ];
    const encoded = withCharacterBehaviors(null, behaviors);
    const decoded = characterBehaviors(encoded);
    expect(decoded[0]?.lookBinding).toEqual({ mode: 'ALL' });
    expect(decoded[1]?.lookBinding).toEqual({ mode: 'SPECIFIC', stateIds: ['st-rain'] });
    expect(decoded[2]?.lookBinding).toEqual({
      mode: 'FROM_TIMELINE',
      anchorKind: 'SCENE',
      fromScene: { scriptId: SCRIPT_ID, headingBlockId: BLOCK_5 },
      anchorLabel: '第5场 医院急救（断腿）',
    });

    expect(() =>
      withCharacterBehaviors(null, [
        {
          ...SAMPLE_HABIT,
          lookBinding: { mode: 'FROM_TIMELINE', anchorKind: 'STATE' } as never,
        },
      ]),
    ).toThrow('请选择时间线起始形象');
  });

  it('orders states chronologically across flashback age, script scene order, elder stage, and new undated looks', () => {
    const ctx: CharacterBehaviorTimelineContext = {
      defaultStateId: 'st-default',
      scriptScenes,
      states: [
        { id: 'st-new', name: '康复便装', metadata: null, createdAt: '2026-11-22T05:00:00Z' },
        { id: 'st-elder', name: '晚年退隐', ageLabel: '65岁', metadata: null },
        { id: 'st-home', name: '第8场居家', metadata: mkSceneMeta([BLOCK_8]) },
        { id: 'st-injured', name: '断腿术后', metadata: mkSceneMeta([BLOCK_5]) },
        { id: 'st-rain', name: '雨夜风衣', metadata: mkSceneMeta([BLOCK_2]) },
        { id: 'st-default', name: '默认常服', ageLabel: '28岁', metadata: null },
        { id: 'st-child', name: '童年回忆', ageLabel: '8岁', metadata: null },
      ],
    };

    const orderedIds = orderCharacterStatesChronologically(ctx).map((item) => item.state.id);
    expect(orderedIds).toEqual([
      'st-child',
      'st-default',
      'st-rain',
      'st-injured',
      'st-home',
      'st-elder',
      'st-new',
    ]);
  });

  it('auto-binds new future looks for FROM_TIMELINE behaviors and tracks scene reassignment / re-wear', () => {
    const limpBehavior: CharacterBehavior = {
      id: 'beh-limp',
      kind: 'HABIT_ACTION',
      name: '跛脚走路',
      triggers: ['走路'],
      alwaysActive: true,
      videoPrompt: '左腿微跛、步态一高一低前行',
      lookBinding: {
        mode: 'FROM_TIMELINE',
        anchorKind: 'STATE',
        fromStateId: 'st-injured',
      },
    };

    const baseCtx: CharacterBehaviorTimelineContext = {
      defaultStateId: 'st-default',
      scriptScenes,
      states: [
        { id: 'st-child', name: '童年', ageLabel: '8岁', metadata: null },
        { id: 'st-default', name: '默认常服', ageLabel: '28岁', metadata: null },
        { id: 'st-rain', name: '雨夜外套', metadata: mkSceneMeta([BLOCK_2]) },
        { id: 'st-injured', name: '断腿术后态', metadata: mkSceneMeta([BLOCK_5]) },
      ],
    };

    // State-anchored FROM_TIMELINE covers st-injured but NOT pre-injury st-child / st-default / st-rain
    expect(resolveBehaviorBoundStateIds(limpBehavior, baseCtx).stateIds).toEqual(['st-injured']);

    // Adding a brand-new undated look later automatically inherits the behavior
    const withNewLookCtx: CharacterBehaviorTimelineContext = {
      ...baseCtx,
      states: [
        ...baseCtx.states,
        { id: 'st-rehab', name: '康复居家便装', metadata: null, createdAt: '2026-11-22T10:00:00Z' },
      ],
    };
    expect(resolveBehaviorBoundStateIds(limpBehavior, withNewLookCtx).stateIds).toEqual([
      'st-injured',
      'st-rehab',
    ]);

    // If an undated look is subsequently assigned to Scene 2 (before injury), it automatically drops off
    const assignedEarlierCtx: CharacterBehaviorTimelineContext = {
      ...baseCtx,
      states: [
        ...baseCtx.states,
        { id: 'st-rehab', name: '早起买菜便装', metadata: mkSceneMeta([BLOCK_2]) },
      ],
    };
    expect(resolveBehaviorBoundStateIds(limpBehavior, assignedEarlierCtx).stateIds).toEqual([
      'st-injured',
    ]);

    // Scene-anchored FROM_TIMELINE handles re-wearing default look in Scene 8 cleanly:
    // inactive in Scene 1 (default look before injury), active in Scene 5 and Scene 8 (default look re-worn after injury)
    const sceneLimpBehavior: CharacterBehavior = {
      ...limpBehavior,
      lookBinding: {
        mode: 'FROM_TIMELINE',
        anchorKind: 'SCENE',
        fromScene: { scriptId: SCRIPT_ID, headingBlockId: BLOCK_5 },
      },
    };
    const rewearCtx: CharacterBehaviorTimelineContext = {
      defaultStateId: 'st-default',
      scriptScenes,
      states: [
        { id: 'st-default', name: '默认常服', ageLabel: '28岁', metadata: mkSceneMeta([BLOCK_1, BLOCK_8]) },
        { id: 'st-rain', name: '雨夜外套', metadata: mkSceneMeta([BLOCK_2]) },
        { id: 'st-injured', name: '断腿术后态', metadata: mkSceneMeta([BLOCK_5]) },
        { id: 'st-new-future', name: '后续冬装', metadata: null },
      ],
    };
    expect(
      isBehaviorActiveForContext(sceneLimpBehavior, rewearCtx, {
        stateId: 'st-default',
        scene: { scriptId: SCRIPT_ID, headingBlockId: BLOCK_1 },
      }),
    ).toBe(false);
    expect(
      isBehaviorActiveForContext(sceneLimpBehavior, rewearCtx, {
        stateId: 'st-injured',
        scene: { scriptId: SCRIPT_ID, headingBlockId: BLOCK_5 },
      }),
    ).toBe(true);
    expect(
      isBehaviorActiveForContext(sceneLimpBehavior, rewearCtx, {
        stateId: 'st-default',
        scene: { scriptId: SCRIPT_ID, headingBlockId: BLOCK_8 },
      }),
    ).toBe(true);
    expect(resolveEffectiveBehaviorsForState([sceneLimpBehavior], rewearCtx, { stateId: 'st-new-future' })).toHaveLength(1);
    expect(resolveEffectiveBehaviorsForState([sceneLimpBehavior], rewearCtx, { stateId: 'st-rain' })).toHaveLength(0);
  });

  it('resolves TIMELINE_EVENT anchors via scene match, age progression, and describes bindings clearly', () => {
    const eventAnchored: CharacterBehavior = {
      id: 'beh-cane',
      kind: 'HABIT_ACTION',
      name: '左手拄拐微倾',
      triggers: ['拄拐'],
      alwaysActive: true,
      videoPrompt: '左手握黑木手杖借力，右肩随步态微微上提',
      lookBinding: {
        mode: 'FROM_TIMELINE',
        anchorKind: 'TIMELINE_EVENT',
        fromTimelineEventId: 'ev-fracture',
      },
    };

    const elderStatesCtx: CharacterBehaviorTimelineContext = {
      defaultStateId: 'st-default',
      scriptScenes,
      timelineEvents: [
        {
          id: 'ev-fracture',
          title: '车祸右腿骨折',
          eventType: 'INJURY',
          storyTimeLabel: '第5场',
          orderIndex: 1,
        },
        {
          id: 'ev-elder',
          title: '退隐山林',
          eventType: 'RESOLUTION',
          storyTimeLabel: '60岁',
          orderIndex: 2,
        },
      ],
      states: [
        { id: 'st-default', name: '默认常服', ageLabel: '28岁', metadata: null },
        { id: 'st-rain', name: '雨夜装', metadata: mkSceneMeta([BLOCK_2]) },
        { id: 'st-injured', name: '病号服', metadata: mkSceneMeta([BLOCK_5]) },
        { id: 'st-elder', name: '银发常服', ageLabel: '65岁', metadata: mkSceneMeta([BLOCK_8]) },
      ],
    };

    const desc = describeBehaviorLookBinding(eventAnchored, elderStatesCtx);
    expect(desc.mode).toBe('FROM_TIMELINE');
    expect(desc.unresolvedAnchor).toBe(false);
    expect(desc.autoInheritsFuture).toBe(true);
    expect(desc.boundStates.map((s) => s.id)).toEqual(['st-injured', 'st-elder']);

    // When Scene 8 falls back to default look, Scene 1 default look stays unaffected while Scene 8 default look turns active
    const fallbackRewearCtx: CharacterBehaviorTimelineContext = {
      ...elderStatesCtx,
      states: [
        { id: 'st-default', name: '默认常服', ageLabel: '28岁', metadata: null },
        { id: 'st-rain', name: '雨夜装', metadata: mkSceneMeta([BLOCK_2]) },
        { id: 'st-injured', name: '病号服', metadata: mkSceneMeta([BLOCK_5]) },
        { id: 'st-elder', name: '银发常服', ageLabel: '65岁', metadata: null },
      ],
    };
    expect(
      isBehaviorActiveForContext(eventAnchored, fallbackRewearCtx, {
        stateId: 'st-default',
        scene: { scriptId: SCRIPT_ID, headingBlockId: BLOCK_1 },
      }),
    ).toBe(false);
    expect(
      isBehaviorActiveForContext(eventAnchored, fallbackRewearCtx, {
        stateId: 'st-default',
        scene: { scriptId: SCRIPT_ID, headingBlockId: BLOCK_8 },
      }),
    ).toBe(true);

    const elderBehavior: CharacterBehavior = {
      ...eventAnchored,
      id: 'beh-elder-cough',
      lookBinding: {
        mode: 'FROM_TIMELINE',
        anchorKind: 'TIMELINE_EVENT',
        fromTimelineEventId: 'ev-elder',
      },
    };
    expect(resolveBehaviorBoundStateIds(elderBehavior, elderStatesCtx).stateIds).toEqual([
      'st-elder',
    ]);
  });

  it('collectCharacterBehaviors preserves SPECIFIC scope for legacy behaviors on non-default states', () => {
    const collected = collectCharacterBehaviors(
      [
        {
          id: 'st-default',
          metadata: withCharacterBehaviors(null, [SAMPLE_HABIT]),
        },
        {
          id: 'st-armor',
          metadata: withCharacterBehaviors(null, [
            {
              ...SAMPLE_TRANSFORM,
              id: 'beh-armor-only',
              name: '铠甲胸灯闪烁',
            },
          ]),
        },
      ],
      'st-default',
    );
    expect(collected).toHaveLength(2);
    expect(collected[0]?.lookBinding).toBeUndefined();
    expect(collected[1]?.lookBinding).toEqual({ mode: 'SPECIFIC', stateIds: ['st-armor'] });
  });
});
