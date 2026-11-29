import { expect, it } from 'vitest';
import {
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
