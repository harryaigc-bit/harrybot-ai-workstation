import { describe, it, expect } from 'vitest';
import { assertDefined } from './assert-defined';

describe('assertDefined', () => {
  it('returns the value unchanged when it is present (identity on the happy path)', () => {
    const obj = { id: 'x' };
    expect(assertDefined(obj, 'missing')).toBe(obj);
    expect(assertDefined(0, 'missing')).toBe(0);
    expect(assertDefined('', 'missing')).toBe('');
    expect(assertDefined(false, 'missing')).toBe(false);
  });

  it('narrows nullable types without changing runtime values', () => {
    const value: string | null = Math.random() > 1 ? null : 'present';
    const narrowed: string = assertDefined(value, 'should be present');
    expect(narrowed).toBe('present');
  });

  it('throws an Error with the supplied message when null', () => {
    expect(() => assertDefined(null, 'must exist')).toThrowError('must exist');
  });

  it('throws an Error with the supplied message when undefined', () => {
    expect(() => assertDefined(undefined, 'must exist')).toThrowError('must exist');
  });
});
