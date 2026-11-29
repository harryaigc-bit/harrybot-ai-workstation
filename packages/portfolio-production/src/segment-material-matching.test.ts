import { describe, expect, it } from 'vitest';
import {
  bucketCharacterStateRefsPure,
  extractActivePromptCharacterText,
  extractAssetMatchTokens,
  findMatchingScriptScene,
  isCharacterSheetArtifactName,
  matchSegmentSceneAndPropAssetsPure,
  resolveCharacterStateForSegmentPure,
} from './segment-material-matching';

describe('resolveCharacterStateForSegmentPure', () => {
  const states = [
    { id: 'state-default', name: '常服状态', linkedScenes: [] },
    { id: 'state-evening', name: '夜礼服', linkedScenes: [{ scriptId: 'sc-1', headingBlockId: 'hd-2' }] },
    { id: 'state-armor', name: '猩红机甲形态', linkedScenes: [] },
    { id: 'state-arc', name: '战损状态', linkedScenes: [] },
  ];

  it('selects behavior targetStateId only when trigger or matched text hits in segmentText, never by character name alone', () => {
    const cues = [
      {
        name: '机甲变身',
        triggers: ['启动变身器', '铠甲附体'],
        targetStateId: 'state-armor',
      },
    ];
    const miss = resolveCharacterStateForSegmentPure({
      defaultStateId: 'state-default',
      states,
      segmentText: '林知夏站在码头边静静望着海面。',
      behaviorCues: cues,
    });
    expect(miss.stateId).toBe('state-default');
    expect(miss.extraStateIds).toEqual([]);

    const hit = resolveCharacterStateForSegmentPure({
      defaultStateId: 'state-default',
      states,
      segmentText: '林知夏按下手腕装置，高喊“启动变身器”，红光包裹全身。',
      behaviorCues: cues,
    });
    expect(hit.stateId).toBe('state-armor');
  });

  it('does not trigger a behavior cue targeting a state pinned to a different script scene', () => {
    const cues = [
      {
        name: '夜礼服独奏',
        triggers: ['巴赫'],
        targetStateId: 'state-evening', // linkedScenes: [{ scriptId: 'sc-1', headingBlockId: 'hd-2' }]
      },
    ];
    const wrongScene = resolveCharacterStateForSegmentPure({
      defaultStateId: 'state-default',
      states,
      segmentText: '客厅里传来巴赫大提琴曲。',
      scriptId: 'sc-1',
      headingBlockId: 'hd-1',
      behaviorCues: cues,
    });
    expect(wrongScene.stateId).toBe('state-default');

    const rightScene = resolveCharacterStateForSegmentPure({
      defaultStateId: 'state-default',
      states,
      segmentText: '客厅里传来巴赫大提琴曲。',
      scriptId: 'sc-1',
      headingBlockId: 'hd-2',
      behaviorCues: cues,
    });
    expect(rightScene.stateId).toBe('state-evening');
  });

  it('matches unambiguous non-default state name mentioned in segmentText', () => {
    const resolved = resolveCharacterStateForSegmentPure({
      defaultStateId: 'state-default',
      states,
      segmentText: '林知夏换上黑色夜礼服走入宴会厅。',
    });
    expect(resolved.stateId).toBe('state-evening');
  });

  it('prefers Writing Desk arc point over scene link, explicit override, and default', () => {
    const resolved = resolveCharacterStateForSegmentPure({
      defaultStateId: 'state-default',
      states,
      segmentText: '林知夏喘息着靠在墙边。',
      arcPointStateId: 'state-arc',
      scriptId: 'sc-1',
      headingBlockId: 'hd-2',
      explicitStateId: 'state-default',
    });
    expect(resolved.stateId).toBe('state-arc');
  });

  it('falls back to scene-linked state, then explicit override, then default state', () => {
    expect(
      resolveCharacterStateForSegmentPure({
        defaultStateId: 'state-default',
        states,
        segmentText: '镜头推近林知夏的侧脸。',
        scriptId: 'sc-1',
        headingBlockId: 'hd-2',
        explicitStateId: 'state-default',
      }).stateId,
    ).toBe('state-evening');

    expect(
      resolveCharacterStateForSegmentPure({
        defaultStateId: 'state-default',
        states,
        segmentText: '镜头推近林知夏的侧脸。',
        explicitStateId: 'state-armor',
      }).stateId,
    ).toBe('state-armor');
  });
});

