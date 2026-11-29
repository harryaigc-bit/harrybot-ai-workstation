import { describe, expect, it } from 'vitest';
import type { WorkspacePromptContext } from './context-adapter';
import { withGoldStyleAnchorGuidance } from './gold-style-guidance';

const makeContext = (finalLang: 'zh' | 'en'): WorkspacePromptContext =>
  ({
    configuration: {
      targetModel: 'google_omni_flash_1_2',
      generationMode: 'r2v',
      outputLanguages: {
        dimensions: 'zh',
        emotion: 'zh',
        final: finalLang,
      },
    },
    styleAnchors: {
      goldExemplars: [
        {
          exemplarCode: 'GS001',
          titleZh: '都市商战·会议室摔协议摊牌',
          genre: '短剧高频',
          dramaticBeat: '争执对峙',
          generationMode: 'r2v',
          targetModel: 'google_omni_flash_1_2',
          recommendedDurationSec: 8,
          exemplarPrompt:
            'Use reference image 1 for subject attire. Medium two-shot pushes slowly as she slides the printed agreement across the wood desk.',
          whyItWorks: '动作因果紧凑且含声音收口',
        },
      ],
      sensoryRecipes: [
        {
          recipeCode: 'SR01',
          nameZh: '审讯冷硬单点顶光',
          applicableGenre: '悬疑刑侦',
          lightingPromptZh: '单盏金属吊灯自头顶偏前45度直打桌面（5600K高反差）',
          lightingPromptEn: 'Overhanging single harsh 5600K lamp casting razor-sharp brow shadows',
          soundscapePromptZh: '日光灯轻微电流嗡鸣 + 审讯椅金属微响',
          soundscapePromptEn: 'Faint fluorescent hum and subtle metal chair creak',
        },
      ],
    },
  }) as unknown as WorkspacePromptContext;

describe('withGoldStyleAnchorGuidance', () => {
  it('injects target-model exemplar and sensory recipe on director stages in final output language', () => {
    const zhReq = withGoldStyleAnchorGuidance(
      { purpose: 'director_plan', prompt: 'BASE_PROMPT', metadata: { stage: 'storyboard_plan' } },
      makeContext('zh'),
    );
    expect(zhReq.prompt).toContain('FEW-SHOT STYLE ANCHOR');
    expect(zhReq.prompt).toContain('GS001');
    expect(zhReq.prompt).toContain('单盏金属吊灯自头顶偏前45度直打桌面');

    const enReq = withGoldStyleAnchorGuidance(
      { purpose: 'director_plan', prompt: 'BASE_PROMPT', metadata: { stage: 'storyboard_plan' } },
      makeContext('en'),
    );
    expect(enReq.prompt).toContain('Overhanging single harsh 5600K lamp');
    expect(enReq.prompt).toContain('Faint fluorescent hum');
  });

  it('never perturbs semantic_envelope or segmentation stages', () => {
    const ctx = makeContext('zh');
    const env = { purpose: 'semantic_envelope', prompt: 'RAW', metadata: { stage: 'semantic_envelope' } };
    const seg = { purpose: 'segmentation', prompt: 'RAW', metadata: { stage: 'segmentation' } };
    expect(withGoldStyleAnchorGuidance(env, ctx)).toBe(env);
    expect(withGoldStyleAnchorGuidance(seg, ctx)).toBe(seg);
  });

  it('injects v3.0 storyBeats, characterArchetypes, transitionGrammars, and anti-anachronism anchors', () => {
    const ctx = {
      configuration: {
        targetModel: 'minimax_h3',
        generationMode: 't2v',
        outputLanguages: { dimensions: 'zh', emotion: 'zh', final: 'zh' },
      },
      styleAnchors: {
        storyBeats: [
          {
            beatCode: 'SB001',
            beatNameZh: '金殿赐座·暗藏杀机',
            genre: '历史权谋',
            actPosition: '第一幕',
            dramaticGoal: '试探',
            conflictCore: '君臣猜忌',
            visualTurningPoint: '撩袍叩首',
            cameraAndPacing: '对称压迫起切鱼符特写',
            soundCue: '铜漏滴水声',
            directorPromptSeedZh: '种子',
          },
        ],
        characterArchetypes: [
          {
            archetypeCode: 'CA001',
            archetypeNameZh: '病弱孤臣',
            genre: '历史权谋',
            restraintIndex: 0.82,
            signatureBehaviorHabit: '食指摩挲白瓷杯沿',
            speechStyle: '慢条斯理',
            actingAnchorZh: '眼神微垂掩住寒光',
          },
        ],
        transitionGrammars: [
          {
            transitionCode: 'TR01',
            nameZh: '图形匹配转场',
            category: '时空跨越',
            visualBridgeRule: '铜镜圆弧匹配满月',
            soundBridgeRule: '同频叠化',
            promptInstructionEn: 'Graphic match cut from bronze mirror to moon.',
          },
        ],
        wardrobeAndPropAnchors: ['【服饰考据·唐代圆领袍】唐制绯色圆领窄袖袍服'],
        spatialSceneAnchors: ['【场景空间·大明宫丹墀】唐代汉白玉台基'],
      },
    } as unknown as WorkspacePromptContext;

    const out = withGoldStyleAnchorGuidance(
      { purpose: 'director_plan', prompt: 'BASE', metadata: { stage: 'storyboard_plan' } },
      ctx,
    );
    expect(out.prompt).toContain('DIRECTOR V3 DEPARTMENT ANCHORS');
    expect(out.prompt).toContain('SB001');
    expect(out.prompt).toContain('CA001');
    expect(out.prompt).toContain('TR01');
    expect(out.prompt).toContain('HISTORICAL & WORLDVIEW ANTI-ANACHRONISM GUARDRAILS');
    expect(out.prompt).toContain('唐代圆领袍');
    expect(out.prompt).toContain('大明宫丹墀');
  });
});
