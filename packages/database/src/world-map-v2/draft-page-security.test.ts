import { randomUUID } from 'node:crypto';
import { link, mkdir, readdir, rmdir, symlink, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DraftPageDiskStore } from './draft-page-store';
import {
  DRAFT_PAGE_BYTES,
  MAX_DRAFT_DISK_BYTES,
  MAX_DRAFT_MANIFEST_BYTES,
} from './draft-page-types';
import { fixture, page, scope } from './draft-page-test-support';

describe('draft page scope, filesystem, cancellation and budgets', () => {
  it('rejects relative roots, non-UUID scope, unowned contents and mismatched owners', async () => {
    expect(() => new DraftPageDiskStore('../renderer', scope)).toThrow('ABSOLUTE');
    expect(() => new DraftPageDiskStore('C:/draft', { ...scope, projectId: '../escape' })).toThrow(
      'SCOPE',
    );
    const { root, store } = await fixture();
    await store.commit(scope, null, 0, [page()]);
    const otherScope = { ...scope, sessionEpoch: randomUUID() };
    await expect(new DraftPageDiskStore(root, otherScope).readManifest(otherScope)).rejects.toThrow(
      'ROOT_SCOPE_MISMATCH',
    );
    const unowned = await fixture();
    await writeFile(join(unowned.root, 'saved-resource'), 'preserve');
    await expect(unowned.store.readManifest(scope)).rejects.toThrow('UNOWNED');
    expect(await readdir(unowned.root)).toEqual(['saved-resource']);
  });
  it('rejects a root junction and replacement of the pages directory', async () => {
    const { root, store } = await fixture();
    await store.readManifest(scope);
    const linked = `${root}-linked`;
    await symlink(root, linked, 'junction');
    await expect(new DraftPageDiskStore(linked, scope).readManifest(scope)).rejects.toThrow(
      'UNSAFE',
    );
    await unlink(linked);
    const outside = `${root}-outside`;
    await mkdir(outside);
    await rmdir(join(root, 'pages'));
    await symlink(outside, join(root, 'pages'), 'junction');
    await expect(store.commit(scope, null, 0, [page()])).rejects.toThrow('UNSAFE');
    expect(await readdir(outside)).toEqual([]);
  });
  it('rejects hardlinked pages and unsafe staging before unlinking anything', async () => {
    const { root, store } = await fixture();
    const manifest = await store.commit(scope, null, 0, [page()]);
    const descriptor = manifest.pages[0]!;
    const outside = `${root}-hardlink`;
    await link(join(root, 'pages', descriptor.hash), outside);
    await expect(store.load(scope, descriptor)).rejects.toThrow('UNSAFE');
    await unlink(outside);
    const stagingEntry = join(root, 'staging', randomUUID());
    await symlink(root, stagingEntry, 'junction');
    await expect(store.recover(scope)).rejects.toThrow('UNSAFE');
    expect(await readdir(root)).toContain('head.json');
  });
  it('rejects a malformed or oversized head before trusting its descriptors', async () => {
    const { root, store } = await fixture();
    const manifest = await store.commit(scope, null, 0, [page()]);
    await writeFile(
      join(root, 'head.json'),
      JSON.stringify({ ...manifest, pages: [manifest.pages[0], manifest.pages[0]] }),
    );
    await expect(store.readManifest(scope)).rejects.toThrow('DUPLICATE');
    await writeFile(join(root, 'head.json'), new Uint8Array(MAX_DRAFT_MANIFEST_BYTES + 1));
    await expect(store.readManifest(scope)).rejects.toThrow('BUDGET');
  });
  it('aborts after staging and preserves the entire previous head', async () => {
    const { root, store } = await fixture();
    const initial = await store.commit(scope, null, 0, [page(), page(2, '1:0')]);
    const controller = new AbortController();
    const interrupted = new DraftPageDiskStore(root, scope, {
      fault: (point) => {
        if (point === 'beforeHead') controller.abort();
      },
    });
    await expect(
      interrupted.commit(scope, 0, 1, [page(3, '0:0', 0), page(4, '1:0', 0)], controller.signal),
    ).rejects.toThrow('ABORTED');
    expect(await store.readManifest(scope)).toEqual(initial);
    await store.recover(scope);
    expect(await readdir(join(root, 'staging'))).toEqual([]);
  });
  it('returns a committed acknowledgement when cancellation follows atomic publication', async () => {
    const { root, store } = await fixture();
    await store.commit(scope, null, 0, [page()]);
    const controller = new AbortController();
    const publishing = new DraftPageDiskStore(root, scope, {
      fault: (point) => {
        if (point === 'afterHead') controller.abort();
      },
    });
    const manifest = await publishing.commit(scope, 0, 1, [page(2, '0:0', 0)], controller.signal);
    expect(manifest.draftRevision).toBe(1);
    expect(await store.readManifest(scope)).toEqual(manifest);
  });
  it('bounds manifest metadata, page count and configurable disk quota', async () => {
    const { root, store } = await fixture();
    expect(
      () => new DraftPageDiskStore(root, scope, { maxDiskBytes: MAX_DRAFT_DISK_BYTES + 1 }),
    ).toThrow('BUDGET');
    await expect(
      store.commit(scope, null, 0, [], undefined, { huge: 'x'.repeat(MAX_DRAFT_MANIFEST_BYTES) }),
    ).rejects.toThrow('BUDGET');
    const oversized = Array.from({ length: 129 }, (_, index) => page(0, `${index}:0`));
    await expect(store.commit(scope, null, 0, oversized)).rejects.toThrow('PAGE_BUDGET');
    const accepted = oversized.slice(0, 128);
    const manifest = await store.commit(scope, null, 0, accepted);
    expect(manifest.pages).toHaveLength(128);
    expect(manifest.pages.reduce((total, descriptor) => total + descriptor.byteLength, 0)).toBe(
      128 * DRAFT_PAGE_BYTES,
    );
    expect(await readdir(join(root, 'pages'))).toHaveLength(1);
  });
  it('snapshots supplied buffers before waiting for disk and preserves exact input', async () => {
    const { store } = await fixture();
    const first = page();
    const pending = store.commit(scope, null, 0, [first]);
    first.bytes.fill(99);
    const manifest = await pending;
    expect(await store.load(scope, manifest.pages[0]!)).toEqual(page().bytes);
  });
});
