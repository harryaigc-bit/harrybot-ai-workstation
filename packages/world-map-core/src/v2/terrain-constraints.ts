import {
  type TerrainReader,
  type TerrainIndexBounds,
  type TerrainSnapshot,
  type TerrainV2Result,
} from '@hairuibo/shared-types';
import { restoreTerrain } from './terrain-snapshot';
import {
  previewRegion,
  stagePreviewRegion,
  terrainLayerLocked,
  validatedPreview,
} from './constraint-staging';
import { failure, finite, isRecord, validElevation } from './terrain-validation';
export interface ElevationControlPoint {
  readonly east: number;
  readonly north: number;
  readonly elevation: number;
}
export interface SlopeConstraintOptions {
  readonly region: TerrainIndexBounds;
  readonly start: ElevationControlPoint;
  readonly end: { readonly east: number; readonly north: number; readonly elevation?: number };
  readonly gradePercent?: number;
}
export interface ControlPointConstraintOptions {
  readonly region: TerrainIndexBounds;
  readonly points: readonly ElevationControlPoint[];
  readonly radius: number;
}

function lattice(
  snapshot: TerrainSnapshot,
  input: unknown,
  region: TerrainIndexBounds,
  reader: TerrainReader,
): TerrainV2Result<ElevationControlPoint & { x: number; y: number }> {
  if (
    !isRecord(input) ||
    !finite(input['east']) ||
    !finite(input['north']) ||
    !validElevation(input['elevation'])
  )
    return failure('INVALID_CONTRACT', 'Explicit finite control coordinates/elevation required');
  const c = snapshot.terrain.coordinates,
    fx = (input['east'] - c.originEast) / c.spacingEast,
    fy = (input['north'] - c.originNorth) / c.spacingNorth;
  const x = Math.round(fx),
    y = Math.round(fy);
  const east = c.originEast + x * c.spacingEast,
    north = c.originNorth + y * c.spacingNorth;
  if (
    Math.abs(input['east'] - east) >
      Number.EPSILON * 4 * Math.max(1, Math.abs(c.originEast), Math.abs(east)) ||
    Math.abs(input['north'] - north) >
      Number.EPSILON * 4 * Math.max(1, Math.abs(c.originNorth), Math.abs(north)) ||
    x < region.minX ||
    x > region.maxX ||
    y < region.minY ||
    y > region.maxY
  )
    return failure(
      'OUTSIDE',
      'Control point must lie exactly on a terrain lattice vertex in the selected region',
    );
  if (reader.readSample(x, y).status !== 'VALID')
    return failure('NO_DATA', 'Control point requires a valid terrain vertex');
  return {
    ok: true,
    value: { east, north, elevation: input['elevation'], x, y },
  };
}
export function previewSlopeConstraint(
  input: unknown,
  options: unknown,
): TerrainV2Result<TerrainSnapshot> {
  const valid = validatedPreview(input);
  if (!valid.ok) return valid;
  const snapshot = valid.value;
  if (terrainLayerLocked(snapshot) || !isRecord(options))
    return failure('INVALID_COMMAND', 'Terrain layer is locked or slope options missing');
  const region = previewRegion(options['region'], snapshot.terrain.bounds);
  if (!region.ok) return region;
  const restored = restoreTerrain(snapshot);
  if (!restored.ok) return restored;
  const start = lattice(snapshot, options['start'], region.value, restored.value),
    rawEnd = options['end'];
  if (!start.ok) return start;
  if (
    !isRecord(rawEnd) ||
    !finite(rawEnd['east']) ||
    !finite(rawEnd['north']) ||
    (rawEnd['elevation'] === undefined) === (options['gradePercent'] === undefined)
  )
    return failure('INVALID_CONTRACT', 'Specify endpoint elevation or grade percent, exactly one');
  const dx = rawEnd['east'] - start.value.east,
    dy = rawEnd['north'] - start.value.north,
    length = Math.hypot(dx, dy);
  if (
    !Number.isFinite(length) ||
    length <= 0 ||
    (options['gradePercent'] !== undefined && !finite(options['gradePercent']))
  )
    return failure('INVALID_CONTRACT', 'Slope direction/grade is invalid');
  const elevation =
    rawEnd['elevation'] ??
    start.value.elevation + (length * (options['gradePercent'] as number)) / 100;
  const end = lattice(snapshot, { ...rawEnd, elevation }, region.value, restored.value);
  if (!end.ok) return end;
  const gradient = (end.value.elevation - start.value.elevation) / (length * length),
    c = snapshot.terrain.coordinates;
  return stagePreviewRegion(snapshot, region.value, (x, y, before) =>
    before.valid
      ? {
          ok: true,
          value: {
            valid: true,
            elevation:
              start.value.elevation +
              ((c.originEast + x * c.spacingEast - start.value.east) * dx +
                (c.originNorth + y * c.spacingNorth - start.value.north) * dy) *
                gradient,
          },
        }
      : failure('NO_DATA', 'Slope region contains NoData'),
  );
}
export function previewControlPointConstraint(
  input: unknown,
  options: unknown,
): TerrainV2Result<TerrainSnapshot> {
  const valid = validatedPreview(input);
  if (!valid.ok) return valid;
  const snapshot = valid.value;
  if (
    terrainLayerLocked(snapshot) ||
    !isRecord(options) ||
    !Array.isArray(options['points']) ||
    options['points'].length < 1 ||
    options['points'].length > 256 ||
    !finite(options['radius']) ||
    options['radius'] <= 0 ||
    options['radius'] > 1e9
  )
    return failure('INVALID_COMMAND', 'Invalid controls/radius or terrain layer locked');
  const region = previewRegion(options['region'], snapshot.terrain.bounds);
  if (!region.ok) return region;
  const count =
    (region.value.maxX - region.value.minX + 1) * (region.value.maxY - region.value.minY + 1);
  if (count * options['points'].length > 4_000_000)
    return failure('ALLOCATION_LIMIT', 'Control solver work budget');
  const restored = restoreTerrain(snapshot);
  if (!restored.ok) return restored;
  const points: (ElevationControlPoint & { x: number; y: number; correction: number })[] = [];
  for (const inputPoint of options['points']) {
    const checked = lattice(snapshot, inputPoint, region.value, restored.value);
    if (!checked.ok) return checked;
    const p = checked.value,
      existing = points.find((q) => q.x === p.x && q.y === p.y);
    if (existing) {
      if (!Object.is(existing.elevation, p.elevation))
        return failure('INVALID_CONTRACT', 'Conflicting duplicate controls');
      continue;
    }
    const before = restored.value.readSample(p.x, p.y);
    points.push({
      ...p,
      correction: p.elevation - (before.status === 'VALID' ? before.elevation : 0),
    });
  }
  const radius = options['radius'],
    c = snapshot.terrain.coordinates;
  return stagePreviewRegion(snapshot, region.value, (x, y, before) => {
    const exact = points.find((p) => p.x === x && p.y === y);
    if (exact) return { ok: true, value: { valid: true, elevation: exact.elevation } };
    let weighted = 0,
      weights = 0,
      influence = 0;
    for (const p of points) {
      const distance = Math.hypot(
        c.originEast + x * c.spacingEast - p.east,
        c.originNorth + y * c.spacingNorth - p.north,
      );
      if (distance >= radius) continue;
      const t = 1 - distance / radius,
        smooth = t * t * (3 - 2 * t),
        weight = smooth / (distance * distance);
      weighted += weight * p.correction;
      weights += weight;
      influence = Math.max(influence, smooth);
    }
    if (!weights) return { ok: true, value: before };
    if (!before.valid) return failure('NO_DATA', 'Control influence covers a NoData vertex');
    return {
      ok: true,
      value: { valid: true, elevation: before.elevation + (weighted / weights) * influence },
    };
  });
}
