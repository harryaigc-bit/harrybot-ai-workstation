import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DraftPageDiskStore } from './draft-page-store';
import { DRAFT_PAGE_BYTES, type DraftPageFaultPoint } from './draft-page-types';
import { page, scope } from './draft-page-test-support';

async function fixture() {
  const base = resolve('../../.tmp/unified/draft-page-maintenance');
  await mkdir(base, { recursive: true });
  const root = await mkdtemp(join(base, 'store-'));
  return { root, store: new DraftPageDiskStore(root, scope) };
}
const replacement = (pageIds: string[]) => ({
  pagingVersion: 1,
  initialized: true,
  pageSetReplacement: true,
  layout: { pageIds },
});

describe('explicit temporary draft maintenance', () => {
  it('retains head and explicitly retained manifests across restart while collecting unreachable pages', async () => {
    const { root, store } = await fixture();
    const old = await store.commit(scope, null, 0, [page()]);
    await store.commit(scope, 0, 1, [page(2, '0:0', 0)]);
    const head = await store.commit(scope, 1, 2, [page(3, '0:0', 1)]);
    await writeFile(join(root, 'staging', randomUUID()), new Uint8Array(17));
    const restarted = new DraftPageDiskStore(root, scope);
    expect(
      await restarted.maintain(scope, { expectedDraftRevision: 2, retainedManifests: [old] }),
    ).toEqual({
      removedStaging: 1,
      removedPages: 1,
      reclaimedBytes: DRAFT_PAGE_BYTES + 17,
      discardedIncompleteSeed: false,
    });
    expect(await restarted.load(scope, old.pages[0]!)).toEqual(page().bytes);
    expect(await restarted.load(scope, head.pages[0]!)).toEqual(page(3).bytes);
    expect(await restarted.readManifest(scope)).toEqual(head);
    expect((await restarted.maintain(scope, { expectedDraftRevision: 2 })).removedPages).toBe(1);
    expect(await readdir(join(root, 'pages'))).toEqual([head.pages[0]!.hash]);
  });

  it('reclaims failed publication blobs after restart and restores quota for another commit', async () => {
    const { root, store } = await fixture();
    const head = await store.commit(scope, null, 0, [page()]);
    const maxDiskBytes = DRAFT_PAGE_BYTES * 2 + 10_000;
    const failed = new DraftPageDiskStore(root, scope, {
      maxDiskBytes,
      fault: (point) => {
        if (point === 'beforeHead') throw new Error('CRASH');
      },
    });
    await expect(failed.commit(scope, 0, 1, [page(2, '0:0', 0)])).rejects.toThrow('CRASH');
    const restarted = new DraftPageDiskStore(root, scope, { maxDiskBytes });
    await expect(restarted.commit(scope, 0, 1, [page(3, '0:0', 0)])).rejects.toThrow('DISK_BUDGET');
    const result = await restarted.maintain(scope, { expectedDraftRevision: 0 });
    expect(result).toMatchObject({ removedStaging: 1, removedPages: 1 });
    expect(await restarted.load(scope, head.pages[0]!)).toEqual(page().bytes);
    expect((await restarted.commit(scope, 0, 1, [page(3, '0:0', 0)])).draftRevision).toBe(1);
  });

  it('rejects stale CAS, scope, abort, revoked grants and missing retention before deleting anything', async () => {
    const { root, store } = await fixture();
    const old = await store.commit(scope, null, 0, [page()]);
    await store.commit(scope, 0, 1, [page(2, '0:0', 0)]);
    const staged = join(root, 'staging', randomUUID());
    await writeFile(staged, new Uint8Array(7));
    await expect(store.maintain(scope, { expectedDraftRevision: 0 })).rejects.toThrow(
      'REVISION_CONFLICT',
    );
    await expect(
      store.maintain({ ...scope, sessionEpoch: randomUUID() }, { expectedDraftRevision: 1 }),
    ).rejects.toThrow('SCOPE_MISMATCH');
    const aborted = new AbortController();
    aborted.abort();
    await expect(
      store.maintain(scope, { expectedDraftRevision: 1 }, aborted.signal),
    ).rejects.toThrow('ABORTED');
    await expect(
      new DraftPageDiskStore(root, scope, { active: () => false }).maintain(scope, {
        expectedDraftRevision: 1,
      }),
    ).rejects.toThrow('REVOKED');
    await expect(
      store.maintain(scope, {
        expectedDraftRevision: 1,
        retainedManifests: [{ ...old, pages: [{ ...old.pages[0]!, hash: 'a'.repeat(64) }] }],
      }),
    ).rejects.toThrow();
    expect((await readFile(staged)).byteLength).toBe(7);
    expect(await readdir(join(root, 'pages'))).toHaveLength(2);
  });

  it('discards only an explicitly marked incomplete seed and allows a fresh seed to retry', async () => {
    const { root, store } = await fixture();
    await store.commit(scope, null, 0, [page()], undefined, {
      pagingVersion: 1,
      initialized: false,
    });
    const restarted = new DraftPageDiskStore(root, scope);
    expect(
      await restarted.maintain(scope, { expectedDraftRevision: 0, discardIncompleteSeed: true }),
    ).toMatchObject({ removedPages: 1, discardedIncompleteSeed: true });
    expect(await restarted.readManifest(scope)).toBeNull();
    expect(await readdir(join(root, 'pages'))).toEqual([]);
    const completed = await restarted.commit(scope, null, 0, [page(2)], undefined, {
      pagingVersion: 1,
      initialized: true,
    });
    await expect(
      restarted.maintain(scope, { expectedDraftRevision: 0, discardIncompleteSeed: true }),
    ).rejects.toThrow('NOT_INCOMPLETE');
    expect(await restarted.readManifest(scope)).toEqual(completed);
  });

  it('bounds retained metadata and rejects foreign manifests before removing unreachable blobs', async () => {
    const { root, store } = await fixture();
    const old = await store.commit(scope, null, 0, [page()]);
    await store.commit(scope, 0, 1, [page(2, '0:0', 0)]);
    await expect(
      store.maintain(scope, {
        expectedDraftRevision: 1,
        retainedManifests: [{ ...old, scope: { ...scope, projectId: randomUUID() } }],
      }),
    ).rejects.toThrow('SCOPE_MISMATCH');
    const retained = { ...old, metadata: { value: 'x'.repeat(600_000) } };
    await expect(
      store.maintain(scope, { expectedDraftRevision: 1, retainedManifests: [retained, retained] }),
    ).rejects.toThrow('RETENTION_BUDGET');
    expect(await readdir(join(root, 'pages'))).toHaveLength(2);
  });

  it('atomically replaces the page set for structural shrink and rejects missing replacement resources', async () => {
    const { root, store } = await fixture();
    const first = await store.commit(scope, null, 0, [page(), page(2, '1:0')]);
    const before = await readdir(join(root, 'pages'));
    await expect(
      store.commit(scope, 0, 1, [page(3, '0:0', 0)], undefined, replacement(['0:0', 'missing'])),
    ).rejects.toThrow('MISSING_REPLACEMENT_PAGE');
    expect(await store.readManifest(scope)).toEqual(first);
    expect(await readdir(join(root, 'pages'))).toEqual(before);
    const shrunk = await store.commit(
      scope,
      0,
      1,
      [page(3, '0:0', 0)],
      undefined,
      replacement(['0:0']),
    );
    expect(shrunk.pages.map((p) => p.id)).toEqual(['0:0']);
    expect(await store.load(scope, first.pages[1]!)).toEqual(page(2).bytes);
    expect((await store.maintain(scope, { expectedDraftRevision: 1 })).removedPages).toBe(2);
  });
});

