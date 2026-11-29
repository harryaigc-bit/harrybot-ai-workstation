import { describe, expect, it } from 'vitest';
import { withCharacterBehaviors, withCharacterLookScenes } from '@hairuibo/shared-types';
import type { PromptSourceFacts } from './fact-contract';
import {
  buildPromptContext,
  collectCharacterBehaviorCues,
  withCharacterBehaviorGuidance,
} from './index';

function makeFacts(): PromptSourceFacts {
  const projectId = '11111111-1111-4111-8111-111111111111';
  const characterId = '22222222-2222-4222-8222-222222222222';
  const defaultStateId = '33333333-3333-4333-8333-333333333333';
  const armorStateId = '44444444-4444-4444-8444-444444444444';
  const scriptId = '55555555-5555-4555-8555-555555555555';
  const headingBlockId = '66666666-6666-4666-8666-666666666666';

  const metadata = withCharacterBehaviors(null, [
    {
      id: 'beh-transform',
      kind: 'SIGNATURE_SEQUENCE',
      name: '炎龙铠甲变身',
      triggers: ['变身', '召唤炎龙铠甲'],
      triggerContext: '危机时刻',
      beats: [
        {
          id: 'b1',
          title: '亮出召唤器',
          durationHint: '1.5秒',
          action: '抬手激活胸前召唤器，火晶石旋转亮起',
          cameraOrVfx: '特写推镜，火星四溅',
        },
        {
          id: 'b2',
          title: '烈焰合体',
          durationHint: '2.5秒',
          action: '赤红烈焰螺旋包覆全身并凝结为铠甲',
          cameraOrVfx: '环绕跟拍',
        },
      ],
      videoPrompt: '男子激活召唤器后赤红烈焰包裹全身并合体成为炎龙铠甲战士',
      targetStateId: armorStateId,
    },
    {
      id: 'beh-habit',
      kind: 'HABIT_ACTION',
      name: '轻拨火晶手环',
      triggers: ['手环'],
      alwaysActive: true,
      videoPrompt: '思考时拇指轻拨左手腕红晶手环一圈',
    },
  ]);

  const now = '2026-11-21T00:00:00.000Z';
  const defaultState = {
    id: defaultStateId,
    characterId,
    projectId,
    name: '常服状态',
    ageLabel: null,
    sortOrder: 0,
    isDefault: 1,
    aliasesOverride: null,
    birthDateOverride: null,
    birthplaceOverride: null,
    coreBiographyOverride: null,
    corePersonalityOverride: null,
    baseSpeechStyleOverride: null,
    baseBehaviorHabitsOverride: null,
    backgroundStoryOverride: null,
    generalNotesOverride: null,
    baseRelationshipNotesOverride: null,
    baseVoiceReferenceOverride: null,
    visualMetadata: null,
    metadata,
    profileFields: {
      topWear: '红色连帽卫衣',
    },
    actionLinks: [
      {
        id: 'link-1',
        stateId: defaultStateId,
        projectId,
        actionId: 'act-1',
        name: '烈焰拳起手',
        category: '战斗',
        bodyRegion: '上肢',
        promptDescription: '沉肩蓄力，右拳燃起赤焰虚影',
        sortOrder: 0,
        createdAt: now,
        updatedAt: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };

  return {
    project: {
      source: {
        owner: 'Project',
        sourceId: projectId,
        projectId,
        revision: now,
        scope: 'PROJECT',
      },
      value: {
        id: projectId,
        name: '铠甲测试',
        description: null,
        status: 'ACTIVE',
        archiveStatus: 'ACTIVE',
        storagePath: '/tmp/test',
        metadata: null,
        createdAt: now,
        updatedAt: now,
      } as never,
    },
    script: {
      source: {
        owner: 'Screenplay',
        sourceId: scriptId,
        projectId,
        revision: 1,
        scope: 'PROJECT',
      },
      value: {
        document: {
          id: scriptId,
          projectId,
          storyId: '77777777-7777-4777-8777-777777777777',
          title: '第一集',
          status: 'ACTIVE',
          contentVersion: 1,
          createdAt: now,
          updatedAt: now,
        },
        blocks: [
          {
            id: headingBlockId,
            documentId: scriptId,
            projectId,
            index: 0,
            type: 'SCENE_HEADING',
            text: '第二场 外景 废旧工厂 夜',
            sceneId: null,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: '66666666-6666-4666-8666-666666666667',
            documentId: scriptId,
            projectId,
            index: 1,
            type: 'ACTION',
            text: '李炘南面对异能兽，立刻抬手变身！随后摆出烈焰拳起手。',
            sceneId: null,
            createdAt: now,
            updatedAt: now,
          },
        ],
      } as never,
    },
    characters: [
      {
        source: {
          owner: 'Character',
          sourceId: characterId,
          projectId,
          revision: now,
          scope: 'PROJECT',
        },
        value: {
          character: {
            id: characterId,
            projectId,
            collectionId: '88888888-8888-4888-8888-888888888888',
            name: '李炘南',
            aliases: null,
            roleLabel: '主角',
            defaultStateId,
            archiveStatus: 'ACTIVE',
            sortOrder: 0,
            metadata: null,
            createdAt: now,
            updatedAt: now,
          } as never,
          state: defaultState as never,
          effective: {
            characterId,
            stateId: defaultStateId,
            characterName: '李炘南',
            stateName: '常服状态',
            ageLabel: '19岁',
            aliases: null,
            birthDate: null,
            birthplace: null,
            coreBiography: null,
            corePersonality: '沉稳',
            baseSpeechStyle: null,
            baseBehaviorHabits: null,
            backgroundStory: null,
            generalNotes: null,
            baseRelationshipNotes: null,
            baseVoiceReference: null,
            visualMetadata: null,
            profileFields: {
              topWear: '红色连帽卫衣',
            },
          },
        },
      },
    ],
    assets: [],
    expressions: [],
    actions: [],
    dialogues: [],
    idioms: [],
    anchors: [],
    blocking: [],
    places: [],
    routes: [],
    requiredFacts: [],
  };
}

describe('character behavior guidance in prompt-engine', () => {
  it('scans script body triggers, collects beats + target look summaries + actionLinks, and passes Core validation', async () => {
    const facts = makeFacts();
    const readers = {
      characterLookSummary: (_p: string, _c: string, stateId: string) =>
        stateId === '44444444-4444-4444-8444-444444444444'
          ? { stateName: '炎龙铠甲形态', summary: '赤红金属重甲；龙首肩甲' }
          : null,
      characterExpressions: () => [
        {
          id: 'expr-1',
          name: '冷冽目光',
          promptDescription: '眉峰下压，双眼锐利凝视前方',
          isDefault: true,
        },
      ],
    };

    const cues = collectCharacterBehaviorCues(
      facts,
      '李炘南面对异能兽，立刻抬手变身！随后摆出烈焰拳起手。',
      readers,
    );

    expect(cues.map((c) => c.name)).toEqual([
      '炎龙铠甲变身',
      '轻拨火晶手环',
      '烈焰拳起手',
      '冷冽目光',
    ]);
    expect(cues[0]).toMatchObject({
      via: 'trigger',
      matched: '变身',
      targetStateName: '炎龙铠甲形态',
      targetLookSummary: '赤红金属重甲；龙首肩甲',
    });

    const context = await buildPromptContext(
      facts,
      {
        kind: 'SCRIPT',
        sceneHeadingBlockId: '66666666-6666-4666-8666-666666666666',
      },
      {
        professionalLevel: 'director',
        tokenMode: 'balanced',
        generationMode: 't2v',
        targetModel: 'h3',
        modelVersion: 'h3',
        outputMode: 'hairuibo_native_h3',
      },
      {},
      undefined,
      cues,
    );

    expect(context.coreContext.characters[0]?.behaviorHabits).toContain('轻拨火晶手环');
    expect(context.characterBehaviors?.map((c) => c.name)).toContain('炎龙铠甲变身');
    expect(
      (context.coreContext.databaseContext?.actions as { name?: string }[])?.some((a) =>
        a.name?.includes('炎龙铠甲变身'),
      ),
    ).toBe(true);
  });

  it('skips semantic_envelope/segmentation stages and injects signature behaviors in director planning stages', () => {
    const context = {
      configuration: {
        professionalLevel: 'director',
        tokenMode: 'balanced',
        generationMode: 't2v',
        targetModel: 'minimax_h3',
        modelVersion: 'h3',
        outputMode: 'hairuibo_native_h3',
      },
      coreContext: {
        project: { id: '11111111-1111-4111-8111-111111111111' },
        characters: [],
        materials: {},
      },
      gaps: [],
      characterBehaviors: [
        {
          characterId: '22222222-2222-4222-8222-222222222222',
          characterName: '李炘南',
          behaviorId: 'beh-transform',
          kind: 'SIGNATURE_SEQUENCE' as const,
          name: '炎龙铠甲变身',
          via: 'trigger' as const,
          matched: '变身',
          beats: [{ title: '亮出召唤器', action: '抬手激活火晶石' }],
          videoPrompt: '赤红烈焰缠绕全身合体成为炎龙铠甲',
          targetStateId: 'look-armor',
          targetStateName: '炎龙铠甲形态',
          targetLookSummary: '红银重甲',
        },
      ],
    } as never;

    const skippedEnvelope = withCharacterBehaviorGuidance(
      {
        purpose: 'semantic_envelope',
        prompt: 'raw',
        metadata: { stage: 'semantic_envelope' },
      } as never,
      context,
    );
    expect(skippedEnvelope.prompt).toBe('raw');

    const skippedSeg = withCharacterBehaviorGuidance(
      {
        purpose: 'segmentation',
        prompt: 'seg',
        metadata: { stage: 'segmentation' },
      } as never,
      context,
    );
    expect(skippedSeg.prompt).toBe('seg');

    const injected = withCharacterBehaviorGuidance(
      {
        purpose: 'director_plan',
        prompt: 'plan body',
        metadata: { stage: 'director_plan' },
      } as never,
      context,
    );
    expect(injected.prompt).toContain('HOST CHARACTER SIGNATURE BEHAVIORS');
    expect(injected.prompt).toContain('炎龙铠甲变身');
    expect(injected.prompt).toContain('lookTransitionAfterBehavior');
    expect(injected.prompt).toContain('炎龙铠甲形态');
  });

  it('excludes FROM_TIMELINE alwaysActive behavior before anchor scene and auto-applies at and after anchor scene', async () => {
    const projectId = '11111111-1111-4111-8111-111111111111';
    const injuredStateId = '44444444-4444-4444-8444-444444444444';
    const scriptId = '55555555-5555-4555-8555-555555555555';
    const b1 = '66666666-6666-4666-8666-666666666661';
    const b2 = '66666666-6666-4666-8666-666666666662';
    const b3 = '66666666-6666-4666-8666-666666666663';
    const now = '2026-11-22T00:00:00.000Z';

    const base = makeFacts();
    const defaultMeta = withCharacterBehaviors(null, [
      {
        id: 'beh-limp',
        kind: 'HABIT_ACTION',
        name: '左腿跛行步态',
        triggers: ['走路'],
        alwaysActive: true,
        triggerContext: '第2场断腿之后持续体现',
        videoPrompt: '左脚着地借力短暂迟滞，步伐一高一低略微跛行',
        lookBinding: {
          mode: 'FROM_TIMELINE',
          anchorKind: 'SCENE',
          fromScene: { scriptId, headingBlockId: b2 },
          anchorLabel: '第二场 废旧工厂（腿部骨折）',
        },
      },
    ]);

    const defaultState = { ...base.characters[0]!.value.state, metadata: defaultMeta as string | null };
    const injuredState = {
      ...defaultState,
      id: injuredStateId,
      name: '断腿术后态',
      isDefault: 0,
      metadata: null as string | null,
    };
    const allStates = [defaultState, injuredState];
    const multiSceneScript = {
      ...base.script!,
      value: {
        ...base.script!.value,
        blocks: [
          { id: b1, documentId: scriptId, projectId, index: 0, type: 'SCENE_HEADING', text: '第一场 街道清晨', sceneId: null, createdAt: now, updatedAt: now },
          { id: b1 + 'a', documentId: scriptId, projectId, index: 1, type: 'ACTION', text: '李炘南快步穿过街道。', sceneId: null, createdAt: now, updatedAt: now },
          { id: b2, documentId: scriptId, projectId, index: 2, type: 'SCENE_HEADING', text: '第二场 废旧工厂', sceneId: null, createdAt: now, updatedAt: now },
          { id: b2 + 'a', documentId: scriptId, projectId, index: 3, type: 'ACTION', text: '李炘南从二楼摔下左腿骨折。', sceneId: null, createdAt: now, updatedAt: now },
          { id: b3, documentId: scriptId, projectId, index: 4, type: 'SCENE_HEADING', text: '第三场 半年后街头', sceneId: null, createdAt: now, updatedAt: now },
          { id: b3 + 'a', documentId: scriptId, projectId, index: 5, type: 'ACTION', text: '李炘南回到街头。', sceneId: null, createdAt: now, updatedAt: now },
        ],
      } as never,
    };

    const config = {
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode: 't2v',
      targetModel: 'h3',
      modelVersion: 'h3',
      outputMode: 'hairuibo_native_h3',
    } as const;

    const makeSceneFacts = (state: typeof defaultState) => ({
      ...base,
      script: multiSceneScript,
      characters: [
        {
          ...base.characters[0]!,
          value: {
            ...base.characters[0]!.value,
            state: state as never,
            effective: { ...base.characters[0]!.value.effective, stateId: state.id, stateName: state.name },
            allStates: allStates as never,
          },
        },
      ],
    });

    // Scene 1 (pre-injury, default look): limp behavior must NOT be present
    const ctxScene1 = await buildPromptContext(
      makeSceneFacts(defaultState),
      { kind: 'SCRIPT', sceneHeadingBlockId: b1 },
      config,
    );
    expect(ctxScene1.coreContext.characters[0]?.behaviorHabits ?? '').not.toContain('左腿跛行步态');
    expect(ctxScene1.characterBehaviors?.some((item) => item.name === '左腿跛行步态')).toBeFalsy();

    // Scene 2 (at anchor scene, injured look): limp behavior IS active
    const ctxScene2 = await buildPromptContext(
      makeSceneFacts(injuredState),
      { kind: 'SCRIPT', sceneHeadingBlockId: b2 },
      config,
    );
    expect(ctxScene2.coreContext.characters[0]?.behaviorHabits).toContain('左腿跛行步态');
    expect(ctxScene2.characterBehaviors?.some((item) => item.name === '左腿跛行步态')).toBe(true);

    // Scene 3 (after anchor scene, re-wearing default look!): limp behavior STILL automatically active
    const ctxScene3 = await buildPromptContext(
      makeSceneFacts(defaultState),
      { kind: 'SCRIPT', sceneHeadingBlockId: b3 },
      config,
    );
    expect(ctxScene3.coreContext.characters[0]?.behaviorHabits).toContain('左腿跛行步态');
    expect(ctxScene3.characterBehaviors?.some((item) => item.name === '左腿跛行步态')).toBe(true);
  });

  it('skips behavior cues whose targetStateId is pinned to another script scene when activeScene differs', () => {
    const facts = makeFacts();
    const scriptId = '55555555-5555-4555-8555-555555555555';
    const act1HeadingId = '66666666-6666-4666-8666-666666666666';
    const act6HeadingId = '99999999-9999-4999-8999-999999999999';
    const charEntry = facts.characters[0]!;
    const pinnedArmorState = {
      ...charEntry.value.state,
      id: '44444444-4444-4444-8444-444444444444',
      name: '终幕战甲',
      metadata: withCharacterLookScenes(null, [
        { scriptId, headingBlockId: act6HeadingId },
      ]),
    };
    const scopedFacts: PromptSourceFacts = {
      ...facts,
      characters: [
        {
          ...charEntry,
          value: {
            ...charEntry.value,
            allStates: [charEntry.value.state as never, pinnedArmorState as never],
          },
        },
      ],
    };

    const act1Cues = collectCharacterBehaviorCues(
      scopedFacts,
      '李炘南在第一场轻轻拨动手环，低声提起变身。',
      undefined,
      { scriptId, headingBlockId: act1HeadingId },
    );
    expect(act1Cues.map((c) => c.name)).toContain('轻拨火晶手环');
    expect(act1Cues.map((c) => c.name)).not.toContain('炎龙铠甲变身');

    const act6Cues = collectCharacterBehaviorCues(
      scopedFacts,
      '李炘南在终幕激活变身！',
      undefined,
      { scriptId, headingBlockId: act6HeadingId },
    );
    expect(act6Cues.map((c) => c.name)).toContain('炎龙铠甲变身');
  });
});
