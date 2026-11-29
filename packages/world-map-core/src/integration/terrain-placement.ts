/**
 * Terrain placement — Pre-M14 World Map integration reservation (pure).
 *
 * Converts single points between the World Map frame (x = east, y = north, meters)
 * and the B07 terrain frame (right-handed Y-up: x = east, y = up, z = south, meters)
 * using a stored TerrainPlacement (origin, rotation about the up axis, uniform scale).
 *
 * BOUNDARY: point/extent math only. No mesh conversion, no terrain sampling (a 2D map
 * point has no elevation unless the caller supplies one), no rendering.
 */

import {
  TERRAIN_PLACEMENT_CONTRACT_VERSION,
  type MapFramePoint,
  type TerrainFrameBounds,
  type TerrainFramePoint,
  type TerrainPlacement,
  type WorldMapExtent,
  type WorldMapValidationError,
  type WorldMapValidationResult,
} from '@hairuibo/shared-types';

/** Identity placement: terrain origin at the map origin, no rotation, 1 map meter per terrain meter. */
export const DEFAULT_TERRAIN_PLACEMENT: TerrainPlacement = Object.freeze({
  contractVersion: TERRAIN_PLACEMENT_CONTRACT_VERSION,
  origin: Object.freeze({ x: 0, y: 0, elevation: 0 }),
  rotationDegrees: 0,
  scale: 1,
});

/** Largest |coordinate| accepted for an origin (1e9 m ≈ 6.7 AU — rejects garbage, not worlds). */
const MAX_ABS_ORIGIN = 1e9;
/**
 * Accepted scale range. Scale must be strictly positive (0 is not invertible, negative would
 * mirror the frame and flip handedness); the bounds keep both directions finite.
 */
export const TERRAIN_PLACEMENT_MIN_SCALE = 1e-6;
export const TERRAIN_PLACEMENT_MAX_SCALE = 1e6;

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Validate an untrusted placement value. */
export function validateTerrainPlacement(value: unknown): WorldMapValidationResult {
  const errors: WorldMapValidationError[] = [];
  const push = (field: string, message: string, v?: unknown): void => {
    errors.push({ field, message, value: v });
  };
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {
      valid: false,
      errors: [{ field: 'placement', message: 'placement must be an object', value }],
    };
  }
  const p = value as Record<string, unknown>;
  if (p['contractVersion'] !== TERRAIN_PLACEMENT_CONTRACT_VERSION) {
    push(
      'contractVersion',
      `contractVersion must be ${TERRAIN_PLACEMENT_CONTRACT_VERSION}`,
      p['contractVersion'],
    );
  }
  const origin = p['origin'];
  if (typeof origin !== 'object' || origin === null || Array.isArray(origin)) {
    push('origin', 'origin must be an object {x, y, elevation}', origin);
  } else {
    const o = origin as Record<string, unknown>;
    for (const key of ['x', 'y', 'elevation'] as const) {
      if (!finite(o[key])) push(`origin.${key}`, `origin.${key} must be a finite number`, o[key]);
      else if (Math.abs(o[key]) > MAX_ABS_ORIGIN)
        push(`origin.${key}`, `origin.${key} must be within ±${MAX_ABS_ORIGIN} m`, o[key]);
    }
    for (const key of Object.keys(o)) {
      if (!['x', 'y', 'elevation'].includes(key)) push(`origin.${key}`, 'unknown field');
    }
  }
  if (!finite(p['rotationDegrees'])) {
    push('rotationDegrees', 'rotationDegrees must be a finite number', p['rotationDegrees']);
  } else if (p['rotationDegrees'] <= -360 || p['rotationDegrees'] >= 360) {
    push('rotationDegrees', 'rotationDegrees must be within (-360, 360)', p['rotationDegrees']);
  }
  if (!finite(p['scale']) || p['scale'] <= 0) {
    push(
      'scale',
      'scale must be a positive finite number (0 or negative is not invertible)',
      p['scale'],
    );
  } else if (p['scale'] < TERRAIN_PLACEMENT_MIN_SCALE || p['scale'] > TERRAIN_PLACEMENT_MAX_SCALE) {
    push(
      'scale',
      `scale must be within [${TERRAIN_PLACEMENT_MIN_SCALE}, ${TERRAIN_PLACEMENT_MAX_SCALE}]`,
      p['scale'],
    );
  }
  for (const key of Object.keys(p)) {
    if (!['contractVersion', 'origin', 'rotationDegrees', 'scale'].includes(key)) {
      push(key, 'unknown field');
    }
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Read a stored placement (t_terrain.placement_json). null/empty → the default placement.
 * A stored value that no longer validates is reported, never silently replaced.
 */
export function parseStoredTerrainPlacement(
  json: string | null | undefined,
):
  | { readonly ok: true; readonly placement: TerrainPlacement; readonly isDefault: boolean }
  | { readonly ok: false; readonly errors: readonly WorldMapValidationError[] } {
  if (json === null || json === undefined || json === '') {
    return { ok: true, placement: DEFAULT_TERRAIN_PLACEMENT, isDefault: true };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json) as unknown;
  } catch {
    return {
      ok: false,
      errors: [{ field: 'placement', message: 'stored placement is not valid JSON' }],
    };
  }
  const result = validateTerrainPlacement(parsed);
  if (!result.valid) return { ok: false, errors: result.errors };
  return { ok: true, placement: parsed as TerrainPlacement, isDefault: false };
}

function radians(placement: TerrainPlacement): number {
  return (placement.rotationDegrees * Math.PI) / 180;
}

/** Avoid "-0" in results so serialized coordinates stay stable. */
function clean(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

/** World Map frame → terrain frame. Elevation stays null when the map point has none. */
export function mapPointToTerrain(
  point: MapFramePoint,
  placement: TerrainPlacement,
): TerrainFramePoint {
  const theta = radians(placement);
  const dx = point.x - placement.origin.x;
  const dy = point.y - placement.origin.y;
  // rotate by -theta into the terrain's own east/north axes
  const east = (Math.cos(theta) * dx + Math.sin(theta) * dy) / placement.scale;
  const north = (-Math.sin(theta) * dx + Math.cos(theta) * dy) / placement.scale;
  const up =
    point.elevation === null
      ? null
      : (point.elevation - placement.origin.elevation) / placement.scale;
  return { x: clean(east), y: up === null ? null : clean(up), z: clean(-north) };
}

/** Terrain frame → World Map frame (exact inverse of mapPointToTerrain). */
export function terrainPointToMap(
  point: TerrainFramePoint,
  placement: TerrainPlacement,
): MapFramePoint {
  const theta = radians(placement);
  const east = point.x * placement.scale;
  const north = -point.z * placement.scale;
  const dx = Math.cos(theta) * east - Math.sin(theta) * north;
  const dy = Math.sin(theta) * east + Math.cos(theta) * north;
  return {
    x: clean(dx + placement.origin.x),
    y: clean(dy + placement.origin.y),
    elevation:
      point.y === null ? null : clean(point.y * placement.scale + placement.origin.elevation),
  };
}

/** Axis-aligned World Map extent covered by terrain bounds (the four horizontal corners). */
export function terrainBoundsToMapExtent(
  bounds: TerrainFrameBounds,
  placement: TerrainPlacement,
): WorldMapExtent {
  const corners = [
    { x: bounds.minX, z: bounds.minZ },
    { x: bounds.minX, z: bounds.maxZ },
    { x: bounds.maxX, z: bounds.minZ },
    { x: bounds.maxX, z: bounds.maxZ },
  ].map((c) => terrainPointToMap({ x: c.x, y: null, z: c.z }, placement));
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}
