import { describe, expect, it } from 'vitest';
import type { ScriptBlock } from '@hairuibo/screenplay-engine';
import { OllamaClient } from './ollama-client';
import {
  assertFreshShortDramaActions, assertFreshShortDramaDialogue, lastShortDramaActions,
  planShortDramaSceneBriefs, savedShortDramaState, shortDramaEndState, shortDramaSceneMetadata,
} from './ollama-short-drama-continuity';

describe('Ollama short-drama continuation', () => {
  const block = (type: ScriptBlock['type'], text: string) => ({ type, text });

  it('rejects a copied line after changes in speaker, performance cues, punctuation or surrounding sentences', () => {
    const previous = [block('DIALOGUE', '阿宁（低声）：明天的车票里藏着最后一把钥匙。')];
    for (const text of [
      '老周（惊讶）：明天的车票里藏着最后一把钥匙！',
      '〖VO〗广播员（平声）：提醒一句，明天的车票里藏着最后一把钥匙。请立即离开。',
      '阿宁（抬头OS）：是的明天的车票里藏着最后一把钥匙。',
    ]) {
      expect(() => assertFreshShortDramaDialogue([block('DIALOGUE', text)], previous)).toThrow('复用了别场对白');
    }
  });

  it('allows new dialogue about the same prop and short natural responses', () => {
    const previous = [block('DIALOGUE', '钥匙是我从车票夹层里取出来的。'), block('DIALOGUE', '走！')];
    expect(() => assertFreshShortDramaDialogue([
      block('DIALOGUE', '阿宁（扭动锁孔）：钥匙卡住了。'),
      block('DIALOGUE', '阿宁（压低声音）：走。'),
    ], previous)).not.toThrow();
  });

  it('rejects replayed stage action across scenes, independent of first-appearance captions', () => {
    const past = [block('ACTION', '△灰围巾的阿宁〖字幕：阿宁/调查员〗将黄铜钥匙塞进外套口袋。')];
    expect(() => assertFreshShortDramaActions([
      block('ACTION', '△灰围巾的阿宁将黄铜钥匙塞进外套口袋！'),
    ], past)).toThrow('重演了已经发生的动作');
    expect(() => assertFreshShortDramaActions([
      block('ACTION', '△阿宁用黄铜钥匙转动闸门的锁。'),
    ], past)).not.toThrow();
  });

  it('checks that the planning response names every selected scene before drafting', async () => {
    const replies = [
      { style: '对白短', scenes: [{ number: '1-2', direction: '误把第三场结尾放到第二场' }] },
      { style: '对白短', scenes: [
        { number: '1-1', direction: '只找到钥匙' }, { number: '1-2', direction: '用钥匙开门' },
      ] },
    ];
    const client = new OllamaClient(async () => ({
      message: { content: JSON.stringify(replies.shift()) },
    }));
    const result = await planShortDramaSceneBriefs(client, 'qwen3:8b', '写完第一集', [
      { number: '1-1', title: '锅炉房', summary: '找到钥匙', purpose: null },
      { number: '1-2', title: '闸门', summary: '打开闸门', purpose: null },
    ], new AbortController().signal);
    expect([...result.directions]).toEqual([['1-1', '只找到钥匙'], ['1-2', '用钥匙开门']]);
    expect(replies).toHaveLength(0);
  });

  it('does not carry an absent actor into the next scene from the model summary', () => {
    const body = [
      block('NOTE', '出场人物：唐梨'),
      block('ACTION', '△唐梨将手搭在柜门上。'),
      block('DIALOGUE', '唐梨（低声）：赵姨，你在哪？'),
    ];
    expect(shortDramaEndState('唐梨正要打开柜门，赵姨的背影从窗前掠过。', body, new Set(['唐梨', '赵姨'])))
      .toBe('唐梨正要打开柜门。');
    expect(shortDramaEndState('赵姨的背影从窗前掠过。', body, new Set(['唐梨', '赵姨'])))
      .toBe('唐梨将手搭在柜门上。');
  });

  it('uses a saved state only while its associated screenplay still matches and keeps dialogue out of action context', () => {
    const original = [
      block('SCENE_HEADING', '1-1售票厅夜内'),
      block('ACTION', '△阿宁〖字幕：阿宁/修表人〗把钥匙装进口袋。'),
      block('DIALOGUE', '阿宁（低声）：这句话已经说过。'),
      block('ACTION', '老周（低声）：这行旧对白也分在动作里。'),
      block('ACTION', '△铁门在老周身后合上。'),
    ];
    const state = '阿宁带钥匙离开，老周留在关上的铁门后。';
    const saved = original.map((entry, index) => ({
      ...entry, metadataJson: index === 0 ? shortDramaSceneMetadata(state, original) : null,
    })) as ScriptBlock[];
    expect(savedShortDramaState(saved)).toBe(state);
    expect(lastShortDramaActions(saved)).toEqual(['阿宁把钥匙装进口袋。', '铁门在老周身后合上。']);
    const edited = saved.map((entry, index) => index === 1 ? { ...entry, text: '△阿宁把钥匙递给老周。' } : entry);
    expect(savedShortDramaState(edited)).toBeUndefined();
    expect(savedShortDramaState([{ ...saved[0]!, metadataJson: '{"unused": true}' }])).toBeUndefined();
  });
});
