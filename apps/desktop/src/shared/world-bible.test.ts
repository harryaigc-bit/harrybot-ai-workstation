import { describe, expect, it } from 'vitest';
import {
  WORLD_SECTIONS,
  WORLD_BIBLE_PREFIX,
  encodeWorldSection,
  decodeWorldSection,
  validateWorldSection,
} from './world-bible';

describe('world writing specification', () => {
  const section = WORLD_SECTIONS[0]!;
  const subtype = WORLD_BIBLE_PREFIX + section.id;
  it('round-trips multilingual text and paragraphs without treating them as executable instructions', () => {
    const fields = { era: '2026年，秋。\nDay 1', scope: '旧城 / courtyard', history: '过去的事件' };
    expect(decodeWorldSection(encodeWorldSection(section, fields), section).fields).toEqual(fields);
  });
  it('allows incomplete drafts and checks required facts before canon promotion', () => {
    const body = encodeWorldSection(section, { era: '当代' });
    expect(() => validateWorldSection('SETTING', subtype, body, 'DRAFT')).not.toThrow();
    expect(() => validateWorldSection('SETTING', subtype, body, 'CANONICAL')).toThrow(
      '地域与活动范围',
    );
  });
  it('rejects wrong categories, unknown keys and non-text fields', () => {
    expect(() =>
      validateWorldSection('RULE', subtype, encodeWorldSection(section, {}), 'DRAFT'),
    ).toThrow();
    const body = (fields: unknown): string =>
      JSON.stringify({ format: 'hairuibo.world-bible/v1', sectionId: section.id, fields });
    expect(() => decodeWorldSection(body({ era: 123 }), section)).toThrow();
    expect(() => decodeWorldSection(body({ invented: 'x' }), section)).toThrow('未定义');
  });
  it('keeps legacy text outside the reserved structured-setting namespace', () => {
    expect(() =>
      validateWorldSection('SETTING', '历史', '旧的文字原样保留', 'CANONICAL'),
    ).not.toThrow();
    expect(() => validateWorldSection('SETTING', 'world-bible:unknown', '{}', 'DRAFT')).toThrow();
  });
});
