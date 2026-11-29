import { expect, it } from 'vitest';
import type { TerrainSampleValue, TerrainSnapshot, TerrainV2Result } from '@hairuibo/shared-types';
import {
  captureTerrain,
  createBlankTerrain,
  sameTerrainContent,
  SparseTerrain,
} from '@hairuibo/world-map-core';
import { DocumentDirtyTracker } from './document-dirty';
import { WorldMapDocumentSession } from './document-session';
import { fixtureInput } from './fixtures';
import { SceneEditor } from './scene-editor';

function value<T>(result: TerrainV2Result<T>): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}
function session(): WorldMapDocumentSession {
  return value(
    WorldMapDocumentSession.create(
      {
        ...fixtureInput(),
        bounds: { minX: -1, minY: 0, maxX: 256, maxY: 1 },
        noData: [{ x: 0, y: 0 }],
      },
      crypto.randomUUID(),
    ),
  );
}
function change(s: WorldMapDocumentSession, x: number, y: number, after: TerrainSampleValue): void {
  const before = s.terrain.readSample(x, y);
  if (before.status !== 'VALID' && before.status !== 'NO_DATA') throw new Error('fixture outside');
  value(
    s.applyPatch(s.state().token, {
      schemaVersion: '2.0.0',
      identity: s.terrain.describe().identity,
      changes: [
        {
          x,
          y,
          before: {
            valid: before.status === 'VALID',
            elevation: before.status === 'VALID' ? before.elevation : 0,
          },
          after,
        },
      ],
    }),
  );
}
function expectReference(s: WorldMapDocumentSession, saved: TerrainSnapshot): void {
  expect(s.state().dirty).toBe(!sameTerrainContent(s.snapshot(), saved));
}

it('distinguishes signed zero and NoData, and returns to the acknowledged bytes through undo/redo', () => {
  const s = session(),
    saved = s.snapshot();
  expectReference(s, saved);
  change(s, -1, 0, { valid: true, elevation: -0 });
  expect(s.state().dirty).toBe(true);
  expectReference(s, saved);
  value(s.undo(s.state().token));
  expect(s.state().dirty).toBe(false);
  value(s.redo(s.state().token));
  expectReference(s, saved);
  change(s, -1, 0, { valid: true, elevation: 0 });
  expect(s.state().dirty).toBe(false);
  change(s, 0, 0, { valid: true, elevation: 0 });
  expect(s.state().dirty).toBe(true);
  expectReference(s, saved);
  change(s, 0, 0, { valid: false, elevation: 0 });
  expect(s.state().dirty).toBe(false);
  change(s, 256, 1, { valid: false, elevation: 0 });
  expectReference(s, saved);
  value(s.undo(s.state().token));
  expect(s.state().dirty).toBe(false);
});

it('acknowledges the exact save snapshot while later edits remain dirty and stale saves are rejected', () => {
  const s = session();
  change(s, 1, 0, { valid: true, elevation: 12 });
  const inFlight = s.snapshot();
  change(s, 2, 0, { valid: true, elevation: 8 });
  expect(s.acknowledgeSave(inFlight, 2)).toBe(true);
  expect(s.state().dirty).toBe(true);
  expectReference(s, inFlight);
  value(s.undo(s.state().token));
  expect(s.state().dirty).toBe(false);
  value(s.redo(s.state().token));
  expectReference(s, inFlight);
  const latest = s.snapshot();
  expect(s.acknowledgeSave(latest, 3)).toBe(true);
  expect(s.state().dirty).toBe(false);
  expect(s.acknowledgeSave(inFlight, 2)).toBe(false);
  expectReference(s, latest);
});

