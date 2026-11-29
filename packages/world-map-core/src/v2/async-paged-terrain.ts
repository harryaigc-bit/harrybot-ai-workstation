import type {
  EditableTerrainDocument,
  TerrainDescriptor,
  TerrainEditReceipt,
  TerrainHeightResult,
  TerrainSampleIndex,
  TerrainSnapshot,
  TerrainV2Result,
} from '@hairuibo/shared-types';
import { dirtyForSamples, sampleOwner } from './terrain-ownership';
import { failure, isRecord, validIndex } from './terrain-validation';
import { SPARSE_LIMITS, validateSparseInput } from './sparse-validation';
import { validateSparsePatch } from './sparse-patch';
import {
  ensurePagedTerrain,
  flushPagedTerrain,
  snapshotPagedTerrain,
} from './async-paged-terrain-io';
import { checkPagedState, stateFromManifest } from './async-paged-terrain-state';
import { pagingMetadata } from './async-paged-terrain-state';
import { seedBlankPagedTerrain, seedSnapshotPagedTerrain } from './async-paged-terrain-seed';
import { expandPagedTerrain } from './async-paged-expansion';
import { publishPagedSnapshot } from './async-paged-publication';
import { readPagedWindow } from './async-paged-window';
import type {
  AsyncPagedTerrainOptions,
  AsyncPagedTerrainState,
  AsyncTerrainScope,
  AsyncTerrainStore,
} from './async-paged-terrain-types';

function arrayValue(value: unknown): boolean {
  return Array.isArray(value);
}

/** The mutable authority is the bounded resident dirty set plus immutable disk
 * pages. Unloaded samples are explicitly PENDING, never fabricated as NoData. */
export class AsyncPagedTerrain implements EditableTerrainDocument {
  private queue: Promise<void> = Promise.resolve();
  private queued = 0;
  #state: AsyncPagedTerrainState;
  private constructor(state: AsyncPagedTerrainState) {
    this.#state = state;
  }

