import {
  TERRAIN_V2_LIMITS,
  WORLD_MAP_V2_SCHEMA,
  type TerrainEditReceipt,
  type TerrainPatch,
  type TerrainReader,
  type TerrainSampleChange,
  type TerrainV2Result,
} from '@hairuibo/shared-types';
import { TerrainDocument, sameSample } from './terrain-document';
import {
  failure,
  isRecord,
  sameIdentity,
  validElevation,
  validIdentity,
  validIndex,
} from './terrain-validation';

/** Pure planning. A failure leaves both samples and revision untouched. */
export function planTerrainCommand(
  document: TerrainReader,
  input: unknown,
): TerrainV2Result<TerrainPatch> {
  if (
    !isRecord(input) ||
    input['schemaVersion'] !== WORLD_MAP_V2_SCHEMA ||
    !validIdentity(input['identity']) ||
    (input['kind'] !== 'SET_ELEVATION' && input['kind'] !== 'OFFSET_ELEVATION') ||
    !validElevation(input['elevation'])
  )
    return failure('INVALID_COMMAND', 'Invalid command schema, kind, identity or elevation');
  const identity = document.describe().identity;
  if (!sameIdentity(input['identity'], identity))
    return failure('SCOPE_MISMATCH', 'Command belongs to another document');
  const samples = input['samples'];
  if (
    !Array.isArray(samples) ||
    samples.length === 0 ||
    samples.length > TERRAIN_V2_LIMITS.maxCommandSamples
  )
    return failure('INVALID_COMMAND', 'Command sample count is outside the budget');
  const changes: TerrainSampleChange[] = [],
    seen = new Set<string>();
  for (const p of samples) {
    if (!isRecord(p) || !validIndex(p['x']) || !validIndex(p['y']))
      return failure('INVALID_COMMAND', 'Invalid sample index');
    const x = p['x'],
      y = p['y'],
      key = `${x},${y}`;
    if (seen.has(key)) return failure('INVALID_COMMAND', 'Duplicate command sample');
    seen.add(key);
    const current = document.readSample(x, y);
    if (current.status === 'PENDING')
      return failure('PENDING', 'Load authoritative samples before command planning');
    if (current.status === 'OUTSIDE' || current.status === 'INVALID_COORDINATE')
      return failure('OUTSIDE', 'Command outside terrain');
    if (current.status === 'NO_DATA' && input['kind'] === 'OFFSET_ELEVATION')
      return failure('NO_DATA', 'Cannot offset an unknown elevation');
    const before = {
      valid: current.status === 'VALID',
      elevation: current.status === 'VALID' ? current.elevation : 0,
    };
    const value =
      input['kind'] === 'SET_ELEVATION'
        ? input['elevation']
        : before.elevation + input['elevation'];
    if (!validElevation(value))
      return failure('INVALID_COMMAND', 'Elevation exceeds Float32 range');
    const after = { valid: true, elevation: Math.fround(value) };
    if (!sameSample(before, after))
      changes.push(
        Object.freeze({ x, y, before: Object.freeze(before), after: Object.freeze(after) }),
      );
  }
  return {
    ok: true,
    value: Object.freeze({
      schemaVersion: WORLD_MAP_V2_SCHEMA,
      identity: Object.freeze(identity),
      changes: Object.freeze(changes),
    }),
  };
}
export function applyTerrainCommand(
  document: TerrainDocument,
  input: unknown,
  expectedRevision: number,
): TerrainV2Result<TerrainEditReceipt> {
  const patch = planTerrainCommand(document, input);
  return patch.ok ? document.applyPatch(patch.value, expectedRevision) : patch;
}
