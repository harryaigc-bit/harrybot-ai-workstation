import type {
  EditableTerrainDocument,
  TerrainReader,
  TerrainSnapshot,
  TerrainV2Result,
} from '@hairuibo/shared-types';
import { TerrainDocument } from './terrain-document';
import { SparseTerrain } from './sparse-terrain';
import { failure, isRecord, validateBlankTerrain } from './terrain-validation';
import { validateScene } from './scene-validation';

/** Detached exact Float32/validity snapshot. Metadata is canonical and contains no paths. */
export function captureTerrain(reader: TerrainReader): TerrainSnapshot {
  if (reader instanceof SparseTerrain) return reader.snapshot();
  const d = reader.describe(),
    b = d.bounds;
  const samples = new Uint8Array(d.sampleCount * 5),
    view = new DataView(samples.buffer);
  let offset = 0;
  for (let y = b.minY; y <= b.maxY; y++)
    for (let x = b.minX; x <= b.maxX; x++) {
      const v = reader.readSample(x, y);
      if (v.status !== 'VALID' && v.status !== 'NO_DATA')
        throw new Error('Inconsistent terrain reader');
      view.setFloat32(offset, v.status === 'VALID' ? v.elevation : 0, true);
      samples[offset + 4] = v.status === 'VALID' ? 1 : 0;
      offset += 5;
    }
  return {
    snapshotVersion: '2.1.0',
    terrain: {
      schemaVersion: d.schemaVersion,
      identity: { ...d.identity },
      regionId: d.regionId,
      coordinates: { ...d.coordinates },
      bounds: { ...b },
      baseElevation: 0,
      noData: [],
    },
    samples,
  };
}
export function validateTerrainSnapshot(input: unknown): TerrainV2Result<TerrainSnapshot> {
  const scene = validateScene(isRecord(input) ? input['scene'] : undefined);
  if (!scene.ok) return scene;
  if (isRecord(input) && input['snapshotVersion'] === '2.2.0') {
    const restored = SparseTerrain.fromSnapshot(input as unknown as TerrainSnapshot);
    return restored.ok
      ? {
          ok: true,
          value: {
            ...restored.value.snapshot(),
            ...(isRecord(input) && input['scene'] !== undefined ? { scene: scene.value } : {}),
          },
        }
      : restored;
  }
  if (
    !isRecord(input) ||
    input['snapshotVersion'] !== '2.1.0' ||
    !(input['samples'] instanceof Uint8Array)
  )
    return failure('INVALID_CONTRACT', 'Invalid terrain snapshot version or sample buffer');
  const blank = validateBlankTerrain(input['terrain']);
  if (!blank.ok) return blank;
  const t = blank.value,
    b = t.bounds,
    count = (b.maxX - b.minX + 1) * (b.maxY - b.minY + 1);
  const source = input['samples'];
  if (source.byteLength !== count * 5)
    return failure('ALLOCATION_LIMIT', 'Snapshot sample size does not match bounds');
  // Buffer.slice() aliases and SharedArrayBuffer callers can race validation.
  // Copy through typed-array internals BEFORE validation, without subclass slice().
  const bytes = new Uint8Array(source.byteLength);
  bytes.set(source);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 0; offset < bytes.byteLength; offset += 5) {
    const height = view.getFloat32(offset, true),
      valid = bytes[offset + 4];
    if (
      (valid !== 0 && valid !== 1) ||
      !Number.isFinite(height) ||
      (valid === 0 && !Object.is(height, 0))
    )
      return failure('INVALID_CONTRACT', 'Invalid elevation or NoData encoding');
  }
  return {
    ok: true,
    value: {
      snapshotVersion: '2.1.0',
      terrain: { ...t, noData: [], baseElevation: 0 },
      samples: bytes,
      ...(input['scene'] !== undefined ? { scene: scene.value } : {}),
    },
  };
}
export function restoreTerrain(
  input: unknown,
  draftRevision = 0,
): TerrainV2Result<EditableTerrainDocument> {
  const scene = validateScene(isRecord(input) ? input['scene'] : undefined);
  if (!scene.ok) return scene;
  if (isRecord(input) && input['snapshotVersion'] === '2.2.0')
    return SparseTerrain.fromSnapshot(input as unknown as TerrainSnapshot, draftRevision);
  const valid = validateTerrainSnapshot(input);
  return valid.ok ? TerrainDocument.fromValidatedSnapshot(valid.value, draftRevision) : valid;
}
export function sameTerrainContent(a: TerrainSnapshot, b: TerrainSnapshot): boolean {
  if (
    a.snapshotVersion !== b.snapshotVersion ||
    JSON.stringify(a.scene) !== JSON.stringify(b.scene) ||
    JSON.stringify(a.sparse) !== JSON.stringify(b.sparse) ||
    JSON.stringify(a.terrain) !== JSON.stringify(b.terrain) ||
    a.samples.length !== b.samples.length
  )
    return false;
  for (let i = 0; i < a.samples.length; i++) if (a.samples[i] !== b.samples[i]) return false;
  return true;
}
