import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import {
  generateTerrain,
  restoreTerrain,
  captureTerrain,
  sameTerrainContent,
  planTerrainExpansion,
} from '@hairuibo/world-map-core';
import { authority, fixture, request } from './fixtures.test-support';
import { RevisionStore } from './revision-store';
import { MAX_SNAPSHOT_BYTES, parseManifest } from './contracts';

describe('WorldMap 2.2 sparse immutable storage compatibility', () => {
  it('saves/reopens larger-than-dense pages exactly with generation and original expansion provenance', () => {
    const f = fixture();
    try {
      const base = request().snapshot.terrain;
      const result = generateTerrain(
        { ...base, bounds: { minX: 0, minY: 0, maxX: 1024, maxY: 1024 } },
        { seed: 'storage', amplitude: 12, wavelength: 40 },
      );
      if (!result.ok) throw new Error(result.error.message);
      const snapshot = result.value;
      expect(snapshot.samples.length).toBeGreaterThan(MAX_SNAPSHOT_BYTES);
      f.store.save(authority, { ...request(), snapshot });
      const current = restoreTerrain(snapshot);
      if (!current.ok) throw new Error(current.error.message);
      const expansion = planTerrainExpansion(
        current.value,
        { minX: -2, minY: 0, maxX: 1024, maxY: 1024 },
        { mode: 'NATURAL' },
      );
      if (!expansion.ok) throw new Error(expansion.error.message);
      f.store.save(authority, { ...request(0, 1), snapshot: expansion.value });
      f.close();
      const db = new Database(f.filename);
      try {
        const reopened = new RevisionStore(db, f.root);
        expect(sameTerrainContent(reopened.load(authority, 1), snapshot)).toBe(true);
        const loaded = reopened.load(authority);
        expect(sameTerrainContent(loaded, expansion.value)).toBe(true);
        expect(loaded.sparse?.continuation?.anchorBounds).toEqual(snapshot.terrain.bounds);
        reopened.recover(authority);
        expect(sameTerrainContent(reopened.load(authority, 1), snapshot)).toBe(true);
        const restored = restoreTerrain(loaded);
        if (!restored.ok) throw new Error(restored.error.message);
        expect(sameTerrainContent(captureTerrain(restored.value), loaded)).toBe(true);
      } finally {
        db.close();
      }
    } finally {
      if (f.db.open) f.close();
    }
  });
  it('keeps 2.1 manifest limits strict and bounds 2.2 chunks/bytes', () => {
    const raw = {
      version: '2.1.0',
      terrain: request().snapshot.terrain,
      byteLength: MAX_SNAPSHOT_BYTES + 1,
      chunks: [],
    };
    expect(() => parseManifest(JSON.stringify(raw))).toThrow('INVALID_MANIFEST');
    expect(() =>
      parseManifest(JSON.stringify({ ...raw, version: '2.2.0', byteLength: 41_943_041 })),
    ).toThrow('INVALID_MANIFEST');
  });
});
