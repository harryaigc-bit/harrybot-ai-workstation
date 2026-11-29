/**
 * Terrain historical records — SamplingRecipe v1 contract and Placement snapshot (pure unit tests)
 *
 * No database, no IO. Pins the contract of CR-02 + errata: strict shape, closed enumerations,
 * canonical identity, cross-project remapping (recipeId recomputed, parametersId preserved), the
 * corrected row-axis mathematics and the placement snapshot hash.
 */
import { describe, expect, it } from 'vitest';
import type { SamplingRecipe, SamplingRecipeAuthoring } from '@hairuibo/shared-types';
import {
  SamplingRecipeError,
  applyElevationMapping,
  buildSamplingRecipe,
  canonicalSamplingRecipeJson,
  computePlacementSnapshotHash,
  computeSamplingParametersId,
  computeSamplingRecipeId,
  heightmapRawRange,
  placementToSnapshotValues,
  remapSamplingRecipeSource,
  samplingRecipeBuilderLayout,
  samplingRecipeVertex,
  snapshotValuesToPlacement,
  validateSamplingRecipe,
  type PinnedHeightmapSource,
} from './terrain-historical-records';

const SHA = 'a'.repeat(64);
const MAPPING8 = {
  minElevationMeters: -20,
  maxElevationMeters: 1180,
  heightmapMinValue: 0,
  heightmapMaxValue: 255,
};
const MAPPING16 = { ...MAPPING8, heightmapMaxValue: 65535 };

function recipe(overrides: Record<string, unknown> = {}): SamplingRecipe {
  return {
    recipeSchemaVersion: '1.0.0',
    source: {
      assetId: 'asset-1',
      assetVersionId: 'asset-version-1',
      sha256: SHA,
      sizeBytes: 4096,
      format: 'PNG',
      bitDepth: 8,
      width: 5,
      height: 4,
    },
    decoder: { id: 'png-gray-lossless', version: '1.0.0', interlace: 'NONE', endianness: 'BIG' },
    grid: {
      sampleSemantics: 'PIXEL_CENTER',
      columns: 5,
      rows: 4,
      spacingX: 2,
      spacingZ: 3,
      horizontalUnit: 'METER',
      origin: { x: -4, z: 10 },
      columnAxis: '+X',
      rowAxis: '+Z',
    },
    elevation: {
      mapping: MAPPING8,
      outputFrame: 'TERRAIN_LOCAL_Y',
      verticalDatum: 'TERRAIN_LOCAL_ZERO',
      placementElevationApplied: false,
    },
    noData: { policy: 'NONE' },
    ...overrides,
  };
}

/** A deep copy with one value replaced at a dotted path (undefined deletes the key). */
function mutated(path: string, value: unknown): unknown {
  const copy = JSON.parse(JSON.stringify(recipe())) as Record<string, any>;
  const keys = path.split('.');
  let node = copy;
  for (const key of keys.slice(0, -1)) node = node[key];
  const last = keys[keys.length - 1]!;
  if (value === undefined) delete node[last];
  else node[last] = value;
  return copy;
}

const PIN: PinnedHeightmapSource = {
  assetId: 'asset-1',
  assetVersionId: 'asset-version-1',
  sha256: SHA,
  sizeBytes: 4096,
  bitDepth: 8,
  width: 5,
  height: 4,
  rasterFormat: 'PNG',
  interlaced: false,
};
const AUTHORING: SamplingRecipeAuthoring = {
  sampleSemantics: 'PIXEL_CENTER',
  spacingX: 2,
  spacingZ: 3,
  origin: { x: -4, z: 10 },
  rowAxis: '+Z',
  elevationMapping: MAPPING8,
};

