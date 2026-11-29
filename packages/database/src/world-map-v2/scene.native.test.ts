import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { defaultLayers, makeSceneObject, planSceneCommand } from '@hairuibo/world-map-core';
import { fixture, authority, request } from './fixtures.test-support';
import { RevisionStore } from './revision-store';
describe('complete semantic snapshot retained in immutable history', () => {
  it('saves reopens exact model bytes, graph, layers, display units and restores as a new revision', () => {
    const f = fixture();
    try {
      const initial = request(),
        scene = defaultLayers(Array.from({ length: 7 }, () => randomUUID())),
        layer = scene.layers[5];
      if (!layer) throw new Error('fixture');
      const object = makeSceneObject(randomUUID(), layer.id, 'MODEL', { east: 0, north: 0 }),
        versionId = randomUUID(),
        bytes = new TextEncoder().encode('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3');
      object.geometry = { ...object.geometry, type: 'MODEL', assetVersionId: versionId };
      const planned = planSceneCommand(
        { ...initial.snapshot, scene },
        { kind: 'PUT_OBJECT', object, asset: { versionId, format: 'OBJ', bytes } },
      );
      if (!planned.ok) throw new Error(planned.error.message);
      const a = f.store.save(authority, { ...initial, snapshot: planned.value });
      expect(a.revision).toBe(1);
      const changed = planSceneCommand(planned.value, {
        kind: 'PUT_OBJECT',
        object: { ...object, name: 'changed', transform: { ...object.transform, east: 4 } },
      });
      if (!changed.ok) throw new Error('change');
      f.store.save(authority, {
        ...initial,
        operationId: randomUUID(),
        expectedHead: 1,
        snapshot: changed.value,
      });
      f.db.close();
      const db = new Database(f.filename),
        store = new RevisionStore(db, f.root);
      try {
        const old = store.load(authority, 1);
        expect(old.scene?.objects[0]?.name).toBe('MODEL');
        expect(old.scene?.assets[0]?.bytes).toEqual(bytes);
        expect(store.load(authority).scene?.objects[0]?.transform.east).toBe(4);
        store.save(authority, {
          ...initial,
          operationId: randomUUID(),
          expectedHead: 2,
          snapshot: old,
        });
        expect(store.list(authority)).toHaveLength(3);
        store.recover(authority);
        expect(store.load(authority, 1)).toEqual(old);
        expect(store.load(authority, 3)).toEqual(old);
      } finally {
        db.close();
      }
    } finally {
      if (f.db.open) f.close();
    }
  });
  it('rejects dangling assets and preserves previous current head', () => {
    const f = fixture();
    try {
      const r = request();
      f.store.save(authority, r);
      const scene = defaultLayers(Array.from({ length: 7 }, () => randomUUID())),
        o = makeSceneObject(randomUUID(), scene.layers[5]?.id ?? '', 'MODEL', {
          east: 0,
          north: 0,
        });
      o.geometry = { ...o.geometry, type: 'MODEL', assetVersionId: randomUUID() };
      expect(() =>
        f.store.save(authority, {
          ...r,
          operationId: randomUUID(),
          expectedHead: 1,
          snapshot: { ...r.snapshot, scene: { ...scene, objects: [o] } },
        }),
      ).toThrow();
      expect(f.store.list(authority)).toHaveLength(1);
    } finally {
      f.close();
    }
  });
});
