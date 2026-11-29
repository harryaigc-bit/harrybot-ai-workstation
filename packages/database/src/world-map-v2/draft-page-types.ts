import { createHash } from 'node:crypto';

export const DRAFT_PAGE_BYTES = 327_680;
export const MAX_DRAFT_PAGES = 128;
export const MAX_DRAFT_MANIFEST_BYTES = 1_048_576;
export const MAX_DRAFT_DISK_BYTES = 268_435_456;

export interface DraftPageScope {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly documentId: string;
  readonly sessionEpoch: string;
}
export interface DraftPageDescriptor {
  readonly id: string;
  readonly hash: string;
  readonly version: number;
  readonly byteLength: 327680;
}
export interface DraftPageWrite {
  readonly id: string;
  readonly bytes: Uint8Array;
  readonly expectedVersion?: number | null;
}
export interface DraftPageManifest {
  readonly schemaVersion: 1;
  readonly scope: DraftPageScope;
  readonly draftRevision: number;
  readonly pages: readonly DraftPageDescriptor[];
  readonly metadata?: Readonly<Record<string, unknown>>;
}
export interface DraftPageMaintenance {
  readonly expectedDraftRevision: number | null;
  readonly retainedManifests?: readonly DraftPageManifest[];
  readonly discardIncompleteSeed?: boolean;
  readonly releaseUploadPins?: boolean;
  readonly expectedJournalGeneration?: number | null;
}
export interface DraftPageMaintenanceResult {
  readonly removedStaging: number;
  readonly removedPages: number;
  readonly reclaimedBytes: number;
  readonly discardedIncompleteSeed: boolean;
}
export type DraftPageFaultPoint =
  | 'staged'
  | 'pagePublished'
  | 'beforeHead'
  | 'afterHead'
  | 'headDiscarded'
  | 'pageCollected'
  | 'resourceStaged'
  | 'resourcePublished'
  | 'resourcePinned'
  | 'beforeJournal'
  | 'afterJournal'
  | 'resourceCollected'
  | 'pinsReleased';
export interface DraftPageStoreOptions {
  readonly maxDiskBytes?: number;
  readonly active?: () => boolean;
  readonly fault?: (point: DraftPageFaultPoint) => void;
}

export function draftHash(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
export function isUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}
export function assertDraftScope(value: unknown): asserts value is DraftPageScope {
  if (
    !isRecord(value) ||
    Object.keys(value).length !== 4 ||
    !['projectId', 'worldMapId', 'documentId', 'sessionEpoch'].every((key) => isUuid(value[key]))
  )
    throw new Error('INVALID_DRAFT_SCOPE');
}
export function scopeKey(scope: DraftPageScope): string {
  assertDraftScope(scope);
  return JSON.stringify([scope.projectId, scope.worldMapId, scope.documentId, scope.sessionEpoch]);
}
export function assertPageId(id: unknown): asserts id is string {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_,:-]{1,128}$/.test(id))
    throw new Error('INVALID_PAGE_ID');
}
export function assertDescriptor(value: unknown): asserts value is DraftPageDescriptor {
  if (!isRecord(value)) throw new Error('INVALID_PAGE_DESCRIPTOR');
  assertPageId(value['id']);
  if (
    typeof value['hash'] !== 'string' ||
    !/^[a-f0-9]{64}$/.test(value['hash']) ||
    typeof value['version'] !== 'number' ||
    !Number.isSafeInteger(value['version']) ||
    value['version'] < 0 ||
    value['byteLength'] !== DRAFT_PAGE_BYTES
  )
    throw new Error('INVALID_PAGE_DESCRIPTOR');
}
export function assertJson(value: unknown, depth = 0): void {
  if (depth > 16) throw new Error('INVALID_DRAFT_METADATA');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number' && Number.isFinite(value)) return;
  if (Array.isArray(value)) {
    for (const entry of value) assertJson(entry, depth + 1);
    return;
  }
  if (
    isRecord(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
  ) {
    for (const entry of Object.values(value)) assertJson(entry, depth + 1);
    return;
  }
  throw new Error('INVALID_DRAFT_METADATA');
}
export function encodeManifest(manifest: DraftPageManifest): string {
  if (manifest.metadata !== undefined) {
    if (!isRecord(manifest.metadata)) throw new Error('INVALID_DRAFT_METADATA');
    assertJson(manifest.metadata);
  }
  const encoded = JSON.stringify(manifest);
  if (Buffer.byteLength(encoded) > MAX_DRAFT_MANIFEST_BYTES) throw new Error('MANIFEST_BUDGET');
  return encoded;
}
export function parseDraftManifest(raw: string, expectedScope: string): DraftPageManifest {
  if (Buffer.byteLength(raw) > MAX_DRAFT_MANIFEST_BYTES) throw new Error('MANIFEST_BUDGET');
  const value: unknown = JSON.parse(raw);
  if (
    !isRecord(value) ||
    value['schemaVersion'] !== 1 ||
    typeof value['draftRevision'] !== 'number' ||
    !Number.isSafeInteger(value['draftRevision']) ||
    value['draftRevision'] < 0 ||
    !Array.isArray(value['pages']) ||
    value['pages'].length > MAX_DRAFT_PAGES
  )
    throw new Error('INVALID_DRAFT_MANIFEST');
  assertDraftScope(value['scope']);
  if (scopeKey(value['scope']) !== expectedScope) throw new Error('SCOPE_MISMATCH');
  const pages: DraftPageDescriptor[] = [];
  const ids = new Set<string>();
  for (const descriptor of value['pages']) {
    assertDescriptor(descriptor);
    if (ids.has(descriptor.id)) throw new Error('DUPLICATE_PAGE');
    ids.add(descriptor.id);
    pages.push({ ...descriptor });
  }
  if (value['metadata'] !== undefined && !isRecord(value['metadata']))
    throw new Error('INVALID_DRAFT_METADATA');
  const manifest: DraftPageManifest = {
    schemaVersion: 1,
    scope: value['scope'],
    draftRevision: value['draftRevision'],
    pages,
    ...(isRecord(value['metadata']) ? { metadata: value['metadata'] } : {}),
  };
  encodeManifest(manifest);
  return manifest;
}
