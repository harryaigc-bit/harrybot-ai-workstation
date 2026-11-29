import type {
  AsyncTerrainManifest,
  AsyncTerrainScope,
  AsyncTerrainStore,
  AsyncTerrainJournal,
} from './async-paged-terrain-types';

/** Test-only asynchronous fake. Production integration tests use the actual disk adapter. */
export function createAsyncPageTestStore(): AsyncTerrainStore {
  let manifest: AsyncTerrainManifest | null = null,
    counter = 0;
  const blobs = new Map<string, Uint8Array>();
  const resources = new Map<string, Uint8Array>();
  let journal: AsyncTerrainJournal | null = null;
  const hash = async (bytes: Uint8Array): Promise<string> =>
    Array.from(
      new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', Uint8Array.from(bytes))),
      (b) => b.toString(16).padStart(2, '0'),
    ).join('');
  return {
    resources: {
      async put(_scope, bytes, signal) {
        if (signal?.aborted) throw new Error('ABORTED');
        if (!bytes.length || bytes.length > 262144) throw new Error('RESOURCE_BUDGET');
        const digest = await hash(bytes);
        resources.set(digest, Uint8Array.from(bytes));
        return { hash: digest, byteLength: bytes.length };
      },
      async load(_scope, descriptor, signal) {
        if (signal?.aborted) throw new Error('ABORTED');
        const bytes = resources.get(descriptor.hash);
        if (
          !bytes ||
          bytes.length !== descriptor.byteLength ||
          (await hash(bytes)) !== descriptor.hash
        )
          throw new Error('RESOURCE_HASH');
        return Uint8Array.from(bytes);
      },
      async readJournal() {
        return globalThis.structuredClone(journal);
      },
      async commitJournal(scope, expected, value, signal) {
        if (signal?.aborted) throw new Error('ABORTED');
        if ((journal?.generation ?? null) !== expected) throw new Error('JOURNAL_CONFLICT');
        journal = {
          schemaVersion: 1,
          scope: { ...scope },
          generation: (journal?.generation ?? -1) + 1,
          value: globalThis.structuredClone(value),
        };
        return globalThis.structuredClone(journal);
      },
    },
    async maintain(_scope, request) {
      if (request.expectedDraftRevision !== (manifest?.draftRevision ?? null))
        throw new Error('DRAFT_REVISION_CONFLICT');
      if (request.discardIncompleteSeed && manifest?.metadata?.['initialized'] === false)
        manifest = null;
      return {
        removedStaging: 0,
        removedPages: 0,
        reclaimedBytes: 0,
        discardedIncompleteSeed: request.discardIncompleteSeed === true,
      };
    },
    async readManifest(_scope: AsyncTerrainScope) {
      return globalThis.structuredClone(manifest);
    },
    async load(_scope, descriptor) {
      const bytes = blobs.get(descriptor.hash);
      if (!bytes) throw new Error('MISSING_PAGE');
      return Uint8Array.from(bytes);
    },
    async commit(scope, expected, next, pages, signal, metadata) {
      if (signal?.aborted) throw new Error('ABORTED');
      if ((manifest?.draftRevision ?? null) !== expected)
        throw new Error('DRAFT_REVISION_CONFLICT');
      const descriptors = new Map(manifest?.pages.map((page) => [page.id, page]));
      for (const page of pages) {
        const prior = descriptors.get(page.id);
        if (page.expectedVersion !== undefined && page.expectedVersion !== (prior?.version ?? null))
          throw new Error('PAGE_VERSION_CONFLICT');
        const hash = (++counter).toString(16).padStart(64, '0');
        blobs.set(hash, Uint8Array.from(page.bytes));
        descriptors.set(page.id, {
          id: page.id,
          hash,
          byteLength: 327680,
          version: (prior?.version ?? -1) + 1,
        });
      }
      if (metadata?.['pageSetReplacement'] === true) {
        const layout = metadata['layout'] as { pageIds: string[] };
        for (const id of descriptors.keys())
          if (!layout.pageIds.includes(id)) descriptors.delete(id);
      }
      manifest = {
        schemaVersion: 1,
        scope,
        draftRevision: next,
        pages: [...descriptors.values()],
        metadata,
      };
      return globalThis.structuredClone(manifest);
    },
    async recover() {
      return { removedStaging: 0 };
    },
  };
}
