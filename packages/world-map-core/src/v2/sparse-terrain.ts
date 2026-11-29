import type {
  BlankTerrainInput,
  EditableTerrainDocument,
  SparseTerrainLayout,
  TerrainEditReceipt,
  TerrainGenerationProvenance,
  TerrainDescriptor,
  TerrainHeightResult,
  TerrainSampleValue,
  TerrainSnapshot,
  TerrainV2Result,
} from '@hairuibo/shared-types';
import { failure, validIndex } from './terrain-validation';
import { dirtyForSamples, sampleOwner } from './terrain-ownership';
import {
  MemoryTerrainPageBacking,
  TerrainPageCache,
  type TerrainPageBacking,
} from './sparse-pages';
import {
  SPARSE_LIMITS,
  sparsePageIds,
  validateSparseInput,
  validateSparseLayout,
} from './sparse-validation';
import { validateSparsePatch } from './sparse-patch';

export interface SparseTerrainOptions {
  readonly residentPages?: number;
  readonly initializer?: (x: number, y: number) => TerrainSampleValue;
  readonly provenance?: TerrainGenerationProvenance;
  readonly continuation?: SparseTerrainLayout['continuation'];
}
/** Synchronous bounded page-backed authoritative terrain. No async requests exist
 * here; cancellation/stale async gating belongs to a future disk paging adapter. */
