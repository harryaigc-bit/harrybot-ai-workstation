import { describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, readdir, writeFile, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { TerrainSnapshot } from '@hairuibo/shared-types';
import { AsyncPagedTerrain } from '@hairuibo/world-map-core';
import { DraftPageDiskStore } from '../../../../../packages/database/src/world-map-v2/draft-page-store';
import {
  blank,
  command,
  value,
} from '../../../../../packages/world-map-core/src/v2/fixtures.test-support';
import { WorldMapDocumentSession } from './document-session';
import { SceneEditor } from './scene-editor';
import {
  promoteWorldSession,
  readPromotionCheckpoint,
  recoverPromotion,
  cleanupPromotionRecovery,
  abandonPreparingPromotion,
} from './unified-promotion';
import {
  prepareRecovery,
  publishRecovery,
  readRecovery,
  RECOVERY_TOTAL_BYTES,
} from './unified-resources';
import { encodeUnifiedRecovery, decodeUnifiedRecovery } from './unified-metadata';
import { sameUnifiedContent } from './unified-content';
import { UnifiedWorldSession } from './unified-world-session';
import type { PagedSaveHost } from './paged-session';

async function fixture(assetSize = 800_007, quota = 64 * 1024 * 1024) {
  const source = value(
    WorldMapDocumentSession.create(
      blank({ bounds: { minX: -1, minY: -1, maxX: 256, maxY: 3 }, noData: [{ x: 0, y: 0 }] }),
      crypto.randomUUID(),
    ),
  );
  const editor = new SceneEditor(source, () => {});
  value(editor.initialize());
  value(editor.create('TREE', { east: 2, north: 2 }, 'NONE', 0, 1));
  value(
    editor.replaceModel(source.scene()!.objects[0]!.id, {
      versionId: crypto.randomUUID(),
      format: 'OBJ',
      bytes: new TextEncoder().encode(
        '#'.repeat(assetSize - 33) + '\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n',
      ),
    }),
  );
  const saved = source.snapshot();
  expect(source.acknowledgeSave(saved, 1)).toBe(true);
  value(source.apply(source.state().token, command(256, 2, -0)));
  value(source.apply(source.state().token, command(-1, 1, 22)));
  value(source.undo(source.state().token));
  const token = source.state().token;
  const scope = {
    projectId: token.projectId,
    worldMapId: token.worldMapId,
    documentId: token.documentId,
    sessionEpoch: token.sessionEpoch,
  };
  const base = resolve('../../.tmp/safety/renderer');
  await mkdir(base, { recursive: true });
  const root = await mkdtemp(join(base, 'case-'));
  const store = new DraftPageDiskStore(root, scope, { maxDiskBytes: quota });
  const snapshots = new Map<number, TerrainSnapshot>([[1, saved]]);
  let head = 1;
  const host: PagedSaveHost = {
    connect: async () => true,
    request: async (input) => {
      const r = input as {
        kind: string;
        revision?: number;
        request?: { snapshot: TerrainSnapshot; operationId: string; expectedHead: number };
      };
      if (r.kind === 'LOAD') return structuredClone(snapshots.get(r.revision ?? head));
      if (r.kind === 'LIST') return [];
      if (r.kind !== 'SAVE' || !r.request || r.request.expectedHead !== head)
        throw new Error('SAVE_CONFLICT');
      snapshots.set(++head, structuredClone(r.request.snapshot));
      return { revision: head, operationId: r.request.operationId, contentHash: 'a'.repeat(64) };
    },
  };
  return { source, token, scope, root, store, host, snapshots, savedHead: () => head };
}

describe('complete source checkpoints and chunked recovery', () => {
  it.each([
    'SOURCE_CHECKPOINT_READY',
    'PAGED_SEED_PUBLISHING',
    'PAGED_SEED_COMMITTED',
    'PROMOTION_ACKNOWLEDGED',
  ] as const)(
    'recovers exact source, shared history and large pinned asset after %s interruption',
    async (stop) => {
      const f = await fixture();
      const original = value(f.source.exportTransfer(f.token));
      await expect(
        promoteWorldSession(f.source, f.token, f.store, f.host, undefined, {
          onState: (state) => {
            if (state === stop) throw new Error('INTERRUPTED');
          },
        }),
      ).rejects.toThrow('INTERRUPTED');
      expect(f.source.state().closed).toBe(false);
      expect(f.savedHead()).toBe(1);
      const disk = new DraftPageDiskStore(f.root, f.scope);
      const checkpoint = await readPromotionCheckpoint(f.scope, disk);
      expect(checkpoint).toEqual(original);
      const recovered = await recoverPromotion(f.scope, disk, f.host);
      expect(sameUnifiedContent(await recovered.snapshot(), original.current)).toBe(true);
      expect(recovered.state().undoDepth).toBe(original.undo.length);
      expect(recovered.state().redoDepth).toBe(original.redo.length);
      expect(recovered.token().sessionId).toBe(original.sessionId);
      expect(recovered.state().savedRevision).toBe(1);
      expect(recovered.state().dirty).toBe(original.dirty);
      const again = await recoverPromotion(
        f.scope,
        new DraftPageDiskStore(f.root, f.scope),
        f.host,
      );
      expect(sameUnifiedContent(await again.snapshot(), original.current)).toBe(true);
      again.dispose();
      await recovered.history(false);
      expect(recovered.terrain.readSample(-1, 1)).toEqual({ status: 'VALID', elevation: 22 });
      await recovered.history(true);
      expect(sameUnifiedContent(await recovered.snapshot(), original.current)).toBe(true);
      await expect(
        recoverPromotion(f.scope, new DraftPageDiskStore(f.root, f.scope), f.host),
      ).rejects.toThrow('CONTENT_MISMATCH');
      recovered.dispose();
    },
    30000,
  );
  it('persists larger chunked draft assets through Save, restart and cleanup without history loss', async () => {
    const f = await fixture();
    const expected = f.source.snapshot();
    const originalSaved = value(f.source.exportTransfer(f.token)).saved;
    const session = await promoteWorldSession(f.source, f.token, f.store, f.host);
    expect(expected.scene!.assets[0]!.bytes.length).toBeGreaterThan(512 * 1024);
    expect(f.source.state().closed).toBe(true);
    expect(await session.save()).toBe(2);
    const before = (await readdir(join(f.root, 'resources'))).length;
    await cleanupPromotionRecovery(f.scope, f.store);
    expect((await readdir(join(f.root, 'resources'))).length).toBeLessThan(before);
    expect(sameUnifiedContent(f.snapshots.get(1)!, originalSaved)).toBe(true);
    const document = value(await AsyncPagedTerrain.open(f.scope, f.store));
    const reopened = await UnifiedWorldSession.recover(document, f.host, {
      scope: f.scope,
      resources: f.store.resources,
    });
    expect(sameUnifiedContent(await reopened.snapshot(), expected)).toBe(true);
    expect(reopened.state().savedRevision).toBe(2);
    expect(sameUnifiedContent(await reopened.loadSaved(2), expected)).toBe(true);
    reopened.dispose();
    session.dispose();
  });
  it('rejects quota exhaustion and an aborted checkpoint while retaining the source and saved history', async () => {
    const f = await fixture(800_007, 32 * 1024);
    const original = value(f.source.exportTransfer(f.token));
    const originalBundle = (await prepareRecovery(original)).bundle;
    await expect(promoteWorldSession(f.source, f.token, f.store, f.host)).rejects.toThrow('BUDGET');
    expect((await prepareRecovery(value(f.source.exportTransfer(f.token)))).bundle).toEqual(
      originalBundle,
    );
    expect(f.savedHead()).toBe(1);
    expect(await f.store.readManifest(f.scope)).toBeNull();
    const unfinished = await f.store.resources.readJournal(f.scope);
    if (!unfinished?.value) throw new Error('Expected durable preparation journal');
    await abandonPreparingPromotion(f.scope, f.store, unfinished.value.operationId);
    expect((await f.store.resources.readJournal(f.scope))?.value).toBeNull();
    expect((await prepareRecovery(value(f.source.exportTransfer(f.token)))).bundle).toEqual(
      originalBundle,
    );
    const abort = new AbortController();
    abort.abort();
    await expect(
      promoteWorldSession(f.source, f.token, f.store, f.host, abort.signal),
    ).rejects.toThrow('ABORTED');
    expect(f.source.state().closed).toBe(false);
  });
  it('idempotently retries live ownership transfer after a durable seed loses its acknowledgment', async () => {
    const f = await fixture(80);
    let lose = true;
    const commit = f.store.commit.bind(f.store);
    f.store.commit = async (...args) => {
      const result = await commit(...args);
      if (lose && result.metadata?.['initialized'] === true) {
        lose = false;
        throw new Error('LOST_SEED_ACK');
      }
      return result;
    };
    const before = value(f.source.exportTransfer(f.token));
    await expect(promoteWorldSession(f.source, f.token, f.store, f.host)).rejects.toThrow(
      'LOST_SEED_ACK',
    );
    expect(f.source.state().closed).toBe(false);
    const committed = await f.store.readManifest(f.scope);
    const session = await promoteWorldSession(f.source, f.token, f.store, f.host);
    expect(await f.store.readManifest(f.scope)).toEqual(committed);
    expect(sameUnifiedContent(await session.snapshot(), before.current)).toBe(true);
    expect(f.source.state().closed).toBe(true);
    session.dispose();
  });
  it('recovers an acknowledged checkpoint when cancellation arrives after the complete seed commit', async () => {
    const f = await fixture(80),
      abort = new AbortController();
    const commit = f.store.commit.bind(f.store);
    f.store.commit = async (...args) => {
      const result = await commit(...args);
      if (result.metadata?.['initialized'] === true) abort.abort();
      return result;
    };
    const before = f.source.snapshot();
    await expect(
      promoteWorldSession(f.source, f.token, f.store, f.host, abort.signal),
    ).rejects.toThrow();
    expect(f.source.state().closed).toBe(false);
    expect((await f.store.readManifest(f.scope))?.metadata?.['initialized']).toBe(true);
    const recovered = await recoverPromotion(
      f.scope,
      new DraftPageDiskStore(f.root, f.scope),
      f.host,
    );
    expect(sameUnifiedContent(await recovered.snapshot(), before)).toBe(true);
    recovered.dispose();
  });
  it('keeps the previous complete source checkpoint reachable while a newer capture is preparing', async () => {
    const f = await fixture(80);
    const original = value(f.source.exportTransfer(f.token));
    await expect(
      promoteWorldSession(f.source, f.token, f.store, f.host, undefined, {
        onState: (state) => {
          if (state === 'SOURCE_CHECKPOINT_READY') throw new Error('FIRST_STOP');
        },
      }),
    ).rejects.toThrow('FIRST_STOP');
    value(f.source.apply(f.source.state().token, command(1, 1, 91)));
    await expect(
      promoteWorldSession(f.source, f.source.state().token, f.store, f.host, undefined, {
        onState: (state) => {
          if (state === 'PREPARING') throw new Error('SECOND_STOP');
        },
      }),
    ).rejects.toThrow('SECOND_STOP');
    expect(await readPromotionCheckpoint(f.scope, new DraftPageDiskStore(f.root, f.scope))).toEqual(
      original,
    );
    const recovered = await recoverPromotion(f.scope, f.store, f.host);
    expect(sameUnifiedContent(await recovered.snapshot(), original.current)).toBe(true);
    recovered.dispose();
  });
  it('recovers complete checkpoint resources published before the ready acknowledgment', async () => {
    const f = await fixture(80);
    const original = value(f.source.exportTransfer(f.token));
    const commit = f.store.resources.commitJournal.bind(f.store.resources);
    f.store.resources.commitJournal = async (...args) => {
      if (args[2]?.state === 'SOURCE_CHECKPOINT_READY') throw new Error('BEFORE_READY_ACK');
      return commit(...args);
    };
    await expect(promoteWorldSession(f.source, f.token, f.store, f.host)).rejects.toThrow(
      'BEFORE_READY_ACK',
    );
    const restarted = new DraftPageDiskStore(f.root, f.scope);
    expect((await restarted.resources.readJournal(f.scope))?.value?.state).toBe('PREPARING');
    const operationId = (await restarted.resources.readJournal(f.scope))!.value!.operationId;
    await expect(abandonPreparingPromotion(f.scope, restarted, operationId)).rejects.toThrow(
      'STILL_REQUIRED',
    );
    expect(await readPromotionCheckpoint(f.scope, restarted)).toEqual(original);
    const recovered = await recoverPromotion(f.scope, restarted, f.host);
    expect(sameUnifiedContent(await recovered.snapshot(), original.current)).toBe(true);
    recovered.dispose();
  });
  it('rejects concurrent promotions and resumes the valid checkpoint after cancellation', async () => {
    const f = await fixture();
    const abort = new AbortController();
    let other: Promise<unknown> | undefined;
    await expect(
      promoteWorldSession(f.source, f.token, f.store, f.host, abort.signal, {
        onState: async (state) => {
          if (state !== 'SOURCE_CHECKPOINT_READY') return;
          other = promoteWorldSession(f.source, f.token, f.store, f.host).catch((error) =>
            String(error),
          );
          abort.abort();
        },
      }),
    ).rejects.toThrow('ABORT');
    expect(String(await other)).toContain('pending');
    const recovered = await recoverPromotion(f.scope, f.store, f.host);
    expect(recovered.scene()!.assets[0]!.bytes).toEqual(f.source.scene()!.assets[0]!.bytes);
    recovered.dispose();
  });
  it('fails closed on missing/corrupt resource bytes and wrong project without a terrain head', async () => {
    const f = await fixture();
    await expect(
      promoteWorldSession(f.source, f.token, f.store, f.host, undefined, {
        onState: (state) => {
          if (state === 'SOURCE_CHECKPOINT_READY') throw new Error('STOP');
        },
      }),
    ).rejects.toThrow('STOP');
    const descriptor = (await f.store.resources.readJournal(f.scope))!.value!.roots[0]!;
    const file = join(f.root, 'resources', descriptor.hash);
    await writeFile(file, new Uint8Array(descriptor.byteLength).fill(88));
    await expect(readPromotionCheckpoint(f.scope, f.store)).rejects.toThrow('HASH');
    await unlink(file);
    await expect(recoverPromotion(f.scope, f.store, f.host)).rejects.toThrow();
    await expect(
      f.store.resources.readJournal({ ...f.scope, projectId: crypto.randomUUID() }),
    ).rejects.toThrow('SCOPE');
    expect(f.source.state().closed).toBe(false);
    expect(await f.store.readManifest(f.scope)).toBeNull();
  });
  it('bounds resource reassembly symmetrically, preserves sharing and signed zero, and rejects malformed descriptors', async () => {
    const f = await fixture(80);
    const ctx = { scope: f.scope, resources: f.store.resources };
    const buffer = new Uint8Array(600_000).fill(3);
    const prepared = await prepareRecovery({ a: buffer, b: Uint8Array.from(buffer), minus: -0 });
    await publishRecovery(prepared, ctx);
    const restored = (await readRecovery(prepared.bundle, ctx)) as {
      a: Uint8Array;
      b: Uint8Array;
      minus: number;
    };
    expect(restored.a).toBe(restored.b);
    expect(Object.is(restored.minus, -0)).toBe(true);
    const malformed = structuredClone(prepared.bundle);
    malformed.buffers[0]!.byteLength++;
    await expect(readRecovery(malformed, ctx)).rejects.toThrow('CHUNK');
    const huge = new Uint8Array(RECOVERY_TOTAL_BYTES + 1);
    await expect(prepareRecovery({ huge })).rejects.toThrow('BUDGET');
    await expect(prepareRecovery({ $wmv2Bytes: 0 })).rejects.toThrow('KEY');
    const scene = f.source.scene()!;
    scene.assets[0]!.bytes = buffer;
    const metadata = await encodeUnifiedRecovery(
      { version: 1, sessionId: crypto.randomUUID(), savedRevision: 1, scene },
      ctx,
    );
    expect((metadata['unifiedWorld'] as { version: number }).version).toBe(2);
    expect((await decodeUnifiedRecovery(metadata, ctx)).scene).toEqual(scene);
  });
});