describe('bucketCharacterStateRefsPure', () => {
  it('prioritizes TURNAROUND for primary appearance while preserving OUTFIT_DETAIL / ACCESSORY / PROP', () => {
    const refsByState = new Map([
      [
        'state-evening',
        [
          { assetId: 'turnaround-evening', role: 'TURNAROUND' },
          { assetId: 'face-evening', role: 'FACE_CLOSEUP' },
          { assetId: 'dress-detail', role: 'OUTFIT_DETAIL' },
          { assetId: 'earring-acc', role: 'ACCESSORY' },
          { assetId: 'fan-prop', role: 'PROP' },
        ],
      ],
      [
        'state-armor',
        [
          { assetId: 'turnaround-armor', role: 'TURNAROUND' },
          { assetId: 'blade-prop', role: 'PROP' },
        ],
      ],
    ]);

    const result = bucketCharacterStateRefsPure({
      primaryStateId: 'state-evening',
      defaultStateId: 'state-default',
      extraStateIds: ['state-armor'],
      refsByState,
    });

    expect(result.primaryAssetIds).toEqual(['turnaround-evening', 'turnaround-armor']);
    expect(result.costumeAssetIds).toEqual(['dress-detail', 'earring-acc']);
    expect(result.propAssetIds).toEqual(['fan-prop', 'blade-prop']);
    expect(result.allAssetIds).toEqual([
      'turnaround-evening',
      'turnaround-armor',
      'dress-detail',
      'earring-acc',
      'fan-prop',
      'blade-prop',
    ]);
  });

  it('separates turnaroundAssetIds strictly for segment materials while keeping primaryAssetIds fallback for character cards', () => {
    const refsByState = new Map([
      [
        'state-default',
        [
          { assetId: 'default-turnaround', role: 'TURNAROUND' },
          { assetId: 'default-face', role: 'FACE_CLOSEUP' },
        ],
      ],
      [
        'state-arc',
        [
          { assetId: 'arc-full-body', role: 'FULL_BODY' },
          { assetId: 'arc-prop', role: 'PROP' },
        ],
      ],
      ['state-empty-visual', [{ assetId: 'empty-state-prop', role: 'PROP' }]],
    ]);

    const singleFromState = bucketCharacterStateRefsPure({
      primaryStateId: 'state-arc',
      defaultStateId: 'state-default',
      refsByState,
    });
    expect(singleFromState.primaryAssetIds).toEqual(['arc-full-body']);
    expect(singleFromState.turnaroundAssetIds).toEqual(['default-turnaround']);
    expect(singleFromState.propAssetIds).toEqual(['arc-prop']);

    const defaultCollapsed = bucketCharacterStateRefsPure({
      primaryStateId: 'state-default',
      defaultStateId: 'state-default',
      refsByState,
    });
    expect(defaultCollapsed.primaryAssetIds).toEqual(['default-turnaround']);
    expect(defaultCollapsed.turnaroundAssetIds).toEqual(['default-turnaround']);

    const fallbackToDefault = bucketCharacterStateRefsPure({
      primaryStateId: 'state-empty-visual',
      defaultStateId: 'state-default',
      refsByState,
    });
    expect(fallbackToDefault.primaryAssetIds).toEqual(['default-turnaround']);
    expect(fallbackToDefault.turnaroundAssetIds).toEqual(['default-turnaround']);
    expect(fallbackToDefault.propAssetIds).toEqual(['empty-state-prop']);

    const noTurnaroundAnywhere = bucketCharacterStateRefsPure({
      primaryStateId: 'state-arc',
      refsByState: new Map([['state-arc', [{ assetId: 'arc-face', role: 'FACE_CLOSEUP' }]]]),
    });
    expect(noTurnaroundAnywhere.turnaroundAssetIds).toEqual([]);
    expect(noTurnaroundAnywhere.primaryAssetIds).toEqual(['arc-face']);
  });
});

