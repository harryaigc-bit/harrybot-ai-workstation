import { describe, expect, it } from 'vitest';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { TerrainSnapshot, WorldMapScene } from '@hairuibo/shared-types';
import {
  AsyncPagedTerrain,
  makeSceneObject,
  planTerrainExpansion,
  previewConstruction,
  restoreTerrain,
  previewWorldScale,
  type AsyncTerrainScope,
  type AsyncTerrainStore,
} from '@hairuibo/world-map-core';
import { createAsyncPageTestStore } from '../../../../../packages/world-map-core/src/v2/async-paged-terrain-test-support';
import { DraftPageDiskStore } from '../../../../../packages/database/src/world-map-v2/draft-page-store';
import {
  blank,
  command,
  identity,
  value,
} from '../../../../../packages/world-map-core/src/v2/fixtures.test-support';
import { WorldMapDocumentSession } from './document-session';
import { SceneEditor } from './scene-editor';
import { UnifiedWorldSession } from './unified-world-session';
import { promoteWorldSession } from './unified-promotion';
import { decodeUnifiedRecovery, encodeUnifiedRecovery } from './unified-metadata';
import type { PagedSaveHost } from './paged-session';
import {
  precisionWorld,
  proposeWorld,
  restoreHistoricalWorld,
  sceneWorldCommand,
} from './unified-operations';

const sessionId = '00000000-0000-4000-8000-000000000010';
const scope: AsyncTerrainScope = {
  ...identity,
  sessionEpoch: '00000000-0000-4000-8000-000000000099',
};
const input = () =>
  blank({ bounds: { minX: 0, minY: 0, maxX: 512, maxY: 4 }, noData: [{ x: 511, y: 4 }] });

function saveHost(initialHead = 0) {
  let head = initialHead;
  let fail = false;
  let loseAck = false;
  const revisions = new Map<number, TerrainSnapshot>();
  const operations = new Map<
    string,
    { revision: number; operationId: string; contentHash: string }
  >();
  const requests: unknown[] = [];
  const host: PagedSaveHost = {
    connect: async () => true,
    request: async (input) => {
      requests.push(input);
      const message = input as {
        kind: string;
        revision?: number;
        request?: { operationId: string; expectedHead: number; snapshot: TerrainSnapshot };
      };
      if (fail) throw new Error('SAVE_FAILED');
      if (message.kind === 'LIST') return structuredClone([...operations.values()]);
      if (message.kind === 'LOAD') {
        const snapshot = revisions.get(message.revision ?? head);
        if (!snapshot) throw new Error('MISSING_SAVED_REVISION');
        return structuredClone(snapshot);
      }
      if (message.kind !== 'SAVE' || !message.request) throw new Error('INVALID_SAVE_CAS');
      const prior = operations.get(message.request.operationId);
      if (prior) return structuredClone(prior);
      if (message.request.expectedHead !== head) throw new Error('INVALID_SAVE_CAS');
      revisions.set(++head, structuredClone(message.request.snapshot));
      const ack = {
        revision: head,
        operationId: message.request.operationId,
        contentHash: 'a'.repeat(64),
      };
      operations.set(ack.operationId, ack);
      if (loseAck) {
        loseAck = false;
        throw new Error('LOST_ACK');
      }
      return ack;
    },
  };
  return {
    host,
    requests,
    loseNextAck: () => {
      loseAck = true;
    },
    savedHead: () => head,
    saveCount: () => operations.size,
    failSave: () => {
      fail = true;
    },
  };
}

function sceneWithAsset() {
  const source = value(WorldMapDocumentSession.create(input(), sessionId));
  const editor = new SceneEditor(source, () => {});
  value(editor.initialize());
  value(editor.create('TREE', { east: 2, north: 2 }, 'NONE', 0, 1));
  const object = source.scene()!.objects[0]!;
  value(
    editor.replaceModel(object.id, {
      versionId: crypto.randomUUID(),
      format: 'OBJ',
      bytes: new TextEncoder().encode('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'),
    }),
  );
  return { source, editor };
}

async function fixture(store: AsyncTerrainStore = createAsyncPageTestStore()) {
  const scene = sceneWithAsset().source.scene()!;
  const terrain = value(
    await AsyncPagedTerrain.create(input(), scope, store, { residentPages: 1 }),
  );
  const saving = saveHost();
  const session = new UnifiedWorldSession(terrain, saving.host, { scene });
  return { session, terrain, store, ...saving };
}

