import type {
  AsyncTerrainStore,
  AsyncTerrainScope,
  AsyncTerrainManifest,
  AsyncTerrainResource,
  AsyncTerrainJournal,
} from '@hairuibo/world-map-core';
import type { PagedSaveHost } from './paged-session';
export interface PagingHost extends PagedSaveHost {
  paging(input: unknown): Promise<unknown>;
  onExit?(handler: () => void): () => void;
  decideClose?(allow: boolean): Promise<unknown>;
}
export function pagingAdapter(host: PagingHost, scope: AsyncTerrainScope): AsyncTerrainStore {
  const boundScope = { ...scope };
  const request = async (
    suppliedScope: AsyncTerrainScope,
    kind: string,
    fields: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> => {
    if (
      suppliedScope.projectId !== boundScope.projectId ||
      suppliedScope.worldMapId !== boundScope.worldMapId ||
      suppliedScope.documentId !== boundScope.documentId ||
      suppliedScope.sessionEpoch !== boundScope.sessionEpoch
    )
      throw new Error('PAGED_SCOPE_MISMATCH');
    if (signal?.aborted) throw new Error('PAGED_ABORTED');
    const value = await host.paging({ kind, sessionEpoch: boundScope.sessionEpoch, ...fields });
    // An acknowledged atomic COMMIT must retain its generation even if the
    // caller canceled after publication. Read results may still be discarded.
    if (signal?.aborted && !['COMMIT', 'JOURNAL_COMMIT', 'RESOURCE_PUT'].includes(kind))
      throw new Error('PAGED_ABORTED');
    return value;
  };
  return {
    resources: {
      put: async (s, bytes, signal) =>
        (await request(s, 'RESOURCE_PUT', { bytes }, signal)) as AsyncTerrainResource,
      load: async (s, descriptor, signal) =>
        new Uint8Array((await request(s, 'RESOURCE_LOAD', { descriptor }, signal)) as Uint8Array),
      readJournal: async (s, signal) =>
        (await request(s, 'JOURNAL_READ', {}, signal)) as AsyncTerrainJournal | null,
      commitJournal: async (s, expected, value, signal) =>
        (await request(s, 'JOURNAL_COMMIT', { expected, value }, signal)) as AsyncTerrainJournal,
    },
    readManifest: async (s, signal) =>
      (await request(s, 'READ_MANIFEST', {}, signal)) as AsyncTerrainManifest | null,
    load: async (s, descriptor, signal) =>
      new Uint8Array((await request(s, 'LOAD', { descriptor }, signal)) as Uint8Array),
    commit: async (s, expected, next, pages, signal, metadata) =>
      (await request(
        s,
        'COMMIT',
        { expected, next, pages, ...(metadata ? { metadata } : {}) },
        signal,
      )) as AsyncTerrainManifest,
    recover: async (s, signal) =>
      (await request(s, 'RECOVER', {}, signal)) as { removedStaging: number },
    maintain: async (s, maintenance, signal) =>
      (await request(s, 'MAINTAIN', { maintenance }, signal)) as {
        removedStaging: number;
        removedPages: number;
        reclaimedBytes: number;
        discardedIncompleteSeed: boolean;
      },
  };
}
