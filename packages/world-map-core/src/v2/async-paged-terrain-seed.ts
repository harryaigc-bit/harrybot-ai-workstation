import type {
  BlankTerrainInput,
  SparseTerrainLayout,
  TerrainSnapshot,
} from '@hairuibo/shared-types';
import { sampleOwner } from './terrain-ownership';
import {
  SPARSE_LIMITS,
  sparsePageIds,
  validateSparseInput,
  validateSparseLayout,
} from './sparse-validation';
import { sameIdentity } from './terrain-validation';
import { pagedElevationRange } from './paged-elevation-range';
import {
  pagingMetadata,
  stateFromManifest,
  validatePagedOptions,
  validatePageSamples,
} from './async-paged-terrain-state';
import type {
  AsyncPagedTerrainOptions,
  AsyncPagedTerrainState,
  AsyncTerrainManifest,
  AsyncTerrainScope,
  AsyncTerrainStore,
} from './async-paged-terrain-types';

function supportedSnapshotVersion(version: unknown): boolean {
  return version === '2.1.0' || version === '2.2.0';
}

function blankPage(input: BlankTerrainInput, id: string): Uint8Array {
  const bytes = new Uint8Array(SPARSE_LIMITS.pageBytes),
    view = new DataView(bytes.buffer);
  const [tx = 0, ty = 0] = id.split(',').map(Number),
    b = input.bounds;
  for (let offset = 0; offset < bytes.length; offset += 5) {
    const index = offset / 5,
      x = tx * 256 + (index % 256),
      y = ty * 256 + Math.floor(index / 256);
    if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) continue;
    view.setFloat32(offset, input.baseElevation, true);
    bytes[offset + 4] = 1;
  }
  for (const hole of input.noData ?? []) {
    const owner = sampleOwner(hole.x, hole.y);
    if (owner.tileId !== id) continue;
    view.setFloat32(owner.offset * 5, 0, true);
    bytes[owner.offset * 5 + 4] = 0;
  }
  return bytes;
}
async function seed(
  input: BlankTerrainInput,
  layout: SparseTerrainLayout,
  readPage: (id: string, index: number) => Uint8Array,
  scope: AsyncTerrainScope,
  store: AsyncTerrainStore,
  options: AsyncPagedTerrainOptions,
  signal?: globalThis.AbortSignal,
): Promise<AsyncPagedTerrainState> {
  validatePagedOptions(scope, options);
  const revision = options.initialRevision ?? 0;
  if (!Number.isSafeInteger(revision) || revision < 0) throw new Error('INVALID_PAGED_REVISION');
  const extension = options.initialExtension
    ? globalThis.structuredClone(options.initialExtension)
    : undefined;
  if (!sameIdentity(scope, input.identity)) throw new Error('PAGED_SCOPE_MISMATCH');
  if (await store.readManifest(scope, signal)) throw new Error('PAGED_DRAFT_ALREADY_EXISTS');
  let head: AsyncTerrainManifest | null = null;
  let minElevation = Infinity,
    maxElevation = -Infinity;
  for (let index = 0; index < layout.pageIds.length; index++) {
    if (signal?.aborted) throw new Error('PAGED_ABORTED');
    if (options.active && !options.active()) throw new Error('PAGED_SESSION_CLOSED');
    const id = layout.pageIds[index];
    if (id === undefined) throw new Error('INVALID_PAGED_OWNER_LAYOUT');
    const bytes = readPage(id, index);
    validatePageSamples(bytes, id, input.bounds);
    const range = pagedElevationRange(bytes);
    if (range) {
      minElevation = Math.min(minElevation, range.min);
      maxElevation = Math.max(maxElevation, range.max);
    }
    head = await store.commit(
      scope,
      head?.draftRevision ?? null,
      head ? head.draftRevision + 1 : 0,
      [{ id, bytes, expectedVersion: null }],
      signal,
      pagingMetadata(input, layout, 0, false),
    );
  }
  if (!head) throw new Error('INVALID_PAGED_OWNER_LAYOUT');
  const final = await store.commit(scope, head.draftRevision, head.draftRevision + 1, [], signal, {
    ...pagingMetadata(input, layout, revision),
    ...(extension ? { extension } : {}),
    minElevation: minElevation === Infinity ? 0 : minElevation,
    maxElevation: maxElevation === -Infinity ? 0 : maxElevation,
  });
  return stateFromManifest(final, scope, store, options);
}
export async function seedBlankPagedTerrain(
  input: BlankTerrainInput,
  scope: AsyncTerrainScope,
  store: AsyncTerrainStore,
  options: AsyncPagedTerrainOptions,
  signal?: globalThis.AbortSignal,
): Promise<AsyncPagedTerrainState> {
  const bounds = input.bounds,
    layout: SparseTerrainLayout = {
      tileSize: 256,
      pageIds: sparsePageIds(bounds),
      logicalSampleCount: (bounds.maxX - bounds.minX + 1) * (bounds.maxY - bounds.minY + 1),
    };
  return seed(input, layout, (id) => blankPage(input, id), scope, store, options, signal);
}
export async function seedSnapshotPagedTerrain(
  snapshot: TerrainSnapshot,
  scope: AsyncTerrainScope,
  store: AsyncTerrainStore,
  options: AsyncPagedTerrainOptions,
  signal?: globalThis.AbortSignal,
): Promise<AsyncPagedTerrainState> {
  if (snapshot.scene !== undefined)
    throw new Error(
      'SCENE_REQUIRES_DOCUMENT_SESSION: terrain paging imports only terrain; preserve scene separately',
    );
  const input = validateSparseInput(snapshot.terrain);
  if (!input.ok) throw new Error(input.error.message);
  const pageIds = sparsePageIds(input.value.bounds),
    bounds = input.value.bounds;
  const count = (bounds.maxX - bounds.minX + 1) * (bounds.maxY - bounds.minY + 1);
  const layout: SparseTerrainLayout = { tileSize: 256, pageIds, logicalSampleCount: count };
  if (
    !(snapshot.samples instanceof Uint8Array) ||
    !supportedSnapshotVersion(snapshot.snapshotVersion) ||
    snapshot.samples.byteLength !==
      (snapshot.snapshotVersion === '2.2.0' ? pageIds.length * SPARSE_LIMITS.pageBytes : count * 5)
  )
    throw new Error('INVALID_PAGED_SNAPSHOT');
  const checkedLayout = validateSparseLayout(
    snapshot.snapshotVersion === '2.2.0' ? snapshot.sparse : layout,
    input.value,
  );
  if (!checkedLayout.ok) throw new Error('INVALID_PAGED_LAYOUT');
  // The only full transient copy is at an explicit materialized import boundary
  // (<=40 MiB). The resulting document retains no materialized source/backing.
  const source = Uint8Array.from(snapshot.samples),
    view = new DataView(source.buffer);
  for (let offset = 0; offset < source.length; offset += 5) {
    const height = view.getFloat32(offset, true),
      valid = source[offset + 4];
    if (
      !Number.isFinite(height) ||
      (valid !== 0 && valid !== 1) ||
      (valid === 0 && !Object.is(height, 0))
    )
      throw new Error('INVALID_PAGED_SAMPLE');
  }
  return seed(
    input.value,
    checkedLayout.value,
    (id, index) => {
      if (snapshot.snapshotVersion === '2.2.0')
        return source.slice(index * SPARSE_LIMITS.pageBytes, (index + 1) * SPARSE_LIMITS.pageBytes);
      const bytes = blankPage({ ...input.value, baseElevation: 0, noData: [] }, id);
      const [tileX, tileY] = id.split(',').map(Number);
      if (tileX === undefined || tileY === undefined) throw new Error('INVALID_PAGED_OWNER_LAYOUT');
      for (
        let y = Math.max(bounds.minY, tileY * 256);
        y <= Math.min(bounds.maxY, tileY * 256 + 255);
        y++
      )
        for (
          let x = Math.max(bounds.minX, tileX * 256);
          x <= Math.min(bounds.maxX, tileX * 256 + 255);
          x++
        ) {
          const sourceOffset =
            ((y - bounds.minY) * (bounds.maxX - bounds.minX + 1) + x - bounds.minX) * 5;
          bytes.set(source.subarray(sourceOffset, sourceOffset + 5), sampleOwner(x, y).offset * 5);
        }
      return bytes;
    },
    scope,
    store,
    options,
    signal,
  );
}
