import type {
  TerrainGenerationProvenance,
  TerrainSnapshot,
  TerrainV2Result,
} from '@hairuibo/shared-types';
import { SparseTerrain } from './sparse-terrain';
import { failure } from './terrain-validation';
import { validProvenance, validateSparseInput } from './sparse-validation';

export interface TerrainGenerationParameters {
  readonly seed: string;
  readonly amplitude: number;
  readonly wavelength: number;
  readonly baseElevation?: number;
}
function hash(seed: string, x: number, y: number): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (x | 0), 374761393);
  h = Math.imul(h ^ (y | 0), 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (((h ^ (h >>> 16)) >>> 0) / 4294967295) * 2 - 1;
}
/** Versioned smooth value noise in world meters, never screen/tile coordinates. */
export function terrainNoise(
  east: number,
  north: number,
  parameters: TerrainGenerationParameters,
): number {
  const x = east / parameters.wavelength,
    y = north / parameters.wavelength,
    ix = Math.floor(x),
    iy = Math.floor(y);
  const smooth = (v: number): number => v * v * (3 - 2 * v),
    sx = smooth(x - ix),
    sy = smooth(y - iy);
  const top = hash(parameters.seed, ix, iy) * (1 - sx) + hash(parameters.seed, ix + 1, iy) * sx;
  const bottom =
    hash(parameters.seed, ix, iy + 1) * (1 - sx) + hash(parameters.seed, ix + 1, iy + 1) * sx;
  return (parameters.baseElevation ?? 0) + (top * (1 - sy) + bottom * sy) * parameters.amplitude;
}
export function generationProvenance(
  parameters: TerrainGenerationParameters,
): TerrainV2Result<TerrainGenerationProvenance> {
  const value = {
    algorithm: 'value-noise-v1' as const,
    seed: parameters.seed,
    amplitude: parameters.amplitude,
    wavelength: parameters.wavelength,
    baseElevation: parameters.baseElevation ?? 0,
  };
  return validProvenance(value)
    ? { ok: true, value }
    : failure('INVALID_CONTRACT', 'Invalid generation seed/parameters');
}
export function generateTerrain(
  input: unknown,
  parameters: TerrainGenerationParameters,
): TerrainV2Result<TerrainSnapshot> {
  const terrain = validateSparseInput(input);
  if (!terrain.ok) return terrain;
  const provenance = generationProvenance(parameters);
  if (!provenance.ok) return provenance;
  const c = terrain.value.coordinates;
  const doc = SparseTerrain.create(terrain.value, {
    provenance: provenance.value,
    initializer: (x, y) => ({
      valid: true,
      elevation: terrainNoise(
        c.originEast + x * c.spacingEast,
        c.originNorth + y * c.spacingNorth,
        parameters,
      ),
    }),
  });
  return doc.ok ? { ok: true, value: doc.value.snapshot() } : doc;
}
