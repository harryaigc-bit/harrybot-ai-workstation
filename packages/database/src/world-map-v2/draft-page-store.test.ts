import { randomUUID } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DraftPageDiskStore } from './draft-page-store';
import { DRAFT_PAGE_BYTES } from './draft-page-types';
import { fixture, page, scope } from './draft-page-test-support';

describe('authoritative asynchronous draft pages', () => {
  it('persists a bounded manifest and verifies exact page bytes after restart', async () => {
    const { root, store } = await fixture();
    expect(await store.readManifest(scope)).toBeNull();
    const initial = await store.commit(scope, null, 0, [page()], undefined, {
      layout: 'owner-256',
    });
    const descriptor = initial.pages[0]!;
    expect(descriptor).toMatchObject({ id: '0:0', version: 0, byteLength: DRAFT_PAGE_BYTES });
    const restarted = new DraftPageDiskStore(root, scope);
    expect(await restarted.readManifest(scope)).toEqual(initial);
    expect(await restarted.load(scope, descriptor)).toEqual(page().bytes);
    expect((await readFile(join(root, 'head.json'))).byteLength).toBeLessThanOrEqual(65_536);
    expect(await readdir(root)).not.toContain('revisions');
  });
  it('commits dirty batches atomically and keeps older trusted descriptors readable', async () => {
    const { store } = await fixture();
    const first = await store.commit(scope, null, 0, [page(), page(2, '1:0')]);
    await expect(
      store.commit(scope, 0, 1, [page(3, '0:0', 0), page(4, '1:0', 99)]),
    ).rejects.toThrow('PAGE_VERSION_CONFLICT');
    expect(await store.readManifest(scope)).toEqual(first);
    const second = await store.commit(scope, 0, 1, [page(3, '0:0', 0)]);
    expect(second.pages).toHaveLength(2);
    expect(await store.load(scope, first.pages[0]!)).toEqual(page().bytes);
    expect(await store.load(scope, second.pages[0]!)).toEqual(page(3).bytes);
  });
  it('serializes independent instances and rejects a stale draft CAS', async () => {
    const { root, store } = await fixture();
    await store.commit(scope, null, 0, [page()]);
    const sibling = new DraftPageDiskStore(root, scope);
    const results = await Promise.allSettled([
      store.commit(scope, 0, 1, [page(2, '0:0', 0)]),
      sibling.commit(scope, 0, 1, [page(3, '0:0', 0)]),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect((await store.readManifest(scope))?.draftRevision).toBe(1);
  });
  it('rejects corruption, wrong scope, and invalid exact page sizes', async () => {
    const { root, store } = await fixture();
    const initial = await store.commit(scope, null, 0, [page()]);
    await expect(
      store.load({ ...scope, sessionEpoch: randomUUID() }, initial.pages[0]!),
    ).rejects.toThrow('SCOPE_MISMATCH');
    await expect(
      new DraftPageDiskStore(root, { ...scope, documentId: randomUUID() }).readManifest({
        ...scope,
        documentId: randomUUID(),
      }),
    ).rejects.toThrow();
    await expect(
      store.commit(scope, 0, 1, [{ ...page(), bytes: new Uint8Array(1) }]),
    ).rejects.toThrow('PAGE_SIZE');
    await writeFile(join(root, 'pages', initial.pages[0]!.hash), page(9).bytes);
    await expect(store.load(scope, initial.pages[0]!)).rejects.toThrow('PAGE_HASH');
    await expect(store.recover(scope)).rejects.toThrow('PAGE_HASH');
  });
  it('rejects canceled or revoked work without advancing the head', async () => {
    const { root, store } = await fixture();
    const initial = await store.commit(scope, null, 0, [page()]);
    const controller = new AbortController();
    controller.abort();
    await expect(store.commit(scope, 0, 1, [page(2, '0:0', 0)], controller.signal)).rejects.toThrow(
      'ABORTED',
    );
    await expect(store.load(scope, initial.pages[0]!, controller.signal)).rejects.toThrow(
      'ABORTED',
    );
    const revoked = new DraftPageDiskStore(root, scope, { active: () => false });
    await expect(revoked.readManifest(scope)).rejects.toThrow('REVOKED');
    expect(await store.readManifest(scope)).toEqual(initial);
  });
  it('cleans crash staging without deleting retained history or other resources', async () => {
    const { root, store } = await fixture();
    const initial = await store.commit(scope, null, 0, [page()]);
    await store.commit(scope, 0, 1, [page(2, '0:0', 0)]);
    await writeFile(join(root, 'staging', randomUUID()), page(3).bytes);
    expect(await store.recover(scope)).toEqual({ removedStaging: 1 });
    expect(await store.recover(scope)).toEqual({ removedStaging: 0 });
    expect(await store.load(scope, initial.pages[0]!)).toEqual(page().bytes);
  });
  it('bounds actual retained disk bytes and validates the entire batch before writing', async () => {
    const { root } = await fixture();
    const store = new DraftPageDiskStore(root, scope, { maxDiskBytes: DRAFT_PAGE_BYTES + 10_000 });
    const initial = await store.commit(scope, null, 0, [page()]);
    await expect(store.commit(scope, 0, 1, [page(2, '0:0', 0)])).rejects.toThrow('DISK_BUDGET');
    expect(await store.readManifest(scope)).toEqual(initial);
    expect(await readdir(join(root, 'pages'))).toHaveLength(1);
    await expect(
      store.commit(scope, 0, 1, [page(3, '0:0', 0), page(4, '../escape')]),
    ).rejects.toThrow('PAGE_ID');
    expect(await readdir(join(root, 'pages'))).toHaveLength(1);
  });
});
