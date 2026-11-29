import { describe, expect, it } from 'vitest';
import AdmZip from 'adm-zip';
import { randomUUID } from 'node:crypto';
import { defaultLayers, makeSceneObject, generateTerrain } from '@hairuibo/world-map-core';
import type { WorldMapStorageAuthority } from '@hairuibo/shared-types';
import { fixture, authority, request } from './fixtures.test-support';
import { exportNativePackage, importNativePackage } from './native-package';
import { inspectNativePackage } from './package-validation';
function target(): WorldMapStorageAuthority {
  return {
    projectId: randomUUID(),
    worldMapId: randomUUID(),
    documentId: randomUUID(),
    sessionEpoch: randomUUID(),
    writable: true,
    active: () => true,
  };
}
function sceneSnapshot() {
  const initial = request(-0),
    scene = defaultLayers(Array.from({ length: 7 }, () => randomUUID()));
  const version = randomUUID(),
    object = makeSceneObject(randomUUID(), scene.layers[5]!.id, 'MODEL', { east: 1, north: 2 });
  object.geometry = { ...object.geometry, type: 'MODEL', assetVersionId: version };
  return {
    ...initial.snapshot,
    scene: {
      ...scene,
      objects: [object],
      assets: [
        {
          versionId: version,
          format: 'OBJ' as const,
          bytes: new TextEncoder().encode('v 0 0 0\nv 1 0 0\nv 0 0 1\nf 1 2 3'),
        },
      ],
    },
  };
}
describe('portable native ZIP history', () => {
  it('rejects a mismatched transaction database before writing to either project', () => {
    const source = fixture(),
      destination = fixture();
    try {
      source.store.save(authority, request());
      const fresh = target(),
        bytes = exportNativePackage(authority, source.store);
      expect(() => importNativePackage(source.db, destination.store, fresh, bytes)).toThrow(
        /DATABASE_STORE_MISMATCH/,
      );
      expect(destination.store.list(fresh)).toEqual([]);
    } finally {
      source.close();
      destination.close();
    }
  });
  it('refuses history that assigns different immutable bytes to the same exact asset version', () => {
    const f = fixture();
    try {
      const first = sceneSnapshot(),
        second = structuredClone(first);
      second.scene.assets[0]?.bytes.fill(42);
      f.store.save(authority, { ...request(), snapshot: first });
      expect(() => f.store.save(authority, { ...request(0, 1), snapshot: second })).toThrow(
        /ASSET_VERSION/,
      );
      expect(f.store.list(authority)).toHaveLength(1);
      expect(f.store.load(authority, 1)).toEqual(first);
      expect(inspectNativePackage(exportNativePackage(authority, f.store)).snapshots).toEqual([
        first,
      ]);
    } finally {
      f.close();
    }
  });
  it('roundtrips every saved revision and exact samples/scene assets into independent fresh scope', () => {
    const f = fixture(),
      destination = fixture();
    try {
      const first = sceneSnapshot();
      f.store.save(authority, { ...request(), snapshot: first });
      const second = {
        ...first,
        scene: {
          ...first.scene,
          objects: first.scene.objects.map((o) => ({ ...o, name: 'changed' })),
        },
      };
      f.store.save(authority, { ...request(0, 1), snapshot: second });
      const bytes = exportNativePackage(authority, f.store),
        parsed = inspectNativePackage(bytes);
      expect(bytes[0]).toBe(80);
      expect(bytes[1]).toBe(75);
      expect(parsed.historyOmitted).toBe(false);
      expect(parsed.snapshots).toEqual([first, second]);
      const destinationAuthority = target(),
        acks = importNativePackage(destination.db, destination.store, destinationAuthority, bytes);
      expect(acks).toHaveLength(2);
      const loaded = destination.store.load(destinationAuthority, 1),
        latest = destination.store.load(destinationAuthority);
      expect(loaded.samples).toEqual(first.samples);
      expect(loaded.terrain.identity).toEqual({
        projectId: destinationAuthority.projectId,
        worldMapId: destinationAuthority.worldMapId,
        documentId: destinationAuthority.documentId,
      });
      expect(loaded.terrain.regionId).not.toBe(first.terrain.regionId);
      expect(loaded.scene?.objects[0]?.id).not.toBe(first.scene.objects[0]?.id);
      expect(loaded.scene?.objects[0]?.id).toBe(latest.scene?.objects[0]?.id);
      expect(latest.scene?.objects[0]?.name).toBe('changed');
      expect(loaded.scene?.assets).toEqual(first.scene.assets);
      loaded.scene?.assets[0]?.bytes.fill(99);
      expect(destination.store.load(destinationAuthority, 1).scene?.assets[0]?.bytes).toEqual(
        first.scene.assets[0]?.bytes,
      );
      expect(() =>
        importNativePackage(destination.db, destination.store, destinationAuthority, bytes),
      ).toThrow(/TARGET/);
    } finally {
      f.close();
      destination.close();
    }
  });
  it('exports current-only history solely on explicit request and preserves sparse provenance', () => {
    const f = fixture();
    try {
      f.store.save(authority, request(1));
      const generated = generateTerrain(request().snapshot.terrain, {
        seed: 'native',
        amplitude: 0,
        wavelength: 30,
      });
      if (!generated.ok) throw Error(generated.error.message);
      f.store.save(authority, { ...request(0, 1), snapshot: generated.value });
      const parsed = inspectNativePackage(
        exportNativePackage(authority, f.store, { currentOnly: true }),
      );
      expect(parsed.historyOmitted).toBe(true);
      expect(parsed.snapshots).toEqual([generated.value]);
    } finally {
      f.close();
    }
  });
  it('cancellation between saves rolls back every imported revision', () => {
    const f = fixture(),
      destination = fixture();
    try {
      f.store.save(authority, request(1));
      f.store.save(authority, request(2, 1));
      const bytes = exportNativePackage(authority, f.store),
        newAuthority = target(),
        controller = new AbortController();
      expect(() =>
        importNativePackage(destination.db, destination.store, newAuthority, bytes, {
          signal: controller.signal,
          onProgress: (p) => {
            if (p.phase === 'IMPORT' && p.completed === 1) controller.abort();
          },
        }),
      ).toThrow(/CANCELLED/);
      expect(destination.store.list(newAuthority)).toEqual([]);
      expect(destination.db.prepare('SELECT count(*) count FROM wmv2_heads').get()).toEqual({
        count: 0,
      });
      expect(
        importNativePackage(destination.db, destination.store, newAuthority, bytes),
      ).toHaveLength(2);
    } finally {
      f.close();
      destination.close();
    }
  });
  it('rejects missing/tampered resources and unsupported package versions', () => {
    const f = fixture();
    try {
      f.store.save(authority, { ...request(), snapshot: sceneSnapshot() });
      const bytes = exportNativePackage(authority, f.store);
      for (const mode of ['missing', 'hash', 'version', 'dangling'] as const) {
        const zip = new AdmZip(Buffer.from(bytes)),
          resource = zip.getEntries().find((e) => e.entryName.startsWith('resources/'));
        if (!resource) throw Error('resource fixture');
        if (mode === 'missing') zip.deleteFile(resource);
        if (mode === 'hash') zip.updateFile(resource, Buffer.alloc(resource.header.size, 42));
        if (mode === 'version') {
          const raw = JSON.parse(zip.readAsText('manifest.json')) as { packageVersion: string };
          raw.packageVersion = '99';
          zip.updateFile('manifest.json', Buffer.from(JSON.stringify(raw)));
        }
        if (mode === 'dangling')
          zip.addFile(`resources/${'f'.repeat(64)}.bin`, Buffer.from('unused'));
        expect(() => inspectNativePackage(zip.toBuffer())).toThrow();
      }
    } finally {
      f.close();
    }
  });
  it('rejects cancellation before export and import without publication', () => {
    const f = fixture(),
      controller = new AbortController();
    try {
      f.store.save(authority, request());
      controller.abort();
      expect(() => exportNativePackage(authority, f.store, { signal: controller.signal })).toThrow(
        /CANCELLED/,
      );
    } finally {
      f.close();
    }
  });
});