it('tracks structural metadata, dense/sparse layout and scene changes through history', () => {
  const s = session(),
    saved = s.snapshot();
  const smaller = captureTerrain(
    value(
      createBlankTerrain({ ...saved.terrain, bounds: { minX: -1, minY: 0, maxX: 10, maxY: 1 } }),
    ),
  );
  value(s.restore(s.state().token, smaller));
  expect(s.state().dirty).toBe(true);
  expectReference(s, saved);
  value(s.undo(s.state().token));
  expect(s.state().dirty).toBe(false);
  value(
    s.restore(s.state().token, {
      ...saved,
      terrain: { ...saved.terrain, coordinates: { ...saved.terrain.coordinates, spacingEast: 2 } },
    }),
  );
  expect(s.state().dirty).toBe(true);
  expectReference(s, saved);
  value(s.undo(s.state().token));
  expect(s.state().dirty).toBe(false);
  const sparse = captureTerrain(value(SparseTerrain.create(saved.terrain)));
  value(s.restore(s.state().token, sparse));
  expect(s.state().dirty).toBe(true);
  expectReference(s, saved);
  value(s.undo(s.state().token));
  expect(s.state().dirty).toBe(false);
  const editor = new SceneEditor(s, () => {});
  value(editor.initialize());
  expectReference(s, saved);
  expect(s.state().dirty).toBe(true);
  const withScene = s.snapshot();
  expect(s.acknowledgeSave(withScene, 1)).toBe(true);
  value(editor.create('TREE', { east: 1, north: 0 }, 'NONE', 0, 1));
  expectReference(s, withScene);
  value(s.undo(s.state().token));
  expect(s.state().dirty).toBe(false);
  value(s.redo(s.state().token));
  expectReference(s, withScene);
});

it.each(['dense', 'sparse'] as const)(
  'matches bytewise snapshot equality through deterministic random %s history and saves',
  (layout) => {
    const original = session();
    const s =
      layout === 'dense'
        ? original
        : value(
            WorldMapDocumentSession.reopen(
              captureTerrain(value(SparseTerrain.create(original.snapshot().terrain))),
              crypto.randomUUID(),
              1,
            ),
          );
    let saved = s.snapshot(),
      savedRevision = s.savedRevision(),
      seed = 0x7a31;
    const random = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed;
    };
    const xs = [-1, 0, 1, 255, 256];
    for (let i = 0; i < 64; i++) {
      if (i % 13 === 0) {
        saved = s.snapshot();
        expect(s.acknowledgeSave(saved, ++savedRevision)).toBe(true);
      } else if (i % 7 === 0) value(s.undo(s.state().token));
      else if (i % 7 === 1 && s.state().redoDepth) value(s.redo(s.state().token));
      else {
        const inFlight = i % 11 === 0 ? s.snapshot() : null;
        const choice = random() % 5;
        change(s, xs[random() % xs.length] ?? 0, random() % 2, {
          valid: choice !== 0,
          elevation: choice === 0 ? 0 : ([0, -0, 0, Math.fround(1 / 3), -12][choice] ?? 0),
        });
        if (inFlight) {
          saved = inFlight;
          expect(s.acknowledgeSave(saved, ++savedRevision)).toBe(true);
        }
      }
      expectReference(s, saved);
    }
  },
);

it('compares byte offsets correctly and treats sparse layout metadata as exact content', () => {
  const s = session(),
    saved = s.snapshot();
  const padding = new Uint8Array(saved.samples.length + 11);
  padding.set(saved.samples, 7);
  const offset = { ...saved, samples: padding.subarray(7, 7 + saved.samples.length) };
  const tracker = new DocumentDirtyTracker(offset);
  change(s, -1, 0, { valid: true, elevation: -0 });
  const patch = {
    schemaVersion: '2.0.0' as const,
    identity: saved.terrain.identity,
    changes: [
      { x: -1, y: 0, before: { valid: true, elevation: 0 }, after: { valid: true, elevation: -0 } },
    ],
  };
  tracker.update(patch, s.terrain);
  expect(tracker.dirty).toBe(!sameTerrainContent(s.snapshot(), offset));
  const sparse = captureTerrain(value(SparseTerrain.create(saved.terrain)));
  const changed = {
    ...sparse,
    sparse: sparse.sparse
      ? { ...sparse.sparse, pageIds: [...sparse.sparse.pageIds].reverse() }
      : undefined,
  };
  tracker.reset(sparse, changed);
  expect(tracker.dirty).toBe(!sameTerrainContent(sparse, changed));
});
