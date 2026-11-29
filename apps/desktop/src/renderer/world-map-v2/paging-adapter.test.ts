import { describe, expect, it } from 'vitest';
import { pagingAdapter } from './paging-adapter';
const scope = {
  projectId: '00000000-0000-4000-8000-000000000001',
  worldMapId: '00000000-0000-4000-8000-000000000002',
  documentId: '00000000-0000-4000-8000-000000000003',
  sessionEpoch: '00000000-0000-4000-8000-000000000004',
};
describe('paging IPC cancellation linearization', () => {
  it('preserves acknowledged journal/chunk writes and drops canceled reads', async () => {
    const abort = new AbortController();
    const sent: unknown[] = [];
    const descriptor = { hash: 'a'.repeat(64), byteLength: 1 };
    const journal = { schemaVersion: 1 as const, scope, generation: 3, value: null };
    const adapter = pagingAdapter(
      {
        connect: async () => true,
        request: async () => null,
        paging: async (input) => {
          sent.push(input);
          abort.abort();
          return journal;
        },
      },
      scope,
    );
    expect(await adapter.resources!.commitJournal(scope, 2, null, abort.signal)).toEqual(journal);
    expect(sent).toEqual([
      { kind: 'JOURNAL_COMMIT', sessionEpoch: scope.sessionEpoch, expected: 2, value: null },
    ]);
    await expect(adapter.resources!.load(scope, descriptor, abort.signal)).rejects.toThrow(
      'ABORTED',
    );
    await expect(
      adapter.resources!.put({ ...scope, projectId: crypto.randomUUID() }, new Uint8Array([1])),
    ).rejects.toThrow('SCOPE');
    const late = new AbortController();
    const writer = pagingAdapter(
      {
        connect: async () => true,
        request: async () => null,
        paging: async () => {
          late.abort();
          return descriptor;
        },
      },
      scope,
    );
    expect(await writer.resources!.put(scope, new Uint8Array([1]), late.signal)).toEqual(
      descriptor,
    );
  });
  it('preserves the acknowledged committed generation after late cancellation', async () => {
    const abort = new AbortController(),
      head = { schemaVersion: 1 as const, scope, draftRevision: 2, pages: [] };
    const adapter = pagingAdapter(
      {
        connect: async () => true,
        request: async () => null,
        paging: async () => {
          abort.abort();
          return head;
        },
      },
      scope,
    );
    expect(await adapter.commit(scope, 1, 2, [], abort.signal)).toEqual(head);
  });
  it('discards canceled reads and never invokes Main for pre-aborted work', async () => {
    const abort = new AbortController();
    let requests = 0;
    const adapter = pagingAdapter(
      {
        connect: async () => true,
        request: async () => null,
        paging: async () => {
          requests++;
          abort.abort();
          return null;
        },
      },
      scope,
    );
    await expect(adapter.readManifest(scope, abort.signal)).rejects.toThrow('ABORTED');
    expect(requests).toBe(1);
    await expect(adapter.readManifest(scope, abort.signal)).rejects.toThrow('ABORTED');
    expect(requests).toBe(1);
  });
  it('sends bounded maintenance identities and rejects mismatched scopes before IPC', async () => {
    const sent: unknown[] = [];
    const result = {
      removedStaging: 0,
      removedPages: 1,
      reclaimedBytes: 327680,
      discardedIncompleteSeed: false,
    };
    const mutableScope = { ...scope };
    const adapter = pagingAdapter(
      {
        connect: async () => true,
        request: async () => null,
        paging: async (input) => {
          sent.push(input);
          return result;
        },
      },
      mutableScope,
    );
    mutableScope.documentId = crypto.randomUUID();
    await expect(adapter.maintain!(mutableScope, { expectedDraftRevision: 2 })).rejects.toThrow(
      'SCOPE_MISMATCH',
    );
    expect(sent).toEqual([]);
    expect(await adapter.maintain!(scope, { expectedDraftRevision: 2 })).toEqual(result);
    expect(sent).toEqual([
      {
        kind: 'MAINTAIN',
        sessionEpoch: scope.sessionEpoch,
        maintenance: { expectedDraftRevision: 2 },
      },
    ]);
  });
});
