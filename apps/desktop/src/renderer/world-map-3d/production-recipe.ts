import { validateElevationMapping, type SamplingRecipe } from '@hairuibo/shared-types';
import type { PngHeightSamples } from './png-height-decoder';
import type { TerrainHeightGrid } from './terrain-types';
import { validateTerrainGrid } from './terrain-height-grid';
function requireValue(actual: unknown, expected: unknown): void {
  if (actual !== expected) throw new Error('RECIPE_UNSUPPORTED_OR_MISMATCH');
}
/** Approved CR-02a only. No test calibration, inferred units, resampling or Placement Y. */
export function recipeHeightGrid(
  image: PngHeightSamples,
  recipe: SamplingRecipe,
): TerrainHeightGrid {
  requireValue(recipe.recipeSchemaVersion, '1.0.0');
  requireValue(recipe.decoder.id, 'png-gray-lossless');
  requireValue(recipe.decoder.version, '1.0.0');
  requireValue(recipe.decoder.interlace, 'NONE');
  requireValue(recipe.decoder.endianness, 'BIG');
  const { grid: g, elevation: e, source: s } = recipe;
  requireValue(s.format, 'PNG');
  requireValue(image.bitDepth, s.bitDepth);
  requireValue(image.width, s.width);
  requireValue(image.height, s.height);
  requireValue(g.columns, s.width);
  requireValue(g.rows, s.height);
  requireValue(g.horizontalUnit, 'METER');
  requireValue(g.columnAxis, '+X');
  requireValue(e.outputFrame, 'TERRAIN_LOCAL_Y');
  requireValue(e.verticalDatum, 'TERRAIN_LOCAL_ZERO');
  requireValue(e.placementElevationApplied, false);
  requireValue(recipe.noData.policy, 'NONE');
  if (
    !['PIXEL_CENTER', 'PIXEL_EDGE'].includes(g.sampleSemantics) ||
    !['+Z', '-Z'].includes(g.rowAxis) ||
    !validateElevationMapping(e.mapping).valid
  )
    throw new Error('RECIPE_INVALID_PARAMETERS');
  const { width, height } = image,
    m = e.mapping;
  if (
    width < 2 ||
    height < 2 ||
    width > 257 ||
    height > 257 ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    image.samples.length !== width * height
  )
    throw new Error('RECIPE_INVALID_DIMENSIONS');
  requireValue(m.heightmapMinValue, 0);
  requireValue(m.heightmapMaxValue, 2 ** image.bitDepth - 1);
  const reverse = g.rowAxis === '-Z',
    samples = new Float32Array(width * height);
  for (let row = 0; row < height; row++)
    for (let col = 0; col < width; col++) {
      const raw = image.samples[(reverse ? height - 1 - row : row) * width + col];
      if (raw === undefined || !Number.isInteger(raw) || raw < 0 || raw > m.heightmapMaxValue)
        throw new Error('RECIPE_INVALID_SAMPLE');
      samples[row * width + col] =
        m.minElevationMeters +
        ((raw - m.heightmapMinValue) / (m.heightmapMaxValue - m.heightmapMinValue)) *
          (m.maxElevationMeters - m.minElevationMeters);
    }
  const result: TerrainHeightGrid = {
    width,
    height,
    samples,
    spacingX: g.spacingX,
    spacingZ: g.spacingZ,
    origin: [g.origin.x, 0, g.origin.z - (reverse ? (height - 1) * g.spacingZ : 0)],
    unit: 'local-display-unit',
  };
  try {
    validateTerrainGrid(result);
  } catch {
    throw new Error('RECIPE_INVALID_GRID');
  }
  return result;
}
