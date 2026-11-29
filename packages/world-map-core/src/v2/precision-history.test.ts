import { id, region, metadata, scene, snapshot, height } from './precision-test-fixtures';
import { describe, expect, it } from 'vitest';
import { generateTerrain } from './terrain-generation';
import { previewControlPointConstraint, previewSlopeConstraint } from './terrain-constraints';
import { previewDisplayUnits, previewWorldScale } from './world-scale';
import { previewSelectiveRestore } from './selective-history';
describe('staged precision terrain constraints', () => {
  it('builds a deterministic plane from endpoint elevations or percent grade', () => {
    const original = snapshot(),
      before = structuredClone(original);
    const parameters = {
      region,
      start: { east: 0, north: 0, elevation: 2 },
      end: { east: 2, north: 0, elevation: 4 },
    };
    const result = previewSlopeConstraint(original, parameters);
    if (!result.ok) throw Error(result.error.message);
    expect(height(result.value, 1, 2)).toEqual({ status: 'VALID', elevation: 3 });
    expect(result.value.scene).toEqual(original.scene);
    expect(previewSlopeConstraint(original, parameters)).toEqual(result);
    const grade = previewSlopeConstraint(original, {
      ...parameters,
      end: { east: 2, north: 0 },
      gradePercent: 100,
    });
    expect(grade).toEqual(result);
    expect(original).toEqual(before);
  });
  it('solves exact controls with a smooth bounded influence and preserves other cells', () => {
    const result = previewControlPointConstraint(snapshot(), {
      region,
      radius: 1.5,
      points: [
        { east: 0, north: 0, elevation: 10 },
        { east: 2, north: 0, elevation: 20 },
      ],
    });
    if (!result.ok) throw Error(result.error.message);
    expect(height(result.value, 0, 0)).toEqual({ status: 'VALID', elevation: 10 });
    expect(height(result.value, 2, 0)).toEqual({ status: 'VALID', elevation: 20 });
    expect(height(result.value, 1, 0).status).toBe('VALID');
    expect(height(result.value, 1, 2)).toEqual({ status: 'VALID', elevation: 1 });
  });
  it('rejects off-lattice/conflicting/NoData controls and oversized regions atomically', () => {
    for (const points of [
      [{ east: 0.5, north: 0, elevation: 2 }],
      [
        { east: 0, north: 0, elevation: 2 },
        { east: 0, north: 0, elevation: 3 },
      ],
    ])
      expect(previewControlPointConstraint(snapshot(), { region, radius: 2, points }).ok).toBe(
        false,
      );
    const s = snapshot(),
      before = structuredClone(s);
    s.samples[4] = 0;
    new DataView(s.samples.buffer).setFloat32(0, 0, true);
    expect(
      previewSlopeConstraint(s, {
        region,
        start: { east: 0, north: 0, elevation: 2 },
        end: { east: 2, north: 0, elevation: 3 },
      }).ok,
    ).toBe(false);
    expect(
      previewControlPointConstraint(s, {
        region,
        radius: 2,
        points: [{ east: 0, north: 0, elevation: 3 }],
      }).ok,
    ).toBe(false);
    expect(
      previewSlopeConstraint(before, {
        region: { ...region, maxX: 100000 },
        start: { east: 0, north: 0, elevation: 2 },
        end: { east: 2, north: 0, elevation: 3 },
      }).ok,
    ).toBe(false);
  });
  it('retains sparse generation provenance and scene when staging patches', () => {
    const generated = generateTerrain(metadata(), {
      seed: 'precision',
      amplitude: 1,
      wavelength: 20,
    });
    if (!generated.ok) throw Error(generated.error.message);
    const input = { ...generated.value, scene: scene() },
      before = structuredClone(input);
    const result = previewSlopeConstraint(input, {
      region,
      start: { east: 0, north: 0, elevation: 2 },
      end: { east: 2, north: 0, elevation: 4 },
    });
    if (!result.ok) throw Error(result.error.message);
    expect(result.value.snapshotVersion).toBe('2.2.0');
    expect(result.value.sparse).toEqual(input.sparse);
    expect(result.value.scene).toEqual(input.scene);
    expect(input).toEqual(before);
  });
});
describe('uniform physical rescaling and independent display units', () => {
  it('scales nested local positions and geometry once while leaving object scales unchanged', () => {
    const input = snapshot(),
      before = structuredClone(input),
      result = previewWorldScale(input, { factor: 3, externalReferences: false });
    if (!result.ok) throw Error(result.error.message);
    expect(result.value.terrain.coordinates.spacingEast).toBe(3);
    expect(height(result.value, 2, 2)).toEqual({ status: 'VALID', elevation: 3 });
    for (const o of result.value.scene?.objects ?? []) {
      expect(o.transform).toEqual({ east: 6, north: 9, up: 12, rotation: 0.4, scale: 2 });
      expect(o.geometry.width).toBe(o.parentId ? 6 : 60);
    }
    expect(input).toEqual(before);
  });
  it('only changes display metadata, preserving authoritative geometry/sample bytes', () => {
    const input = snapshot(),
      result = previewDisplayUnits(input, { displayUnit: 'ABSTRACT', abstractUnitsPerMeter: 12 });
    if (!result.ok) throw Error(result.error.message);
    expect(result.value.samples).toEqual(input.samples);
    expect(result.value.terrain).toEqual(input.terrain);
    expect(result.value.scene?.objects).toEqual(input.scene?.objects);
    expect(result.value.scene?.abstractUnitsPerMeter).toBe(12);
  });
  it('rejects external references, invalid factors and locked layers without mutation', () => {
    for (const options of [
      { factor: 0, externalReferences: false },
      { factor: Infinity, externalReferences: false },
      { factor: 2, externalReferences: true },
      { factor: 2 },
    ])
      expect(previewWorldScale(snapshot(), options).ok).toBe(false);
    const input = snapshot();
    if (input.scene) input.scene.layers[0]!.locked = true;
    expect(previewWorldScale(input, { factor: 2, externalReferences: false }).ok).toBe(false);
  });
  it('scales sparse generation and continuation metadata consistently', () => {
    const generated = generateTerrain(metadata(), {
      seed: 'scale',
      amplitude: 3,
      wavelength: 20,
      baseElevation: 2,
    });
    if (!generated.ok) throw Error(generated.error.message);
    const result = previewWorldScale(generated.value, { factor: 2, externalReferences: false });
    if (!result.ok) throw Error(result.error.message);
    expect(result.value.sparse?.provenance).toMatchObject({
      amplitude: 6,
      wavelength: 40,
      baseElevation: 4,
    });
  });
});
describe('atomic selective historical restoration', () => {
  it('restores one object, preserves current children and reports pinned dependencies', () => {
    const old = snapshot(),
      current = snapshot();
    if (current.scene) {
      current.scene.objects[0]!.name = 'new';
      current.scene.objects[1]!.name = 'current child';
    }
    const before = structuredClone(current),
      result = previewSelectiveRestore(current, old, { kind: 'OBJECT', id: id(11) });
    if (!result.ok) throw Error(result.error.message);
    expect(result.value.snapshot.scene?.objects.find((o) => o.id === id(11))?.name).toBe(
      'object11',
    );
    expect(result.value.snapshot.scene?.objects.find((o) => o.id === id(12))?.name).toBe(
      'current child',
    );
    expect(result.value.dependencies.objectIds).toContain(id(11));
    expect(current).toEqual(before);
  });
  it('replaces historical subtrees and entire layers without touching other layers', () => {
    for (const selection of [
      { kind: 'SUBTREE', id: id(11) },
      { kind: 'LAYER', id: id(10) },
    ] as const) {
      const old = snapshot(),
        current = snapshot();
      if (current.scene) current.scene.objects[1]!.name = 'changed';
      const result = previewSelectiveRestore(current, old, selection);
      if (!result.ok) throw Error(result.error.message);
      expect(result.value.snapshot.scene?.objects).toEqual(old.scene?.objects);
      expect(result.value.dependencies.objectIds.sort()).toEqual([id(11), id(12)]);
    }
  });
  it('restores a bounded terrain region and NoData mask while retaining current scene', () => {
    const current = snapshot(),
      old = snapshot();
    old.samples[4] = 0;
    new DataView(old.samples.buffer).setFloat32(0, 0, true);
    const changed = previewSlopeConstraint(current, {
      region,
      start: { east: 0, north: 0, elevation: 5 },
      end: { east: 2, north: 0, elevation: 5 },
    });
    if (!changed.ok) throw Error(changed.error.message);
    const result = previewSelectiveRestore(changed.value, old, {
      kind: 'TERRAIN_REGION',
      region: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
    });
    if (!result.ok) throw Error(result.error.message);
    expect(height(result.value.snapshot, 0, 0)).toEqual({ status: 'NO_DATA' });
    expect(height(result.value.snapshot, 2, 2)).toEqual({ status: 'VALID', elevation: 5 });
    expect(result.value.snapshot.scene).toEqual(current.scene);
  });
  it('rejects cross-scope, missing dependencies, coordinate mismatch and locked targets', () => {
    const old = snapshot(),
      current = snapshot();
    const foreign = {
      ...old,
      terrain: { ...old.terrain, identity: { ...old.terrain.identity, projectId: id(99) } },
    };
    expect(previewSelectiveRestore(current, foreign, { kind: 'OBJECT', id: id(11) }).ok).toBe(
      false,
    );
    if (current.scene) current.scene.objects = [];
    expect(previewSelectiveRestore(current, old, { kind: 'OBJECT', id: id(12) }).ok).toBe(false);
    const locked = snapshot();
    if (locked.scene) locked.scene.layers[0]!.locked = true;
    expect(previewSelectiveRestore(locked, old, { kind: 'SUBTREE', id: id(11) }).ok).toBe(false);
    expect(
      previewSelectiveRestore(
        snapshot(),
        {
          ...old,
          terrain: { ...old.terrain, coordinates: { ...old.terrain.coordinates, spacingEast: 2 } },
        },
        { kind: 'TERRAIN_REGION', region },
      ).ok,
    ).toBe(false);
  });
});
