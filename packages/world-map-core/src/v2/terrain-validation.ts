import {
  TERRAIN_V2_LIMITS as LIMITS,
  WORLD_MAP_V2_SCHEMA,
  type BlankTerrainInput,
  type TerrainIdentity,
  type TerrainCoordinates,
  type TerrainV2ErrorCode,
  type TerrainV2Result,
} from '@hairuibo/shared-types';

export function failure<T>(code: TerrainV2ErrorCode, message: string): TerrainV2Result<T> {
  return { ok: false, error: { code, message } };
}
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
export function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
export function validId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}
export function validIdentity(value: unknown): value is TerrainIdentity {
  return (
    isRecord(value) &&
    validId(value['projectId']) &&
    validId(value['worldMapId']) &&
    validId(value['documentId'])
  );
}
export function sameIdentity(a: TerrainIdentity, b: TerrainIdentity): boolean {
  return (
    a.projectId === b.projectId && a.worldMapId === b.worldMapId && a.documentId === b.documentId
  );
}
export function validIndex(value: unknown): value is number {
  return finite(value) && Number.isSafeInteger(value) && Math.abs(value) <= LIMITS.maxAbsIndex;
}
export function validElevation(value: unknown): value is number {
  return finite(value) && Number.isFinite(Math.fround(value));
}
/** Unknown input is narrowed and copied; no caller-owned object survives validation. */
export function validateBlankTerrain(input: unknown): TerrainV2Result<BlankTerrainInput> {
  if (
    !isRecord(input) ||
    input['schemaVersion'] !== WORLD_MAP_V2_SCHEMA ||
    !validIdentity(input['identity']) ||
    !validId(input['regionId'])
  )
    return failure('INVALID_CONTRACT', 'Version, UUID identity and region are required');
  const c = input['coordinates'],
    b = input['bounds'];
  if (
    !isRecord(c) ||
    c['frame'] !== 'EAST_NORTH_UP' ||
    c['unit'] !== 'METER' ||
    !finite(c['originEast']) ||
    !finite(c['originNorth']) ||
    !finite(c['spacingEast']) ||
    !finite(c['spacingNorth']) ||
    !isRecord(b) ||
    !validIndex(b['minX']) ||
    !validIndex(b['minY']) ||
    !validIndex(b['maxX']) ||
    !validIndex(b['maxY']) ||
    b['minX'] >= b['maxX'] ||
    b['minY'] >= b['maxY'] ||
    !validElevation(input['baseElevation'])
  )
    return failure('INVALID_CONTRACT', 'Invalid coordinate settings, bounds or elevation');
  const coordinates: TerrainCoordinates = {
    frame: c['frame'],
    unit: c['unit'],
    originEast: c['originEast'],
    originNorth: c['originNorth'],
    spacingEast: c['spacingEast'],
    spacingNorth: c['spacingNorth'],
  };
  for (const [origin, spacing, min, max] of [
    [coordinates.originEast, coordinates.spacingEast, b['minX'], b['maxX']],
    [coordinates.originNorth, coordinates.spacingNorth, b['minY'], b['maxY']],
  ] as const) {
    if (
      spacing < LIMITS.minSpacing ||
      spacing > LIMITS.maxSpacing ||
      [origin, origin + min * spacing, origin + max * spacing].some(
        (v) => !Number.isFinite(v) || Math.abs(v) > LIMITS.maxAbsCoordinate,
      ) ||
      origin + min * spacing >= origin + (min + 1) * spacing ||
      origin + (max - 1) * spacing >= origin + max * spacing
    )
      return failure('INVALID_COORDINATE', 'Spacing or coordinate precision/range is unsupported');
  }
  const bounds = { minX: b['minX'], minY: b['minY'], maxX: b['maxX'], maxY: b['maxY'] };
  const count = (bounds.maxX - bounds.minX + 1) * (bounds.maxY - bounds.minY + 1);
  const blocks =
    (Math.floor(bounds.maxX / 256) - Math.floor(bounds.minX / 256) + 1) *
    (Math.floor(bounds.maxY / 256) - Math.floor(bounds.minY / 256) + 1);
  if (count > LIMITS.maxSamples || blocks > LIMITS.maxBlocks)
    return failure('ALLOCATION_LIMIT', 'Terrain exceeds sample or block budget');
  const holes = input['noData'];
  if (holes !== undefined && (!Array.isArray(holes) || holes.length > LIMITS.maxCommandSamples))
    return failure('ALLOCATION_LIMIT', 'NoData list exceeds budget or is not an array');
  const noData: { x: number; y: number }[] = [];
  const seen = new Set<string>();
  for (const p of holes ?? []) {
    if (
      !isRecord(p) ||
      !validIndex(p['x']) ||
      !validIndex(p['y']) ||
      p['x'] < bounds.minX ||
      p['x'] > bounds.maxX ||
      p['y'] < bounds.minY ||
      p['y'] > bounds.maxY
    )
      return failure('INVALID_CONTRACT', 'NoData sample outside terrain');
    const key = `${p['x']},${p['y']}`;
    if (seen.has(key)) return failure('INVALID_CONTRACT', 'Duplicate NoData sample');
    seen.add(key);
    noData.push({ x: p['x'], y: p['y'] });
  }
  return {
    ok: true,
    value: {
      schemaVersion: WORLD_MAP_V2_SCHEMA,
      identity: {
        projectId: input['identity'].projectId,
        worldMapId: input['identity'].worldMapId,
        documentId: input['identity'].documentId,
      },
      regionId: input['regionId'],
      coordinates,
      bounds,
      baseElevation: Math.fround(input['baseElevation']),
      noData,
    },
  };
}