  static async create(
    input: unknown,
    scope: AsyncTerrainScope,
    store: AsyncTerrainStore,
    options: AsyncPagedTerrainOptions = {},
    signal?: globalThis.AbortSignal,
  ): Promise<TerrainV2Result<AsyncPagedTerrain>> {
    const checked = validateSparseInput(input);
    if (!checked.ok) return checked;
    return {
      ok: true,
      value: new AsyncPagedTerrain(
        await seedBlankPagedTerrain(checked.value, scope, store, options, signal),
      ),
    };
  }
  static async open(
    scope: AsyncTerrainScope,
    store: AsyncTerrainStore,
    options: AsyncPagedTerrainOptions = {},
    signal?: globalThis.AbortSignal,
  ): Promise<TerrainV2Result<AsyncPagedTerrain>> {
    if (signal?.aborted) throw new Error('PAGED_ABORTED');
    const head = await store.readManifest(scope, signal);
    if (signal?.aborted) throw new Error('PAGED_ABORTED');
    if (!head) return failure('INVALID_CONTRACT', 'Draft terrain does not exist');
    return {
      ok: true,
      value: new AsyncPagedTerrain(stateFromManifest(head, scope, store, options)),
    };
  }
  scope(): AsyncTerrainScope {
    return { ...this.#state.scope };
  }
  extension(): Readonly<Record<string, unknown>> {
    return globalThis.structuredClone(
      (this.#state.manifest.metadata?.['extension'] as Record<string, unknown> | undefined) ?? {},
    );
  }
  elevationRange(): { min: number; max: number } {
    return { min: this.#state.minElevation, max: this.#state.maxElevation };
  }
  async readWindow(
    bounds: import('@hairuibo/shared-types').TerrainIndexBounds,
    signal?: globalThis.AbortSignal,
  ): Promise<{
    heights: Float32Array;
    valid: Uint8Array;
  }> {
    const detached = { ...bounds };
    return this.run((state) => readPagedWindow(state, detached, signal));
  }
  async publishExtension(
    extension: Readonly<Record<string, unknown>>,
    expectedRevision: number,
    nextRevision = expectedRevision,
    signal?: globalThis.AbortSignal,
  ): Promise<void> {
    const detached = globalThis.structuredClone(extension);
    return this.run(async (state) => {
      if (
        state.revision !== expectedRevision ||
        !Number.isSafeInteger(nextRevision) ||
        nextRevision < expectedRevision
      )
        throw new Error('PAGED_PUBLICATION_REVISION');
      await flushPagedTerrain(state, signal);
      checkPagedState(state, signal);
      const manifest = await state.store.commit(
        state.scope,
        state.manifest.draftRevision,
        state.manifest.draftRevision + 1,
        [],
        signal,
        {
          ...pagingMetadata(state.input, state.layout, nextRevision),
          extension: detached,
          minElevation: state.minElevation,
          maxElevation: state.maxElevation,
        },
      );
      state.manifest = manifest;
      state.revision = nextRevision;
    });
  }
  /** Complete validated document publication; supports scene metadata and structural undo. */
  async publishSnapshot(
    snapshot: TerrainSnapshot,
    revision: number,
    extension: Readonly<Record<string, unknown>>,
    signal?: globalThis.AbortSignal,
  ): Promise<void> {
    const detached = globalThis.structuredClone(snapshot);
    const detachedExtension = globalThis.structuredClone(extension);
    return this.run(async (state) => {
      this.#state = await publishPagedSnapshot(
        state,
        detached,
        revision,
        detachedExtension,
        signal,
      );
    });
  }
  async expand(
    bounds: import('@hairuibo/shared-types').TerrainIndexBounds,
    baseElevation: number,
    signal?: globalThis.AbortSignal,
  ): Promise<void> {
    return this.run(async (state) => {
      this.#state = await expandPagedTerrain(state, bounds, baseElevation, signal);
    });
  }
  static async fromSnapshotAsync(
    snapshot: TerrainSnapshot,
    scope: AsyncTerrainScope,
    store: AsyncTerrainStore,
    options: AsyncPagedTerrainOptions = {},
    signal?: globalThis.AbortSignal,
  ): Promise<TerrainV2Result<AsyncPagedTerrain>> {
    return {
      ok: true,
      value: new AsyncPagedTerrain(
        await seedSnapshotPagedTerrain(snapshot, scope, store, options, signal),
      ),
    };
  }
  private async run<T>(operation: (state: AsyncPagedTerrainState) => Promise<T>): Promise<T> {
    if (this.queued >= 32) throw new Error('PAGED_QUEUE_BUDGET');
    this.queued++;
    const previous = this.queue;
    let release = (): void => {};
    this.queue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    const state = this.#state;
    try {
      checkPagedState(state);
      state.busy = true;
      return await operation(state);
    } finally {
      state.busy = false;
      this.queued--;
      release();
    }
  }
  describe(): TerrainDescriptor {
    const state = this.#state,
      input = state.input;
    return {
      schemaVersion: input.schemaVersion,
      identity: { ...input.identity },
      regionId: input.regionId,
      coordinates: { ...input.coordinates },
      bounds: { ...input.bounds },
      baseRevision: 0,
      draftRevision: state.revision,
      ownerTileIds: [...state.layout.pageIds],
      sampleCount: state.layout.logicalSampleCount,
      allocatedBytes: state.resident.size * SPARSE_LIMITS.pageBytes,
    };
  }
  readSample(x: number, y: number): TerrainHeightResult {
    if (!validIndex(x) || !validIndex(y)) return { status: 'INVALID_COORDINATE' };
    const state = this.#state,
      bounds = state.input.bounds;
    if (x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY)
      return { status: 'OUTSIDE' };
    const owner = sampleOwner(x, y),
      bytes = state.resident.get(owner.tileId);
    if (state.closed || !bytes) return { status: 'PENDING', pageId: owner.tileId };
    const offset = owner.offset * 5;
    if (bytes[offset + 4] === 0) return { status: 'NO_DATA' };
    return {
      status: 'VALID',
      elevation: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getFloat32(
        offset,
        true,
      ),
    };
  }
  applyPatch(
    input: unknown,
    expectedRevision: number,
    direction = 'FORWARD',
  ): TerrainV2Result<TerrainEditReceipt> {
    const state = this.#state;
    if (state.closed || (state.active && !state.active()))
      return failure('SESSION_CLOSED', 'Draft session closed');
    if (
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision !== state.revision ||
      state.revision >= Number.MAX_SAFE_INTEGER
    )
      return failure('REVISION_CONFLICT', 'Draft revision mismatch');
    if (state.busy || this.queued > 0)
      return failure('PENDING', 'Wait for the current page operation');
    if (isRecord(input) && Array.isArray(input['changes'])) {
      for (const change of input['changes']) {
        if (
          isRecord(change) &&
          validIndex(change['x']) &&
          validIndex(change['y']) &&
          this.readSample(change['x'], change['y']).status === 'PENDING'
        )
          return failure('PENDING', 'Load all command pages before editing');
      }
    }
    const checked = validateSparsePatch(this, input, direction);
    if (!checked.ok) return checked;
    const dirty = dirtyForSamples(state.input.bounds, checked.value.changes);
    for (const change of checked.value.changes) {
      const owner = sampleOwner(change.x, change.y),
        bytes = state.resident.get(owner.tileId);
      if (!bytes) return failure('PENDING', 'Command page no longer resident');
      const value = direction === 'FORWARD' ? change.after : change.before;
      new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setFloat32(
        owner.offset * 5,
        value.elevation,
        true,
      );
      bytes[owner.offset * 5 + 4] = value.valid ? 1 : 0;
      state.dirty.add(owner.tileId);
      if (value.valid) {
        state.minElevation = Math.min(state.minElevation, value.elevation);
        state.maxElevation = Math.max(state.maxElevation, value.elevation);
      }
    }
    if (checked.value.changes.length) state.revision++;
    return { ok: true, value: { draftRevision: state.revision, patch: checked.value, dirty } };
  }
  async ensurePages(ids: readonly string[], signal?: globalThis.AbortSignal): Promise<void> {
    if (!arrayValue(ids) || ids.length > SPARSE_LIMITS.maxPages)
      throw new Error('PAGED_REQUEST_BUDGET');
    const requested = [...ids];
    return this.run((state) => ensurePagedTerrain(state, requested, signal));
  }
  async ensureSamples(
    samples: readonly TerrainSampleIndex[],
    signal?: globalThis.AbortSignal,
  ): Promise<void> {
    if (!arrayValue(samples) || samples.length > 16384)
      throw new Error('PAGED_SAMPLE_REQUEST_BUDGET');
    const ids = new Set<string>();
    for (const sample of samples) {
      if (!validIndex(sample.x) || !validIndex(sample.y))
        throw new Error('INVALID_PAGED_COORDINATE');
      ids.add(sampleOwner(sample.x, sample.y).tileId);
    }
    return this.ensurePages([...ids], signal);
  }
  releasePages(ids: readonly string[]): void {
    checkPagedState(this.#state);
    if (this.#state.busy) throw new Error('PAGED_OPERATION_PENDING');
    if (ids.some((id) => this.#state.dirty.has(id))) throw new Error('PAGED_DIRTY_RELEASE');
    for (const id of ids) this.#state.resident.delete(id);
  }
  async flush(signal?: globalThis.AbortSignal): Promise<void> {
    return this.run((state) => flushPagedTerrain(state, signal));
  }
  async snapshotAsync(signal?: globalThis.AbortSignal): Promise<TerrainSnapshot> {
    return this.run((state) => snapshotPagedTerrain(state, signal));
  }
  async recover(signal?: globalThis.AbortSignal): Promise<void> {
    return this.run(async (state) => {
      checkPagedState(state, signal);
      if (state.dirty.size) throw new Error('PAGED_DIRTY_RECOVERY');
      await state.store.recover(state.scope, signal);
      const head = await state.store.readManifest(state.scope, signal);
      checkPagedState(state, signal);
      if (!head) throw new Error('PAGED_DRAFT_MISSING');
      this.#state = stateFromManifest(head, state.scope, state.store, {
        residentPages: state.capacity,
        active: state.active,
      });
    });
  }
  stats(): {
    residentPages: number;
    residentBytes: number;
    backingPages: number;
    backingBytes: number;
    dirtyPages: number;
    storageGeneration: number;
    loads: number;
    evictions: number;
  } {
    const state = this.#state;
    return {
      residentPages: state.resident.size,
      residentBytes: state.resident.size * SPARSE_LIMITS.pageBytes,
      backingPages: state.manifest.pages.length,
      backingBytes: state.manifest.pages.length * SPARSE_LIMITS.pageBytes,
      dirtyPages: state.dirty.size,
      storageGeneration: state.manifest.draftRevision,
      loads: state.loads,
      evictions: state.evictions,
    };
  }
  close(discard = false): void {
    if (this.#state.dirty.size && !discard) throw new Error('PAGED_DIRTY_CLOSE');
    this.#state.closed = true;
    this.#state.resident.clear();
    this.#state.dirty.clear();
  }
}