export class SparseTerrain implements EditableTerrainDocument {
  readonly #cache: TerrainPageCache;
  readonly #input: BlankTerrainInput;
  readonly #layout: SparseTerrainLayout;
  #revision = 0;
  private constructor(
    input: BlankTerrainInput,
    layout: SparseTerrainLayout,
    backing: TerrainPageBacking,
    resident: number,
  ) {
    this.#cache = new TerrainPageCache(backing, resident);
    this.#input = input;
    this.#layout = layout;
  }
  static create(
    input: unknown,
    options: SparseTerrainOptions = {},
  ): TerrainV2Result<SparseTerrain> {
    const valid = validateSparseInput(input);
    if (!valid.ok) return valid;
    const terrain = valid.value,
      b = terrain.bounds;
    const layout = validateSparseLayout(
      {
        tileSize: 256,
        pageIds: sparsePageIds(b),
        logicalSampleCount: (b.maxX - b.minX + 1) * (b.maxY - b.minY + 1),
        ...(options.provenance ? { provenance: options.provenance } : {}),
        ...(options.continuation ? { continuation: options.continuation } : {}),
      },
      terrain,
    );
    if (!layout.ok) return layout;
    const resident = options.residentPages ?? SPARSE_LIMITS.residentPages;
    if (!Number.isInteger(resident) || resident < 1 || resident > SPARSE_LIMITS.residentPages)
      return failure('ALLOCATION_LIMIT', 'Sparse resident page budget');
    const backing = new MemoryTerrainPageBacking(),
      holes = new Set((terrain.noData ?? []).map((p) => `${p.x},${p.y}`));
    for (const id of layout.value.pageIds) {
      const [tx = 0, ty = 0] = id.split(',').map(Number),
        bytes = new Uint8Array(SPARSE_LIMITS.pageBytes),
        view = new DataView(bytes.buffer);
      for (let ly = 0; ly < 256; ly++)
        for (let lx = 0; lx < 256; lx++) {
          const x = tx * 256 + lx,
            y = ty * 256 + ly;
          if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY || holes.has(`${x},${y}`))
            continue;
          const sample = options.initializer?.(x, y) ?? {
            valid: true,
            elevation: terrain.baseElevation,
          };
          if (
            typeof sample.valid !== 'boolean' ||
            !Number.isFinite(sample.elevation) ||
            !Number.isFinite(Math.fround(sample.elevation)) ||
            (!sample.valid && !Object.is(sample.elevation, 0))
          )
            return failure('INVALID_CONTRACT', 'Invalid sparse initializer sample');
          const offset = (ly * 256 + lx) * 5;
          view.setFloat32(offset, sample.valid ? sample.elevation : 0, true);
          bytes[offset + 4] = sample.valid ? 1 : 0;
        }
      backing.commit(new Map([[id, bytes]]));
    }
    return {
      ok: true,
      value: new SparseTerrain(
        { ...terrain, baseElevation: 0, noData: [] },
        layout.value,
        backing,
        resident,
      ),
    };
  }
  static fromSnapshot(
    snapshot: TerrainSnapshot,
    draftRevision = 0,
  ): TerrainV2Result<SparseTerrain> {
    if (
      snapshot.snapshotVersion !== '2.2.0' ||
      !Number.isSafeInteger(draftRevision) ||
      draftRevision < 0
    )
      return failure('INVALID_CONTRACT', 'Invalid sparse snapshot revision');
    const input = validateSparseInput(snapshot.terrain);
    if (!input.ok) return input;
    const layout = validateSparseLayout(snapshot.sparse, input.value);
    if (!layout.ok) return layout;
    if (
      !(snapshot.samples instanceof Uint8Array) ||
      snapshot.samples.byteLength !== layout.value.pageIds.length * SPARSE_LIMITS.pageBytes
    )
      return failure('ALLOCATION_LIMIT', 'Sparse snapshot bytes/layout mismatch');
    const bytes = new Uint8Array(snapshot.samples),
      view = new DataView(bytes.buffer),
      b = input.value.bounds;
    // Validate all finite values/validity and canonical off-bounds bytes before
    // constructing any mutable authoritative pages or backing-store resources.
    for (let p = 0; p < layout.value.pageIds.length; p++) {
      const [tx = 0, ty = 0] = (layout.value.pageIds[p] ?? '').split(',').map(Number);
      for (let i = 0; i < 65536; i++) {
        const offset = p * SPARSE_LIMITS.pageBytes + i * 5,
          height = view.getFloat32(offset, true),
          valid = bytes[offset + 4],
          x = tx * 256 + (i % 256),
          y = ty * 256 + Math.floor(i / 256);
        if (
          (valid !== 0 && valid !== 1) ||
          !Number.isFinite(height) ||
          (valid === 0 && !Object.is(height, 0)) ||
          ((x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) && valid !== 0)
        )
          return failure('INVALID_CONTRACT', 'Invalid sparse page sample');
      }
    }
    const backing = new MemoryTerrainPageBacking();
    for (const [i, id] of layout.value.pageIds.entries())
      backing.commit(
        new Map([
          [id, bytes.subarray(i * SPARSE_LIMITS.pageBytes, (i + 1) * SPARSE_LIMITS.pageBytes)],
        ]),
      );
    const doc = new SparseTerrain(
      { ...input.value, baseElevation: 0, noData: [] },
      layout.value,
      backing,
      SPARSE_LIMITS.residentPages,
    );
    doc.#revision = draftRevision;
    return { ok: true, value: doc };
  }
  describe(): TerrainDescriptor {
    const i = this.#input;
    return {
      schemaVersion: i.schemaVersion,
      identity: { ...i.identity },
      regionId: i.regionId,
      coordinates: { ...i.coordinates },
      bounds: { ...i.bounds },
      baseRevision: 0 as const,
      draftRevision: this.#revision,
      ownerTileIds: [...this.#layout.pageIds],
      sampleCount: this.#layout.logicalSampleCount,
      allocatedBytes: this.stats().residentBytes,
    };
  }
  readSample(x: number, y: number): TerrainHeightResult {
    if (!validIndex(x) || !validIndex(y)) return { status: 'INVALID_COORDINATE' as const };
    const b = this.#input.bounds;
    if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) return { status: 'OUTSIDE' as const };
    const { tileId, offset } = sampleOwner(x, y),
      page = this.#cache.get(tileId),
      index = offset * 5;
    return page[index + 4] === 1
      ? {
          status: 'VALID' as const,
          elevation: new DataView(page.buffer, page.byteOffset, page.byteLength).getFloat32(
            index,
            true,
          ),
        }
      : { status: 'NO_DATA' as const };
  }
  applyPatch(
    input: unknown,
    expectedRevision: number,
    direction = 'FORWARD',
  ): TerrainV2Result<TerrainEditReceipt> {
    if (
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision !== this.#revision ||
      this.#revision >= Number.MAX_SAFE_INTEGER
    )
      return failure('REVISION_CONFLICT', 'Sparse draft revision mismatch');
    const patch = validateSparsePatch(this, input, direction);
    if (!patch.ok) return patch;
    const pages = new Map<string, Uint8Array>(),
      dirty = dirtyForSamples(this.#input.bounds, patch.value.changes);
    for (const change of patch.value.changes) {
      const { tileId, offset } = sampleOwner(change.x, change.y);
      let page = pages.get(tileId);
      if (!page) {
        page = new Uint8Array(this.#cache.get(tileId));
        pages.set(tileId, page);
      }
      const sample = direction === 'FORWARD' ? change.after : change.before;
      new DataView(page.buffer).setFloat32(offset * 5, sample.elevation, true);
      page[offset * 5 + 4] = sample.valid ? 1 : 0;
    }
    this.#cache.commit(pages);
    if (patch.value.changes.length) this.#revision++;
    return { ok: true, value: { draftRevision: this.#revision, patch: patch.value, dirty } };
  }
  snapshot(): TerrainSnapshot {
    const samples = new Uint8Array(this.#layout.pageIds.length * SPARSE_LIMITS.pageBytes);
    for (const [i, id] of this.#layout.pageIds.entries())
      samples.set(this.#cache.get(id), i * SPARSE_LIMITS.pageBytes);
    return {
      snapshotVersion: '2.2.0',
      terrain: {
        ...this.#input,
        identity: { ...this.#input.identity },
        bounds: { ...this.#input.bounds },
        coordinates: { ...this.#input.coordinates },
        noData: [],
      },
      sparse: JSON.parse(JSON.stringify(this.#layout)) as SparseTerrainLayout,
      samples,
    };
  }
  stats(): ReturnType<TerrainPageCache['stats']> {
    return this.#cache.stats();
  }
}
