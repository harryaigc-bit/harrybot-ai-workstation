import { describe, expect, it } from 'vitest';
import { readAge } from './CharacterLifeline';

describe('readAge (成长时间线定位)', () => {
  it('reads Arabic and Chinese ages, marking 多/来 as approximate', () => {
    expect(readAge(['29岁'], null)).toEqual({ age: 29, approx: false });
    expect(readAge(['七十多岁'], null)).toEqual({ age: 70, approx: true });
    expect(readAge(['十八岁 · 高考'], null)).toEqual({ age: 18, approx: false });
    expect(readAge(['二十五岁'], null)).toEqual({ age: 25, approx: false });
  });
  it('turns a year into an age only when the birth year is known', () => {
    expect(readAge(['1998年 毕业'], 1980)).toEqual({ age: 18, approx: false });
    expect(readAge(['1998年 毕业'], null)).toBeNull();
  });
  it('places birth and life-stage words approximately and skips unreadable labels', () => {
    expect(readAge(['出生'], null)).toEqual({ age: 0, approx: true });
    expect(readAge([null, '童年的雨夜'], null)?.approx).toBe(true);
    expect(readAge(['默认状态', '雨夜外套'], null)).toBeNull();
  });
  it('uses the first readable label in priority order', () => {
    expect(readAge(['', '45岁', '少年'], null)).toEqual({ age: 45, approx: false });
  });
});