const child = String.raw`
  const fs = require('node:fs');
  const ts = require('typescript');
  require.extensions['.ts'] = (module, filename) => {
    const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    });
    module._compile(compiled.outputText, filename);
  };
  const { DraftPageDiskStore } = require('./src/world-map-v2/draft-page-store.ts');
  const [root, rawScope, point, expected] = process.argv.slice(1);
  const scope = JSON.parse(rawScope);
  const store = new DraftPageDiskStore(root, scope, { fault: current => {
    if (current === point) process.exit(77);
  }});
  store.maintain(scope, { expectedDraftRevision: Number(expected), discardIncompleteSeed: point === 'headDiscarded' })
    .then(() => process.exit(78), error => { process.stderr.write(String(error)); process.exit(79); });
`;
describe('maintenance survives actual process termination', () => {
  it.each<DraftPageFaultPoint>(['headDiscarded', 'pageCollected'])(
    'safely retries after %s',
    async (point) => {
      const { root, store } = await fixture();
      await store.commit(scope, null, 0, [page()], undefined, {
        pagingVersion: 1,
        initialized: false,
      });
      const head =
        point === 'pageCollected'
          ? await store.commit(scope, 0, 1, [page(2, '0:0', 0)], undefined, {
              pagingVersion: 1,
              initialized: true,
            })
          : null;
      const result = spawnSync(
        process.execPath,
        ['-e', child, root, JSON.stringify(scope), point, head ? '1' : '0'],
        {
          cwd: process.cwd(),
          encoding: 'utf8',
          timeout: 20_000,
          windowsHide: true,
        },
      );
      expect(result.stderr).toBe('');
      expect(result.status).toBe(77);
      const restarted = new DraftPageDiskStore(root, scope);
      expect(await restarted.readManifest(scope)).toEqual(head);
      await restarted.maintain(scope, { expectedDraftRevision: head?.draftRevision ?? null });
      expect(await readdir(join(root, 'pages'))).toHaveLength(head ? 1 : 0);
      if (head) expect(await restarted.load(scope, head.pages[0]!)).toEqual(page(2).bytes);
      else expect((await restarted.commit(scope, null, 0, [page(3)])).draftRevision).toBe(0);
    },
  );
});
