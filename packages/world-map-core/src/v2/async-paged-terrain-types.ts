import type {
  BlankTerrainInput,
  SparseTerrainLayout,
  TerrainIdentity,
} from '@hairuibo/shared-types';

export interface AsyncTerrainScope extends TerrainIdentity {
  readonly sessionEpoch: string;
}
export interface AsyncTerrainPage {
  readonly id: string;
  readonly hash: string;
  readonly version: number;
  readonly byteLength: 327680;
}
export interface AsyncTerrainManifest {
  readonly schemaVersion: 1;
  readonly scope: AsyncTerrainScope;
  readonly draftRevision: number;
  readonly pages: readonly AsyncTerrainPage[];
  readonly metadata?: Readonly<Record<string, unknown>>;
}
export interface AsyncTerrainPageWrite {
  readonly id: string;
  readonly bytes: Uint8Array;
  readonly expectedVersion?: number | null;
}
export interface AsyncTerrainResource {
  readonly hash: string;
  readonly byteLength: number;
}
export type AsyncTerrainPromotionState =
  | 'PREPARING'
  | 'SOURCE_CHECKPOINT_READY'
  | 'PAGED_SEED_PUBLISHING'
  | 'PAGED_SEED_COMMITTED'
  | 'PROMOTION_ACKNOWLEDGED'
  | 'CLEANUP_ELIGIBLE';
export interface AsyncTerrainJournalValue {
  readonly operationId: string;
  readonly state: AsyncTerrainPromotionState;
  readonly roots: readonly AsyncTerrainResource[];
  readonly payload: Readonly<Record<string, unknown>>;
}
export interface AsyncTerrainJournal {
  readonly schemaVersion: 1;
  readonly scope: AsyncTerrainScope;
  readonly generation: number;
  /** A durable tombstone preserves CAS generations after cleanup. */
  readonly value: AsyncTerrainJournalValue | null;
}
export interface AsyncTerrainResources {
  put(
    scope: AsyncTerrainScope,
    bytes: Uint8Array,
    signal?: globalThis.AbortSignal,
  ): Promise<AsyncTerrainResource>;
  load(
    scope: AsyncTerrainScope,
    descriptor: AsyncTerrainResource,
    signal?: globalThis.AbortSignal,
  ): Promise<Uint8Array>;
  readJournal(
    scope: AsyncTerrainScope,
    signal?: globalThis.AbortSignal,
  ): Promise<AsyncTerrainJournal | null>;
  commitJournal(
    scope: AsyncTerrainScope,
    expectedGeneration: number | null,
    value: AsyncTerrainJournalValue | null,
    signal?: globalThis.AbortSignal,
  ): Promise<AsyncTerrainJournal>;
}
/** Main supplies this adapter; no file paths or Node APIs enter the portable core. */
export interface AsyncTerrainStore {
  readonly resources?: AsyncTerrainResources;
  maintain?(
    scope: AsyncTerrainScope,
    request: {
      expectedDraftRevision: number | null;
      retainedManifests?: readonly AsyncTerrainManifest[];
      discardIncompleteSeed?: boolean;
      releaseUploadPins?: boolean;
      expectedJournalGeneration?: number | null;
    },
    signal?: globalThis.AbortSignal,
  ): Promise<{
    removedStaging: number;
    removedPages: number;
    reclaimedBytes: number;
    discardedIncompleteSeed: boolean;
  }>;
  readManifest(
    scope: AsyncTerrainScope,
    signal?: globalThis.AbortSignal,
  ): Promise<AsyncTerrainManifest | null>;
  load(
    scope: AsyncTerrainScope,
    descriptor: AsyncTerrainPage,
    signal?: globalThis.AbortSignal,
  ): Promise<Uint8Array>;
  commit(
    scope: AsyncTerrainScope,
    expectedGeneration: number | null,
    nextGeneration: number,
    pages: readonly AsyncTerrainPageWrite[],
    signal?: globalThis.AbortSignal,
    metadata?: Readonly<Record<string, unknown>>,
  ): Promise<AsyncTerrainManifest>;
  recover(
    scope: AsyncTerrainScope,
    signal?: globalThis.AbortSignal,
  ): Promise<{ removedStaging: number }>;
}
export interface AsyncPagedTerrainOptions {
  readonly residentPages?: number;
  readonly active?: () => boolean;
  readonly initialRevision?: number;
  readonly initialExtension?: Readonly<Record<string, unknown>>;
}
export interface AsyncPagedTerrainState {
  readonly input: BlankTerrainInput;
  readonly layout: SparseTerrainLayout;
  readonly scope: AsyncTerrainScope;
  readonly store: AsyncTerrainStore;
  readonly capacity: number;
  readonly active?: () => boolean;
  readonly resident: Map<string, Uint8Array>;
  readonly dirty: Set<string>;
  manifest: AsyncTerrainManifest;
  revision: number;
  closed: boolean;
  busy: boolean;
  loads: number;
  evictions: number;
  minElevation: number;
  maxElevation: number;
}
