import { describe, expect, it } from 'vitest';
import { renderDouyinSubmission } from '../ipc/douyin-screenplay-export';
import { parseSceneBody } from './ollama-screenplay-format';
import { renderDraftBody, screenplayRequest, screenplayTargets, standaloneScreenplayRequest } from './ollama-screenplay';
import { offlineAction } from './ollama-offline-tools';

type Target = Parameters<typeof screenplayTargets>[0][number];
const target = (id: string, title: string, unit: number, number: number): Target => ({
  scene: { id, title } as Target['scene'],
  actId: 'unit-' + unit, unit, number, position: 0, lastInUnit: false,
});
const targets = [target('a', '售票厅', 1, 1), target('b', '站台', 1, 2), target('c', '空车厢', 2, 1)];
const short = [
  '出场人物：阿宁，老周，广播员',
  '△灰围巾的阿宁〖字幕：阿宁/修表人〗摊开车票。',
  '△制服湿透的老周〖字幕：老周/值班员〗递出一把钥匙。',
  '阿宁（低声）：明天的票？',
  '〖VO〗广播员（急促）：十秒后停止检票。',
  '〖VO〗剪票钳咔哒一声。',
  '△老周攥住半开的门。',
];

describe('Ollama screenplay target resolution', () => {
  it('recognizes an ordinary request without IDs or a tool name', () => {
    expect(standaloneScreenplayRequest('请把第一集第二场写成剧本，突出老周不肯开门。')).toBe(true);
    expect(standaloneScreenplayRequest('帮我写这场戏，阿宁检查车票。')).toBe(true);
    expect(screenplayRequest('怎么写这一场的剧本？')).toBe(false);
    expect(standaloneScreenplayRequest('先写简介，然后生成第一场剧本。')).toBe(false);
  });

  it('uses the explicit numbered or named scene before a selection and never guesses duplicate numbers', () => {
    const page = { projectId: 'p', storyId: 's', nodeId: 'b', module: 'writing' };
    expect(screenplayTargets(targets, '写这场戏', page)).toEqual([targets[1]]);
    expect(screenplayTargets(targets, '写第二集第一场剧本', page)).toEqual([targets[2]]);
    expect(screenplayTargets(targets, '把售票厅写成剧本', page)).toEqual([targets[0]]);
    expect(screenplayTargets(targets, '把第一集写成短剧剧本。第二场收在车门将要合上。', page)).toEqual(targets.slice(0, 2));
    expect(() => screenplayTargets(targets, '写第一场剧本', undefined)).toThrow('一起说明集号');
    expect(() => screenplayTargets(targets, '写第三集第一场', page)).toThrow('没有指定');
    expect(() => screenplayTargets(targets, '帮我写剧本', undefined)).toThrow('请选择');
    expect(() => screenplayTargets([], '帮我写全剧剧本', page)).toThrow('没有大纲场次');
  });

  it('prevents raw script edits from bypassing the local writer', () => {
    expect(offlineAction('addScriptBlock', 'writing')).toBe(false);
    expect(offlineAction('updateScriptBlock', 'writing')).toBe(false);
    expect(offlineAction('getScriptDocument', 'writing')).toBe(true);
  });
});

