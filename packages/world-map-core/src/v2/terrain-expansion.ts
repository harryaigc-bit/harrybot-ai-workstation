import type {
  TerrainContinuation,
  TerrainIndexBounds,
  TerrainReader,
  TerrainSampleValue,
  TerrainSnapshot,
  TerrainV2Result,
} from '@hairuibo/shared-types';
import { SparseTerrain } from './sparse-terrain';
import { failure } from './terrain-validation';
import { generationProvenance, terrainNoise } from './terrain-generation';
import { SPARSE_LIMITS, validateSparseInput } from './sparse-validation';
import { restoreTerrain } from './terrain-snapshot';

export interface TerrainExpansionOptions {
  readonly mode: 'FLAT' | 'NATURAL';
  readonly seed?: string;
  readonly amplitude?: number;
  readonly wavelength?: number;
}
export function expansionBounds(
  reader: TerrainReader,
  direction: string,
  extent: number,
): TerrainV2Result<TerrainIndexBounds> {
  if (!Number.isSafeInteger(extent) || extent <= 0)
    return failure('INVALID_CONTRACT', 'Expansion extent must be positive lattice cells');
  const b = { ...reader.describe().bounds };
  if (direction === 'NORTH') b.maxY += extent;
  else if (direction === 'SOUTH') b.minY -= extent;
  else if (direction === 'EAST') b.maxX += extent;
  else if (direction === 'WEST') b.minX -= extent;
  else return failure('INVALID_CONTRACT', 'Invalid expansion direction');
  return { ok: true, value: b };
}
function sample(reader: TerrainReader, x: number, y: number): TerrainSampleValue {
  const v = reader.readSample(x, y);
  return { valid: v.status === 'VALID', elevation: v.status === 'VALID' ? v.elevation : 0 };
}
function continuation(
  reader: TerrainReader,
  options: TerrainExpansionOptions,
): TerrainV2Result<TerrainContinuation> {
  const b = reader.describe().bounds;
  if (2 * (b.maxX - b.minX + b.maxY - b.minY) > SPARSE_LIMITS.maxBoundarySamples)
    return failure('ALLOCATION_LIMIT', 'Original expansion anchor boundary budget');
  const params = generationProvenance({
    seed: options.seed ?? 'worldmap-continuation',
    amplitude: options.amplitude ?? 20,
    wavelength: options.wavelength ?? 100,
  });
  if (!params.ok) return params;
  const boundary: TerrainContinuation['boundary'][number][] = [];
  for (let x = b.minX; x <= b.maxX; x++) {
    boundary.push({ x, y: b.minY, ...sample(reader, x, b.minY) });
    boundary.push({ x, y: b.maxY, ...sample(reader, x, b.maxY) });
  }
  for (let y = b.minY + 1; y < b.maxY; y++) {
    boundary.push({ x: b.minX, y, ...sample(reader, b.minX, y) });
    boundary.push({ x: b.maxX, y, ...sample(reader, b.maxX, y) });
  }
  boundary.sort((a, b) => a.y - b.y || a.x - b.x);
  return {
    ok: true,
    value: {
      sourceDraftRevision: reader.describe().draftRevision,
      anchorBounds: { ...b },
      boundary,
      mode: options.mode,
      parameters: params.value,
    },
  };
}
/** Pure topology planning. Original anchor/parameters persist through every
 * expansion so north→east and east→north produce identical new terrain. */
export function planTerrainExpansion(
  reader: TerrainReader,
  target: TerrainIndexBounds,
  options: TerrainExpansionOptions,
  sourceSnapshot?: TerrainSnapshot,
): TerrainV2Result<TerrainSnapshot> {
  if (!['FLAT', 'NATURAL'].includes(options.mode))
    return failure('INVALID_CONTRACT', 'Invalid continuation mode');
  const d = reader.describe(),
    b = d.bounds;
  const terrain = validateSparseInput({
    schemaVersion: d.schemaVersion,
    identity: d.identity,
    regionId: d.regionId,
    coordinates: d.coordinates,
    bounds: target,
    baseElevation: 0,
    noData: [],
  });
  if (!terrain.ok) return terrain;
  if (target.minX > b.minX || target.minY > b.minY || target.maxX < b.maxX || target.maxY < b.maxY)
    return failure('INVALID_CONTRACT', 'Expansion cannot shrink or overwrite terrain');
  const source =
    sourceSnapshot ?? (reader instanceof SparseTerrain ? reader.snapshot() : undefined);
  let metadata: TerrainSnapshot['sparse'];
  if (source) {
    const restored = restoreTerrain(source);
    if (!restored.ok) return restored;
    metadata =
      restored.value instanceof SparseTerrain ? restored.value.snapshot().sparse : undefined;
    const s = restored.value.describe();
    if (
      JSON.stringify(s.identity) !== JSON.stringify(d.identity) ||
      JSON.stringify(s.bounds) !== JSON.stringify(b) ||
      JSON.stringify(s.coordinates) !== JSON.stringify(d.coordinates) ||
      s.regionId !== d.regionId
    )
      return failure('REVISION_CONFLICT', 'Stale expansion source metadata');
    for (let y = b.minY; y <= b.maxY; y++)
      for (let x = b.minX; x <= b.maxX; x++) {
        const a = sample(reader, x, y),
          other = sample(restored.value, x, y);
        if (a.valid !== other.valid || !Object.is(a.elevation, other.elevation))
          return failure('REVISION_CONFLICT', 'Stale expansion source samples');
      }
  }
  const original = metadata?.continuation,
    created = original ? { ok: true as const, value: original } : continuation(reader, options);
  if (!created.ok) return created;
  const anchor = created.value,
    p = anchor.parameters;
  if (
    anchor.mode !== options.mode ||
    (options.seed !== undefined && options.seed !== p.seed) ||
    (options.amplitude !== undefined && options.amplitude !== p.amplitude) ||
    (options.wavelength !== undefined && options.wavelength !== p.wavelength)
  )
    return failure('INVALID_CONTRACT', 'Continuation parameters are fixed by the original anchor');
  const points = new Map(anchor.boundary.map((point) => [`${point.x},${point.y}`, point])),
    ab = anchor.anchorBounds,
    c = d.coordinates;
  const doc = SparseTerrain.create(terrain.value, {
    continuation: anchor,
    provenance: metadata?.provenance,
    initializer: (x, y) => {
      if (x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY) return sample(reader, x, y);
      const ax = Math.max(ab.minX, Math.min(ab.maxX, x)),
        ay = Math.max(ab.minY, Math.min(ab.maxY, y)),
        nearest = points.get(`${ax},${ay}`);
      if (!nearest?.valid) return { valid: false, elevation: 0 };
      const distance = Math.hypot((x - ax) * c.spacingEast, (y - ay) * c.spacingNorth),
        fade = Math.min(1, distance / p.wavelength);
      const delta =
        options.mode === 'NATURAL'
          ? (terrainNoise(c.originEast + x * c.spacingEast, c.originNorth + y * c.spacingNorth, p) -
              terrainNoise(
                c.originEast + ax * c.spacingEast,
                c.originNorth + ay * c.spacingNorth,
                p,
              )) *
            fade *
            fade *
            (3 - 2 * fade)
          : 0;
      return { valid: true, elevation: nearest.elevation + delta };
    },
  });
  return doc.ok ? { ok: true, value: doc.value.snapshot() } : doc;
}
