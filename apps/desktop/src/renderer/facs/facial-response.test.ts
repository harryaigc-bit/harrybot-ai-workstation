import { describe, expect, it } from 'vitest';
import { DEFAULT_FACIAL_SIMULATION, resolveFacialResponse } from './facial-response';

const values = (smile: number) => ({
  AU12: { left: smile, right: smile },
  AU6: { left: 0, right: 0 },
  AU7: { left: 0, right: 0 },
});
describe('physiological response without editing canonical input', () => {
  it('defaults to natural smile/eye coupling with symmetric input staying exactly symmetric', () => {
    const authored = values(1);
    const result = resolveFacialResponse(
      authored,
      new Set(['AU12']),
      new Set(['AU12']),
      DEFAULT_FACIAL_SIMULATION,
    );
    expect(result['AU12']).toEqual({ left: 1, right: 1 });
    expect(result['AU6']).toEqual({ left: 0.45, right: 0.45 });
    expect(result['AU7']).toEqual({ left: 0.35, right: 0.35 });
    expect(authored).toEqual(values(1));
    expect(
      resolveFacialResponse(
        authored,
        new Set(['AU12']),
        new Set(['AU12']),
        DEFAULT_FACIAL_SIMULATION,
      ),
    ).toEqual(result);
  });
  it('keeps the deterministic 6% micro-asymmetry as an opt-in (symmetry unlocked)', () => {
    const result = resolveFacialResponse(values(1), new Set(['AU12']), new Set(['AU12']), {
      ...DEFAULT_FACIAL_SIMULATION,
      symmetryLocked: false,
    });
    expect(result['AU12']).toEqual({ left: 1, right: 0.94 });
    expect(result['AU6']).toEqual({ left: 0.45, right: 0.45 * 0.94 });
    expect(result['AU7']).toEqual({ left: 0.35 * 0.94, right: 0.35 });
  });
  it('starts continuously after 30%, respects muted/explicit zero and keeps unilateral intent', () => {
    const options = { secondaryCoupling: true, symmetryLocked: true };
    expect(resolveFacialResponse(values(0.3), new Set(), new Set(), options)['AU6']!.left).toBe(0);
    expect(
      resolveFacialResponse(values(0.30001), new Set(), new Set(), options)['AU6']!.left,
    ).toBeLessThan(1e-7);
    const authored = { ...values(1), AU12: { left: 1, right: 0 } };
    const result = resolveFacialResponse(authored, new Set(['AU6']), new Set(), options);
    expect(result['AU6']).toEqual({ left: 0, right: 0 });
    expect(result['AU7']).toEqual({ left: 0.35, right: 0 });
  });
  it('disables secondary coupling while preserving mandatory tension mapping', () => {
    const authored = values(0.7);
    expect(
      resolveFacialResponse(authored, new Set(), new Set(['AU12']), {
        secondaryCoupling: false,
        symmetryLocked: true,
      }),
    ).toEqual({ ...authored, AU12: { left: 0.7839999999999999, right: 0.7839999999999999 } });
  });

  it('drives realistic secondary anatomical co-activations and honors onset/explicit overrides', () => {
    const blank = () => ({ left: 0, right: 0 });
    const authored = {
      AU2: { left: 1, right: 1 },
      AU4: { left: 1, right: 1 },
      AU5: blank(),
      AU6: { left: 0, right: 1 },
      AU7: blank(),
      AU9: { left: 1, right: 0 },
      AU10: blank(),
      AU15: { left: 1, right: 1 },
      AU17: blank(),
      AU25: blank(),
      AU27: { left: 1, right: 1 },
    };
    const result = resolveFacialResponse(
      authored,
      new Set(['AU2', 'AU4', 'AU9', 'AU15', 'AU27']),
      new Set(['AU2', 'AU4', 'AU15', 'AU27']),
      DEFAULT_FACIAL_SIMULATION,
    );
    expect(result['AU7']!.left).toBeCloseTo(0.3, 6);
    expect(result['AU7']!.right).toBeCloseTo(0.38, 6);
    expect(result['AU10']!.left).toBeCloseTo(0.42, 6);
    expect(result['AU10']!.right).toBe(0);
    expect(result['AU17']!.left).toBeCloseTo(0.32, 6);
    expect(result['AU5']!.left).toBeCloseTo(0.26, 6);
    expect(result['AU25']!.left).toBeCloseTo(0.22, 6);

    const low = resolveFacialResponse(
      { AU4: { left: 0.35, right: 0.35 }, AU7: blank(), AU9: blank() },
      new Set(['AU4']),
      new Set(['AU4']),
      DEFAULT_FACIAL_SIMULATION,
    );
    expect(low['AU7']!.left).toBe(0);
    expect(low['AU9']!.left).toBe(0);

    const frownOnly = resolveFacialResponse(
      { AU4: { left: 1, right: 1 }, AU7: blank(), AU9: blank() },
      new Set(['AU4']),
      new Set(['AU4']),
      DEFAULT_FACIAL_SIMULATION,
    );
    expect(frownOnly['AU7']!.left).toBeCloseTo(0.16, 6);
    expect(frownOnly['AU9']).toEqual({ left: 0, right: 0 });

    const overridden = resolveFacialResponse(
      { AU4: { left: 1, right: 1 }, AU7: blank(), AU9: blank() },
      new Set(['AU4', 'AU7']),
      new Set(['AU4']),
      DEFAULT_FACIAL_SIMULATION,
    );
    expect(overridden['AU7']).toEqual({ left: 0, right: 0 });
    expect(overridden['AU9']).toEqual({ left: 0, right: 0 });
  });
});
