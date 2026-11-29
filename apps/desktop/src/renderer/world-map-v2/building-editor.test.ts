import { describe, it, expect } from 'vitest';
import { previewBuildingFloorCount } from '@hairuibo/world-map-core';
import { SceneEditor } from './scene-editor';
import { createFixture } from './fixtures';
const ids = (count: number) => Array.from({ length: count * 2 }, () => crypto.randomUUID());
describe('procedural building construction and floor changes', () => {
  it('grades a building pad and creates interiors as one exact reversible operation', () => {
    const s = createFixture('ridge'),
      editor = new SceneEditor(s, () => {});
    editor.initialize();
    const before = s.snapshot(),
      depth = s.state().undoDepth;
    expect(editor.create('BUILDING', { east: 0, north: 0 }, 'GRADE', 0, 2).ok).toBe(true);
    const after = s.snapshot();
    expect(after.samples).not.toEqual(before.samples);
    expect(after.scene?.objects.filter((o) => o.kind === 'FLOOR')).toHaveLength(2);
    expect(s.state().undoDepth).toBe(depth + 1);
    expect(s.undo(s.state().token).ok).toBe(true);
    expect(s.snapshot()).toEqual(before);
    expect(s.redo(s.state().token).ok).toBe(true);
    expect(s.snapshot()).toEqual(after);
  });
  it('changes floor count with stable retained identities, explicit subtree removal and exact history', () => {
    const s = createFixture('flat'),
      editor = new SceneEditor(s, () => {});
    editor.initialize();
    editor.create('BUILDING', { east: 0, north: 0 }, 'NONE', 0, 2);
    const before = s.snapshot(),
      building = before.scene?.objects.find((o) => o.kind === 'BUILDING');
    if (!building) throw new Error('building');
    expect(
      editor.apply(previewBuildingFloorCount(before, building.id, 4, 4.5, ids(4), false)).ok,
    ).toBe(true);
    const extended = s.snapshot();
    expect(extended.scene?.objects.filter((o) => o.kind === 'FLOOR')).toHaveLength(4);
    for (const old of before.scene?.objects ?? [])
      expect(extended.scene?.objects.some((o) => o.id === old.id)).toBe(true);
    expect(previewBuildingFloorCount(extended, building.id, 1, 4.5, ids(1), false).ok).toBe(false);
    expect(s.snapshot()).toEqual(extended);
    expect(
      editor.apply(previewBuildingFloorCount(extended, building.id, 1, 4.5, ids(1), true)).ok,
    ).toBe(true);
    expect(s.snapshot().scene?.objects.filter((o) => o.kind === 'FLOOR')).toHaveLength(1);
    expect(s.undo(s.state().token).ok).toBe(true);
    expect(s.snapshot()).toEqual(extended);
  });
  it('rejects locked descendants, impossible counts and room containment conflicts without mutation', () => {
    const s = createFixture('flat'),
      editor = new SceneEditor(s, () => {});
    editor.initialize();
    editor.create('BUILDING', { east: 0, north: 0 }, 'NONE', 0, 2);
    const before = s.snapshot(),
      building = before.scene?.objects.find((o) => o.kind === 'BUILDING'),
      layer = before.scene?.layers.find((l) => l.category === 'BUILDINGS');
    if (!building || !layer) throw new Error('fixture');
    expect(previewBuildingFloorCount(before, building.id, 2, 0.4, ids(2), false).ok).toBe(false);
    expect(previewBuildingFloorCount(before, building.id, 65, 3, ids(1), true).ok).toBe(false);
    editor.command({ kind: 'PUT_LAYER', layer: { ...layer, locked: true } });
    const locked = s.snapshot();
    expect(previewBuildingFloorCount(locked, building.id, 1, 4.5, ids(1), true).ok).toBe(false);
    expect(s.snapshot()).toEqual(locked);
  });
});
