/** TEST_ONLY calibration. Not a production SamplingRecipe or TerrainVersion adapter. */
import type { PngHeightSamples } from '../png-height-decoder';
import type { TerrainHeightGrid } from '../terrain-types';
import { validateTerrainGrid } from '../terrain-height-grid';
export interface TestOnlyPngCalibration {
  readonly TEST_ONLY: true;
  readonly heightSemantics: 'terrain-local-relative-to-grid-origin';
  readonly heightScale: number;
  readonly heightOffset: number;
  readonly spacingX: number;
  readonly spacingZ: number;
  /** Position of FIRST SOURCE sample; negative-z rows are explicitly reversed. */
  readonly origin: readonly [number, number, number];
  readonly rowDirection: 'positive-z' | 'negative-z';
}
function explicitMetadata(value: unknown): asserts value is TestOnlyPngCalibration {
  if (typeof value !== 'object' || value === null)
    throw new Error('TEST_ONLY_PNG_CALIBRATION: missing metadata');
  const c = value as Record<string, unknown>,
    origin = c['origin'];
  if (
    c['TEST_ONLY'] !== true ||
    c['heightSemantics'] !== 'terrain-local-relative-to-grid-origin' ||
    !Array.isArray(origin) ||
    origin.length !== 3 ||
    !origin.every((v) => typeof v === 'number' && Number.isFinite(v))
  )
    throw new Error('TEST_ONLY_PNG_CALIBRATION: explicit local metadata required');
}
export function testOnlyPngHeightGrid(
  image: PngHeightSamples,
  c: TestOnlyPngCalibration,
): TerrainHeightGrid {
  explicitMetadata(c);
  if (
    !['positive-z', 'negative-z'].includes(c.rowDirection) ||
    !Number.isFinite(c.heightScale) ||
    !Number.isFinite(c.heightOffset) ||
    c.heightScale <= 0 ||
    !c.origin.every(Number.isFinite)
  )
    throw new Error('TEST_ONLY_PNG_CALIBRATION: explicit finite local height semantics required');
  const { width, height } = image;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 2 ||
    height < 2 ||
    width > 257 ||
    height > 257 ||
    image.samples.length !== width * height
  )
    throw new Error('TEST_ONLY_PNG_CALIBRATION: invalid decoded samples');
  const reverse = c.rowDirection === 'negative-z',
    samples = new Float32Array(width * height);
  for (let row = 0; row < height; row++)
    for (let col = 0; col < width; col++) {
      const raw = image.samples[(reverse ? height - 1 - row : row) * width + col];
      if (
        raw === undefined ||
        !Number.isInteger(raw) ||
        raw < 0 ||
        raw > (image.bitDepth === 8 ? 255 : 65535)
      )
        throw new Error('TEST_ONLY_PNG_CALIBRATION: invalid gray value');
      samples[row * width + col] = raw * c.heightScale + c.heightOffset;
    }
  const grid: TerrainHeightGrid = {
    width,
    height,
    samples,
    spacingX: c.spacingX,
    spacingZ: c.spacingZ,
    origin: [c.origin[0], c.origin[1], c.origin[2] - (reverse ? (height - 1) * c.spacingZ : 0)],
    unit: 'local-display-unit',
  };
  validateTerrainGrid(grid);
  return grid;
}
