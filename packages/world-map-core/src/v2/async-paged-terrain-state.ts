import type {
  BlankTerrainInput,
  SparseTerrainLayout,
  TerrainIndexBounds,
} from '@hairuibo/shared-types';
import { isRecord, sameIdentity, validId, validIdentity } from './terrain-validation';
import { SPARSE_LIMITS, validateSparseInput, validateSparseLayout } from './sparse-validation';
import type {
  AsyncPagedTerrainOptions,
  AsyncPagedTerrainState,
  AsyncTerrainManifest,
  AsyncTerrainScope,
  AsyncTerrainStore,
} from './async-paged-terrain-types';

export function checkPagedState(
  state: AsyncPagedTerrainState,
  signal?: globalThis.AbortSignal,
): void {
  if (state.closed || (state.active && !state.active())) throw new Error('PAGED_SESSION_CLOSED');
  if (signal?.aborted) throw new Error('PAGED_ABORTED');
}
export function validatePagedOptions(
  scope: AsyncTerrainScope,
  options: AsyncPagedTerrainOptions,
): number {
  if (!validIdentity(scope) || !validId(scope.sessionEpoch)) throw new Error('INVALID_PAGED_SCOPE');
  const capacity = options.residentPages ?? SPARSE_LIMITS.residentPages;
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > SPARSE_LIMITS.residentPages)
    throw new Error('RESIDENT_PAGE_BUDGET');
  if (options.active && !options.active()) throw new Error('PAGED_SESSION_CLOSED');
  return capacity;
}
export function validatePageSamples(
  bytes: Uint8Array,
  id?: string,
  bounds?: TerrainIndexBounds,
): void {
  if (bytes.byteLength !== SPARSE_LIMITS.pageBytes) throw new Error('PAGED_PAGE_SIZE');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const [tx = 0, ty = 0] = id?.split(',').map(Number) ?? [];
  for (let offset = 0; offset < bytes.byteLength; offset += 5) {
    const elevation = view.getFloat32(offset, true),
      valid = bytes[offset + 4];
    if (
      !Number.isFinite(elevation) ||
      (valid !== 0 && valid !== 1) ||
      (valid === 0 && !Object.is(elevation, 0))
    )
      throw new Error('INVALID_PAGED_SAMPLE');
    const index = offset / 5,
      x = tx * 256 + (index % 256),
      y = ty * 256 + Math.floor(index / 256);
    if (
      bounds &&
      (x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY) &&
      (valid !== 0 || !Object.is(elevation, 0))
    )
      throw new Error('INVALID_PAGED_EXTERIOR');
  }
}
export function pagingMetadata(
  input: BlankTerrainInput,
  layout: SparseTerrainLayout,
  revision: number,
  initialized = true,
): Readonly<Record<string, unknown>> {
  return {
    pagingVersion: 1,
    terrain: { ...input, noData: [] },
    layout,
    documentRevision: revision,
    initialized,
  };
}
function validManifestShape(value: unknown): boolean {
  return (
    isRecord(value) &&
    value['schemaVersion'] === 1 &&
    validIdentity(value['scope']) &&
    isRecord(value['scope']) &&
    validId(value['scope']['sessionEpoch']) &&
    Array.isArray(value['pages']) &&
    value['pages'].length <= SPARSE_LIMITS.maxPages &&
    value['pages'].every(
      (page: unknown) =>
        isRecord(page) &&
        typeof page['id'] === 'string' &&
        page['byteLength'] === SPARSE_LIMITS.pageBytes &&
        typeof page['hash'] === 'string' &&
        /^[a-f0-9]{64}$/.test(page['hash']) &&
        typeof page['version'] === 'number' &&
        Number.isSafeInteger(page['version']) &&
        page['version'] >= 0,
    )
  );
}
export function stateFromManifest(
  manifest: AsyncTerrainManifest,
  scope: AsyncTerrainScope,
  store: AsyncTerrainStore,
  options: AsyncPagedTerrainOptions,
): AsyncPagedTerrainState {
  if (!validManifestShape(manifest)) throw new Error('INVALID_PAGED_OWNER_LAYOUT');
  const capacity = validatePagedOptions(scope, options),
    metadata = manifest.metadata;
  if (
    !metadata ||
    metadata['pagingVersion'] !== 1 ||
    metadata['initialized'] !== true ||
    !isRecord(metadata['terrain']) ||
    !isRecord(metadata['layout']) ||
    typeof metadata['documentRevision'] !== 'number' ||
    !Number.isSafeInteger(metadata['documentRevision']) ||
    metadata['documentRevision'] < 0
  )
    throw new Error('INVALID_PAGED_MANIFEST');
  const input = validateSparseInput(metadata['terrain']);
  if (!input.ok) throw new Error(input.error.message);
  const layout = validateSparseLayout(metadata['layout'], input.value);
  if (!layout.ok) throw new Error(layout.error.message);
  if (
    !sameIdentity(scope, input.value.identity) ||
    !sameIdentity(scope, manifest.scope) ||
    scope.sessionEpoch !== manifest.scope.sessionEpoch
  )
    throw new Error('PAGED_SCOPE_MISMATCH');
  const ids = [...manifest.pages.map((page) => page.id)].sort();
  if (
    !Number.isSafeInteger(manifest.draftRevision) ||
    manifest.draftRevision < 0 ||
    ids.length !== layout.value.pageIds.length ||
    ids.some((id, index) => id !== layout.value.pageIds[index]) ||
    manifest.pages.some(
      (page) =>
        !/^[a-f0-9]{64}$/.test(page.hash) ||
        !Number.isSafeInteger(page.version) ||
        page.version < 0,
    )
  )
    throw new Error('INVALID_PAGED_OWNER_LAYOUT');
  return {
    input: input.value,
    layout: layout.value,
    scope: { ...scope },
    store,
    capacity,
    active: options.active,
    resident: new Map(),
    dirty: new Set(),
    manifest,
    revision: metadata['documentRevision'],
    closed: false,
    busy: false,
    loads: 0,
    evictions: 0,
    minElevation:
      typeof metadata['minElevation'] === 'number' && Number.isFinite(metadata['minElevation'])
        ? metadata['minElevation']
        : -3.4028234663852886e38,
    maxElevation:
      typeof metadata['maxElevation'] === 'number' && Number.isFinite(metadata['maxElevation'])
        ? metadata['maxElevation']
        : 3.4028234663852886e38,
  };
}
