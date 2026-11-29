import { describe, expect, it } from 'vitest';
import type { PromptWorkspaceDraft } from '@hairuibo/ipc-contracts';
import { mentionTargets, selectBalancedMentionTargets } from './mention';

function baseDraft(): PromptWorkspaceDraft {
  return {
    configuration: {
      creativeProfile: 'MOVIE',
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode: 't2v',
      targetModel: 'minimax_h3',
      modelVersion: 'h3',
      outputMode: 'hairuibo_native_h3',
    },
    input: { kind: 'NATURAL_LANGUAGE', text: '' },
    controls: {},
    selection: { characters: [], assets: [] },
    assetSelections: [],
    materialPlacements: [],
  };
}

describe('mention indexing & balanced menu sampling', () => {
  it('indexes workEntries (SCENE, PROP, COSTUME) alongside characters, scenes, locations, and images', () => {
    const targets = mentionTargets(baseDraft(), 1, {
      characters: [{ id: 'c-1', label: '林知夏' }],
      scenes: [{ id: 's-1', label: '第一场' }],
      locations: [{ id: 'l-1', label: '雨夜码头' }],
      workEntries: [
        { id: 'w-1', label: '废弃货仓', libraryKey: 'SCENE' },
        { id: 'w-2', label: '银壳怀表', libraryKey: 'PROP' },
        { id: 'w-3', label: '黑色风衣', libraryKey: 'COSTUME' },
      ],
    });
    expect(targets.map((t) => `${t.group} · ${t.label}`)).toEqual([
      '参考图片 · 图片1',
      '角色 · 林知夏',
      '场景 · 第一场',
      '地点 · 雨夜码头',
      '场景库 · 废弃货仓',
      '道具 · 银壳怀表',
      '服装 · 黑色风衣',
    ]);
  });

  it('keeps props, costumes, scenes, and locations visible even when 40+ characters exist', () => {
    const characters = Array.from({ length: 42 }, (_, idx) => ({
      id: `char-${idx}`,
      label: `角色${idx + 1}`,
    }));
    const targets = mentionTargets(baseDraft(), 2, {
      characters,
      scenes: [{ id: 'sc-1', label: '第2场 码头夜战' }],
      locations: [{ id: 'loc-1', label: '旧船坞' }],
      workEntries: [
        { id: 'w-prop', label: '青铜古剑', libraryKey: 'PROP' },
        { id: 'w-costume', label: '湿透风衣', libraryKey: 'COSTUME' },
      ],
    });
    const visible = selectBalancedMentionTargets(targets, 36, 6);
    expect(visible.length).toBeLessThanOrEqual(36);
    expect(visible.some((t) => t.group === '角色')).toBe(true);
    expect(visible.some((t) => t.group === '场景' && t.label === '第2场 码头夜战')).toBe(true);
    expect(visible.some((t) => t.group === '地点' && t.label === '旧船坞')).toBe(true);
    expect(visible.some((t) => t.group === '道具' && t.label === '青铜古剑')).toBe(true);
    expect(visible.some((t) => t.group === '服装' && t.label === '湿透风衣')).toBe(true);
  });
});
