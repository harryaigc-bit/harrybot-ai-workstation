import { describe, expect, it } from 'vitest';
import type { SamplingRecipe } from '@hairuibo/shared-types';
import { recipeHeightGrid } from './production-recipe';
const recipe: SamplingRecipe = {
  recipeSchemaVersion: '1.0.0',
  source: {
    assetId: 'a',
    assetVersionId: 'av',
    sha256: 'a'.repeat(64),
    sizeBytes: 100,
    format: 'PNG',
    bitDepth: 16,
    width: 3,
    height: 2,
  },
  decoder: { id: 'png-gray-lossless', version: '1.0.0', interlace: 'NONE', endianness: 'BIG' },
  grid: {
    sampleSemantics: 'PIXEL_CENTER',
    columns: 3,
    rows: 2,
    spacingX: 2,
    spacingZ: 3,
    horizontalUnit: 'METER',
    origin: { x: 4, z: 10 },
    columnAxis: '+X',
    rowAxis: '+Z',
  },
  elevation: {
    mapping: {
      minElevationMeters: -8,
      maxElevationMeters: 12,
      heightmapMinValue: 0,
      heightmapMaxValue: 65535,
    },
    outputFrame: 'TERRAIN_LOCAL_Y',
    verticalDatum: 'TERRAIN_LOCAL_ZERO',
    placementElevationApplied: false,
  },
  noData: { policy: 'NONE' },
};
const decoded = {
  width: 3,
  height: 2,
  bitDepth: 16 as const,
  sourceFormat: 'png-gray16-be' as const,
  samples: new Uint16Array([0, 1, 256, 32768, 65534, 65535]),
};
describe('approved CR-02a production recipe -> local height grid', () => {
  for (const rowAxis of ['+Z', '-Z'] as const)
    it(`uses exact mapping and explicit ${rowAxis} layout without shifting pixel semantics`, () => {
      const r = { ...recipe, grid: { ...recipe.grid, rowAxis } },
        before = structuredClone(r);
      const grid = recipeHeightGrid(decoded, r);
      expect(grid.origin).toEqual([4, 0, rowAxis === '+Z' ? 10 : 7]);
      expect(grid.spacingX).toBe(2);
      expect(grid.spacingZ).toBe(3);
      const rows = rowAxis === '+Z' ? [0, 1] : [1, 0];
      expect(Array.from(grid.samples)).toEqual(
        rows.flatMap((row) =>
          Array.from(decoded.samples.slice(row * 3, row * 3 + 3), (q) =>
            Math.fround(-8 + (q / 65535) * 20),
          ),
        ),
      );
      expect(r).toEqual(before);
      expect(decoded.samples[1]).toBe(1);
      expect(
        recipeHeightGrid(decoded, { ...r, grid: { ...r.grid, sampleSemantics: 'PIXEL_EDGE' } }),
      ).toEqual(grid);
    });
  it.each([
    { decoder: { ...recipe.decoder, version: 'unknown' } },
    { decoder: { ...recipe.decoder, endianness: 'LITTLE' } },
    { elevation: { ...recipe.elevation, placementElevationApplied: true } },
    { elevation: { ...recipe.elevation, verticalDatum: 'unknown' } },
    { grid: { ...recipe.grid, horizontalUnit: 'UNKNOWN' } },
    { grid: { ...recipe.grid, spacingX: 0 } },
    { grid: { ...recipe.grid, rowAxis: 'NORTH' } },
    { grid: { ...recipe.grid, columns: 2 } },
    {
      elevation: {
        ...recipe.elevation,
        mapping: { ...recipe.elevation.mapping, heightmapMaxValue: 0 },
      },
    },
  ])('refuses unsupported or inconsistent recipe %j', (changes) =>
    expect(() => recipeHeightGrid(decoded, { ...recipe, ...changes } as SamplingRecipe)).toThrow(
      /RECIPE/,
    ),
  );
  it('rejects bit-depth, dimensions and invalid sample mismatch', () => {
    expect(() => recipeHeightGrid({ ...decoded, bitDepth: 8 }, recipe)).toThrow(/RECIPE/);
    expect(() => recipeHeightGrid({ ...decoded, width: 2 }, recipe)).toThrow(/RECIPE/);
    expect(() => recipeHeightGrid({ ...decoded, samples: new Uint16Array(5) }, recipe)).toThrow(
      /RECIPE/,
    );
  });
});
