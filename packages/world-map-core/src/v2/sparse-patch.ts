import {
  TERRAIN_V2_LIMITS,
  type TerrainPatch,
  type TerrainReader,
  type TerrainSampleValue,
  type TerrainSampleChange,
  type TerrainV2Result,
} from '@hairuibo/shared-types';
import {
  failure,
  isRecord,
  sameIdentity,
  validElevation,
  validIdentity,
  validIndex,
} from './terrain-validation';
import { sameSample } from './terrain-document';
import { sampleOwner } from './terrain-ownership';
import { SPARSE_LIMITS } from './sparse-validation';

function sample(input: unknown): input is TerrainSampleValue {
  return (
    isRecord(input) &&
    typeof input['valid'] === 'boolean' &&
    validElevation(input['elevation']) &&
    Object.is(Math.fround(input['elevation']), input['elevation']) &&
    (input['valid'] || Object.is(input['elevation'], 0))
  );
}
export function validateSparsePatch(
  reader: TerrainReader,
  input: unknown,
  direction: string,
): TerrainV2Result<TerrainPatch> {
  if (direction !== 'FORWARD' && direction !== 'BACKWARD')
    return failure('INVALID_PATCH', 'Invalid direction');
  if (!isRecord(input) || input['schemaVersion'] !== '2.0.0' || !validIdentity(input['identity']))
    return failure('INVALID_PATCH', 'Invalid sparse patch');
  const identity = reader.describe().identity;
  if (!sameIdentity(input['identity'], identity))
    return failure('SCOPE_MISMATCH', 'Sparse patch scope mismatch');
  const list = input['changes'];
  if (!Array.isArray(list) || list.length > TERRAIN_V2_LIMITS.maxCommandSamples)
    return failure('INVALID_PATCH', 'Sparse patch sample budget');
  const seen = new Set<string>(),
    pages = new Set<string>(),
    changes: TerrainSampleChange[] = [];
  for (const entry of list) {
    if (
      !isRecord(entry) ||
      !validIndex(entry['x']) ||
      !validIndex(entry['y']) ||
      !sample(entry['before']) ||
      !sample(entry['after'])
    )
      return failure('INVALID_PATCH', 'Invalid sparse change');
    const x = entry['x'],
      y = entry['y'],
      key = `${x},${y}`;
    if (seen.has(key)) return failure('INVALID_PATCH', 'Duplicate sparse change');
    seen.add(key);
    pages.add(sampleOwner(x, y).tileId);
    if (pages.size > SPARSE_LIMITS.maxCommandPages)
      return failure('ALLOCATION_LIMIT', 'Atomic sparse patch page budget');
    const current = reader.readSample(x, y);
    if (current.status === 'PENDING')
      return failure('PENDING', 'Load authoritative samples before patch validation');
    if (current.status === 'OUTSIDE' || current.status === 'INVALID_COORDINATE')
      return failure('OUTSIDE', 'Sparse patch outside');
    const actual = {
      valid: current.status === 'VALID',
      elevation: current.status === 'VALID' ? current.elevation : 0,
    };
    if (!sameSample(actual, direction === 'FORWARD' ? entry['before'] : entry['after']))
      return failure('REVISION_CONFLICT', 'Sparse patch before/after mismatch');
    if (!sameSample(entry['before'], entry['after']))
      changes.push(
        Object.freeze({
          x,
          y,
          before: Object.freeze({ ...entry['before'] }),
          after: Object.freeze({ ...entry['after'] }),
        }),
      );
  }
  return {
    ok: true,
    value: Object.freeze({
      schemaVersion: '2.0.0',
      identity: Object.freeze(identity),
      changes: Object.freeze(changes),
    }),
  };
}