describe('matchSegmentSceneAndPropAssetsPure', () => {
  it('resolves direct WORK_ENTRY assetIds, tightens legacy matching by full name (caps <=2 scenes/props), and skips stray tags/noise', () => {
    const result = matchSegmentSceneAndPropAssetsPure({
      segmentText: '第1段：林知夏推开旧灯塔铁门，举起银色怀表照向海岸码头栈道，桌面上还放着铜钥匙和备用短剑。',
      sceneContextText: '第2场 雨夜码头',
      directSceneAssetIds: ['scene-direct-1'],
      sceneLocationId: 'loc-pier',
      locations: [
        { id: 'loc-pier', name: '雨夜码头', assetIds: ['loc-cover-pier', 'loc-ref-pier'] },
        { id: 'loc-lighthouse', name: '旧灯塔', assetIds: ['loc-cover-lighthouse'] },
        { id: 'loc-office', name: '警察局办公室', assetIds: ['loc-cover-office'] },
      ],
      workEntries: [
        {
          id: 'we-scene-walk',
          libraryKey: 'SCENE',
          name: '码头栈道',
          description: '湿滑的木质长栈道',
          tags: ['潮湿木板'],
          assetIds: ['we-scene-cover'],
        },
        {
          id: 'we-prop-watch',
          libraryKey: 'PROP',
          name: '银色怀表',
          description: '刻着家族徽记的怀表',
          tags: ['怀表'],
          assetIds: ['we-prop-watch-cover'],
        },
        {
          id: 'we-prop-key',
          libraryKey: 'PROP',
          name: '铜钥匙',
          description: '老式灯塔门锁钥匙',
          tags: [],
          assetIds: [],
        },
        {
          id: 'we-prop-extra-cap',
          libraryKey: 'PROP',
          name: '备用短剑',
          description: '超过单段2件上限不应选入',
          tags: [],
          assetIds: ['we-prop-extra-cover'],
        },
        {
          id: 'we-prop-tag-only',
          libraryKey: 'PROP',
          name: '无关道具',
          tags: ['铁门'],
          assetIds: ['we-prop-tag-cover'],
        },
      ],
      researchNotes: [{ title: '银色怀表设定图', assetIds: ['note-watch'] }],
      projectAssets: [
        { id: 'asset-dock-walk', name: '码头栈道概念图.png', tags: [] },
        { id: 'asset-dagger', name: '青铜匕首.jpg', tags: [{ namespace: 'prop', name: '铁门' }] },
        { id: 'asset-noise', name: '截图_20261123.png', tags: [] },
      ],
      storyFallbackAssetIds: ['story-bg-fallback'],
    });

    // Legacy prompt mentions both 旧灯塔 & 码头栈道 (capped at 2 scenes) without pulling 警察局办公室 or story fallback.
    expect(result.matchedScenes.map((item) => item.name)).toEqual(['旧灯塔', '码头栈道']);
    expect(result.sceneAssetIds).toEqual([
      'scene-direct-1',
      'loc-cover-lighthouse',
      'we-scene-cover',
      'asset-dock-walk',
    ]);
    // Props capped at 2 and stray tag-only/project-asset noise excluded.
    expect(result.matchedProps).toEqual([
      {
        id: 'we-prop-watch',
        source: 'WORK_ENTRY',
        kind: 'PROP',
        name: '银色怀表',
        description: '刻着家族徽记的怀表',
        assetIds: ['we-prop-watch-cover', 'note-watch'],
      },
      {
        id: 'we-prop-key',
        source: 'WORK_ENTRY',
        kind: 'PROP',
        name: '铜钥匙',
        description: '老式灯塔门锁钥匙',
        assetIds: [],
      },
    ]);
    expect(result.propAssetIds).toEqual(['we-prop-watch-cover', 'note-watch']);
    expect(result.allAssetIds).not.toContain('loc-cover-office');
    expect(result.allAssetIds).not.toContain('we-prop-extra-cover');
    expect(result.allAssetIds).not.toContain('we-prop-tag-cover');
    expect(result.allAssetIds).not.toContain('asset-dagger');
    expect(result.allAssetIds).not.toContain('asset-noise');
    expect(result.allAssetIds).not.toContain('story-bg-fallback');
  });

  it('honors strict planner-supplied plannedScenes and plannedProps (including explicit empty plannedProps)', () => {
    const result = matchSegmentSceneAndPropAssetsPure({
      segmentText: '完整剧本提到了旧灯塔、银色怀表和铜钥匙。',
      sceneContextText: '第1场 雨夜码头',
      directSceneAssetIds: [],
      sceneLocationId: 'loc-pier',
      locations: [
        { id: 'loc-pier', name: '雨夜码头', assetIds: ['loc-cover-pier'] },
        { id: 'loc-lighthouse', name: '旧灯塔', assetIds: ['loc-cover-lighthouse'] },
      ],
      workEntries: [
        {
          id: 'we-prop-watch',
          libraryKey: 'PROP',
          name: '银色怀表',
          tags: [],
          assetIds: ['we-prop-watch-cover'],
        },
        {
          id: 'we-prop-key',
          libraryKey: 'PROP',
          name: '铜钥匙',
          tags: [],
          assetIds: ['we-prop-key-cover'],
        },
      ],
      researchNotes: [],
      projectAssets: [],
      storyFallbackAssetIds: ['story-bg-fallback'],
      plannedScenes: ['旧灯塔'],
      plannedProps: [],
    });

    expect(result.matchedScenes.map((item) => item.name)).toEqual(['旧灯塔']);
    expect(result.sceneAssetIds).toEqual(['loc-cover-lighthouse']);
    expect(result.matchedProps).toEqual([]);
    expect(result.propAssetIds).toEqual([]);
  });

  it('filters generic image filenames and short tokens to avoid false-positive prop matches', () => {
    expect(extractAssetMatchTokens('截图_test_image_001.png')).toEqual([]);
    expect(extractAssetMatchTokens('古老怀表_特写.webp')).toContain('古老怀表');
  });

  describe('multi-state WORK_ENTRY variant resolution', () => {
    const multiStateAlleyEntry = {
      id: 'we-qixiali-gate',
      libraryKey: 'SCENE' as const,
      name: '栖霞里老街与19号院黑木大门',
      description: '老街石板路与19号院黑木大门',
      tags: [],
      assetIds: ['asset-gate-cover', 'asset-gate-newyear', 'asset-gate-june'],
      variants: [
        {
          assetId: 'asset-gate-cover',
          role: 'COVER',
          assetName: '大门日景.png',
          stage: '黑木大门·默认日常',
          scenes: [3],
          note: '平日青苔石阶与沉稳黑木大门',
        },
        {
          assetId: 'asset-gate-newyear',
          role: 'REFERENCE',
          assetName: '除夕红灯笼.png',
          stage: '老街黑木大门·除夕夜红灯笼',
          scenes: [21, 22],
          note: '除夕夜门楣悬挂双排红灯笼，积雪微映暖光',
        },
        {
          assetId: 'asset-gate-june',
          role: 'REFERENCE',
          assetName: '梅雨初晴大门.png',
          stage: '老街黑木大门·六月梅雨初晴100天',
          scenes: [1],
          note: '六月梅雨初晴后石板微湿反光',
        },
      ],
    };

    it('(a) selects only the state matching prompt/scene keywords and marks it recommended', () => {
      const result = matchSegmentSceneAndPropAssetsPure({
        segmentText: '大年三十除夕夜，栖霞里老街与19号院黑木大门前挂起红灯笼，雪花轻落。',
        sceneContextText: '第21场 栖霞里老街与19号院黑木大门 除夕夜',
        sceneNumber: 21,
        directSceneAssetIds: [],
        locations: [],
        workEntries: [multiStateAlleyEntry],
        researchNotes: [],
        projectAssets: [],
        storyFallbackAssetIds: [],
      });

      expect(result.sceneAssetIds).toEqual(['asset-gate-newyear']);
      expect(result.matchedScenes[0]?.assetIds).toEqual(['asset-gate-newyear']);
      expect(
        result.matchedScenes[0]?.variants?.map((variant) => ({
          assetId: variant.assetId,
          recommended: variant.recommended ?? false,
        })),
      ).toEqual([
        { assetId: 'asset-gate-cover', recommended: false },
        { assetId: 'asset-gate-newyear', recommended: true },
        { assetId: 'asset-gate-june', recommended: false },
      ]);
    });

    it('(b) selects the variant whose scenes array matches sceneNumber when no stage keyword appears', () => {
      const result = matchSegmentSceneAndPropAssetsPure({
        segmentText: '清晨推开栖霞里老街与19号院黑木大门，两人并肩走出巷口。',
        sceneContextText: '第1场 栖霞里老街与19号院黑木大门',
        sceneNumber: 1,
        directSceneAssetIds: [],
        locations: [],
        workEntries: [multiStateAlleyEntry],
        researchNotes: [],
        projectAssets: [],
        storyFallbackAssetIds: [],
      });

      expect(result.sceneAssetIds).toEqual(['asset-gate-june']);
      expect(
        result.matchedScenes[0]?.variants?.find((variant) => variant.recommended)?.assetId,
      ).toBe('asset-gate-june');
    });

    it('(c) falls back solely to COVER instead of dumping all states when sceneNumber and keywords do not match', () => {
      const result = matchSegmentSceneAndPropAssetsPure({
        segmentText: '午后经过栖霞里老街与19号院黑木大门，门口安静无人。',
        sceneContextText: '第99场 栖霞里老街与19号院黑木大门',
        sceneNumber: 99,
        directSceneAssetIds: [],
        locations: [],
        workEntries: [multiStateAlleyEntry],
        researchNotes: [],
        projectAssets: [],
        storyFallbackAssetIds: [],
      });

      expect(result.sceneAssetIds).toEqual(['asset-gate-cover']);
      expect(
        result.matchedScenes[0]?.variants?.find((variant) => variant.recommended)?.assetId,
      ).toBe('asset-gate-cover');
    });
  });
});

