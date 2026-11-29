import {
  TERRAIN_TILE_SIZE,
  TERRAIN_V2_LIMITS,
  WORLD_MAP_V2_SCHEMA,
  type BlankTerrainInput,
  type TerrainDescriptor,
  type TerrainEditReceipt,
  type TerrainHeightResult,
  type TerrainPatch,
  type TerrainReader,
  type TerrainSampleChange,
  type TerrainSampleValue,
  type TerrainV2Result,
  type TerrainSnapshot,
} from '@hairuibo/shared-types';
import { dirtyForSamples, sampleOwner } from './terrain-ownership';
import {
  failure,
  isRecord,
  sameIdentity,
  validElevation,
  validIdentity,
  validIndex,
  validateBlankTerrain,
} from './terrain-validation';

interface SampleBlock {
  heights: Float32Array;
  validity: Uint8Array;
}
function sampleValue(value: unknown): value is TerrainSampleValue {
  return (
    isRecord(value) &&
    typeof value['valid'] === 'boolean' &&
    validElevation(value['elevation']) &&
    Object.is(Math.fround(value['elevation']), value['elevation']) &&
    (value['valid'] || Object.is(value['elevation'], 0))
  );
}
export function sameSample(a: TerrainSampleValue, b: TerrainSampleValue): boolean {
  return a.valid === b.valid && Object.is(a.elevation, b.elevation);
}

/** Owns all mutable sample storage. No array or mutable metadata escapes this class. */
export class TerrainDocument implements TerrainReader {
  readonly #blocks = new Map<string, SampleBlock>();
  readonly #input: BlankTerrainInput;
  #revision = 0;

