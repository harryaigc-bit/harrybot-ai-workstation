import { describe, expect, it } from 'vitest';
import { EXECUTION_ERROR_CODES, ALL_ERROR_CODES, isHairuiboErrorCode } from './index';

describe('EXECUTION_ERROR_CODES', () => {
  it('use the EXE module short code, are registered and never collide', () => {
    const codes = Object.values(EXECUTION_ERROR_CODES);
    for (const code of codes) {
      expect(code).toMatch(/^HAIRUIBO_EXE_E_\d{4}$/u);
      expect(isHairuiboErrorCode(code)).toBe(true);
    }
    const all = Object.values(ALL_ERROR_CODES);
    expect(new Set(all).size).toBe(all.length);
  });
});