describe('Ollama screenplay drafts', () => {
  it('uses distinct block conventions for both tracks', () => {
    const movie = parseSceneBody(['阿宁将车票扣在柜台上。', '阿宁（压低声音）：票是谁改的？'], 'MOVIE');
    expect(movie.map(({ type }) => type)).toEqual(['ACTION', 'CHARACTER', 'PARENTHETICAL', 'DIALOGUE']);
    expect(() => parseSceneBody(short, 'MOVIE')).toThrow('电影场');
    const body = parseSceneBody(short, 'SHORT_DRAMA');
    const blocks = [
      { type: 'NOTE' as const, text: '第一集' }, { type: 'SCENE_HEADING' as const, text: '1-1售票厅夜内' },
      ...body, { type: 'NOTE' as const, text: '（本集完）' },
    ].map((block, index) => ({ ...block, sceneId: 'a', index }));
    const rendered = renderDouyinSubmission(blocks, { storyId: 's', storyTitle: '午夜车站', acts: [] });
    expect(rendered).toContain('第一集\n\n1-1售票厅夜内\n出场人物：阿宁，老周，广播员');
    expect(rendered).toContain('〖VO〗广播员（急促）：十秒后停止检票。');
    expect(rendered).toMatch(/（本集完）$/u);
  });

  it('forms screenplay lines from model fields without asking the model for punctuation or scene identifiers', () => {
    const body = renderDraftBody({
      body: [
        { kind: 'action', text: '黑衣阿宁〖字幕：阿宁/修表人〗按住车票。' },
        { kind: 'dialogue', speaker: '阿宁', cue: '低声', text: '这是明天的票。' },
        { kind: 'vo', speaker: '广播员', cue: '平声', text: '车站即将关闭。' },
      ],
    }, 'SHORT_DRAMA', new Set());
    expect(body.map(({ text }) => text)).toEqual([
      '出场人物：阿宁，广播员', '△黑衣阿宁〖字幕：阿宁/修表人〗按住车票。',
      '阿宁（低声）：这是明天的票。', '〖VO〗广播员（平声）：车站即将关闭。',
    ]);
  });

  it('repairs attested split words before saving short-drama prose and keeps its punctuation structure', () => {
    const body = renderDraftBody({
      cast: ['唐梨'],
      body: [
        { kind: 'action', text: '唐梨顺着箭,头走过走廊, 再用钥, 匙开门。' },
        { kind: 'dialogue', speaker: '唐梨', cue: '低声', text: '门开了,她在里面吗?' },
        { kind: 'action', text: '门禁屏幕显示 08:35，报警次数为 3,000。' },
      ],
    }, 'SHORT_DRAMA', new Set(['唐梨']), ['箭头指向门口。黄铜钥匙在唐梨手里。']);
    expect(body.map(({ text }) => text)).toEqual([
      '出场人物：唐梨', '△唐梨顺着箭头走过走廊，再用钥匙开门。',
      '唐梨（低声）：门开了，她在里面吗？', '△门禁屏幕显示 08:35，报警次数为 3,000。',
    ]);
  });

  it('does not guess at an ambiguous split or remove an explicit Chinese comma', () => {
    expect(() => parseSceneBody(['出场人物：无', '△墙上的箭,头指向北侧。'], 'SHORT_DRAMA'))
      .toThrow('英文逗号疑似切开了「箭头」');
    const body = parseSceneBody(['出场人物：无', '△走廊灯亮了，可门还关着。'], 'SHORT_DRAMA');
    expect(body[1]?.text).toBe('△走廊灯亮了，可门还关着。');
    expect(parseSceneBody(['阿宁抬头,门口响了。', '阿宁（低声）：谁?'], 'MOVIE')[0]?.text)
      .toBe('阿宁抬头,门口响了。');
  });

  it('adds a missing first-appearance caption at the actual on-screen action', () => {
    const body = renderDraftBody({
      cast: ['阿宁', '老周', '广播员'],
      body: [
        { kind: 'action', text: '穿值班制服的老周推开柜门。' },
        { kind: 'dialogue', speaker: '阿宁', cue: '低声', text: '我帮你撑住门。' },
        { kind: 'vo', speaker: '广播员', cue: '平声', text: '请保持门口畅通。' },
      ],
    }, 'SHORT_DRAMA', new Set());
    expect(body.map(({ text }) => text)).toContain('△穿值班制服的老周推开柜门。〖字幕：老周〗');
    expect(body.map(({ text }) => text)).toContain('△阿宁开口。〖字幕：阿宁〗');
    expect(body.map(({ text }) => text).join()).not.toContain('〖字幕：广播员〗');
  });

  it('keeps a final sound cue separate from spoken dialogue and its cast', () => {
    const body = renderDraftBody({
      body: [
        { kind: 'action', text: '阿宁搭上柜门。' },
        { kind: 'sound', text: '〖VO〗冷藏柜：敲了三下（从柜内）' },
      ],
      cast: ['阿宁', '冷藏柜'],
    }, 'SHORT_DRAMA', new Set(['阿宁']));
    expect(body.map(({ text }) => text)).toEqual([
      '出场人物：阿宁', '△阿宁搭上柜门。', '〖VO〗冷藏柜，敲了三下，从柜内',
    ]);
  });

  it('does not list a character from a prior scene who is absent from this scene', () => {
    const body = renderDraftBody({
      cast: ['阿宁', '老周'],
      body: [
        { kind: 'action', text: '阿宁把钥匙插进机柜的锁孔。' },
        { kind: 'dialogue', speaker: '阿宁', cue: '低声', text: '锁芯转动了。' },
      ],
    }, 'SHORT_DRAMA', new Set(['阿宁', '老周']));
    expect(body[0]?.text).toBe('出场人物：阿宁');
  });

  it('keeps one first-appearance subtitle when the model repeats it in later scenes', () => {
    const body = renderDraftBody({
      body: [
        { kind: 'action', text: '阿宁〖字幕：阿宁/修表人〗按住车票。' },
        { kind: 'dialogue', speaker: '阿宁', cue: '低声', text: '车还没到。' },
      ],
    }, 'SHORT_DRAMA', new Set(['阿宁']));
    expect(body[1]?.text).toBe('△阿宁按住车票。');
  });

  it.each([
    [1, '△阿宁心里不知道票从哪来。'],
    [1, '阿宁摊开车票。'],
    [2, '△老周递出钥匙。'],
    [3, '陌生人（低声）：别开门。'],
    [4, '〖VO〗广播员（OS）：不要上车。'],
    [6, '未完待续'],
  ])('rejects a malformed short-drama line at %s before writing', (index, line) => {
    const broken = [...short];
    broken[index] = line;
    expect(() => parseSceneBody(broken, 'SHORT_DRAMA')).toThrow();
  });
});
