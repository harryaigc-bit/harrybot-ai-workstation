import { expect, it } from 'vitest';
import {
  countPerformableSceneChars,
  estimatePerformableSceneSeconds,
  parseSceneEstimatedDurationSeconds,
  parseSceneOrdinal,
  promptScriptScenes,
} from './script-scenes';
it('selects authored scene ranges, ignores empty outline stubs and does not mutate block order or bindings', () => {
  const blocks = [
    { id: 'stub', index: 0, type: 'SCENE_HEADING', text: '1 空场头', sceneId: 'outline-scene' },
    { id: 'a', index: 1, type: 'SCENE_HEADING', text: '第1场 天井 预计时长：8分钟', sceneId: null },
    { id: 'b', index: 2, type: 'ACTION', text: '林舟收起手机。', sceneId: null },
    { id: 'c', index: 3, type: 'SCENE_HEADING', text: '第2场 车站', sceneId: null },
    { id: 'd', index: 4, type: 'DIALOGUE', text: '末班车还没来。', sceneId: null },
  ];
  const unordered = [...blocks].reverse();
  const before = structuredClone(unordered);
  const scenes = promptScriptScenes(unordered);
  expect(scenes.map((scene) => scene.headingBlockId)).toEqual(['a', 'c']);
  expect(scenes[0]?.text).toBe('第1场 天井 预计时长：8分钟\n林舟收起手机。');
  expect(scenes[0]?.estimatedDurationSeconds).toBe(480);
  expect(scenes[0]?.sceneNumber).toBe(1);
  expect(scenes[1]?.blockIds).toEqual(['c', 'd']);
  expect(scenes[1]?.estimatedDurationSeconds).toBeNull();
  expect(scenes[1]?.sceneNumber).toBe(2);
  expect(unordered).toEqual(before);
});
it('parses diverse Chinese/English estimated scene durations and ordinals', () => {
  expect(
    parseSceneEstimatedDurationSeconds('第1场 外/内景 栖霞里老街 预计时长：8分钟'),
  ).toBe(480);
  expect(parseSceneEstimatedDurationSeconds('第2场 夜 巷口 预计时长: 8分30秒')).toBe(510);
  expect(parseSceneEstimatedDurationSeconds('第3场 日 房间 时长：90秒')).toBe(90);
  expect(parseSceneEstimatedDurationSeconds('第4场 午后 客厅 预计时长：七分钟')).toBe(420);
  expect(parseSceneEstimatedDurationSeconds('第5场 雨夜 码头 1.5分钟')).toBe(90);
  expect(parseSceneEstimatedDurationSeconds('第6场 天台 2m15s')).toBe(135);
  expect(parseSceneEstimatedDurationSeconds('第7场 走廊 无标注')).toBeNull();
  expect(parseSceneOrdinal('第12场 夜 栖霞里')).toBe(12);
  expect(parseSceneOrdinal('第十二场 雨夜')).toBe(12);
  expect(parseSceneOrdinal('第一幕 · 第3场 街头')).toBe(3);
  expect(parseSceneOrdinal('Scene 7: Harbor')).toBe(7);
});
it('estimates performable scene duration ignoring setup blocks and respecting explicit overrides', () => {
  const blocksWithSetup = [
    { id: 'h1', index: 0, type: 'SCENE_HEADING', text: '第1场 废弃钟表店 · 夜', sceneId: null },
    { id: 'n1', index: 1, type: 'NOTE', text: '制作备注：需要冷峻高反差打光', sceneId: null },
    { id: 's1', index: 2, type: 'ACTION', text: '【场景需求】堆满老式座钟的地下室，墙皮剥落，湿冷阴暗。', sceneId: null },
    { id: 's2', index: 3, type: 'ACTION', text: '【道具需求】\n- 停摆的铜壳怀表\n- 生锈的精密镊子', sceneId: null },
    { id: 's3', index: 4, type: 'ACTION', text: '【服装需求】深灰风衣，左袖口磨破。', sceneId: null },
    { id: 's4', index: 5, type: 'ACTION', text: '出场人物：林舟、顾临', sceneId: null },
    { id: 'a1', index: 6, type: 'ACTION', text: '林舟推开木门走近工作台，拿起铜壳怀表对着微弱台灯端详片刻。', sceneId: null },
    { id: 'c1', index: 7, type: 'CHARACTER', text: '林舟', sceneId: null },
    { id: 'd1', index: 8, type: 'DIALOGUE', text: '表快了五分钟，有人动过里面的齿轮。', sceneId: null },
  ];
  const [scene] = promptScriptScenes(blocksWithSetup);
  expect(scene).toBeDefined();
  const perfChars = countPerformableSceneChars(scene!);
  expect(perfChars).toBe(42);
  const movieEst = estimatePerformableSceneSeconds(scene!, { workKind: 'MOVIE' });
  const shortDramaEst = estimatePerformableSceneSeconds(scene!, { workKind: 'SHORT_DRAMA' });
  expect(movieEst).toBe(10);
  expect(shortDramaEst).toBe(10);

  const longerBlocks = [
    ...blocksWithSetup,
    {
      id: 'd2',
      index: 9,
      type: 'DIALOGUE',
      text: '你以为把指针往前拨快就能抹掉昨夜的记录吗，账本上的每一笔签字都还在档案柜里锁着呢，等明天一早审计组推开这扇门，所有人都跑不掉。',
      sceneId: null,
    },
    {
      id: 'a2',
      index: 10,
      type: 'ACTION',
      text: '顾临没有立刻接话，他缓步绕到工作台另一侧，伸手拉开最底层的铁皮抽屉，从一沓发黄的旧票据底下抽出那把铜钥匙，轻轻放在台灯亮圈正中央，随后抬头直视林舟的眼睛。',
      sceneId: null,
    },
  ];
  const [longerScene] = promptScriptScenes(longerBlocks);
  const longerMovie = estimatePerformableSceneSeconds(longerScene!, { workKind: 'MOVIE' });
  const longerDrama = estimatePerformableSceneSeconds(longerScene!, { workKind: 'SHORT_DRAMA' });
  expect(longerMovie).toBe(30);
  expect(longerDrama).toBe(25);
  expect(longerMovie!).toBeGreaterThan(longerDrama!);

  expect(
    estimatePerformableSceneSeconds(scene!, {
      workKind: 'MOVIE',
      storedEstimatedDurationSeconds: 75,
    }),
  ).toBe(75);

  const explicitBlocks = [
    { id: 'h2', index: 0, type: 'SCENE_HEADING', text: '第2场 车站 预计时长：2分钟', sceneId: null },
    ...blocksWithSetup.slice(1),
  ];
  const [explicitScene] = promptScriptScenes(explicitBlocks);
  expect(
    estimatePerformableSceneSeconds(explicitScene!, {
      storedEstimatedDurationSeconds: 75,
    }),
  ).toBe(120);

  const onlySetup = [
    { id: 'h3', index: 0, type: 'SCENE_HEADING', text: '第3场 空布景', sceneId: null },
    { id: 'only1', index: 1, type: 'ACTION', text: '【美术需求】大量陈设说明不应当计入表演时长。', sceneId: null },
  ];
  const [setupScene] = promptScriptScenes(onlySetup);
  expect(countPerformableSceneChars(setupScene!)).toBe(0);
  expect(estimatePerformableSceneSeconds(setupScene!)).toBeNull();
});

it('reads estimated duration when pushed past the 3rd leading NOTE by cast and requirement notes', () => {
  const blocks = [
    { id: 'h', index: 0, type: 'SCENE_HEADING', text: '第4场 夜审', sceneId: 'scene-4' },
    { id: 'n1', index: 1, type: 'NOTE', text: '出场人物：林舟，顾临', sceneId: 'scene-4' },
    { id: 'n2', index: 2, type: 'NOTE', text: '场景需求：审讯室', sceneId: 'scene-4' },
    { id: 'n3', index: 3, type: 'NOTE', text: '道具需求：录音笔', sceneId: 'scene-4' },
    { id: 'n4', index: 4, type: 'NOTE', text: '服装绑定：林舟=深灰风衣', sceneId: 'scene-4' },
    { id: 'n5', index: 5, type: 'NOTE', text: '预计时长：90秒', sceneId: 'scene-4' },
    { id: 'a1', index: 6, type: 'ACTION', text: '林舟按下录音笔开关，盯着桌对面的顾临。', sceneId: 'scene-4' },
  ];
  const [scene] = promptScriptScenes(blocks);
  expect(scene?.estimatedDurationSeconds).toBe(90);
});
