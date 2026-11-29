import { describe, expect, it } from 'vitest';
import type { SceneObject, TerrainSnapshot, WorldMapScene } from '@hairuibo/shared-types';
import { createBlankTerrain } from './terrain-document';
import { captureTerrain } from './terrain-snapshot';
import { previewSelectiveRestore } from './selective-history';
import { previewControlPointConstraint, previewSlopeConstraint } from './terrain-constraints';
import { previewWorldScale } from './world-scale';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const region = { minX: 0, minY: 0, maxX: 2, maxY: 2 };
function fixture(): TerrainSnapshot {
  const d = createBlankTerrain({
    schemaVersion: '2.0.0',
    identity: { projectId: id(1), worldMapId: id(2), documentId: id(3) },
    regionId: id(4),
    coordinates: {
      frame: 'EAST_NORTH_UP',
      unit: 'METER',
      originEast: 0,
      originNorth: 0,
      spacingEast: 1,
      spacingNorth: 1,
    },
    bounds: region,
    baseElevation: 1,
  });
  if (!d.ok) throw Error(d.error.message);
  const model: SceneObject = {
    id: id(11),
    name: 'model',
    kind: 'MODEL',
    layerId: id(10),
    parentId: null,
    transform: { east: 1, north: 1, up: 0, rotation: 0, scale: 1 },
    anchor: 'FOLLOW_TERRAIN',
    geometry: {
      type: 'MODEL',
      points: [],
      width: 1,
      depth: 1,
      height: 1,
      curved: false,
      assetVersionId: id(20),
    },
    color: '#ffffff',
  };
  const scene: WorldMapScene = {
    schemaVersion: '2.3.0',
    layers: [
      {
        id: id(10),
        name: 'model layer',
        category: 'OBSTACLES',
        visible: true,
        locked: false,
        order: 0,
      },
    ],
    objects: [model],
    assets: [{ versionId: id(20), format: 'OBJ', bytes: new Uint8Array([1, 2, 3]) }],
    displayUnit: 'METER',
    abstractUnitsPerMeter: 1,
  };
  return { ...captureTerrain(d.value), scene };
}
describe('precision preview integrity boundaries', () => {
  it('reports preserved children as dependencies and refuses to move locked descendants', () => {
    const current = fixture(),
      old = fixture();
    for (const snapshot of [current, old]) {
      const scene = snapshot.scene;
      if (!scene) throw Error('missing scene');
      const root = scene.objects[0];
      if (!root) throw Error('missing root');
      root.kind = 'BUILDING';
      scene.layers = [
        ...scene.layers,
        {
          id: id(30),
          name: 'child layer',
          category: 'BUILDINGS',
          visible: true,
          locked: false,
          order: 1,
        },
      ];
      scene.objects = [
        ...scene.objects,
        {
          ...root,
          id: id(12),
          name: 'child',
          kind: 'FLOOR',
          layerId: id(30),
          parentId: root.id,
          transform: { east: 0, north: 0, up: 0, rotation: 0, scale: 1 },
          anchor: 'FIXED_WORLD',
        },
      ];
    }
    const result = previewSelectiveRestore(current, old, { kind: 'OBJECT', id: id(11) });
    if (!result.ok) throw Error(result.error.message);
    expect(result.value.dependencies.objectIds).toContain(id(12));
    if (current.scene) current.scene.layers[1]!.locked = true;
    expect(previewSelectiveRestore(current, old, { kind: 'OBJECT', id: id(11) }).ok).toBe(false);
  });
  it('brings the exact required asset bytes while retaining current unrelated scene data', () => {
    const old = fixture(),
      current = fixture();
    if (current.scene) {
      current.scene.objects = [];
      current.scene.assets = [];
    }
    const result = previewSelectiveRestore(current, old, { kind: 'OBJECT', id: id(11) });
    if (!result.ok) throw Error(result.error.message);
    expect(result.value.dependencies.assetVersionIds).toEqual([id(20)]);
    expect(result.value.snapshot.scene?.assets[0]?.bytes).toEqual(new Uint8Array([1, 2, 3]));
    result.value.snapshot.scene?.assets[0]?.bytes.fill(99);
    expect(old.scene?.assets[0]?.bytes).toEqual(new Uint8Array([1, 2, 3]));
  });
  it('rejects the same asset-version UUID resolving to conflicting bytes', () => {
    const old = fixture(),
      current = fixture();
    current.scene?.assets[0]?.bytes.fill(42);
    expect(previewSelectiveRestore(current, old, { kind: 'OBJECT', id: id(11) }).ok).toBe(false);
  });
  it('reports terrain-following anchors affected by a regional restoration', () => {
    const result = previewSelectiveRestore(fixture(), fixture(), {
      kind: 'TERRAIN_REGION',
      region,
    });
    if (!result.ok) throw Error(result.error.message);
    expect(result.value.dependencies.objectIds).toEqual([id(11)]);
    expect(result.value.dependencies.layerIds).toContain(id(10));
  });
  it('rejects regional terrain changes moving anchors on locked scene layers', () => {
    const current = fixture();
    if (current.scene) current.scene.layers[0]!.locked = true;
    expect(previewSelectiveRestore(current, fixture(), { kind: 'TERRAIN_REGION', region }).ok).toBe(
      false,
    );
  });
  it('accepts exact representable lattice vertices with a large origin and fractional spacing', () => {
    const input = fixture(),
      c = { ...input.terrain.coordinates, originEast: 1e8, spacingEast: 0.1 };
    const snapshot = { ...input, terrain: { ...input.terrain, coordinates: c } };
    expect(
      previewControlPointConstraint(snapshot, {
        region,
        radius: 1,
        points: [{ east: c.originEast + c.spacingEast, north: 0, elevation: 2 }],
      }).ok,
    ).toBe(true);
    expect(
      previewSlopeConstraint(snapshot, {
        region,
        start: { east: c.originEast, north: 0, elevation: 1 },
        end: { east: c.originEast + 2 * c.spacingEast, north: 0, elevation: 3 },
      }).ok,
    ).toBe(true);
  });
  it('rejects pathological rescale or solver values rather than returning invalid sample bytes', () => {
    const before = fixture();
    expect(previewWorldScale(before, { factor: 1e40, externalReferences: false }).ok).toBe(false);
    expect(
      previewControlPointConstraint(before, {
        region,
        radius: 3,
        points: [{ east: 0, north: 0, elevation: NaN }],
      }).ok,
    ).toBe(false);
    expect(
      previewSlopeConstraint(before, {
        region,
        start: { east: 0, north: 0, elevation: 1 },
        end: { east: 2, north: 0, elevation: 2 },
        gradePercent: 20,
      }).ok,
    ).toBe(false);
  });
});