describe('validateSamplingRecipe', () => {
  it('accepts the approved v1 recipe and returns a normalised deep copy', () => {
    const input = recipe();
    const result = validateSamplingRecipe(input);
    expect(result.valid).toBe(true);
    if (!result.valid) return;
    expect(result.recipe).toEqual(input);
    expect(result.recipe).not.toBe(input);
    expect(result.recipe.grid.origin).not.toBe(input.grid.origin);
  });

  it.each([
    ['spacingX zero', 'grid.spacingX', 0],
    ['spacingX negative', 'grid.spacingX', -1],
    ['spacingZ NaN', 'grid.spacingZ', Number.NaN],
    ['spacingZ Infinity', 'grid.spacingZ', Number.POSITIVE_INFINITY],
    ['spacing string', 'grid.spacingX', '2'],
    ['origin x not finite', 'grid.origin.x', Number.POSITIVE_INFINITY],
    ['origin z out of range', 'grid.origin.z', 1e12],
    ['unknown sample semantics', 'grid.sampleSemantics', 'PIXEL_CORNER'],
    ['row axis +X', 'grid.rowAxis', '+X'],
    ['column axis -X', 'grid.columnAxis', '-X'],
    ['unit FOOT', 'grid.horizontalUnit', 'FOOT'],
    ['columns != width', 'grid.columns', 4],
    ['rows != height', 'grid.rows', 5],
    ['source format R16', 'source.format', 'R16'],
    ['bit depth 12', 'source.bitDepth', 12],
    ['sha uppercase', 'source.sha256', 'A'.repeat(64)],
    ['sha short', 'source.sha256', 'abc'],
    ['size zero', 'source.sizeBytes', 0],
    ['asset id with path chars', 'source.assetId', '../x'],
    ['version id empty', 'source.assetVersionId', ''],
    ['decoder id', 'decoder.id', 'png-rgb'],
    ['decoder version', 'decoder.version', '9.9.9'],
    ['Adam7 interlace', 'decoder.interlace', 'ADAM7'],
    ['little-endian samples', 'decoder.endianness', 'LITTLE'],
    ['placement elevation applied', 'elevation.placementElevationApplied', true],
    ['output frame MAP', 'elevation.outputFrame', 'MAP_ABSOLUTE'],
    ['datum SEA_LEVEL', 'elevation.verticalDatum', 'SEA_LEVEL'],
    ['nodata policy', 'noData.policy', 'ZERO'],
    ['schema version', 'recipeSchemaVersion', '2.0.0'],
    ['mapping min >= max', 'elevation.mapping.minElevationMeters', 5000],
    ['mapping raw max for 16-bit on 8-bit source', 'elevation.mapping.heightmapMaxValue', 65535],
  ])('rejects %s', (_label, path, value) => {
    const result = validateSamplingRecipe(mutated(path, value));
    expect(result.valid).toBe(false);
  });

  it.each([
    'recipeSchemaVersion',
    'source',
    'source.sha256',
    'decoder.endianness',
    'grid.origin',
    'grid.origin.z',
    'grid.rowAxis',
    'elevation.mapping',
    'elevation.placementElevationApplied',
    'noData',
  ])('rejects a missing required field: %s (nothing is defaulted)', (path) => {
    expect(validateSamplingRecipe(mutated(path, undefined)).valid).toBe(false);
  });

  it('rejects unknown fields at every level (including a smuggled placement elevation)', () => {
    for (const path of [
      'extra',
      'source.extra',
      'decoder.extra',
      'grid.extra',
      'grid.origin.y',
      'elevation.extra',
      'elevation.mapping.extra',
      'noData.extra',
    ]) {
      expect(validateSamplingRecipe(mutated(path, 1)).valid, path).toBe(false);
    }
  });

  it('rejects non-objects', () => {
    for (const value of [null, undefined, 3, 'x', [], [recipe()]]) {
      expect(validateSamplingRecipe(value).valid).toBe(false);
    }
  });

  it('supports exactly 2..257 per axis (the Terrain Builder limit), never more', () => {
    const sized = (n: number): unknown => {
      const copy = JSON.parse(JSON.stringify(recipe())) as Record<string, any>;
      copy['source'].width = n;
      copy['source'].height = n;
      copy['grid'].columns = n;
      copy['grid'].rows = n;
      return copy;
    };
    expect(validateSamplingRecipe(sized(2)).valid).toBe(true);
    expect(validateSamplingRecipe(sized(257)).valid).toBe(true);
    expect(validateSamplingRecipe(sized(1)).valid).toBe(false);
    expect(validateSamplingRecipe(sized(258)).valid).toBe(false);
    expect(validateSamplingRecipe(sized(16384)).valid).toBe(false);
  });

  it('PNG16 requires the 0..65535 raw range; PNG8 requires 0..255', () => {
    const sixteen = JSON.parse(JSON.stringify(recipe())) as Record<string, any>;
    sixteen['source'].bitDepth = 16;
    expect(validateSamplingRecipe(sixteen).valid).toBe(false); // mapping is still the 8-bit one
    sixteen['elevation'].mapping = MAPPING16;
    expect(validateSamplingRecipe(sixteen).valid).toBe(true);
    expect(heightmapRawRange(16)).toEqual({ min: 0, max: 65535 });
    expect(heightmapRawRange(8)).toEqual({ min: 0, max: 255 });
  });
});

