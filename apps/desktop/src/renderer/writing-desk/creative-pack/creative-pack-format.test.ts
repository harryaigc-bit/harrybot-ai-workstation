import { describe, expect, it } from 'vitest';
import {
  buildCreativePackMarkdown,
  parseChineseScreenplay,
  parseCreativeImport,
  toHairuiboScreenplayJson,
  type CreativePackSnapshot,
  type OutlineSceneRef,
} from './creative-pack-format';

const outlineScenes: OutlineSceneRef[] = [
  {
    id: 'scene-uuid-1',
    sceneNumber: 1,
    unitTitle: '第一幕',
    title: '青铜字碑广场苏醒',
    location: '青铜字碑广场',
    timeOfDay: '夜',
  },
  {
    id: 'scene-uuid-2',
    sceneNumber: 2,
    unitTitle: '第一幕',
    title: '仓颉弈局首轮投票',
    location: '钟楼议事厅',
    timeOfDay: '夜',
  },
];

describe('creative-pack-format', () => {
  it('parses Chinese screenplay inside a fenced block and maps headings to outline scenes', () => {
    const geminiOutput = [
      '没问题，下面为你写好的前两场电影剧本：',
      '```screenplay',
      '第1场 内 青铜字碑广场 - 夜',
      '暴雨倾盆而下，铁锈味顺着石缝弥漫开来。',
      '沉渊（低声冷笑）：怕死的人，往往最先走进别人画好的格子里。',
      '周长宁：别废话，倒计时只有九分钟。',
      '切至：',
      '### 第2场 外 钟楼议事厅外 - 夜',
      '众人推开青铜重门。',
      '```',
      '需要我继续写第3场吗？',
    ].join('\n');

    const parsed = parseChineseScreenplay(geminiOutput, outlineScenes);
    expect(parsed.sceneCount).toBe(2);
    expect(parsed.matchedSceneCount).toBe(2);
    expect(parsed.blocks.map((b) => [b.type, b.text, b.sceneId])).toEqual([
      ['SCENE_HEADING', '第1场 内 青铜字碑广场 - 夜', 'scene-uuid-1'],
      ['ACTION', '暴雨倾盆而下，铁锈味顺着石缝弥漫开来。', 'scene-uuid-1'],
      ['CHARACTER', '沉渊', 'scene-uuid-1'],
      ['PARENTHETICAL', '（低声冷笑）', 'scene-uuid-1'],
      ['DIALOGUE', '怕死的人，往往最先走进别人画好的格子里。', 'scene-uuid-1'],
      ['CHARACTER', '周长宁', 'scene-uuid-1'],
      ['DIALOGUE', '别废话，倒计时只有九分钟。', 'scene-uuid-1'],
      ['TRANSITION', '切至：', 'scene-uuid-1'],
      ['SCENE_HEADING', '第2场 外 钟楼议事厅外 - 夜', 'scene-uuid-2'],
      ['ACTION', '众人推开青铜重门。', 'scene-uuid-2'],
    ]);
  });

  it('parses full hairuibo-creative-pack JSON from Gemini output and builds valid screenplay JSON', () => {
    const raw = [
      '已为你整理好创作包：',
      '```json',
      JSON.stringify({
        format: 'hairuibo-creative-pack',
        version: 1,
        work: { genre: '东方心理悬疑', theme: '执念与放下' },
        world: [{ kind: 'RULE', title: '十日节气律', body: '每十日一劫。' }],
        characters: [{ name: '沉渊', roleLabel: '法医', positioning: '主角', goal: '求真' }],
        outline: [
          {
            title: '第一幕',
            scenes: [{ title: '立春活字局', location: '古坊', timeOfDay: '夜', summary: '开局。' }],
          },
        ],
        screenplayText: '第1场 内 青铜字碑广场 - 夜\n雨水打在碑面。\n沉渊：开始吧。',
      }),
      '```',
    ].join('\n');

    const parsed = parseCreativeImport(raw, outlineScenes);
    expect(parsed.kind).toBe('full_pack');
    if (parsed.kind !== 'full_pack') return;
    expect(parsed.pack.world).toHaveLength(1);
    expect(parsed.pack.characters).toHaveLength(1);
    expect(parsed.pack.outline).toHaveLength(1);
    expect(parsed.screenplayBlocks).toHaveLength(4);
    expect(parsed.matchedSceneCount).toBe(1);

    const json = JSON.parse(toHairuiboScreenplayJson(parsed.screenplayBlocks));
    expect(json.format).toBe('hairuibo-screenplay-json');
    expect(json.version).toBe(1);
    expect(json.blocks[0]).toMatchObject({ index: 0, type: 'SCENE_HEADING', sceneId: 'scene-uuid-1' });
  });

  it('builds a Web Gemini creative pack with selected context and humanized conversation notes', () => {
    const snapshot: CreativePackSnapshot = {
      work: {
        storyId: 's1',
        projectId: 'p1',
        title: '渡口四季',
        category: 'MOVIE',
        locked: true,
        collectionId: 'c1',
        inPortfolio: false,
        createdAt: '',
        updatedAt: '',
      },
      story: {
        id: 's1',
        projectId: 'p1',
        title: '渡口四季',
        logline: '二十五场节气劫。',
        synopsis: '测试梗概',
        genre: '悬疑',
        tone: '冷峻',
        sortOrder: 0,
        metadata: null,
        createdAt: '',
        updatedAt: '',
      },
      profile: {
        storyId: 's1',
        theme: '执念',
        coreConflict: '求生与求真',
        targetDurationMinutes: 120,
        targetEpisodeCount: 1,
        targetAudience: '悬疑观众',
        updatedAt: '',
      },
      worldEntries: [],
      characters: [{ name: '沉渊', roleLabel: '法医', positioning: '主视角', goal: '破局' }],
      outline: { units: [] },
      scriptBlocks: [],
      conversationMessages: [
        { id: 'u1', role: 'user', text: '不要照抄十日终焉世界观' },
        { id: 'e1', role: 'activity', text: 'IpcRejectionError: {"code":"X"}' },
        { id: 'a1', role: 'assistant', text: '已调整为二十四节气体系，saved=true。' },
      ],
    };

    const md = buildCreativePackMarkdown(snapshot, {
      mode: 'screenplay',
      includeIntro: true,
      includeWorld: true,
      includeCharacters: true,
      includeOutline: true,
      includeScript: false,
      includeConversation: true,
      customTask: '写第1场',
    });

    expect(md).toContain('《渡口四季》');
    expect(md).toContain('不要照抄十日终焉世界观');
    expect(md).toContain('已调整为二十四节气体系');
    expect(md).not.toContain('IpcRejectionError');
    expect(md).not.toContain('saved=true');
    expect(md).toContain('```screenplay');
  });

  it('treats bracketed VO/subtitle markers as ACTION blocks instead of dialogue speakers', () => {
    const text = [
      '第1场 内 青铜字碑广场 - 夜',
      '〖VO〗船夫：小心水下暗流！',
      '〖字幕：林晚〗',
      '沉渊（低声）：听到了。',
    ].join('\n');

    const parsed = parseChineseScreenplay(text, outlineScenes);
    expect(parsed.blocks.map((b) => [b.type, b.text])).toEqual([
      ['SCENE_HEADING', '第1场 内 青铜字碑广场 - 夜'],
      ['ACTION', '〖VO〗船夫：小心水下暗流！'],
      ['ACTION', '〖字幕：林晚〗'],
      ['CHARACTER', '沉渊'],
      ['PARENTHETICAL', '（低声）'],
      ['DIALOGUE', '听到了。'],
    ]);
  });
});
