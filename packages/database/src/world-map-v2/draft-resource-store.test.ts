import { spawnSync } from 'node:child_process';
import { readdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DraftPageDiskStore } from './draft-page-store';
import { fixture, page, scope } from './draft-page-test-support';
import { draftHash, type DraftPageFaultPoint } from './draft-page-types';
import {
  PROMOTION_STATES,
  type DraftJournalValue,
  type DraftResource,
} from './draft-resource-types';

function value(roots: readonly DraftResource[] = []): DraftJournalValue {
  return {
    operationId: '00000000-0000-4000-8000-000000000010',
    state: 'PREPARING',
    roots,
    payload: { sourceRevision: 7 },
  };
}
describe('scoped durable chunk resources and promotion journal', () => {
  it('does not permit changing a ready checkpoint payload within the same promotion', async () => {
    const { store } = await fixture();
    const preparing = await store.resources.commitJournal(scope, null, value());
    const ready = await store.resources.commitJournal(scope, preparing.generation, {
      ...preparing.value!,
      state: 'SOURCE_CHECKPOINT_READY',
      payload: { checkpoint: 'captured' },
    });
    await expect(
      store.resources.commitJournal(scope, ready.generation, {
        ...ready.value!,
        state: 'PAGED_SEED_PUBLISHING',
        payload: { checkpoint: 'replaced' },
      }),
    ).rejects.toThrow('CHECKPOINT_IMMUTABLE');
    expect(await store.resources.readJournal(scope)).toEqual(ready);
  });
  it('retains uploads begun after a tombstone while collecting older abandoned pins', async () => {
    const { root, store } = await fixture();
    const old = await store.resources.put(scope, new Uint8Array([1]));
    await store.maintain(scope, {
      expectedDraftRevision: null,
      releaseUploadPins: true,
      expectedJournalGeneration: null,
    });
    expect(await store.resources.load(scope, old)).toEqual(new Uint8Array([1]));
    await store.resources.commitJournal(scope, null, value());
    const tombstone = await store.resources.commitJournal(scope, 0, null);
    const fresh = await store.resources.put(scope, new Uint8Array([2]));
    await new DraftPageDiskStore(root, scope).maintain(scope, {
      expectedDraftRevision: null,
      releaseUploadPins: true,
      expectedJournalGeneration: tombstone.generation,
    });
    expect(await readdir(join(root, 'resources'))).toEqual([fresh.hash]);
    expect(await store.resources.load(scope, fresh)).toEqual(new Uint8Array([2]));
    await store.resources.put(scope, new Uint8Array([2]));
    await store.maintain(scope, {
      expectedDraftRevision: null,
      releaseUploadPins: true,
      expectedJournalGeneration: tombstone.generation,
    });
    expect(await store.resources.load(scope, fresh)).toEqual(new Uint8Array([2]));
  });
  it('supersedes an incomplete precommit operation only while preserving its checkpoint roots', async () => {
    const { store } = await fixture();
    const resource = await store.resources.put(scope, new Uint8Array([4]));
    let journal = await store.resources.commitJournal(scope, null, value([resource]));
    journal = await store.resources.commitJournal(scope, journal.generation, {
      ...journal.value!,
      state: 'SOURCE_CHECKPOINT_READY',
    });
    const replacement = { ...value([resource]), operationId: crypto.randomUUID() };
    await expect(
      store.resources.commitJournal(scope, journal.generation, { ...replacement, roots: [] }),
    ).rejects.toThrow('TRANSITION');
    journal = await store.resources.commitJournal(scope, journal.generation, replacement);
    expect(journal.value?.state).toBe('PREPARING');
    await store.commit(scope, null, 0, [page()], undefined, {
      initialized: true,
      pagingVersion: 1,
    });
    await expect(
      store.resources.commitJournal(scope, journal.generation, {
        ...replacement,
        operationId: crypto.randomUUID(),
      }),
    ).rejects.toThrow('TRANSITION');
  });
  it('survives restart with a real supported payload above the old inline limit', async () => {
    const { root, store } = await fixture();
    const bytes = Uint8Array.from({ length: 800_007 }, (_, i) => i % 251);
    const roots: DraftResource[] = [];
    for (let offset = 0; offset < bytes.length; offset += 262144) {
      roots.push(await store.resources.put(scope, bytes.slice(offset, offset + 262144)));
    }
    const preparing = await store.resources.commitJournal(scope, null, value(roots));
    const ready = await store.resources.commitJournal(scope, preparing.generation, {
      ...preparing.value!,
      state: 'SOURCE_CHECKPOINT_READY',
    });
    const restarted = new DraftPageDiskStore(root, scope);
    expect(await restarted.resources.readJournal(scope)).toEqual(ready);
    const restored = Buffer.concat(
      await Promise.all(roots.map((resource) => restarted.resources.load(scope, resource))),
    );
    expect(draftHash(restored)).toBe(draftHash(bytes));
    expect(await restarted.readManifest(scope)).toBeNull();
    await restarted.maintain(scope, { expectedDraftRevision: null });
    expect(await readdir(join(root, 'resources'))).toHaveLength(roots.length);
  });
  it('uses durable monotonic CAS states and tombstones across concurrent instances', async () => {
    const { root, store } = await fixture();
    const second = new DraftPageDiskStore(root, scope);
    const results = await Promise.allSettled([
      store.resources.commitJournal(scope, null, value()),
      second.resources.commitJournal(scope, null, value()),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    await expect(
      store.resources.commitJournal(scope, 0, { ...value(), state: 'PAGED_SEED_COMMITTED' }),
    ).rejects.toThrow('TRANSITION');
    const tombstone = await store.resources.commitJournal(scope, 0, null);
    expect(tombstone.value).toBeNull();
    await expect(second.resources.commitJournal(scope, null, value())).rejects.toThrow('CONFLICT');
    expect(
      (await second.resources.commitJournal(scope, tombstone.generation, value())).generation,
    ).toBe(2);
  });
  it('validates state resources and seed before cleanup, preserving current and retained roots', async () => {
    const { root, store } = await fixture();
    const checkpoint = await store.resources.put(scope, new Uint8Array([1]));
    const current = await store.resources.put(scope, new Uint8Array([2]));
    const historic = await store.resources.put(scope, new Uint8Array([3]));
    const abandoned = await store.resources.put(scope, new Uint8Array([4]));
    let journal = await store.resources.commitJournal(scope, null, value([checkpoint]));
    for (const state of PROMOTION_STATES.slice(1, 3)) {
      journal = await store.resources.commitJournal(scope, journal.generation, {
        ...journal.value!,
        state,
      });
    }
    await expect(
      store.resources.commitJournal(scope, journal.generation, {
        ...journal.value!,
        state: 'PAGED_SEED_COMMITTED',
      }),
    ).rejects.toThrow('COMMITTED_SEED');
    const old = await store.commit(scope, null, 0, [page()], undefined, {
      pagingVersion: 1,
      initialized: true,
      extension: { resourceRoots: [historic] },
    });
    await store.commit(scope, 0, 1, [], undefined, {
      pagingVersion: 1,
      initialized: true,
      extension: { resourceRoots: [current] },
    });
    for (const state of PROMOTION_STATES.slice(3)) {
      journal = await store.resources.commitJournal(scope, journal.generation, {
        ...journal.value!,
        state,
      });
    }
    await expect(
      store.maintain(scope, {
        expectedDraftRevision: 1,
        releaseUploadPins: true,
        expectedJournalGeneration: journal.generation,
      }),
    ).rejects.toThrow('NOT_RELEASABLE');
    journal = await store.resources.commitJournal(scope, journal.generation, null);
    await store.maintain(scope, {
      expectedDraftRevision: 1,
      retainedManifests: [old],
      releaseUploadPins: true,
      expectedJournalGeneration: journal.generation,
    });
    expect(await readdir(join(root, 'resources'))).toEqual(
      expect.arrayContaining([current.hash, historic.hash]),
    );
    expect(await readdir(join(root, 'resources'))).not.toContain(abandoned.hash);
    expect(await readdir(join(root, 'resources'))).not.toContain(checkpoint.hash);
    expect(await store.resources.load(scope, current)).toEqual(new Uint8Array([2]));
  });
  it('rejects scope, forged descriptor, malformed manifests, missing and corrupt chunks', async () => {
    const { root, store } = await fixture();
    const resource = await store.resources.put(scope, new Uint8Array([1, 2, 3]));
    await expect(
      store.resources.put({ ...scope, projectId: crypto.randomUUID() }, new Uint8Array([1])),
    ).rejects.toThrow('SCOPE');
    await expect(store.resources.put(scope, new Uint8Array(262145))).rejects.toThrow('BUDGET');
    await expect(store.resources.load(scope, { hash: '../escape', byteLength: 2 })).rejects.toThrow(
      'INVALID',
    );
    await expect(store.resources.load(scope, { ...resource, byteLength: 2 })).rejects.toThrow(
      'REFERENCE',
    );
    await expect(
      store.resources.commitJournal(
        scope,
        null,
        value(Array.from({ length: 4097 }, () => resource)),
      ),
    ).rejects.toThrow('BUDGET');
    await expect(
      store.resources.commitJournal(scope, null, {
        ...value([resource]),
        payload: { huge: 'x'.repeat(1048576) },
      }),
    ).rejects.toThrow('BUDGET');
    await writeFile(join(root, 'resources', resource.hash), new Uint8Array([3, 2, 1]));
    await expect(store.resources.load(scope, resource)).rejects.toThrow('HASH');
    await expect(store.resources.commitJournal(scope, null, value([resource]))).rejects.toThrow(
      'HASH',
    );
    await unlink(join(root, 'resources', resource.hash));
    await expect(store.resources.commitJournal(scope, null, value([resource]))).rejects.toThrow(
      'ENOENT',
    );
    expect(await store.resources.readJournal(scope)).toBeNull();
  });
  it('bounds resources together with pages and rejects canceled writes before publication', async () => {
    const { root } = await fixture();
    const store = new DraftPageDiskStore(root, scope, { maxDiskBytes: 330000 });
    const head = await store.commit(scope, null, 0, [page()]);
    await expect(store.resources.put(scope, new Uint8Array(262144))).rejects.toThrow('DISK_BUDGET');
    expect(await store.readManifest(scope)).toEqual(head);
    const abort = new AbortController();
    abort.abort();
    await expect(store.resources.put(scope, new Uint8Array([2]), abort.signal)).rejects.toThrow(
      'ABORTED',
    );
    expect(await readdir(join(root, 'resources'))).toEqual([]);
  });
  it('keeps a durable acknowledged pin through concurrent maintenance and cancellation', async () => {
    const { root } = await fixture();
    const abort = new AbortController();
    const store = new DraftPageDiskStore(root, scope, {
      fault: (point) => {
        if (point === 'resourcePinned') {
          abort.abort();
        }
      },
    });
    const descriptor = await store.resources.put(scope, new Uint8Array([7]), abort.signal);
    await new DraftPageDiskStore(root, scope).maintain(scope, { expectedDraftRevision: null });
    expect(await store.resources.load(scope, descriptor)).toEqual(new Uint8Array([7]));
  });
});

const child = String.raw`
const fs = require('node:fs'); const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const { DraftPageDiskStore } = require('./src/world-map-v2/draft-page-store.ts');
const [root, rawScope, point, action] = process.argv.slice(1); const scope = JSON.parse(rawScope);
const store = new DraftPageDiskStore(root, scope, { fault: current => { if (current === point) process.exit(77); } });
const task = action === 'put' ? store.resources.put(scope, new Uint8Array([9,8,7])) : action === 'journal' ? store.resources.commitJournal(scope, null, {operationId:'00000000-0000-4000-8000-000000000010',state:'PREPARING',roots:[],payload:{}}) : store.maintain(scope,{expectedDraftRevision:null,releaseUploadPins:true,expectedJournalGeneration:1});
task.then(() => process.exit(78), error => {process.stderr.write(String(error)); process.exit(79);});
`;
describe('real process crash durability at chunk and journal boundaries', () => {
  it.each<[DraftPageFaultPoint, string]>([
    ['resourceStaged', 'put'],
    ['resourcePublished', 'put'],
    ['resourcePinned', 'put'],
    ['beforeJournal', 'journal'],
    ['afterJournal', 'journal'],
    ['pinsReleased', 'cleanup'],
    ['resourceCollected', 'cleanup'],
  ])('recovers after %s', async (point, action) => {
    const { root, store } = await fixture();
    if (action === 'cleanup') {
      await store.resources.put(scope, new Uint8Array([1]));
      await store.resources.commitJournal(scope, null, value());
      await store.resources.commitJournal(scope, 0, null);
    }
    const output = spawnSync(
      process.execPath,
      ['-e', child, root, JSON.stringify(scope), point, action],
      { cwd: process.cwd(), encoding: 'utf8', timeout: 20000, windowsHide: true },
    );
    expect(output.stderr).toBe('');
    expect(output.status).toBe(77);
    const restarted = new DraftPageDiskStore(root, scope);
    const journal = await restarted.resources.readJournal(scope);
    if (action === 'journal') {
      expect(journal !== null).toBe(point === 'afterJournal');
    }
    if (point === 'resourcePinned') {
      expect(
        await restarted.resources.load(scope, {
          hash: draftHash(new Uint8Array([9, 8, 7])),
          byteLength: 3,
        }),
      ).toEqual(new Uint8Array([9, 8, 7]));
    }
    await restarted.recover(scope);
    await restarted.maintain(scope, { expectedDraftRevision: null });
    expect(await readdir(join(root, 'staging'))).toEqual([]);
    if (action === 'cleanup') {
      await restarted.maintain(scope, {
        expectedDraftRevision: null,
        releaseUploadPins: true,
        expectedJournalGeneration: 1,
      });
      expect(await readdir(join(root, 'resources'))).toEqual([]);
    }
  });
});