function logicalSamples(snapshot: TerrainSnapshot): Uint8Array {
  const terrain = value(restoreTerrain(snapshot));
  const b = snapshot.terrain.bounds;
  const bytes = new Uint8Array((b.maxX - b.minX + 1) * (b.maxY - b.minY + 1) * 5);
  const view = new DataView(bytes.buffer);
  let offset = 0;
  for (let y = b.minY; y <= b.maxY; y++)
    for (let x = b.minX; x <= b.maxX; x++) {
      const sample = terrain.readSample(x, y);
      if (sample.status === 'VALID') {
        view.setFloat32(offset, sample.elevation, true);
        bytes[offset + 4] = 1;
      } else expect(sample.status).toBe('NO_DATA');
      offset += 5;
    }
  return bytes;
}

function expectWorld(actual: TerrainSnapshot, expected: TerrainSnapshot): void {
  expect(actual.terrain.identity).toEqual(expected.terrain.identity);
  expect(actual.terrain.bounds).toEqual(expected.terrain.bounds);
  expect(actual.terrain.coordinates).toEqual(expected.terrain.coordinates);
  expect(actual.scene).toEqual(expected.scene);
  expect(logicalSamples(actual)).toEqual(logicalSamples(expected));
}

describe('one scene-bearing paged world authority', () => {
  it('promotes identities, pinned assets, saved baseline and both history stacks without losing scene content', async () => {
    const { source } = sceneWithAsset();
    const saved = source.snapshot();
    expect(source.acknowledgeSave(saved, 3)).toBe(true);
    value(source.apply(source.state().token, command(0, 0, 3)));
    value(source.apply(source.state().token, command(0, 0, 7)));
    value(source.undo(source.state().token));
    const before = source.snapshot(),
      state = source.state();
    const session = await promoteWorldSession(
      source,
      state.token,
      createAsyncPageTestStore(),
      saveHost(3).host,
    );
    expect(session.token()).toEqual(state.token);
    expect(session.state()).toMatchObject({
      savedRevision: 3,
      undoDepth: state.undoDepth,
      redoDepth: 1,
      dirty: true,
    });
    expect(source.state().closed).toBe(true);
    expectWorld(await session.snapshot(), before);
    value(await session.history(false));
    expect(value(restoreTerrain(await session.snapshot())).readSample(0, 0)).toEqual({
      status: 'VALID',
      elevation: 7,
    });
    value(await session.history(true));
    expectWorld(await session.snapshot(), before);
    value(await session.history(true));
    expectWorld(await session.snapshot(), saved);
    expect(await session.matchesSaved()).toBe(true);
    expect(session.state().dirty).toBe(false);
    const detached = session.scene()!;
    detached.assets[0]!.bytes.fill(255);
    expect(session.scene()).toEqual(saved.scene);
    await session.close(true);
  });

  it('retains the complete source and unlocks it when promotion publication fails', async () => {
    const { source } = sceneWithAsset();
    const before = source.snapshot(),
      state = source.state();
    const store = createAsyncPageTestStore();
    store.commit = async () => {
      throw new Error('PUBLICATION_FAILED');
    };
    await expect(promoteWorldSession(source, state.token, store, saveHost().host)).rejects.toThrow(
      'PUBLICATION_FAILED',
    );
    expect(source.snapshot()).toEqual(before);
    expect(source.state()).toEqual(state);
    value(source.apply(source.state().token, command(0, 0, 11)));
    expect(source.terrain.readSample(0, 0)).toEqual({ status: 'VALID', elevation: 11 });
  });

  it('rejects stale or canceled promotion and retains every asset and undo entry', async () => {
    const { source } = sceneWithAsset();
    const stale = source.state().token;
    value(source.apply(stale, command(0, 0, 5)));
    const before = source.snapshot(),
      state = source.state();
    await expect(
      promoteWorldSession(source, stale, createAsyncPageTestStore(), saveHost().host),
    ).rejects.toThrow();
    const abort = new AbortController();
    abort.abort();
    await expect(
      promoteWorldSession(
        source,
        state.token,
        createAsyncPageTestStore(),
        saveHost().host,
        abort.signal,
      ),
    ).rejects.toThrow('ABORTED');
    expect(source.snapshot()).toEqual(before);
    expect(source.state()).toEqual(state);
  });

  it('restores road geometry and grading as one exact reversible edit after page eviction', async () => {
    const { session, terrain } = await fixture();
    const before = await session.snapshot(),
      depth = session.state().undoDepth;
    const layer = before.scene!.layers.find((candidate) => candidate.category === 'ROADS')!;
    const road = makeSceneObject(crypto.randomUUID(), layer.id, 'ROAD', { east: 2, north: 2 });
    road.transform.up = 4;
    const proposal = value(previewConstruction(before, road, 'GRADE', 0));
    value(await session.restore(session.token(), proposal));
    const after = await session.snapshot();
    expect(value(restoreTerrain(after)).readSample(4, 2)).toEqual({
      status: 'VALID',
      elevation: 4,
    });
    expect(after.scene!.objects.map((object) => object.id)).toContain(road.id);
    expect(session.state().undoDepth).toBe(depth + 1);
    await terrain.ensurePages(['2,0']);
    expect(terrain.readSample(4, 2).status).toBe('PENDING');
    value(await session.history(true));
    expectWorld(await session.snapshot(), before);
    value(await session.history(false));
    expectWorld(await session.snapshot(), after);
    expect(session.state().residentPages).toBeLessThanOrEqual(1);
    await session.close(true);
  });

  it('keeps scene, terrain, revision and history unchanged when combined publication fails', async () => {
    const store = createAsyncPageTestStore();
    const { session } = await fixture(store);
    const before = await session.snapshot(),
      state = session.state();
    const road = makeSceneObject(
      crypto.randomUUID(),
      before.scene!.layers.find((layer) => layer.category === 'ROADS')!.id,
      'ROAD',
      { east: 2, north: 2 },
    );
    road.transform.up = 9;
    const proposal = value(previewConstruction(before, road, 'GRADE', 0));
    store.commit = async () => {
      throw new Error('PUBLICATION_FAILED');
    };
    await expect(session.restore(session.token(), proposal)).rejects.toThrow('PUBLICATION_FAILED');
    expectWorld(await session.snapshot(), before);
    expect(session.state()).toMatchObject({
      token: state.token,
      undoDepth: state.undoDepth,
      redoDepth: state.redoDepth,
      dirty: state.dirty,
      busy: false,
    });
    await session.close(true);
  });

  it('undoes and redoes structural expansion and shrink with exact scene and NoData preservation', async () => {
    const { session } = await fixture();
    const original = await session.snapshot();
    const expanded = value(
      planTerrainExpansion(
        value(restoreTerrain(original)),
        { minX: 0, minY: 0, maxX: 768, maxY: 4 },
        { mode: 'NATURAL', seed: 'unified', amplitude: 5, wavelength: 10 },
      ),
    );
    value(await session.restore(session.token(), { ...expanded, scene: original.scene }));
    const after = await session.snapshot();
    expect(after.sparse!.pageIds).toEqual(['0,0', '1,0', '2,0', '3,0']);
    expect(value(restoreTerrain(after)).readSample(511, 4)).toEqual({ status: 'NO_DATA' });
    value(await session.history(true));
    const shrunk = await session.snapshot();
    expect(shrunk.sparse!.pageIds).toEqual(['0,0', '1,0', '2,0']);
    expectWorld(shrunk, original);
    value(await session.history(false));
    expectWorld(await session.snapshot(), after);
    value(await session.history(true));
    expectWorld(await session.snapshot(), original);
    await session.close(true);
  });

  it('saves and loads the complete world and restores exact dirty state through terrain undo and redo', async () => {
    const { session, requests, failSave } = await fixture();
    const saved = await session.snapshot();
    expect(await session.save()).toBe(1);
    expect(session.state()).toMatchObject({ dirty: false, savedRevision: 1 });
    expectWorld(await session.loadSaved(), saved);
    value(await session.apply(session.token(), command(0, 0, 12)));
    expect(session.state().dirty).toBe(true);
    value(await session.history(true));
    expectWorld(await session.snapshot(), saved);
    expect(await session.matchesSaved()).toBe(true);
    expect(session.state().dirty).toBe(false);
    value(await session.history(false));
    const modified = await session.snapshot();
    expect(session.state().dirty).toBe(true);
    failSave();
    await expect(session.save()).rejects.toThrow('SAVE_FAILED');
    expect(session.state()).toMatchObject({ dirty: true, savedRevision: 1 });
    expectWorld(await session.snapshot(), modified);
    expect(requests).toHaveLength(3);
    await session.close(true);
  });

  it('reopens a flushed scene-bearing draft with exact assets and a session-local empty history', async () => {
    const { session, terrain, store, host } = await fixture();
    value(await session.apply(session.token(), command(0, 0, -0.1)));
    const expected = await session.snapshot(),
      token = session.token();
    await session.flush();
    await session.close(true);
    const opened = value(
      await AsyncPagedTerrain.open(terrain.scope(), store, { residentPages: 1 }),
    );
    const recovered = await UnifiedWorldSession.recover(opened, host);
    expect(recovered.token()).toEqual(token);
    expectWorld(await recovered.snapshot(), expected);
    expect(recovered.state()).toMatchObject({
      undoDepth: 0,
      redoDepth: 0,
      undoRecovery: 'SESSION_LOCAL',
      dirty: true,
    });
    await recovered.close(true);
  });

  it('clears a scene in both current authority and recovery metadata', async () => {
    const { session, terrain, store, host } = await fixture();
    const { scene: _scene, ...noScene } = await session.snapshot();
    value(await session.restore(session.token(), noScene));
    expect(session.scene()).toBeUndefined();
    const opened = value(await AsyncPagedTerrain.open(terrain.scope(), store));
    const recovered = await UnifiedWorldSession.recover(opened, host);
    expect(recovered.scene()).toBeUndefined();
    expect((await recovered.snapshot()).scene).toBeUndefined();
    await session.close(true);
    await recovered.close(true);
  });

  it('rejects stale identities, stale revisions and cancellation before changing the world', async () => {
    const { session } = await fixture();
    const stale = session.token();
    value(await session.apply(stale, command(0, 0, 1)));
    const before = await session.snapshot(),
      state = session.state();
    await expect(session.apply(stale, command(0, 0, 9))).rejects.toThrow('REVISION');
    await expect(
      session.restore({ ...session.token(), documentId: crypto.randomUUID() }, before),
    ).rejects.toThrow('SCOPE');
    const abort = new AbortController();
    abort.abort();
    await expect(session.restore(session.token(), before, abort.signal)).rejects.toThrow('ABORTED');
    await expect(session.apply(session.token(), command(0, 0, 9), abort.signal)).rejects.toThrow(
      'ABORTED',
    );
    expectWorld(await session.snapshot(), before);
    expect(session.state()).toMatchObject({
      token: state.token,
      undoDepth: state.undoDepth,
      redoDepth: state.redoDepth,
    });
    await session.close(true);
  });

  it('rejects corrupted recovery metadata and oversized asset metadata without changing current authority', async () => {
    const { session } = await fixture();
    const before = await session.snapshot(),
      state = session.state();
    const encoded = await encodeUnifiedRecovery({
      version: 1,
      sessionId,
      savedRevision: 0,
      scene: before.scene,
    });
    const stored = encoded['unifiedWorld'] as { payload: string; sha256: string };
    await expect(
      decodeUnifiedRecovery({ unifiedWorld: { ...stored, payload: `${stored.payload} ` } }),
    ).rejects.toThrow('HASH');
    const hugeScene: WorldMapScene = structuredClone(before.scene!);
    hugeScene.assets[0]!.versionId = crypto.randomUUID();
    hugeScene.assets[0]!.bytes = new Uint8Array(400_000).fill(7);
    hugeScene.objects[0]!.geometry.assetVersionId = hugeScene.assets[0]!.versionId;
    await expect(session.restore(session.token(), { ...before, scene: hugeScene })).rejects.toThrow(
      'METADATA_BUDGET',
    );
    expectWorld(await session.snapshot(), before);
    expect(session.state()).toMatchObject({
      token: state.token,
      undoDepth: state.undoDepth,
      redoDepth: state.redoDepth,
    });
    await session.close(true);
  });

  it('uses the same exact undo history for precision slopes, control points and physical world scaling', async () => {
    const { session, terrain } = await fixture();
    const original = await session.snapshot();
    const region = { minX: 0, minY: 0, maxX: 2, maxY: 2 };
    value(
      await precisionWorld(session, session.token(), 'SLOPE', {
        region,
        start: { east: 0, north: 0, elevation: 2 },
        end: { east: 2, north: 0, elevation: 4 },
      }),
    );
    const slope = await session.snapshot();
    expect(value(restoreTerrain(slope)).readSample(1, 2)).toEqual({
      status: 'VALID',
      elevation: 3,
    });
    expect(slope.scene).toEqual(original.scene);
    value(
      await precisionWorld(session, session.token(), 'CONTROLS', {
        region,
        radius: 1.5,
        points: [
          { east: 0, north: 0, elevation: 10 },
          { east: 2, north: 0, elevation: 20 },
        ],
      }),
    );
    const controlled = await session.snapshot();
    const reader = value(restoreTerrain(controlled));
    expect(reader.readSample(0, 0)).toEqual({ status: 'VALID', elevation: 10 });
    expect(reader.readSample(2, 0)).toEqual({ status: 'VALID', elevation: 20 });
    expect(reader.readSample(3, 0)).toEqual({ status: 'VALID', elevation: 0 });
    value(
      await proposeWorld(session, session.token(), (snapshot) =>
        previewWorldScale(snapshot, { factor: 2, externalReferences: false }),
      ),
    );
    const scaled = await session.snapshot();
    expect(scaled.terrain.coordinates.spacingEast).toBe(2);
    expect(value(restoreTerrain(scaled)).readSample(0, 0)).toEqual({
      status: 'VALID',
      elevation: 20,
    });
    expect(scaled.scene!.objects[0]!.transform.east).toBe(4);
    expect(scaled.scene!.assets).toEqual(original.scene!.assets);
    await terrain.ensurePages(['2,0']);
    expect(terrain.readSample(0, 0).status).toBe('PENDING');
    for (const expected of [controlled, slope, original]) {
      value(await session.history(true));
      expectWorld(await session.snapshot(), expected);
    }
    for (const expected of [slope, controlled, scaled]) {
      value(await session.history(false));
      expectWorld(await session.snapshot(), expected);
    }
    await session.close(true);
  });

  it.each(['OBJECT', 'LAYER', 'TERRAIN_REGION'] as const)(
    'selectively restores saved %s content with exact undo and redo',
    async (kind) => {
      const { session } = await fixture();
      const historical = await session.snapshot();
      expect(await session.save()).toBe(1);
      const object = historical.scene!.objects[0]!;
      const layer = historical.scene!.layers.find((entry) => entry.id === object.layerId)!;
      value(
        await sceneWorldCommand(session, session.token(), {
          kind: 'PUT_OBJECT',
          object: { ...object, name: 'current object' },
        }),
      );
      value(
        await sceneWorldCommand(session, session.token(), {
          kind: 'PUT_LAYER',
          layer: { ...layer, name: 'current layer' },
        }),
      );
      value(await session.apply(session.token(), command(0, 0, 15)));
      value(await session.apply(session.token(), command(511, 4, 9)));
      const current = await session.snapshot(),
        depth = session.state().undoDepth;
      const selection =
        kind === 'TERRAIN_REGION'
          ? { kind, region: { minX: 511, minY: 4, maxX: 511, maxY: 4 } }
          : { kind, id: kind === 'OBJECT' ? object.id : layer.id };
      value(await restoreHistoricalWorld(session, 1, selection));
      const restored = await session.snapshot();
      expect(session.state().undoDepth).toBe(depth + 1);
      expect(restored.scene!.assets).toEqual(historical.scene!.assets);
      expect(value(restoreTerrain(restored)).readSample(0, 0)).toEqual({
        status: 'VALID',
        elevation: 15,
      });
      if (kind === 'TERRAIN_REGION') {
        expect(value(restoreTerrain(restored)).readSample(511, 4)).toEqual({ status: 'NO_DATA' });
        expect(restored.scene).toEqual(current.scene);
      } else {
        expect(value(restoreTerrain(restored)).readSample(511, 4)).toEqual({
          status: 'VALID',
          elevation: 9,
        });
        expect(restored.scene!.objects.find((entry) => entry.id === object.id)).toEqual(object);
        expect(restored.scene!.layers.find((entry) => entry.id === layer.id)!.name).toBe(
          kind === 'LAYER' ? layer.name : 'current layer',
        );
        expect(logicalSamples(restored)).toEqual(logicalSamples(current));
      }
      value(await session.history(true));
      expectWorld(await session.snapshot(), current);
      value(await session.history(false));
      expectWorld(await session.snapshot(), restored);
      await session.close(true);
    },
  );

  it('retries a lost manual Save acknowledgement with the same operation and creates one saved revision', async () => {
    const terrain = value(
      await AsyncPagedTerrain.create(input(), scope, createAsyncPageTestStore(), {
        residentPages: 1,
      }),
    );
    const scene = sceneWithAsset().source.scene()!;
    const operations = new Map<
      string,
      { revision: number; operationId: string; contentHash: string }
    >();
    const requests: { operationId: string; expectedHead: number; snapshot: TerrainSnapshot }[] = [];
    let savedHead = 0,
      first = true;
    const session = new UnifiedWorldSession(
      terrain,
      {
        connect: async () => true,
        request: async (input) => {
          const request = (input as { request: (typeof requests)[number] }).request;
          requests.push(structuredClone(request));
          const prior = operations.get(request.operationId);
          if (prior) return prior;
          if (request.expectedHead !== savedHead) throw new Error('INVALID_SAVE_CAS');
          const ack = {
            revision: ++savedHead,
            operationId: request.operationId,
            contentHash: 'b'.repeat(64),
          };
          operations.set(request.operationId, ack);
          if (first) {
            first = false;
            throw new Error('LOST_ACK');
          }
          return ack;
        },
      },
      { scene },
    );
    value(await session.apply(session.token(), command(0, 0, 9)));
    const expected = await session.snapshot();
    await expect(session.save()).rejects.toThrow('LOST_ACK');
    expect(session.state()).toMatchObject({ savedRevision: 0, dirty: true, busy: false });
    expect(savedHead).toBe(1);
    await expect(session.apply(session.token(), command(0, 0, 11))).rejects.toThrow(
      'SAVE_RETRY_REQUIRED',
    );
    await expect(session.restore(session.token(), expected)).rejects.toThrow('SAVE_RETRY_REQUIRED');
    await expect(session.history(true)).rejects.toThrow('SAVE_RETRY_REQUIRED');
    expectWorld(await session.snapshot(), expected);
    expect(await session.save()).toBe(1);
    expect(savedHead).toBe(1);
    expect(operations.size).toBe(1);
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual(requests[0]);
    expectWorld(await session.snapshot(), expected);
    expect(session.state()).toMatchObject({ savedRevision: 1, dirty: false });
    await session.close(true);
  });

  it('reports clean after a new terrain edit numerically returns to the exact saved baseline', async () => {
    const { session } = await fixture();
    const saved = await session.snapshot();
    await session.save();
    value(await session.apply(session.token(), command(0, 0, 5)));
    value(await session.apply(session.token(), command(0, 0, 0)));
    expectWorld(await session.snapshot(), saved);
    expect(await session.matchesSaved()).toBe(true);
    expect(session.state().dirty).toBe(false);
    await session.close(true);
  });

  it.each(['operation', 'hash', 'revision'] as const)(
    'rejects a malformed Save %s acknowledgement and retains its operation for retry',
    async (field) => {
      const terrain = value(
        await AsyncPagedTerrain.create(input(), scope, createAsyncPageTestStore()),
      );
      const operationIds: string[] = [];
      let first = true;
      const session = new UnifiedWorldSession(terrain, {
        connect: async () => true,
        request: async (input) => {
          const request = (input as { request: { operationId: string } }).request;
          operationIds.push(request.operationId);
          const ack = {
            operationId: request.operationId,
            revision: 1,
            contentHash: 'c'.repeat(64),
          };
          if (first) {
            first = false;
            if (field === 'operation') ack.operationId = crypto.randomUUID();
            if (field === 'hash') ack.contentHash = 'unverified';
            if (field === 'revision') ack.revision = 5;
          }
          return ack;
        },
      });
      const before = await session.snapshot();
      await expect(session.save()).rejects.toThrow('INVALID_SAVE_ACK');
      expect(session.state()).toMatchObject({ dirty: true, savedRevision: 0, retryPending: true });
      expect(await session.save()).toBe(1);
      expect(operationIds).toHaveLength(2);
      expect(operationIds[1]).toBe(operationIds[0]);
      expectWorld(await session.snapshot(), before);
      expect(session.state()).toMatchObject({
        dirty: false,
        savedRevision: 1,
        retryPending: false,
      });
      await session.close(true);
    },
  );

  it('keeps exact scene-bearing undo snapshots usable after real-disk temporary page collection and restart', async () => {
    const base = resolve(process.cwd(), '../../.tmp/unified/unified-session-disk');
    await mkdir(base, { recursive: true });
    const store = new DraftPageDiskStore(await mkdtemp(join(base, 'store-')), scope);
    const { session, terrain, host } = await fixture(store);
    const before = await session.snapshot();
    const road = makeSceneObject(
      crypto.randomUUID(),
      before.scene!.layers.find((layer) => layer.category === 'ROADS')!.id,
      'ROAD',
      { east: 2, north: 2 },
    );
    road.transform.up = 6;
    value(
      await session.restore(session.token(), value(previewConstruction(before, road, 'GRADE', 0))),
    );
    const after = await session.snapshot();
    const head = (await store.readManifest(scope))!;
    expect(
      (await store.maintain(scope, { expectedDraftRevision: head.draftRevision })).removedPages,
    ).toBeGreaterThan(0);
    value(await session.history(true));
    expectWorld(await session.snapshot(), before);
    value(await session.history(false));
    expectWorld(await session.snapshot(), after);
    const reopened = value(
      await AsyncPagedTerrain.open(terrain.scope(), store, { residentPages: 1 }),
    );
    const recovered = await UnifiedWorldSession.recover(reopened, host);
    expectWorld(await recovered.snapshot(), after);
    expect(recovered.scene()!.assets[0]!.bytes).toEqual(after.scene!.assets[0]!.bytes);
    await session.close(true);
    await recovered.close(true);
  });

  it('detaches restore and history receipt identities from every private snapshot', async () => {
    const { session } = await fixture();
    const before = await session.snapshot();
    const proposal = structuredClone(before);
    proposal.scene!.objects[0]!.name = 'changed for identity isolation';
    const receipt = value(await session.restore(session.token(), proposal));
    const after = await session.snapshot();
    Object.assign(receipt.patch.identity, {
      projectId: crypto.randomUUID(),
      documentId: crypto.randomUUID(),
    });
    expectWorld(await session.snapshot(), after);
    const undone = value(await session.history(true));
    expect(undone).not.toBeNull();
    Object.assign(undone!.patch.identity, { worldMapId: crypto.randomUUID() });
    expectWorld(await session.snapshot(), before);
    const redone = value(await session.history(false));
    expect(redone).not.toBeNull();
    Object.assign(redone!.patch.identity, { projectId: crypto.randomUUID() });
    expectWorld(await session.snapshot(), after);
    value(await session.history(true));
    expectWorld(await session.snapshot(), before);
    await session.close(true);
  });

  it('rejects altered exact AssetVersion bytes before publication, including after the asset was removed', async () => {
    const { session, store } = await fixture();
    const before = await session.snapshot();
    const conflict = structuredClone(before);
    conflict.scene!.assets[0]!.bytes[0] = conflict.scene!.assets[0]!.bytes[0]! ^ 255;
    const originalHead = await store.readManifest(scope),
      state = session.state();
    await expect(session.restore(session.token(), conflict)).rejects.toThrow(
      'ASSET_VERSION_CONFLICT',
    );
    expect(await store.readManifest(scope)).toEqual(originalHead);
    expectWorld(await session.snapshot(), before);
    expect(session.state()).toMatchObject({
      token: state.token,
      undoDepth: state.undoDepth,
      redoDepth: state.redoDepth,
    });
    const { scene: _scene, ...removed } = before;
    value(await session.restore(session.token(), removed));
    const removedHead = await store.readManifest(scope),
      removedState = session.state();
    await expect(session.restore(session.token(), conflict)).rejects.toThrow(
      'ASSET_VERSION_CONFLICT',
    );
    expect(await store.readManifest(scope)).toEqual(removedHead);
    expectWorld(await session.snapshot(), removed);
    expect(session.state()).toMatchObject({
      token: removedState.token,
      undoDepth: removedState.undoDepth,
      redoDepth: removedState.redoDepth,
    });
    value(await session.history(true));
    expectWorld(await session.snapshot(), before);
    await session.close(true);
  });

  it('retries a failed real-disk multi-owner promotion in the same epoch after discarding only its incomplete seed', async () => {
    const { source } = sceneWithAsset();
    const token = source.state().token;
    const pagingScope = { ...identity, sessionEpoch: token.sessionEpoch };
    const base = resolve(process.cwd(), '../../.tmp/unified/unified-promotion-retry');
    await mkdir(base, { recursive: true });
    const root = await mkdtemp(join(base, 'store-'));
    let publications = 0;
    const store = new DraftPageDiskStore(root, pagingScope, {
      fault: (point) => {
        if (point === 'beforeHead' && ++publications === 2)
          throw new Error('SECOND_OWNER_PUBLICATION_FAILED');
      },
    });
    const before = source.snapshot(),
      state = source.state();
    await expect(promoteWorldSession(source, token, store, saveHost().host)).rejects.toThrow(
      'SECOND_OWNER_PUBLICATION_FAILED',
    );
    expect(source.snapshot()).toEqual(before);
    expect(source.state()).toEqual(state);
    const incomplete = await store.readManifest(pagingScope);
    expect(incomplete?.metadata?.['initialized']).toBe(false);
    expect(incomplete?.pages).toHaveLength(1);
    // A real edit proves the failed promotion released the source lock.
    value(source.apply(source.state().token, command(0, 0, 13)));
    const expected = source.snapshot(),
      retryToken = source.state().token;
    const restarted = new DraftPageDiskStore(root, pagingScope);
    const session = await promoteWorldSession(source, retryToken, restarted, saveHost().host);
    expect(session.token()).toEqual(retryToken);
    expectWorld(await session.snapshot(), expected);
    expect((await restarted.readManifest(pagingScope))?.metadata?.['initialized']).toBe(true);
    expect(source.state().closed).toBe(true);
    await session.close(true);
  });

  it('never discards an existing completed paged head when promotion is requested again', async () => {
    const { source } = sceneWithAsset();
    const token = source.state().token,
      pagingScope = { ...identity, sessionEpoch: token.sessionEpoch };
    const base = resolve(process.cwd(), '../../.tmp/unified/unified-promotion-complete');
    await mkdir(base, { recursive: true });
    const store = new DraftPageDiskStore(await mkdtemp(join(base, 'store-')), pagingScope);
    const completed = value(await AsyncPagedTerrain.create(input(), pagingScope, store));
    const head = await store.readManifest(pagingScope),
      before = source.snapshot(),
      state = source.state();
    let maintenanceCalls = 0;
    const maintain = store.maintain.bind(store);
    store.maintain = async (...args) => {
      maintenanceCalls++;
      return maintain(...args);
    };
    await expect(promoteWorldSession(source, token, store, saveHost().host)).rejects.toThrow(
      'ALREADY_EXISTS',
    );
    expect(maintenanceCalls).toBe(0);
    expect(await store.readManifest(pagingScope)).toEqual(head);
    expect(source.snapshot()).toEqual(before);
    expect(source.state()).toEqual(state);
    await completed.ensureSamples([{ x: 0, y: 0 }]);
    expect(completed.readSample(0, 0)).toEqual({ status: 'VALID', elevation: 0 });
    completed.close(true);
  });

  it('recovers the saved head after Save without an extra flush and uses its CAS for the next Save', async () => {
    const { session, terrain, store, host, savedHead, saveCount } = await fixture();
    value(await session.apply(session.token(), command(0, 0, 17)));
    const expected = await session.snapshot();
    expect(await session.save()).toBe(1);
    await session.close(true);
    const opened = value(await AsyncPagedTerrain.open(terrain.scope(), store));
    const recovered = await UnifiedWorldSession.recover(opened, host);
    expect(recovered.state().savedRevision).toBe(1);
    expectWorld(await recovered.snapshot(), expected);
    expect(await recovered.save()).toBe(2);
    expect(savedHead()).toBe(2);
    expect(saveCount()).toBe(2);
    expectWorld(await recovered.loadSaved(), expected);
    await recovered.close(true);
  });

  it('reconciles a lost Save acknowledgement by exact operation after close and advances only the next explicit Save', async () => {
    const { session, terrain, store, host, loseNextAck, requests, savedHead, saveCount } =
      await fixture();
    value(await session.apply(session.token(), command(0, 0, 19)));
    const expected = await session.snapshot();
    loseNextAck();
    await expect(session.save()).rejects.toThrow('LOST_ACK');
    expect(savedHead()).toBe(1);
    expect(session.state()).toMatchObject({ savedRevision: 0, retryPending: true });
    await session.close(true);
    const opened = value(await AsyncPagedTerrain.open(terrain.scope(), store));
    const recovered = await UnifiedWorldSession.recover(opened, host);
    expect(recovered.state()).toMatchObject({
      savedRevision: 1,
      retryPending: false,
      dirty: false,
    });
    expectWorld(await recovered.snapshot(), expected);
    expect(savedHead()).toBe(1);
    expect(saveCount()).toBe(1);
    const kinds = requests.map((request) => (request as { kind: string }).kind);
    expect(kinds).toContain('LIST');
    expect(kinds).toContain('LOAD');
    expect(await recovered.save()).toBe(2);
    expect(savedHead()).toBe(2);
    expect(saveCount()).toBe(2);
    await recovered.close(true);
  });

  it('keeps a newer unrelated saved head as a conflict after reconciling its own lost acknowledgement', async () => {
    const { session, terrain, store, host, loseNextAck, savedHead, saveCount } = await fixture();
    const ownWorld = await session.snapshot();
    loseNextAck();
    await expect(session.save()).rejects.toThrow('LOST_ACK');
    const otherWorld = structuredClone(ownWorld);
    otherWorld.scene!.objects[0]!.name = 'saved by another session';
    await host.request({
      kind: 'SAVE',
      sessionEpoch: scope.sessionEpoch,
      request: {
        operationId: crypto.randomUUID(),
        expectedHead: 1,
        sessionEpoch: scope.sessionEpoch,
        snapshot: otherWorld,
      },
    });
    expect(savedHead()).toBe(2);
    await session.close(true);
    const opened = value(await AsyncPagedTerrain.open(terrain.scope(), store));
    const recovered = await UnifiedWorldSession.recover(opened, host);
    expect(recovered.state().savedRevision).toBe(1);
    await expect(recovered.save()).rejects.toThrow('INVALID_SAVE_CAS');
    expect(savedHead()).toBe(2);
    expect(saveCount()).toBe(2);
    expectWorld(await recovered.snapshot(), ownWorld);
    const latest = (await host.request({
      kind: 'LOAD',
      sessionEpoch: scope.sessionEpoch,
    })) as TerrainSnapshot;
    expectWorld(latest, otherWorld);
    await recovered.close(true);
  });

  it('recovers an acknowledged durable Save when the temporary journal acknowledgement fails to publish', async () => {
    const store = createAsyncPageTestStore(),
      commit = store.commit.bind(store),
      saving = saveHost();
    let failMetadata = false;
    store.commit = async (...args) => {
      if (failMetadata) throw new Error('RECOVERY_ACK_PUBLICATION_FAILED');
      return commit(...args);
    };
    const terrain = value(await AsyncPagedTerrain.create(input(), scope, store));
    const session = new UnifiedWorldSession(
      terrain,
      {
        connect: saving.host.connect,
        request: async (input) => {
          const ack = await saving.host.request(input);
          if ((input as { kind: string }).kind === 'SAVE') failMetadata = true;
          return ack;
        },
      },
      { scene: sceneWithAsset().source.scene() },
    );
    const expected = await session.snapshot();
    expect(await session.save()).toBe(1);
    expect(session.state()).toMatchObject({ savedRevision: 1, dirty: false, retryPending: false });
    expect(session.state().recoveryWarning).toContain('RECOVERY_ACK_PUBLICATION_FAILED');
    await session.close(true);
    failMetadata = false;
    const recovered = await UnifiedWorldSession.recover(
      value(await AsyncPagedTerrain.open(scope, store)),
      saving.host,
    );
    expect(recovered.state()).toMatchObject({
      savedRevision: 1,
      dirty: false,
      retryPending: false,
    });
    expectWorld(await recovered.snapshot(), expected);
    expect(saving.saveCount()).toBe(1);
    expect(await recovered.save()).toBe(2);
    expect(saving.saveCount()).toBe(2);
    await recovered.close(true);
  });
});
