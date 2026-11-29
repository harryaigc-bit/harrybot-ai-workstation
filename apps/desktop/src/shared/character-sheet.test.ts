import { expect, it } from 'vitest';
import { pixelSheetRegions, SHEET_REGIONS, SHEET_VIEWS } from './character-sheet';
it('partitions one master into four ordered pixel regions without seams or overlap after rounding', () => {
  for (const width of [1024, 1448, 1536, 2048, 4096]) {
    const r = pixelSheetRegions(width, 1086);
    expect(SHEET_VIEWS.reduce((n, k) => n + r[k].width, 0)).toBe(width);
    expect(r.front.x).toBe(r.closeup.width);
    expect(r.back.x + r.back.width).toBe(width);
    expect(r.front.height).toBe(1086);
  }
});
it('rejects invalid or overlapping crop rectangles instead of silently cutting a different region', () => {
  expect(() =>
    pixelSheetRegions(1536, 1024, {
      ...SHEET_REGIONS,
      front: { x: -0.1, y: 0, width: 0.3, height: 1 },
    }),
  ).toThrow();
  expect(() =>
    pixelSheetRegions(1536, 1024, {
      ...SHEET_REGIONS,
      front: { x: 0, y: 0, width: 0.5, height: 1 },
    }),
  ).toThrow();
});