describe('recipe identity (canonical JSON + SHA-256)', () => {
  it('recipeId is the SHA-256 of the canonical JSON and independent of key order', () => {
    const a = recipe();
    const reorder = (v: unknown): unknown =>
      Array.isArray(v)
        ? v.map(reorder)
        : v !== null && typeof v === 'object'
          ? Object.fromEntries(
              Object.entries(v as Record<string, unknown>)
                .reverse()
                .map(([k, x]) => [k, reorder(x)]),
            )
          : v;
    const reordered = reorder(a) as SamplingRecipe;
    expect(Object.keys(reordered)).toEqual(Object.keys(a).reverse());
    expect(computeSamplingRecipeId(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(computeSamplingRecipeId(reordered)).toBe(computeSamplingRecipeId(a));
    expect(canonicalSamplingRecipeJson(reordered)).toBe(canonicalSamplingRecipeJson(a));
  });

  it('every parameter participates: changing any one value changes the recipeId', () => {
    const base = computeSamplingRecipeId(recipe());
    for (const [path, value] of [
      ['grid.spacingX', 2.5],
      ['grid.origin.x', -4.5],
      ['grid.rowAxis', '-Z'],
      ['grid.sampleSemantics', 'PIXEL_EDGE'],
      ['source.assetVersionId', 'asset-version-2'],
      ['source.sha256', 'b'.repeat(64)],
      ['elevation.mapping.maxElevationMeters', 1181],
    ] as const) {
      const result = validateSamplingRecipe(mutated(path, value));
      expect(result.valid, path).toBe(true);
      if (result.valid) expect(computeSamplingRecipeId(result.recipe), path).not.toBe(base);
    }
  });

  it('-0 and 0 are the same value', () => {
    const a = validateSamplingRecipe(mutated('grid.origin.x', -0));
    const b = validateSamplingRecipe(mutated('grid.origin.x', 0));
    expect(a.valid && b.valid).toBe(true);
    if (a.valid && b.valid) {
      expect(computeSamplingRecipeId(a.recipe)).toBe(computeSamplingRecipeId(b.recipe));
    }
  });

  it('cross-project remap rewrites the source, RECOMPUTES recipeId and keeps parametersId', () => {
    const original = recipe();
    const before = {
      recipeId: computeSamplingRecipeId(original),
      parametersId: computeSamplingParametersId(original),
    };
    const remapped = remapSamplingRecipeSource(original, 'new-asset', 'new-asset-version');
    expect(remapped.recipe.source).toMatchObject({
      assetId: 'new-asset',
      assetVersionId: 'new-asset-version',
      sha256: SHA,
      sizeBytes: 4096,
    });
    // the id of changed content has changed — and equals the hash of the NEW canonical recipe
    expect(remapped.recipeId).not.toBe(before.recipeId);
    expect(remapped.recipeId).toBe(computeSamplingRecipeId(remapped.recipe));
    // the project-independent id is preserved
    expect(remapped.parametersId).toBe(before.parametersId);
    // everything else is untouched
    expect({ ...remapped.recipe, source: undefined }).toEqual({ ...original, source: undefined });
    // the original object was not mutated
    expect(original.source.assetId).toBe('asset-1');
  });

  it('parametersId ignores project-local ids but follows every parameter and the content identity', () => {
    const base = computeSamplingParametersId(recipe());
    const sameParams = validateSamplingRecipe(mutated('source.assetId', 'other-asset'));
    const otherBytes = validateSamplingRecipe(mutated('source.sha256', 'c'.repeat(64)));
    const otherGrid = validateSamplingRecipe(mutated('grid.spacingZ', 4));
    expect(sameParams.valid && otherBytes.valid && otherGrid.valid).toBe(true);
    if (sameParams.valid && otherBytes.valid && otherGrid.valid) {
      expect(computeSamplingParametersId(sameParams.recipe)).toBe(base);
      expect(computeSamplingParametersId(otherBytes.recipe)).not.toBe(base);
      expect(computeSamplingParametersId(otherGrid.recipe)).not.toBe(base);
    }
  });
});

describe('buildSamplingRecipe (source taken from the PIN, never from the caller)', () => {
  it('completes a valid recipe from the authoring parameters and the pinned source', () => {
    const built = buildSamplingRecipe(AUTHORING, PIN);
    expect(built.recipe.source).toEqual({
      assetId: 'asset-1',
      assetVersionId: 'asset-version-1',
      sha256: SHA,
      sizeBytes: 4096,
      format: 'PNG',
      bitDepth: 8,
      width: 5,
      height: 4,
    });
    expect(built.recipe.grid).toMatchObject({ columns: 5, rows: 4, columnAxis: '+X' });
    expect(built.recipe.decoder).toEqual({
      id: 'png-gray-lossless',
      version: '1.0.0',
      interlace: 'NONE',
      endianness: 'BIG',
    });
    expect(built.recipe.elevation).toMatchObject({
      outputFrame: 'TERRAIN_LOCAL_Y',
      verticalDatum: 'TERRAIN_LOCAL_ZERO',
      placementElevationApplied: false,
    });
    expect(built.recipeId).toBe(computeSamplingRecipeId(built.recipe));
  });

  it('normalises an upper-case pinned hash to the lower-case form', () => {
    const built = buildSamplingRecipe(AUTHORING, { ...PIN, sha256: SHA.toUpperCase() });
    expect(built.recipe.source.sha256).toBe(SHA);
  });

  it('an expectedSource can only CONFIRM the pin; any difference is a source mismatch', () => {
    const expected = {
      assetId: 'asset-1',
      assetVersionId: 'asset-version-1',
      sha256: SHA,
      sizeBytes: 4096,
    };
    expect(
      buildSamplingRecipe({ ...AUTHORING, expectedSource: expected }, PIN).recipe,
    ).toBeDefined();
    for (const wrong of [
      { ...expected, assetId: 'asset-other' },
      { ...expected, assetVersionId: 'asset-version-current' },
      { ...expected, sha256: 'd'.repeat(64) },
      { ...expected, sizeBytes: 1 },
    ]) {
      try {
        buildSamplingRecipe({ ...AUTHORING, expectedSource: wrong }, PIN);
        throw new Error('expected a source mismatch');
      } catch (error) {
        expect(error).toBeInstanceOf(SamplingRecipeError);
        expect((error as SamplingRecipeError).kind).toBe('SOURCE_MISMATCH');
      }
    }
  });

  it('refuses interlaced, non-PNG and invalid parameters (kind INVALID)', () => {
    for (const bad of [
      () => buildSamplingRecipe(AUTHORING, { ...PIN, interlaced: true }),
      () => buildSamplingRecipe(AUTHORING, { ...PIN, rasterFormat: 'R16' }),
      () => buildSamplingRecipe({ ...AUTHORING, spacingX: 0 }, PIN),
      () => buildSamplingRecipe(AUTHORING, { ...PIN, width: 300 }),
      () => buildSamplingRecipe({ ...AUTHORING, elevationMapping: MAPPING16 }, PIN),
    ]) {
      try {
        bad();
        throw new Error('expected an invalid recipe');
      } catch (error) {
        expect(error).toBeInstanceOf(SamplingRecipeError);
        expect((error as SamplingRecipeError).kind).toBe('INVALID');
      }
    }
  });
});

describe('recipe mathematics (corrected row-axis contract)', () => {
  const plusZ = recipe();
  const minusZ = validateSamplingRecipe(mutated('grid.rowAxis', '-Z')) as {
    valid: true;
    recipe: SamplingRecipe;
  };

  it('grid.origin is source vertex (0, 0) for BOTH row axes', () => {
    expect(samplingRecipeVertex(plusZ, 0, 0)).toEqual({ x: -4, z: 10 });
    expect(samplingRecipeVertex(minusZ.recipe, 0, 0)).toEqual({ x: -4, z: 10 });
  });

  it('+Z rows: z = origin.z + row·spacingZ; -Z rows: z = origin.z − row·spacingZ; x always grows', () => {
    expect(samplingRecipeVertex(plusZ, 4, 3)).toEqual({ x: -4 + 4 * 2, z: 10 + 3 * 3 });
    expect(samplingRecipeVertex(minusZ.recipe, 4, 3)).toEqual({ x: -4 + 4 * 2, z: 10 - 3 * 3 });
  });

  it('PIXEL_CENTER and PIXEL_EDGE place the vertices identically (origin already encodes the offset)', () => {
    const edge = validateSamplingRecipe(mutated('grid.sampleSemantics', 'PIXEL_EDGE')) as {
      valid: true;
      recipe: SamplingRecipe;
    };
    for (const [c, r] of [
      [0, 0],
      [2, 1],
      [4, 3],
    ] as const) {
      expect(samplingRecipeVertex(edge.recipe, c, r)).toEqual(samplingRecipeVertex(plusZ, c, r));
    }
  });

  it('builder layout (+Z): unchanged origin, rows not reversed', () => {
    const layout = samplingRecipeBuilderLayout(plusZ);
    expect(layout).toMatchObject({ originX: -4, originZ: 10, rowsReversed: false });
    expect(layout.builderRowOf(2)).toBe(2);
  });

  it('builder layout (-Z): rows reversed, builderOriginZ = origin.z − (rows − 1)·spacingZ, spacing stays positive', () => {
    const layout = samplingRecipeBuilderLayout(minusZ.recipe);
    expect(layout.rowsReversed).toBe(true);
    expect(layout.originZ).toBe(10 - (4 - 1) * 3); // = 1
    expect(layout.spacingX).toBeGreaterThan(0);
    expect(layout.spacingZ).toBeGreaterThan(0);
    // first source row (the origin vertex) lands on the LAST builder row, at exactly origin.z
    expect(layout.builderRowOf(0)).toBe(3);
    expect(layout.originZ + layout.builderRowOf(0) * layout.spacingZ).toBe(10);
    // every source row's builder position equals its recipe z (no mirrored scale, no winding change)
    for (let row = 0; row < 4; row++) {
      expect(layout.originZ + layout.builderRowOf(row) * layout.spacingZ).toBe(
        samplingRecipeVertex(minusZ.recipe, 0, row).z,
      );
    }
    // the stored recipe itself is untouched by the layout
    expect(minusZ.recipe.grid.origin).toEqual({ x: -4, z: 10 });
  });

  it('a -Z south-up raster describes the same physical terrain as the reversed +Z raster', () => {
    // physical rows at z = 1, 4, 7, 10 (south-up: stored from z = 10 down to z = 1)
    const south = samplingRecipeBuilderLayout(minusZ.recipe);
    const physical = [0, 1, 2, 3].map((r) => samplingRecipeVertex(minusZ.recipe, 0, r).z);
    expect(physical).toEqual([10, 7, 4, 1]);
    const builderZ = [0, 1, 2, 3].map((g) => south.originZ + g * south.spacingZ);
    expect(builderZ).toEqual([1, 4, 7, 10]); // increasing-Z layout the existing grid requires
  });

  it('ElevationMapping maps raw samples to terrain-local meters, endpoints exact', () => {
    expect(applyElevationMapping(MAPPING8, 0)).toBe(-20);
    expect(applyElevationMapping(MAPPING8, 255)).toBe(1180);
    expect(applyElevationMapping(MAPPING16, 65535)).toBe(1180);
    // PNG16 samples are big-endian: bytes 0x12 0x34 are 4660, never 0x3412 = 13330
    const big = 0x12 * 256 + 0x34;
    const little = 0x34 * 256 + 0x12;
    expect(big).toBe(4660);
    expect(little).toBe(13330);
    expect(applyElevationMapping(MAPPING16, big)).not.toBe(
      applyElevationMapping(MAPPING16, little),
    );
  });
});

describe('Placement snapshot values and hash', () => {
  const A = {
    contractVersion: '1.0.0',
    origin: { x: 100, y: 200, elevation: 50 },
    rotationDegrees: 90,
    scale: 2,
  } as const;

  it('round-trips every placement value exactly (including negative and fractional values)', () => {
    for (const placement of [
      A,
      { ...A, origin: { x: -15, y: 42, elevation: -3 }, rotationDegrees: -37.5, scale: 0.5 },
      { ...A, origin: { x: 0.1, y: -0.2, elevation: 1e-9 }, rotationDegrees: 359.999, scale: 1e-6 },
    ]) {
      const values = placementToSnapshotValues(placement);
      const rebuilt = snapshotValuesToPlacement(values);
      expect(rebuilt).toEqual({ ok: true, placement });
    }
  });

  it('the hash covers every value and the schema version', () => {
    const base = computePlacementSnapshotHash(placementToSnapshotValues(A));
    expect(base).toMatch(/^[0-9a-f]{64}$/);
    for (const changed of [
      { ...A, origin: { ...A.origin, x: 101 } },
      { ...A, origin: { ...A.origin, y: 201 } },
      { ...A, origin: { ...A.origin, elevation: 51 } },
      { ...A, rotationDegrees: 91 },
      { ...A, scale: 2.5 },
    ]) {
      expect(computePlacementSnapshotHash(placementToSnapshotValues(changed))).not.toBe(base);
    }
    expect(computePlacementSnapshotHash(placementToSnapshotValues(A))).toBe(base);
  });

  it('-0 hashes like 0 and an invalid stored placement is not rebuilt', () => {
    const zero = placementToSnapshotValues({ ...A, origin: { x: 0, y: 0, elevation: 0 } });
    const negativeZero = placementToSnapshotValues({ ...A, origin: { x: -0, y: 0, elevation: 0 } });
    expect(computePlacementSnapshotHash(zero)).toBe(computePlacementSnapshotHash(negativeZero));
    for (const bad of [
      { ...placementToSnapshotValues(A), scale: 0 },
      { ...placementToSnapshotValues(A), scale: -1 },
      { ...placementToSnapshotValues(A), rotationDegrees: 360 },
      { ...placementToSnapshotValues(A), east: Number.NaN },
      { ...placementToSnapshotValues(A), contractVersion: '9.9.9' },
    ]) {
      expect(snapshotValuesToPlacement(bad)).toEqual({ ok: false });
    }
  });
});
