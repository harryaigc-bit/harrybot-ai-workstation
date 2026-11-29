import { describe, it, expect } from 'vitest';
import { defaultLayers, planSceneCommand } from './scene-commands';
import { validateScene, emptyScene } from './scene-validation';
import {
  makeSceneObject,
  previewConstruction,
  buildingInteriors,
  visibleSceneObjects,
} from './scene-construction';
import { resolveObject, pathLength } from './scene-spatial';
import { captureTerrain, restoreTerrain } from './terrain-snapshot';
import { blank, value } from './fixtures.test-support';
import { createBlankTerrain } from './terrain-document';
const id = (n: number): string => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;
function fixture() {
  const snapshot = captureTerrain(
    value(createBlankTerrain(blank({ bounds: { minX: -16, minY: -16, maxX: 32, maxY: 32 } }))),
  );
  return { ...snapshot, scene: defaultLayers(Array.from({ length: 7 }, (_, i) => id(i + 10))) };
}
describe('unified semantic graph and atomic terrain construction', () => {
  it('layers retain hidden content, reject locked writes and remain separate from parent relationships', () => {
    const s = fixture(),
      layer = s.scene.layers[3];
    if (!layer) throw new Error('fixture');
    const object = makeSceneObject(id(100), layer.id, 'BUILDING', { east: 0, north: 0 });
    const a = value(planSceneCommand(s, { kind: 'PUT_OBJECT', object })),
      hidden = value(
        planSceneCommand(a, {
          kind: 'PUT_LAYER',
          layer: { ...layer, visible: false, locked: true },
        }),
      );
    expect(hidden.scene?.objects).toHaveLength(1);
    expect(
      planSceneCommand(hidden, { kind: 'PUT_OBJECT', object: { ...object, name: 'changed' } }).ok,
    ).toBe(false);
    expect(hidden.scene?.objects[0]?.parentId).toBeNull();
  });
  it('rejects cycles, duplicateIDs, missing parents/assets and invalid polygons atomically', () => {
    const s = fixture(),
      layer = s.scene.layers[3];
    if (!layer) throw new Error('fixture');
    const o = makeSceneObject(id(100), layer.id, 'BUILDING', { east: 0, north: 0 });
    for (const bad of [
      { ...o, parentId: o.id },
      { ...o, parentId: id(999) },
      { ...o, id: layer.id },
      { ...o, geometry: { ...o.geometry, type: 'MODEL', assetVersionId: id(80) } },
      {
        ...o,
        geometry: {
          ...o.geometry,
          points: [
            { east: 0, north: 0 },
            { east: 4, north: 4 },
            { east: 0, north: 4 },
            { east: 4, north: 0 },
          ],
        },
      },
    ])
      expect(planSceneCommand(s, { kind: 'PUT_OBJECT', object: bad as typeof o }).ok).toBe(false);
    expect(s.scene.objects).toHaveLength(0);
  });
  it('enforces building floor room furniture hierarchy and resolves nested transforms exactly once', () => {
    const s = fixture(),
      layer = s.scene.layers[3];
    if (!layer) throw new Error('fixture');
    const building = makeSceneObject(id(100), layer.id, 'BUILDING', { east: 5, north: 6 });
    building.transform.scale = 2;
    const batch = value(
        buildingInteriors(
          building,
          3,
          Array.from({ length: 6 }, (_, i) => id(i + 101)),
        ),
      ),
      built = value(planSceneCommand(s, batch)),
      scene = built.scene;
    if (!scene) throw new Error('scene');
    expect(scene.objects).toHaveLength(7);
    const room = scene.objects.find((o) => o.kind === 'ROOM' && o.parentId === id(103));
    if (!room) throw new Error('room');
    const t = resolveObject(scene, room, value(restoreTerrain(built)));
    expect(t.transform.east).toBe(5);
    expect(t.transform.up).toBeCloseTo(6.4);
    expect(t.transform.scale).toBe(2);
    expect(visibleSceneObjects(scene, building.id, id(103)).some((o) => o.id === building.id)).toBe(
      false,
    );
    expect(scene.objects).toHaveLength(7);
    const tree = value(planSceneCommand(built, { kind: 'DELETE_SUBTREE', id: building.id }));
    expect(tree.scene?.objects).toHaveLength(0);
  });
  it('terrain-following root responds to edits while fixed content and nested locals preserve placement', () => {
    const s = fixture(),
      layer = s.scene.layers[5];
    if (!layer) throw new Error('fixture');
    const o = makeSceneObject(id(100), layer.id, 'OBSTACLE', { east: 0, north: 0 }),
      scene = { ...s.scene, objects: [o] },
      doc = value(restoreTerrain(s));
    const d = doc.describe();
    doc.applyPatch(
      {
        schemaVersion: d.schemaVersion,
        identity: d.identity,
        changes: [
          {
            x: 0,
            y: 0,
            before: { valid: true, elevation: 0 },
            after: { valid: true, elevation: 9 },
          },
        ],
      },
      0,
    );
    expect(resolveObject(scene, o, doc).transform.up).toBe(9);
    expect(resolveObject(scene, { ...o, anchor: 'FIXED_WORLD' }, doc).transform.up).toBe(0);
  });
  it('road grade and river/lake carving mutate staged samples with scene content atomically', () => {
    const s = fixture(),
      road = makeSceneObject(id(100), id(12), 'ROAD', { east: 0, north: 0 });
    road.transform.up = 3;
    const graded = value(previewConstruction(s, road, 'GRADE', 0));
    expect(value(restoreTerrain(graded)).readSample(4, 0)).toEqual({
      status: 'VALID',
      elevation: 3,
    });
    expect(graded.scene?.objects).toHaveLength(1);
    expect(pathLength(road)).toBe(20);
    const river = makeSceneObject(id(101), id(11), 'RIVER', { east: 0, north: 4 });
    const carved = value(previewConstruction(s, river, 'CARVE', 2));
    expect(value(restoreTerrain(carved)).readSample(4, 4)).toEqual({
      status: 'VALID',
      elevation: -2,
    });
    expect(s.scene.objects).toHaveLength(0);
    const lake = makeSceneObject(id(102), id(11), 'LAKE', { east: 0, north: 0 });
    expect(
      value(restoreTerrain(value(previewConstruction(s, lake, 'CARVE', 3)))).readSample(0, 0),
    ).toEqual({ status: 'VALID', elevation: -3 });
  });
  it('pins model dependencies and rejects malformed untrusted scene snapshots', () => {
    const s = fixture();
    expect(validateScene({ ...emptyScene(), objects: [{ sql: 'DROP TABLE' }] }).ok).toBe(false);
    const o = makeSceneObject(id(100), id(15), 'MODEL', { east: 0, north: 0 });
    o.geometry = { ...o.geometry, type: 'MODEL', assetVersionId: id(300) };
    const p = value(
      planSceneCommand(s, {
        kind: 'PUT_OBJECT',
        object: o,
        asset: { versionId: id(300), format: 'OBJ', bytes: new TextEncoder().encode('v 0 0 0') },
      }),
    );
    expect(p.scene?.assets[0]?.versionId).toBe(id(300));
    const damaged = { ...p, scene: { ...p.scene, layers: null } };
    expect(restoreTerrain(damaged).ok).toBe(false);
  });
});