  private constructor(input: BlankTerrainInput) {
    this.#input = input;
    const b = input.bounds;
    for (let ty = Math.floor(b.minY / 256); ty <= Math.floor(b.maxY / 256); ty++)
      for (let tx = Math.floor(b.minX / 256); tx <= Math.floor(b.maxX / 256); tx++) {
        const count = TERRAIN_TILE_SIZE ** 2;
        this.#blocks.set(`${tx},${ty}`, {
          heights: new Float32Array(count).fill(input.baseElevation),
          validity: new Uint8Array(count).fill(1),
        });
      }
    for (const p of input.noData ?? []) this.write(p.x, p.y, { valid: false, elevation: 0 });
  }

  static create(input: unknown): TerrainV2Result<TerrainDocument> {
    const checked = validateBlankTerrain(input);
    if (!checked.ok) return checked;
    return { ok: true, value: new TerrainDocument(checked.value) };
  }

  /** Called by the snapshot validator; still validates bytes before allocating mutable truth. */
  static fromValidatedSnapshot(
    snapshot: TerrainSnapshot,
    draftRevision: number,
  ): TerrainV2Result<TerrainDocument> {
    const checked = validateBlankTerrain(snapshot.terrain);
    if (!checked.ok) return checked;
    const b = checked.value.bounds,
      count = (b.maxX - b.minX + 1) * (b.maxY - b.minY + 1);
    if (
      !Number.isSafeInteger(draftRevision) ||
      draftRevision < 0 ||
      snapshot.samples.byteLength !== count * 5
    )
      return failure('INVALID_CONTRACT', 'Invalid restored revision or byte length');
    const view = new DataView(
      snapshot.samples.buffer,
      snapshot.samples.byteOffset,
      snapshot.samples.byteLength,
    );
    for (let i = 0; i < count; i++) {
      const elevation = view.getFloat32(i * 5, true),
        valid = snapshot.samples[i * 5 + 4];
      if (
        (valid !== 0 && valid !== 1) ||
        !Number.isFinite(elevation) ||
        (valid === 0 && !Object.is(elevation, 0))
      )
        return failure('INVALID_CONTRACT', 'Invalid restored sample');
    }
    const doc = new TerrainDocument(checked.value);
    let i = 0;
    for (let y = b.minY; y <= b.maxY; y++)
      for (let x = b.minX; x <= b.maxX; x++) {
        doc.write(x, y, {
          valid: snapshot.samples[i * 5 + 4] === 1,
          elevation: view.getFloat32(i * 5, true),
        });
        i++;
      }
    doc.#revision = draftRevision;
    return { ok: true, value: doc };
  }

  describe(): TerrainDescriptor {
    const i = this.#input,
      b = i.bounds;
    return {
      schemaVersion: WORLD_MAP_V2_SCHEMA,
      identity: { ...i.identity },
      regionId: i.regionId,
      coordinates: { ...i.coordinates },
      bounds: { ...b },
      baseRevision: 0,
      draftRevision: this.#revision,
      ownerTileIds: [...this.#blocks.keys()].sort(),
      sampleCount: (b.maxX - b.minX + 1) * (b.maxY - b.minY + 1),
      allocatedBytes: this.#blocks.size * TERRAIN_TILE_SIZE ** 2 * 5,
    };
  }

  readSample(x: number, y: number): TerrainHeightResult {
    if (!validIndex(x) || !validIndex(y)) return { status: 'INVALID_COORDINATE' };
    const b = this.#input.bounds;
    if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) return { status: 'OUTSIDE' };
    const { tileId, offset } = sampleOwner(x, y),
      block = this.#blocks.get(tileId);
    const height = block?.heights[offset];
    if (!block || height === undefined || block.validity[offset] !== 1)
      return { status: 'NO_DATA' };
    return { status: 'VALID', elevation: height };
  }

  /** The only mutation boundary: validate ALL changes, including expected values, before writing. */
  applyPatch(
    input: unknown,
    expectedRevision: number,
    direction: string = 'FORWARD',
  ): TerrainV2Result<TerrainEditReceipt> {
    if (
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision !== this.#revision ||
      this.#revision >= Number.MAX_SAFE_INTEGER
    )
      return failure('REVISION_CONFLICT', 'Expected draft revision does not match');
    if (direction !== 'FORWARD' && direction !== 'BACKWARD')
      return failure('INVALID_PATCH', 'Invalid patch direction');
    if (
      !isRecord(input) ||
      input['schemaVersion'] !== WORLD_MAP_V2_SCHEMA ||
      !validIdentity(input['identity'])
    )
      return failure('INVALID_PATCH', 'Invalid patch schema or identity');
    if (!sameIdentity(input['identity'], this.#input.identity))
      return failure('SCOPE_MISMATCH', 'Patch belongs to another document');
    const list = input['changes'];
    if (!Array.isArray(list) || list.length > TERRAIN_V2_LIMITS.maxCommandSamples)
      return failure('INVALID_PATCH', 'Invalid patch size');
    const changes: TerrainSampleChange[] = [],
      seen = new Set<string>();
    for (const entry of list) {
      if (
        !isRecord(entry) ||
        !validIndex(entry['x']) ||
        !validIndex(entry['y']) ||
        !sampleValue(entry['before']) ||
        !sampleValue(entry['after'])
      )
        return failure('INVALID_PATCH', 'Invalid sample change');
      const x = entry['x'],
        y = entry['y'],
        key = `${x},${y}`;
      if (seen.has(key)) return failure('INVALID_PATCH', 'Duplicate sample change');
      seen.add(key);
      const current = this.readSample(x, y);
      if (current.status === 'OUTSIDE' || current.status === 'INVALID_COORDINATE')
        return failure('OUTSIDE', 'Patch outside terrain');
      const actual = {
        valid: current.status === 'VALID',
        elevation: current.status === 'VALID' ? current.elevation : 0,
      };
      if (!sameSample(actual, direction === 'FORWARD' ? entry['before'] : entry['after']))
        return failure('REVISION_CONFLICT', 'Patch before/after value does not match');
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
    const patch: TerrainPatch = Object.freeze({
      schemaVersion: WORLD_MAP_V2_SCHEMA,
      identity: Object.freeze({ ...this.#input.identity }),
      changes: Object.freeze(changes),
    });
    // Allocate the receipt/dirty data before committing. Writes cannot fail after validation.
    const dirty = dirtyForSamples(this.#input.bounds, changes);
    for (const p of changes) this.write(p.x, p.y, direction === 'FORWARD' ? p.after : p.before);
    if (changes.length) this.#revision++;
    return { ok: true, value: { draftRevision: this.#revision, patch, dirty } };
  }

  private write(x: number, y: number, value: TerrainSampleValue): void {
    const { tileId, offset } = sampleOwner(x, y),
      block = this.#blocks.get(tileId);
    if (block) {
      block.heights[offset] = value.elevation;
      block.validity[offset] = value.valid ? 1 : 0;
    }
  }
}
export function createBlankTerrain(input: unknown): TerrainV2Result<TerrainDocument> {
  return TerrainDocument.create(input);
}
