import { expect, it } from 'vitest';
import { isHairuiboErrorCode } from './index';

it('registers the distinct Prompt validation/security/lifecycle error namespace', () => {
  for (let number = 1; number <= 13; number += 1) {
    expect(isHairuiboErrorCode(`HAIRUIBO_PRM_E_${String(number).padStart(4, '0')}`)).toBe(true);
  }
});