describe('isCharacterSheetArtifactName', () => {
  it('detects detached character sheet and directional crop artifact names', () => {
    expect(isCharacterSheetArtifactName('台风夜雨衣湿身装（第一幕夜） · front (Nano精修)')).toBe(true);
    expect(isCharacterSheetArtifactName('默认状态 · side')).toBe(true);
    expect(isCharacterSheetArtifactName('默认状态 · back')).toBe(true);
    expect(isCharacterSheetArtifactName('默认状态 · closeup')).toBe(true);
    expect(isCharacterSheetArtifactName('默认状态 · sheet')).toBe(true);
    expect(isCharacterSheetArtifactName('台风夜防雨冲锋衣（第一幕夜） · sheet (Nano精修)')).toBe(true);
  });

  it('ignores normal scene, prop, and blank names', () => {
    expect(isCharacterSheetArtifactName('古城长街.png')).toBe(false);
    expect(isCharacterSheetArtifactName('破铜锣')).toBe(false);
    expect(isCharacterSheetArtifactName('栖霞里19号天井')).toBe(false);
    expect(isCharacterSheetArtifactName('老街正面.png')).toBe(false);
    expect(isCharacterSheetArtifactName('')).toBe(false);
  });
});

describe('findMatchingScriptScene', () => {
  it('prefers the real numbered scene heading over a document title block sharing the sceneId', () => {
    const parsed = [
      { sceneId: 'scene-1', sceneNumber: null, title: '长街灯火：栖霞里19号' },
      { sceneId: null, sceneNumber: 1, title: '第1场 外/内景 栖霞里老街与19号天井' },
    ];
    expect(findMatchingScriptScene(parsed, 'scene-1', 1)?.title).toBe(
      '第1场 外/内景 栖霞里老街与19号天井',
    );
  });

  it('prefers exact sceneId + sceneNumber match and falls back to sceneId when ordinal is null', () => {
    const parsed = [
      { sceneId: 'scene-1', sceneNumber: 1, title: '第1场' },
      { sceneId: 'scene-2', sceneNumber: 2, title: '第2场' },
    ];
    expect(findMatchingScriptScene(parsed, 'scene-1', 1)?.title).toBe('第1场');
    expect(findMatchingScriptScene(parsed, 'scene-2', null)?.title).toBe('第2场');
  });
});

