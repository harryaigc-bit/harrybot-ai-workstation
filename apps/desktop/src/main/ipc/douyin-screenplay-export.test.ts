import { expect, it } from 'vitest';
import type { OutlineTree } from '@hairuibo/story-engine';
import { renderDouyinSubmission } from './douyin-screenplay-export';

const outline: OutlineTree = {
  storyId: 'story', storyTitle: '雨夜',
  acts: [
    { id: 'ep1', title: '上集', sortOrder: 0, sequences: [
      { id: 'seq1', title: '', sortOrder: 0, scenes: [
        { id: 'scene1', title: '旧茶馆', location: '旧茶馆', timeOfDay: '夜内', beats: [], sortOrder: 0 },
      ] },
    ] },
    { id: 'ep2', title: '下集', sortOrder: 1, sequences: [
      { id: 'seq2', title: '', sortOrder: 0, scenes: [
        { id: 'scene2', title: '码头', location: '码头', timeOfDay: '日外', beats: [], sortOrder: 0 },
      ] },
    ] },
  ],
};

type Block = Parameters<typeof renderDouyinSubmission>[0][number];
const blocks = (items: readonly [Block['type'], string, string?][]): Block[] =>
  items.map(([type,text,sceneId],index) => ({ type,text,sceneId:sceneId ?? null,index }));

it('exports public episode headings, cast and narrative with technical annotations removed', () => {
  const draft = blocks([
    ['ACTION','第1集'],
    ['SCENE_HEADING','INT. 旧茶馆 - NIGHT','scene1'],
    ['NOTE','出场人物：阿宁，掌柜。','scene1'],
    ['ACTION','场景需求：灯光靠左','scene1'],
    ['ACTION','道具需求：封蜡信封','scene1'],
    ['SHOT','分镜号：01 · 4 秒','scene1'],
    ['ACTION','【镜头特写】△ 阿宁扯下封条【字幕：阿宁】','scene1'],
    ['CHARACTER','阿宁','scene1'],
    ['PARENTHETICAL','（低声OS，镜头推近）','scene1'],
    ['DIALOGUE','坏消息：锁还没开。','scene1'],
    ['ACTION','【VO】系统（简短）：已解锁。','scene1'],
    ['ACTION','【VO】门响','scene1'],
    ['NOTE','未完待续','scene1'],
    ['SCENE_HEADING','码头日外','scene2'],
    ['ACTION','△ 掌柜拾起碎纸。','scene2'],
    ['ACTION','（本集完）','scene2'],
  ]);
  const snapshot = structuredClone(draft);
  const result = renderDouyinSubmission(draft, outline, (sceneId) => sceneId === 'scene2' ? ['掌柜'] : []);
  expect(result).toBe([
    '第一集',
    ['1-1旧茶馆夜内','出场人物：阿宁，掌柜，系统','〖镜头特写〗△阿宁扯下封条〖字幕：阿宁〗',
     '阿宁（低声OS）：坏消息：锁还没开。','〖VO〗系统（简短）：已解锁。','〖VO〗门响'].join('\n'),
    '（本集完）',
    '第二集',
    '2-1码头日外\n出场人物：掌柜\n△掌柜拾起碎纸。',
    '（本集完）',
  ].join('\n\n'));
  expect(draft).toEqual(snapshot);
});

it('supports earlier imported scripts with episode numbers written into the body', () => {
  const draft = blocks([
    ['ACTION','EP10\n10-2楼梯间日内\n甲（OS）：她到了。\n（本集完）'],
  ]);
  expect(renderDouyinSubmission(draft,{...outline,acts:[]})).toBe(
    '第十集\n\n10-2楼梯间日内\n出场人物：甲\n甲（OS）：她到了。\n\n（本集完）',
  );
});

it('identifies incomplete scene headings and unassigned OS by episode and scene', () => {
  expect(() => renderDouyinSubmission(blocks([
    ['SCENE_HEADING','1-2码头'], ['ACTION','△关门。'],
  ]), {...outline,acts:[]})).toThrow('第 1 集第 2 场');
  expect(() => renderDouyinSubmission(blocks([
    ['SCENE_HEADING','1-2码头日外'], ['ACTION','〖OS〗门锁上了。'],
  ]), {...outline,acts:[]})).toThrow('未指定人物的 OS');
});
