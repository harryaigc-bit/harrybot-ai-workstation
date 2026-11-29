import { describe, expect, it } from 'vitest';
import { COMFYUI_ERROR_CODES, ALL_ERROR_CODES, isHairuiboErrorCode } from './index';

describe('COMFYUI_ERROR_CODES', () => {
  it('use the CFY module short code, are registered and never collide', () => {
    const codes = Object.values(COMFYUI_ERROR_CODES);
    for (const code of codes) {
      expect(code).toMatch(/^HAIRUIBO_CFY_E_\d{4}$/u);
      expect(isHairuiboErrorCode(code)).toBe(true);
    }
    const all = Object.values(ALL_ERROR_CODES);
    expect(new Set(all).size).toBe(all.length);
  });
});