describe('extractActivePromptCharacterText', () => {
  it('strips static reference generation headers and keeps acting segments including bracketed speakers', () => {
    const prompt = [
      '[reference generation]',
      '参考关系：街道办干事 使用角色图，巷口 使用场景图。',
      'At 00:00.000, [顾长风]处于画面右侧。',
      'At 00:00.000, [街道办干事]: 推开木门走进天井，抬头看雨势。',
    ].join('\n');

    const extracted = extractActivePromptCharacterText(prompt);
    expect(extracted).toContain('街道办干事');
    expect(extracted).not.toContain('顾长风');
    expect(extracted).not.toContain('[reference generation]');
  });

  it('extracts only [街道办干事] when ensemble names appear inside At 00:00.000 ... 处于 separated by semicolons', () => {
    const prompt = [
      '===== 提示词组 1 =====',
      '',
      '详细描述:',
      '[reference generation] 参考关系：<Picture 1>：外观/服装，支持 周建国；<Picture 2>：外观/服装，支持 陈默；<Picture 5>：外观/服装，支持 林知夏',
      '',
      '[Shot 1] At 00:00.000, 周建国；陈默；唐耀宗；苏婉青；林知夏处于栖霞里19号紧闭的掉漆黑木大门外侧。；[街道办干事]: 将浆糊桶放在脚边石阶旁；身体表演：呼吸[街道办干事]: 平稳呼吸；可观察面部表演：[街道办干事]: 面无表情；镜头结束状态[街道办干事]: 完成张贴。',
    ].join('\n');

    const extracted = extractActivePromptCharacterText(prompt);
    expect(extracted).toBe('街道办干事');
  });

  it('returns empty string for structured H3 scenery shots with no named actors', () => {
    const prompt = [
      '===== 提示词组 1 =====',
      '详细描述:',
      '[reference generation] 参考关系：<Picture 1>：外观/服装，支持 周建国；<Picture 2>：外观/服装，支持 陈默',
      '[Shot 1] At 00:00.000, 周建国；陈默处于栖霞里19号天井上空与二楼回廊。；承接上一动作状态，完成动作阶段 1/1；身体表演：动作速度与停顿发生清晰变化；可观察面部表演：眼周与嘴部张力出现可见变化；镜头结束状态：风吹桂花枝叶。',
    ].join('\n');

    expect(extractActivePromptCharacterText(prompt)).toBe('');
  });

  it('extracts plain speaking/acting lead without adding off-screen dialogue addressee', () => {
    const prompt = [
      '===== 提示词组 1 =====',
      '详细描述:',
      '[reference generation] 参考关系：<Picture 1>：外观/服装，支持 周建国；<Picture 5>：外观/服装，支持 林知夏',
      '[Shot 1] At 00:00.000, 周建国处于栖霞里19号敞开的掉漆黑木大门外。；周建国: 向前迈出半步；台词：周建国（冲街道办干事背影大嗓门吼）：贴贴贴！；镜头结束状态<Subject 1>: 叉腰站立。',
    ].join('\n');

    expect(extractActivePromptCharacterText(prompt)).toBe('周建国');
  });
});
