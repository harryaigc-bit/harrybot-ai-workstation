import { describe, expect, it } from 'vitest';
import {
  characterTagMetaFromMetadata,
  formatCharacterTagSummary,
  inferCharacterTagTier,
  normalizeCharacterTagMeta,
  resolveCharacterTags,
  splitLegacyRoleLabel,
  tierSortWeight,
  withCharacterTagMeta,
} from './character-tags';

describe('character-tags helpers', () => {
  it('infers tiers for protagonist and ensemble labels', () => {
    expect(inferCharacterTagTier('男主')).toBe('LEAD');
    expect(inferCharacterTagTier('核心')).toBe('LEAD');
    expect(inferCharacterTagTier('核心群像 / 房东大厨')).toBe('LEAD');
    expect(inferCharacterTagTier('男二')).toBe('MAIN');
    expect(inferCharacterTagTier('反派 · 医生')).toBe('MAIN');
    expect(inferCharacterTagTier('配角')).toBe('SUPPORT');
    expect(inferCharacterTagTier('客串')).toBe('MINOR');
    expect(inferCharacterTagTier('神秘过客')).toBeNull();
  });

  it('splits legacy compound role labels while preserving normal ones', () => {
    expect(splitLegacyRoleLabel('核心群像 / 退伍修表匠')).toEqual({
      roleText: '核心',
      identity: '退伍修表匠',
      tier: 'LEAD',
    });
    expect(splitLegacyRoleLabel('反派 · 医生')).toEqual({
      roleText: '反派',
      identity: '医生',
      tier: 'MAIN',
    });
    expect(splitLegacyRoleLabel('核心')).toBeNull();
  });

  it('round-trips characterTags inside metadata without clobbering existing keys', () => {
    const existing = JSON.stringify({
      appearanceNotes: '淋雨湿透',
      sceneLooks: [{ scriptId: '00000000-0000-0000-0000-000000000001', headingBlockId: '00000000-0000-0000-0000-000000000002' }],
      characterBehaviors: [{ id: 'b1', name: '瘸腿走路' }],
    });
    const updated = withCharacterTagMeta(existing, {
      tier: 'LEAD',
      group: '栖霞里19号',
      traits: ['守护者', '守护者', '沉默寡言', '外冷内热', '重情义', '老派', '第6个会被裁剪'],
    });
    const parsed = JSON.parse(updated) as Record<string, unknown>;
    expect(parsed['appearanceNotes']).toBe('淋雨湿透');
    expect(parsed['sceneLooks']).toHaveLength(1);
    expect(parsed['characterBehaviors']).toHaveLength(1);
    expect(characterTagMetaFromMetadata(updated)).toEqual({
      tier: 'LEAD',
      group: '栖霞里19号',
      traits: ['守护者', '沉默寡言', '外冷内热', '重情义', '老派'],
    });

    const cleared = withCharacterTagMeta(updated, null);
    expect(characterTagMetaFromMetadata(cleared)).toBeNull();
    expect(JSON.parse(cleared)).toHaveProperty('characterBehaviors');
  });

  it('allows group or traits even when tier is unset and rejects empty metadata object', () => {
    expect(normalizeCharacterTagMeta({ tier: null, group: '   ', traits: [] })).toBeNull();
    expect(normalizeCharacterTagMeta({ tier: null, group: '乐团线', traits: [] })).toEqual({
      tier: null,
      group: '乐团线',
      traits: [],
    });
  });

  it('resolves summary, legacySplit visibility, and sort weights cleanly', () => {
    const resolved = resolveCharacterTags({
      roleLabel: '核心',
      identity: '退伍修表匠',
      tagMeta: { tier: 'LEAD', group: '栖霞里19号', traits: ['守护者', '沉默寡言'] },
    });
    expect(resolved.tier).toBe('LEAD');
    expect(resolved.tierLabel).toBe('核心领衔');
    expect(resolved.legacySplit).toBeNull();
    expect(formatCharacterTagSummary(resolved)).toBe(
      '核心 · 退伍修表匠 · 阵营：栖霞里19号 · 守护者、沉默寡言',
    );

    const legacy = resolveCharacterTags({ roleLabel: '核心群像 / 落魄编剧' });
    expect(legacy.tier).toBe('LEAD');
    expect(legacy.legacySplit?.identity).toBe('落魄编剧');

    expect(tierSortWeight('LEAD')).toBeLessThan(tierSortWeight('MAIN'));
    expect(tierSortWeight('MAIN')).toBeLessThan(tierSortWeight('SUPPORT'));
    expect(tierSortWeight('SUPPORT')).toBeLessThan(tierSortWeight('MINOR'));
    expect(tierSortWeight('MINOR')).toBeLessThan(tierSortWeight(null));
  });

  it('shows a duplicated long legacy identity only once as the identity', () => {
    expect(resolveCharacterTags({ roleLabel: '前遗产清算师', identity: '前遗产清算师' }))
      .toMatchObject({ roleLabel: null, identity: '前遗产清算师' });
    expect(resolveCharacterTags({ roleLabel: '核心', identity: '核心' }).roleLabel).toBe('核心');
  });
});
