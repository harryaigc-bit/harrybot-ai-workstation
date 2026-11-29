import { describe, expect, it, vi } from 'vitest';
import {
  buildLibraryV3PromptAugmentation,
  dialogueConstraint,
  libraryDatabaseContext,
  quotedDialogue,
  retrievedDialogue,
  searchReferenceIndex,
  type BetterSqliteLike,
  type PromptLibraryContext,
  type PromptLibraryFact,
} from './library-context';

const fact = (patch: Partial<PromptLibraryFact>): PromptLibraryFact => ({
  sourceId: 'reflib:actions:1',
  library: 'ACTION',
  libraryLabel: '动作库',
  table: 'actions',
  id: 1,
  title: '白鹤亮翅',
  via: 'name',
  matched: '白鹤亮翅',
  facts: [{ label: '提示词', value: '右手向上抬起、停在右额头前方' }],
  ...patch,
});
const library = (...entries: PromptLibraryFact[]): PromptLibraryContext => ({
  packageVersion: '1.9.2',
  entries,
});

describe('reference library facts in the Core context', () => {
  it('routes every library into a databaseContext array, with its details and a use note', () => {
    const context = libraryDatabaseContext(
      library(
        fact({}),
        fact({ sourceId: 'reflib:scenes:172', library: 'SCENE', libraryLabel: '场景库' }),
        fact({ sourceId: 'reflib:shots:11', library: 'SHOT', libraryLabel: '镜头库' }),
        fact({ sourceId: 'reflib:props:209', library: 'PROP' }),
        fact({ sourceId: 'reflib:visual_styles:1', library: 'LIGHTING' }),
        fact({ sourceId: 'reflib:sounds:12', library: 'SOUND' }),
        fact({ sourceId: 'reflib:costumes:32', library: 'COSTUME' }),
        fact({ sourceId: 'reflib:cases:46', library: 'DIALOGUE', table: 'cases' }),
        fact({ sourceId: 'reflib:slang:227', library: 'IDIOM', table: 'slang' }),
      ),
    );
    const ids = (entries: unknown[]) =>
      entries.map((entry) => (entry as { sourceId: string }).sourceId);
    expect(ids(context.actions)).toEqual([
      'reflib:actions:1',
      'reflib:scenes:172',
      'reflib:shots:11',
      'reflib:props:209',
      'reflib:visual_styles:1',
      'reflib:sounds:12',
      'reflib:costumes:32',
    ]);
    expect(ids(context.dialogueCases)).toEqual(['reflib:cases:46']);
    expect(ids(context.idioms)).toEqual(['reflib:slang:227']);
    expect(context.actions[1]).toEqual(
      expect.objectContaining({
        name: '白鹤亮翅',
        library: '场景库',
        facts: { 提示词: '右手向上抬起、停在右额头前方' },
        selected: true,
      }),
    );
    expect(String((context.actions[0] as { use: string }).use)).toContain('资料库');
  });

  it('maps an expression with an AU recipe to a FACS reference the Core resolves (intensity A–E → 1–5)', () => {
    const context = libraryDatabaseContext(
      library(
        fact({
          sourceId: 'reflib:expression_instances:2',
          library: 'EXPRESSION',
          table: 'expression_instances',
          id: 2,
          title: '2 · 真诚喜悦（杜兴微笑）',
          facts: [{ label: '外观与面部状态', value: '眼角出现鱼尾纹' }],
          auRecipe: [
            { au: 'AU6', intensity: 'C' },
            { au: 'AU12', intensity: 'C' },
          ],
        }),
        fact({}),
      ),
    );
    expect(context.expressions).toEqual([
      expect.objectContaining({
        sourceId: 'reflib:expression_instances:2',
        label: '真诚喜悦（杜兴微笑）',
        actionUnits: [
          { code: 'AU6', intensity: 3 },
          { code: 'AU12', intensity: 3 },
        ],
        visibleEffects: ['眼角出现鱼尾纹'],
        selected: true,
      }),
    ]);
    expect(context.actions).toEqual([
      expect.objectContaining({ sourceId: 'reflib:actions:1', selected: true }),
    ]);
  });

  it('a dialogue line the brief asks for becomes a required constraint: quoted, or the retrieved line', () => {
    expect(quotedDialogue('他说：“我们明天见。”然后离开')).toEqual(['我们明天见。']);
    const dialogue = fact({
      sourceId: 'reflib:dialogues:1',
      library: 'DIALOGUE',
      table: 'dialogues',
      title: '教父',
      dialogueLines: ['我们让老头子先轻松几个星期。', '第二句'],
    });
    const brief = '台词：引用《教父》里桑尼的第一句话';
    expect(retrievedDialogue(brief, library(dialogue))).toEqual({
      sourceId: 'reflib:dialogues:1',
      line: '我们让老头子先轻松几个星期。',
    });
    // the retrieved line rides on its dialogue entry, never in the constraints the semantic parse reads
    expect(libraryDatabaseContext(library(dialogue), brief).dialogueCases).toEqual([
      expect.objectContaining({
        sourceId: 'reflib:dialogues:1',
        requiredLine: '我们让老头子先轻松几个星期。',
      }),
    ]);
    // no line asked for, or the brief quotes its own: nothing retrieved
    expect(retrievedDialogue('《教父》的雨夜', library(dialogue))).toBeNull();
    expect(retrievedDialogue('台词：“我们明天见。”', library(dialogue))).toBeNull();
    expect(dialogueConstraint('我们明天见。')).toBe(
      '本片对白（写入提示词，一字不改）：我们明天见。',
    );
  });

  it('passes v2.0.0 directorFacs and facsCatalog directly with normalized AUs and deduplication', () => {
    const context = libraryDatabaseContext(
      {
        packageVersion: '2.0.0',
        entries: [
          fact({
            sourceId: 'reflib:expression_instances:12',
            library: 'EXPRESSION',
            table: 'expression_instances',
            id: 12,
            title: '12 · 隐忍杀意',
            directorFacs: {
              sourceId: 'reflib:expression_instances:12',
              label: '隐忍杀意',
              keywords: ['杀意', '克制'],
              actionUnits: [
                { code: 'AU4', intensity: 4, visibleEffect: '眉心微聚下压（AU4）' },
                { code: 'AU24', intensity: 'B' },
              ],
              visibleEffects: ['眼睑微眯、眉心微沉（AU4+AU24）', '下颌紧绷不外露'],
              observableActions: ['指节微紧、目光沉凝不动'],
              gaze: ['冷直逼视目标'],
              release: ['吸气后下颌松开半寸'],
              conflicts: ['大笑', 'AU12'],
              expressionStyles: ['克制型'],
              recommendedIntensity: 0.72,
            },
          }),
        ],
        facsCatalog: [
          {
            sourceId: 'reflib:expression_instances:12',
            label: '隐忍杀意',
            actionUnits: [{ code: 'AU4', intensity: 4 }],
            visibleEffects: ['重复项应去重'],
          },
          {
            sourceId: 'facs:catalog:99',
            label: '震惊失语',
            keywords: ['震惊', '失语'],
            actionUnits: [{ code: 'AU1', intensity: 4 }, { code: 'AU26', intensity: 3 }],
            visibleEffects: ['内眉骤然抬起，嘴唇微张停顿'],
            gaze: ['瞳孔聚焦停滞'],
          },
        ],
      },
      '他克制住隐忍杀意，随后震惊失语',
    );
    expect(context.expressions).toHaveLength(2);
    expect(context.expressions[0]).toMatchObject({
      sourceId: 'reflib:expression_instances:12',
      label: '隐忍杀意',
      actionUnits: [
        { code: 'AU4', intensity: 4, visibleEffect: '眉心微聚下压' },
        { code: 'AU24', intensity: 2 },
      ],
      visibleEffects: ['眼睑微眯、眉心微沉', '下颌紧绷不外露'],
      gaze: ['冷直逼视目标'],
      release: ['吸气后下颌松开半寸'],
      conflicts: ['大笑', 'AU12'],
      expressionStyles: ['克制型'],
      recommendedIntensity: 0.72,
      selected: true,
    });
    expect(context.expressions[1]).toMatchObject({
      sourceId: 'facs:catalog:99',
      label: '震惊失语',
    });
  });

  it('prefers v2.0.0 distilledPrompt matching outputLanguage and strips legacy film still prefix', () => {
    const entry = fact({
      sourceId: 'reflib:shot_techniques:8',
      library: 'SHOT',
      table: 'shot_techniques',
      title: '希区柯克变焦',
      distilledPrompt: {
        zh: '摄影机快速后拉同时镜头同步前推，人物占比保持不变而背景走廊急速压缩逼近。',
        en: 'Rapid dolly-out paired with simultaneous zoom-in, keeping the subject scale locked while the corridor compresses behind her.',
      },
      facts: [{ label: '技法名（中）', value: '希区柯克变焦' }],
    });
    const zhCtx = libraryDatabaseContext(library(entry), '', 'zh');
    const enCtx = libraryDatabaseContext(library(entry), '', 'en');
    expect(zhCtx.actions[0]).toMatchObject({
      distilledPrompt:
        '摄影机快速后拉同时镜头同步前推，人物占比保持不变而背景走廊急速压缩逼近。',
    });
    expect((enCtx.actions[0] as { facts: Record<string, string> }).facts['Distilled Video Prompt']).toContain(
      'Rapid dolly-out',
    );

    const legacy = libraryDatabaseContext(
      library(
        fact({
          sourceId: 'reflib:shot_techniques:9',
          library: 'SHOT',
          table: 'shot_techniques',
          title: '俯拍',
          facts: [{ label: '提示词', value: 'Cinematic film still using the high angle shot framing' }],
        }),
      ),
    );
    expect((legacy.actions[0] as { facts: Record<string, string> }).facts['提示词']).toBe(
      'high angle shot framing',
    );
  });

  it('applies v2.1.0 distinctName, actingGuide, incrementalStatePromptEn, and sensoryRecipes routing', () => {
    const ctx = libraryDatabaseContext(
      {
        packageVersion: '2.1.0',
        entries: [
          fact({
            sourceId: 'reflib:props:10',
            library: 'PROP',
            table: 'props',
            title: '花瓶',
            distinctName: '花瓶·青花瓷瓶款01',
          }),
          fact({
            sourceId: 'reflib:dialogues:2',
            library: 'DIALOGUE',
            table: 'dialogues',
            title: '商战摊牌',
            actingGuide: '女方呼吸稳而语尾压低，视线不眨逼视对方',
          }),
          fact({
            sourceId: 'reflib:costumes:5',
            library: 'COSTUME',
            table: 'costumes',
            title: '风衣',
            incrementalStatePromptEn: 'left sleeve torn at forearm, damp mud splatter along lower hem',
          }),
        ],
        sensoryRecipes: [
          {
            recipeCode: 'SR04',
            nameZh: '高层阴天落地窗侧逆光',
            applicableGenre: '现代职场/商战',
            lightingPromptZh: '阴天冷白窗光从侧后方大面积洒入会议室',
            lightingPromptEn: 'Overcast cool daylight wrapping from floor-to-ceiling windows',
            soundscapePromptZh: '空调低频底噪 + 纸张摩擦桌面声',
            soundscapePromptEn: 'Quiet office HVAC hum with crisp paper slide',
          },
        ],
      },
      '',
      'en',
    );
    expect(ctx.actions[0]).toMatchObject({
      sourceId: 'reflib:props:10',
      name: '花瓶·青花瓷瓶款01',
      originalTitle: '花瓶',
    });
    expect(ctx.actions[1]).toMatchObject({
      sourceId: 'reflib:costumes:5',
      incrementalStatePromptEn: 'left sleeve torn at forearm, damp mud splatter along lower hem',
    });
    expect(ctx.actions[2]).toMatchObject({
      sourceId: 'reflib:sensory:SR04',
      name: '高层阴天落地窗侧逆光',
    });
    expect(ctx.dialogueCases[0]).toMatchObject({
      actingGuide: '女方呼吸稳而语尾压低，视线不眨逼视对方',
    });
  });

  it('routes >=3 char queries to FTS5 MATCH and <3 char queries to LIKE fallback in searchReferenceIndex', () => {
    const calls: { sql: string; params: unknown[] }[] = [];
    const fakeDb: BetterSqliteLike = {
      prepare(sql) {
        return {
          all(...params: unknown[]) {
            calls.push({ sql, params });
            return [{ ref_table: 'costumes', ref_id: 302, title: '明光铠' }];
          },
          get() {
            return undefined;
          },
        };
      },
    };
    const ftsHits = searchReferenceIndex(fakeDb, '明光铠', 'costumes', 5);
    expect(ftsHits).toHaveLength(1);
    expect(calls[0]?.sql).toContain('MATCH ?');
    expect(calls[0]?.params[0]).toBe('"明光铠"');

    const likeHits = searchReferenceIndex(fakeDb, '唐代', undefined, 5);
    expect(likeHits).toHaveLength(1);
    expect(calls[1]?.sql).toContain('LIKE ?');
    expect(calls[1]?.params[0]).toBe('%唐代%');
  });

  it('builds v3.0 multi-department RAG augmentation cleanly via buildLibraryV3PromptAugmentation', () => {
    const fakeDb: BetterSqliteLike = {
      prepare: vi.fn((sql: string) => ({
        all() {
          if (sql.includes('gold_prompt_exemplars'))
            return [
              {
                exemplar_code: 'GS020',
                title_zh: '唐长安探案·雨夜坊巷不良人拔横刀',
                genre: '盛唐悬疑',
                dramatic_beat: '拔刀对峙',
                generation_mode: 't2v',
                target_prompt: 'Close tracking shot down rain-slick Tang Chang’an alley.',
              },
            ];
          if (sql.includes('director_facs_catalog'))
            return [{ payload_json: JSON.stringify({ label: '警惕凝视', keywords: ['长安', '探案'] }) }];
          if (sql.includes('director_story_beats'))
            return [{ director_prompt_seed_zh: '【盛唐探案】雨夜坊巷截杀反转' }];
          if (sql.includes('director_character_archetypes'))
            return [
              {
                archetype_name_zh: '不良帅',
                restraint_index: 0.85,
                signature_behavior_habit: '拇指摩挲横刀吞口',
                acting_anchor_zh: '眼神沉冷不动声色',
              },
            ];
          if (sql.includes('director_sensory_recipes'))
            return [
              {
                name_zh: '唐长安暮鼓暴雨青石冷巷',
                lighting_prompt_zh: '冷青雨水反光与灯笼暖光对照',
                lighting_prompt_en: 'Cool rain reflections vs warm lantern spill',
                soundscape_prompt_zh: '暮鼓连击 + 雨打青石',
                soundscape_prompt_en: 'Curfew drum + heavy rain on flagstones',
              },
            ];
          if (sql.includes('director_transition_grammars'))
            return [
              {
                name_zh: '声画先导转场',
                visual_bridge_rule: '刀鞘落水声切入下一场',
                sound_bridge_rule: '水声延续两秒',
                prompt_instruction_en: 'L-cut rain ambience into next court scene.',
              },
            ];
          if (sql.includes('FROM costumes'))
            return [{ name_zh: '唐代圆领袍', description: '唐制绯色圆领窄袖袍服', incremental_state_prompt_en: 'soaked shoulders' }];
          if (sql.includes('FROM props'))
            return [{ pname: '铜鱼符', pdesc: '唐代调兵鎏金铜鱼符' }];
          if (sql.includes('FROM scenes'))
            return [{ sname: '长安西市雨夜青石坊巷', sanchor: '唐代夯土坊墙与飞檐灯笼' }];
          if (sql.includes('FROM slang'))
            return [{ term: '喏', meaning: '唐代下属应命敬辞', era: '唐代', context: '朝堂' }];
          if (sql.includes('FROM actions'))
            return [{ action_name: '按刀', category: '武术', p_zh: '右手按住横刀刀柄', p_en: 'grip Tang sabre hilt' }];
          if (sql.includes('FROM dialogues'))
            return [{ movie_title_zh: '长安十二时辰', genre: '盛唐悬疑', dialogue_zh: '闭坊鼓响，任何人不得出街。', d_zh: '中景逼近对白', act_g: '沉声肃立' }];
          return [];
        },
        get() {
          return undefined;
        },
      })),
    };
    const aug = buildLibraryV3PromptAugmentation(fakeDb, {
      genre: '盛唐悬疑',
      dynastyOrWorldview: '唐代',
      keywords: ['长安', '探案'],
      targetModel: 'google_omni_flash_1_2',
      generationMode: 't2v',
    });
    expect(aug.goldExemplars[0]?.code).toBe('GS020');
    expect(aug.filmmakerGuidance.storyBeats[0]).toContain('盛唐探案');
    expect(aug.filmmakerGuidance.characterArchetypes[0]?.nameZh).toBe('不良帅');
    expect(aug.filmmakerGuidance.wardrobeAndPropAnchors.join('\n')).toContain('唐代圆领袍');
    expect(aug.filmmakerGuidance.spatialSceneAnchors[0]).toContain('长安西市');
    expect(aug.databaseContext.idioms[0]?.term).toBe('喏');
  });
});
