import {
  TERRAIN_V2_LIMITS,
  type BlankTerrainInput,
  type TerrainSampleChange,
  type TerrainSnapshot,
  type TerrainV2Result,
} from '@hairuibo/shared-types';
import { createBlankTerrain } from './terrain-document';
import { captureTerrain } from './terrain-snapshot';
import {
  failure,
  finite,
  isRecord,
  validateBlankTerrain,
  validElevation,
} from './terrain-validation';

export type ImportSourceUnit = 'METER' | 'CENTIMETER' | 'FOOT';
export interface HeightmapImportOptions {
  /** Target bounds and horizontal coordinates are explicitly in meters. */
  readonly terrain: BlankTerrainInput;
  readonly width: number;
  readonly height: number;
  readonly bitDepth: 8 | 16;
  readonly samples: Uint8Array | Uint16Array;
  readonly sourceUnit: ImportSourceUnit;
  /** Row zero is the southern edge for EAST_NORTH, northern for EAST_SOUTH. */
  readonly axis: 'EAST_NORTH' | 'EAST_SOUTH';
  /** Elevation meters = (offset + raw × scale) × source-unit meters. */
  readonly elevationOffset: number;
  readonly elevationScale: number;
  readonly noData: number | null;
}
export function importUnitMeters(unit: unknown): number | null {
  return unit === 'METER' ? 1 : unit === 'CENTIMETER' ? 0.01 : unit === 'FOOT' ? 0.3048 : null;
}

/** Internal staging utility: bounded patches only touch a newly owned document. */
export function stageTerrainImport(
  terrain: BlankTerrainInput,
  sample: (x: number, y: number) => { valid: boolean; elevation: number },
): TerrainV2Result<TerrainSnapshot> {
  const created = createBlankTerrain({ ...terrain, baseElevation: 0, noData: [] });
  if (!created.ok) return created;
  const document = created.value;
  let changes: TerrainSampleChange[] = [];
  const flush = (): TerrainV2Result<true> => {
    const applied = document.applyPatch(
      { schemaVersion: terrain.schemaVersion, identity: terrain.identity, changes },
      document.describe().draftRevision,
    );
    changes = [];
    return applied.ok ? { ok: true, value: true } : applied;
  };
  const b = terrain.bounds;
  for (let y = b.minY; y <= b.maxY; y++)
    for (let x = b.minX; x <= b.maxX; x++) {
      const value = sample(x, y);
      if (!validElevation(value.elevation))
        return failure('INVALID_CONTRACT', 'Imported elevation exceeds Float32 range');
      const after = {
        valid: value.valid,
        elevation: value.valid ? Math.fround(value.elevation) : 0,
      };
      if (after.valid && Object.is(after.elevation, 0)) continue;
      changes.push({ x, y, before: { valid: true, elevation: 0 }, after });
      if (changes.length === TERRAIN_V2_LIMITS.maxCommandSamples) {
        const applied = flush();
        if (!applied.ok) return applied;
      }
    }
  if (changes.length) {
    const applied = flush();
    if (!applied.ok) return applied;
  }
  return { ok: true, value: captureTerrain(document) };
}

/** Raw unsigned raster samples; encoded PNG bytes use the desktop safe PNG adapter. */
export function importHeightmap(input: unknown): TerrainV2Result<TerrainSnapshot> {
  if (!isRecord(input)) return failure('INVALID_CONTRACT', 'Raster interpretation is required');
  const checked = validateBlankTerrain(input['terrain']);
  if (!checked.ok) return checked;
  const terrain = checked.value,
    b = terrain.bounds;
  const width = b.maxX - b.minX + 1,
    height = b.maxY - b.minY + 1;
  const unit = importUnitMeters(input['sourceUnit']),
    samples = input['samples'];
  const depth = input['bitDepth'],
    sentinel = input['noData'];
  if (
    input['width'] !== width ||
    input['height'] !== height ||
    unit === null ||
    (input['axis'] !== 'EAST_NORTH' && input['axis'] !== 'EAST_SOUTH') ||
    !finite(input['elevationOffset']) ||
    !finite(input['elevationScale']) ||
    input['elevationScale'] === 0 ||
    !(
      (depth === 8 && samples instanceof Uint8Array) ||
      (depth === 16 && samples instanceof Uint16Array)
    ) ||
    samples.length !== width * height ||
    !(
      sentinel === null ||
      (typeof sentinel === 'number' &&
        Number.isInteger(sentinel) &&
        sentinel >= 0 &&
        sentinel < 2 ** depth)
    )
  )
    return failure(
      'INVALID_CONTRACT',
      'Raster dimensions, bit depth, calibration, orientation or NoData interpretation is invalid',
    );
  const offset = input['elevationOffset'],
    scale = input['elevationScale'];
  // The same unit mapping applies to offset and scaled sample values.
  for (const raw of samples)
    if (raw !== sentinel && !validElevation((offset + raw * scale) * unit))
      return failure(
        'INVALID_CONTRACT',
        'Raster calibration produces nonfinite or out-of-range elevations',
      );
  const source = depth === 8 ? new Uint8Array(samples) : new Uint16Array(samples);
  const reverse = input['axis'] === 'EAST_SOUTH';
  return stageTerrainImport(terrain, (x, y) => {
    const row = reverse ? b.maxY - y : y - b.minY;
    const raw = source[row * width + x - b.minX] ?? 0;
    return {
      valid: raw !== sentinel,
      elevation: raw === sentinel ? 0 : (offset + raw * scale) * unit,
    };
  });
}
