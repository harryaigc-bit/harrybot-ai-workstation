import {
  TERRAIN_V2_LIMITS,
  type BlankTerrainInput,
  type SparseTerrainLayout,
  type TerrainGenerationProvenance,
  type TerrainV2Result,
} from '@hairuibo/shared-types';
import { failure, isRecord, validIndex, validateBlankTerrain } from './terrain-validation';

export const SPARSE_LIMITS = Object.freeze({
  maxPages: 128,
  residentPages: 8,
  maxLogicalSamples: 8_388_608,
  pageBytes: 327_680,
  maxBoundarySamples: 8192,
  maxCommandPages: 16,
});
export function sparsePageIds(bounds: BlankTerrainInput['bounds']): string[] {
  const ids: string[] = [];
  for (let y = Math.floor(bounds.minY / 256); y <= Math.floor(bounds.maxY / 256); y++)
    for (let x = Math.floor(bounds.minX / 256); x <= Math.floor(bounds.maxX / 256); x++)
      ids.push(`${x},${y}`);
  return ids.sort();
}
export function validateSparseInput(input: unknown): TerrainV2Result<BlankTerrainInput> {
  if (!isRecord(input) || !isRecord(input['bounds']))
    return failure('INVALID_CONTRACT', 'Sparse metadata required');
  const b = input['bounds'];
  if (
    !validIndex(b['minX']) ||
    !validIndex(b['minY']) ||
    !validIndex(b['maxX']) ||
    !validIndex(b['maxY']) ||
    b['maxX'] <= b['minX'] ||
    b['maxY'] <= b['minY']
  )
    return failure('INVALID_CONTRACT', 'Invalid sparse bounds');
  const bounds = { minX: b['minX'], minY: b['minY'], maxX: b['maxX'], maxY: b['maxY'] };
  const count = (bounds.maxX - bounds.minX + 1) * (bounds.maxY - bounds.minY + 1);
  const pages =
    (Math.floor(bounds.maxX / 256) - Math.floor(bounds.minX / 256) + 1) *
    (Math.floor(bounds.maxY / 256) - Math.floor(bounds.minY / 256) + 1);
  if (count > SPARSE_LIMITS.maxLogicalSamples || pages > SPARSE_LIMITS.maxPages)
    return failure('ALLOCATION_LIMIT', 'Sparse logical sample or backing page budget');
  const base = validateBlankTerrain({
    ...input,
    bounds: { ...bounds, maxX: bounds.minX + 1, maxY: bounds.minY + 1 },
    noData: [],
  });
  if (!base.ok) return base;
  const c = base.value.coordinates;
  for (const [origin, spacing, min, max] of [
    [c.originEast, c.spacingEast, bounds.minX, bounds.maxX],
    [c.originNorth, c.spacingNorth, bounds.minY, bounds.maxY],
  ]) {
    if (
      origin === undefined ||
      spacing === undefined ||
      min === undefined ||
      max === undefined ||
      Math.abs(origin + max * spacing) > TERRAIN_V2_LIMITS.maxAbsCoordinate ||
      Math.abs(origin + min * spacing) > TERRAIN_V2_LIMITS.maxAbsCoordinate ||
      origin + (max - 1) * spacing >= origin + max * spacing
    )
      return failure('INVALID_COORDINATE', 'Sparse coordinate range or precision');
  }
  const holes = input['noData'];
  if (
    holes !== undefined &&
    (!Array.isArray(holes) || holes.length > TERRAIN_V2_LIMITS.maxCommandSamples)
  )
    return failure('ALLOCATION_LIMIT', 'Sparse NoData budget');
  const noData: { x: number; y: number }[] = [];
  const seen = new Set<string>();
  for (const point of holes ?? []) {
    if (
      !isRecord(point) ||
      !validIndex(point['x']) ||
      !validIndex(point['y']) ||
      point['x'] < bounds.minX ||
      point['x'] > bounds.maxX ||
      point['y'] < bounds.minY ||
      point['y'] > bounds.maxY ||
      seen.has(`${point['x']},${point['y']}`)
    )
      return failure('INVALID_CONTRACT', 'Invalid sparse NoData');
    seen.add(`${point['x']},${point['y']}`);
    noData.push({ x: point['x'], y: point['y'] });
  }
  return { ok: true, value: { ...base.value, bounds, noData } };
}
export function validProvenance(input: unknown): input is TerrainGenerationProvenance {
  return (
    isRecord(input) &&
    input['algorithm'] === 'value-noise-v1' &&
    typeof input['seed'] === 'string' &&
    input['seed'].length <= 128 &&
    input['seed'].length > 0 &&
    typeof input['amplitude'] === 'number' &&
    Number.isFinite(input['amplitude']) &&
    input['amplitude'] >= 0 &&
    input['amplitude'] <= 1_000_000 &&
    typeof input['wavelength'] === 'number' &&
    input['wavelength'] >= 0.0001 &&
    input['wavelength'] <= 1_000_000 &&
    typeof input['baseElevation'] === 'number' &&
    Number.isFinite(input['baseElevation']) &&
    Math.abs(input['baseElevation']) <= 1_000_000
  );
}
export function validateSparseLayout(
  input: unknown,
  terrain: BlankTerrainInput,
): TerrainV2Result<SparseTerrainLayout> {
  const expected = sparsePageIds(terrain.bounds),
    count =
      (terrain.bounds.maxX - terrain.bounds.minX + 1) *
      (terrain.bounds.maxY - terrain.bounds.minY + 1);
  if (
    !isRecord(input) ||
    input['tileSize'] !== 256 ||
    input['logicalSampleCount'] !== count ||
    !Array.isArray(input['pageIds']) ||
    input['pageIds'].length !== expected.length ||
    !expected.every((id, i) => (input['pageIds'] as unknown[])[i] === id)
  )
    return failure('INVALID_CONTRACT', 'Invalid or duplicate sparse owner page layout');
  if (input['provenance'] !== undefined && !validProvenance(input['provenance']))
    return failure('INVALID_CONTRACT', 'Invalid generation provenance');
  const continuation = input['continuation'];
  if (continuation !== undefined) {
    if (
      !isRecord(continuation) ||
      typeof continuation['sourceDraftRevision'] !== 'number' ||
      !Number.isSafeInteger(continuation['sourceDraftRevision']) ||
      continuation['sourceDraftRevision'] < 0 ||
      !isRecord(continuation['anchorBounds']) ||
      !Array.isArray(continuation['boundary']) ||
      continuation['boundary'].length > SPARSE_LIMITS.maxBoundarySamples ||
      (continuation['mode'] !== 'FLAT' && continuation['mode'] !== 'NATURAL') ||
      !validProvenance(continuation['parameters'])
    )
      return failure('INVALID_CONTRACT', 'Invalid continuation anchor');
    const anchor = validateSparseInput({
      ...terrain,
      bounds: continuation['anchorBounds'],
      noData: [],
    });
    if (!anchor.ok) return anchor;
    const b = anchor.value.bounds,
      t = terrain.bounds;
    if (
      b.minX < t.minX ||
      b.minY < t.minY ||
      b.maxX > t.maxX ||
      b.maxY > t.maxY ||
      continuation['boundary'].length !== 2 * (b.maxX - b.minX + b.maxY - b.minY)
    )
      return failure('INVALID_CONTRACT', 'Continuation bounds mismatch');
    const seen = new Set<string>();
    for (const p of continuation['boundary'] as unknown[]) {
      if (
        !isRecord(p) ||
        !validIndex(p['x']) ||
        !validIndex(p['y']) ||
        p['x'] < b.minX ||
        p['x'] > b.maxX ||
        p['y'] < b.minY ||
        p['y'] > b.maxY ||
        (p['x'] !== b.minX && p['x'] !== b.maxX && p['y'] !== b.minY && p['y'] !== b.maxY) ||
        typeof p['valid'] !== 'boolean' ||
        typeof p['elevation'] !== 'number' ||
        !Number.isFinite(p['elevation']) ||
        !Object.is(Math.fround(p['elevation']), p['elevation']) ||
        (!p['valid'] && !Object.is(p['elevation'], 0)) ||
        seen.has(`${p['x']},${p['y']}`)
      )
        return failure('INVALID_CONTRACT', 'Invalid continuation boundary');
      seen.add(`${p['x']},${p['y']}`);
    }
  }
  // Metadata has a strict JSON byte budget before copying/allocating sample arrays.
  const typed = input as unknown as SparseTerrainLayout;
  const provenance = (p: TerrainGenerationProvenance): TerrainGenerationProvenance => ({
    algorithm: 'value-noise-v1',
    seed: p.seed,
    amplitude: p.amplitude,
    wavelength: p.wavelength,
    baseElevation: p.baseElevation,
  });
  const canonical: SparseTerrainLayout = {
    tileSize: 256,
    pageIds: expected,
    logicalSampleCount: count,
    ...(typed.provenance ? { provenance: provenance(typed.provenance) } : {}),
    ...(typed.continuation
      ? {
          continuation: {
            sourceDraftRevision: typed.continuation.sourceDraftRevision,
            anchorBounds: {
              minX: typed.continuation.anchorBounds.minX,
              minY: typed.continuation.anchorBounds.minY,
              maxX: typed.continuation.anchorBounds.maxX,
              maxY: typed.continuation.anchorBounds.maxY,
            },
            mode: typed.continuation.mode,
            parameters: provenance(typed.continuation.parameters),
            boundary: typed.continuation.boundary
              .map((p) => ({
                x: p.x,
                y: p.y,
                valid: p.valid,
                elevation: p.elevation,
              }))
              .sort((a, b) => a.y - b.y || a.x - b.x),
          },
        }
      : {}),
  };
  const json = JSON.stringify(canonical);
  if (json.length > 800_000) return failure('ALLOCATION_LIMIT', 'Sparse metadata budget');
  return { ok: true, value: JSON.parse(json) as SparseTerrainLayout };
}
