import { describe, expect, it } from 'vitest';
import {
  actFromResponse,
  actsFromResponse,
  charactersFromResponse,
  referencesFromResponse,
  scenesFromResponse,
  storyFromResponse,
} from './legacy-story-shapes';

const story = { id: 's-1', title: '雾港纪事', logline: null };
const act = { id: 'a-1', storyId: 's-1', title: '第一幕' };
const scene = { id: 'c-1', sequenceId: 'q-1', title: '场 1' };

describe('legacy story response shapes', () => {
  it('reads a wrapped entity and the declared bare entity', () => {
    expect(storyFromResponse({ story }).title).toBe('雾港纪事');
    expect(storyFromResponse(story).id).toBe('s-1');
    expect(actFromResponse({ act }).id).toBe('a-1');
    expect(actFromResponse(act).storyId).toBe('s-1');
  });

  it('reads lists as { records, total } and as the declared { <key>, total }', () => {
    expect(actsFromResponse({ records: [act], total: 1 })).toHaveLength(1);
    expect(actsFromResponse({ acts: [act], total: 1 })).toHaveLength(1);
    expect(scenesFromResponse({ records: [scene, scene], total: 2 })).toHaveLength(2);
  });

  it('reads the character list nested under characters', () => {
    const character = { id: 'ch-1', name: '林见月' };
    expect(
      charactersFromResponse({ characters: { records: [character], total: 1 } })[0]?.name,
    ).toBe('林见月');
    expect(charactersFromResponse({ characters: [character] })).toHaveLength(1);
    expect(referencesFromResponse({ records: [], total: 0 })).toEqual([]);
  });

  it('refuses anything that is not what it claims to be', () => {
    expect(() => storyFromResponse(null)).toThrow('无法读取故事数据');
    expect(() => storyFromResponse({ story: { title: 'x' } })).toThrow('无法读取故事数据');
    expect(() => actFromResponse([act])).toThrow('无法读取幕数据');
    expect(() => actsFromResponse({ nothing: true })).toThrow('无法读取幕列表');
    expect(() => actsFromResponse({ records: [act, { id: 'broken' }] })).toThrow('无法读取幕列表');
  });
});
