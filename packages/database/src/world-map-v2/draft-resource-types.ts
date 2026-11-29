import type {
  AsyncTerrainResource,
  AsyncTerrainJournal,
  AsyncTerrainJournalValue,
} from '@hairuibo/world-map-core';
import {
  assertDraftScope,
  assertJson,
  isRecord,
  isUuid,
  scopeKey,
  MAX_DRAFT_MANIFEST_BYTES,
} from './draft-page-types';

export type DraftResource = AsyncTerrainResource;
export type DraftJournal = AsyncTerrainJournal;
export type DraftJournalValue = AsyncTerrainJournalValue;
export const MAX_DRAFT_RESOURCE_BYTES = 262_144;
export const MAX_DRAFT_RESOURCE_ROOTS = 4096;
export const PROMOTION_STATES = [
  'PREPARING',
  'SOURCE_CHECKPOINT_READY',
  'PAGED_SEED_PUBLISHING',
  'PAGED_SEED_COMMITTED',
  'PROMOTION_ACKNOWLEDGED',
  'CLEANUP_ELIGIBLE',
] as const;

export function assertResource(value: unknown): asserts value is DraftResource {
  if (
    !isRecord(value) ||
    Object.keys(value).some((key) => !['hash', 'byteLength'].includes(key)) ||
    typeof value['hash'] !== 'string' ||
    !/^[a-f0-9]{64}$/.test(value['hash']) ||
    typeof value['byteLength'] !== 'number' ||
    !Number.isSafeInteger(value['byteLength']) ||
    value['byteLength'] < 1 ||
    value['byteLength'] > MAX_DRAFT_RESOURCE_BYTES
  ) {
    throw new Error('INVALID_DRAFT_RESOURCE');
  }
}
export function resourceRoots(value: unknown): DraftResource[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value) || value.length > MAX_DRAFT_RESOURCE_ROOTS) {
    throw new Error('DRAFT_RESOURCE_ROOT_BUDGET');
  }
  const seen = new Set<string>();
  return value.map((entry: unknown) => {
    assertResource(entry);
    if (seen.has(entry.hash)) {
      throw new Error('DUPLICATE_RESOURCE_ROOT');
    }
    seen.add(entry.hash);
    return { ...entry };
  });
}
export function metadataResourceRoots(
  metadata: Readonly<Record<string, unknown>> | undefined,
): DraftResource[] {
  const extension = metadata?.['extension'];
  return [
    ...resourceRoots(metadata?.['resourceRoots']),
    ...resourceRoots(isRecord(extension) ? extension['resourceRoots'] : undefined),
  ];
}
export function encodeJournal(journal: DraftJournal): string {
  assertDraftScope(journal.scope);
  if (!Number.isSafeInteger(journal.generation) || journal.generation < 0) {
    throw new Error('INVALID_JOURNAL_GENERATION');
  }
  const value: unknown = journal.value;
  if (value !== null) {
    if (
      !isRecord(value) ||
      Object.keys(value).some(
        (key) => !['operationId', 'state', 'roots', 'payload'].includes(key),
      ) ||
      !isUuid(value['operationId']) ||
      !PROMOTION_STATES.some((state) => state === value['state']) ||
      !isRecord(value['payload']) ||
      !Array.isArray(value['roots'])
    ) {
      throw new Error('INVALID_DRAFT_JOURNAL');
    }
    resourceRoots(value['roots']);
    assertJson(value['payload']);
  }
  const raw = JSON.stringify(journal);
  if (Buffer.byteLength(raw) > MAX_DRAFT_MANIFEST_BYTES) {
    throw new Error('JOURNAL_BUDGET');
  }
  return raw;
}
export function parseJournal(raw: string, identity: string): DraftJournal {
  if (Buffer.byteLength(raw) > MAX_DRAFT_MANIFEST_BYTES) {
    throw new Error('JOURNAL_BUDGET');
  }
  const value: unknown = JSON.parse(raw);
  if (
    !isRecord(value) ||
    Object.keys(value).some(
      (key) => !['schemaVersion', 'scope', 'generation', 'value'].includes(key),
    ) ||
    value['schemaVersion'] !== 1
  ) {
    throw new Error('INVALID_DRAFT_JOURNAL');
  }
  assertDraftScope(value['scope']);
  if (scopeKey(value['scope']) !== identity) {
    throw new Error('SCOPE_MISMATCH');
  }
  const journal = value as unknown as DraftJournal;
  encodeJournal(journal);
  return journal;
}
