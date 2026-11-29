import { describe, it, expect } from 'vitest';
import { testOnlyPngHeightGrid, type TestOnlyPngCalibration } from './png-height-grid';
const decoded = {
  width: 2,
  height: 2,
  bitDepth: 16 as const,
  sourceFormat: 'png-gray16-be' as const,
  samples: new Uint16Array([0, 1, 256, 65535]),
};
const calibration: TestOnlyPngCalibration = {
  TEST_ONLY: true,
  heightSemantics: 'terrain-local-relative-to-grid-origin',
  heightScale: 0.25,
  heightOffset: -5,
  spacingX: 2,
  spacingZ: 3,
  origin: [4, 7, 9],
  rowDirection: 'positive-z',
};
describe('explicit TEST_ONLY PNG height calibration', () => {
  it('applies height mapping once, keeps grid origin separate and preserves input', () => {
    const grid = testOnlyPngHeightGrid(decoded, calibration);
    expect(grid.samples).toEqual(new Float32Array([-5, -4.75, 59, 16378.75]));
    expect(grid.origin).toEqual([4, 7, 9]);
    expect(grid.spacingX).toBe(2);
    expect(grid.spacingZ).toBe(3);
    expect(decoded.samples).toEqual(new Uint16Array([0, 1, 256, 65535]));
  });
  it('reverses explicit negative Z source rows and adjusts first grid origin without flipping winding', () => {
    const grid = testOnlyPngHeightGrid(decoded, { ...calibration, rowDirection: 'negative-z' });
    expect(grid.origin).toEqual([4, 7, 6]);
    expect(grid.samples).toEqual(new Float32Array([59, 16378.75, -5, -4.75]));
  });
  it.each([
    { TEST_ONLY: false },
    { heightScale: undefined },
    { heightScale: Infinity },
    { heightOffset: NaN },
    { spacingX: 0 },
    { origin: [0, NaN, 0] },
    { rowDirection: undefined },
    { heightSemantics: 'map-absolute' },
  ])('rejects missing/invalid/ambiguous metadata %j', (changes) => {
    expect(() =>
      testOnlyPngHeightGrid(decoded, {
        ...calibration,
        ...changes,
      } as unknown as TestOnlyPngCalibration),
    ).toThrow();
  });
});
