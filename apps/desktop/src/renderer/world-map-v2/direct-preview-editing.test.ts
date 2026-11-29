// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Box3 } from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { createFixture } from './fixtures';
import { SceneEditor } from './scene-editor';
import { DirectSceneController } from './direct-scene-controller';
import { exportSceneGeometry } from './scene-export';
import { DirectSelectionController } from './direct-selection-controller';
function fixture() {
  const session = createFixture('slope'),
    editor = new SceneEditor(session, () => {});
  editor.initialize();
  return { session, direct: new DirectSceneController(session, () => {}) };
}
describe('preview handles, existing construction and custom polygon exports', () => {
  it('retains rotated boxes using their actual transformed footprint in both preview and OBJ', async () => {
    const session = createFixture('flat'),
      editor = new SceneEditor(session, () => {});
    editor.initialize();
    editor.create('OBSTACLE', { east: 0, north: 0 }, 'NONE', 0, 1);
    const original = session.scene()?.objects.find((o) => o.kind === 'OBSTACLE');
    if (!original) throw new Error('Object');
    expect(
      editor.command({
        kind: 'PUT_OBJECT',
        object: {
          ...original,
          geometry: { ...original.geometry, width: 10, depth: 1 },
          transform: { ...original.transform, rotation: 90 },
        },
      }).ok,
    ).toBe(true);
    const select = new DirectSelectionController(session);
    select.start('RECT');
    select.handlePointer({ type: 'DOWN', pointerId: 1, point: { east: -1, north: 3 } });
    select.handlePointer({ type: 'UP', pointerId: 1, point: { east: 1, north: 5 } });
    expect(select.state().includedObjectIds).toContain(original.id);
    const output = await exportSceneGeometry(session.snapshot(), {
      format: 'OBJ',
      coordinates: 'GLOBAL',
      merged: false,
      geometryOnly: true,
      selection: select.selection(),
    });
    expect(output.objectIds).toContain(original.id);
  });
  it('moves a draft vertex before confirmation without any business mutation', () => {
    const { session, direct } = fixture(),
      before = session.snapshot();
    direct.start('BUILDING');
    for (const [east, north] of [
      [0, 0],
      [8, 0],
      [8, 8],
      [0, 8],
    ])
      direct.handlePointer({
        type: 'DOWN',
        pointerId: 1,
        point: { east: east ?? 0, north: north ?? 0 },
      });
    direct.handlePointer({
      type: 'DOWN',
      pointerId: 2,
      vertexIndex: 1,
      point: { east: 8, north: 0 },
    });
    direct.handlePointer({ type: 'MOVE', pointerId: 2, point: { east: 10, north: 0 } });
    direct.handlePointer({ type: 'UP', pointerId: 2, point: { east: 10, north: 0 } });
    expect(session.snapshot()).toEqual(before);
    expect(direct.state().handles[1]).toEqual({ east: 10, north: 0 });
    expect(direct.finish().ok).toBe(true);
    expect(session.state().undoDepth).toBeGreaterThan(0);
    const committed = session.scene()?.objects.find((o) => o.id === direct.selected);
    expect(committed?.geometry.points[1]).toEqual({ east: 10, north: 0 });
  });
  it('switches an existing road to grading and back to following terrain with one atomic undo', () => {
    const { session, direct } = fixture();
    direct.start('ROAD');
    for (const east of [-10, 10])
      direct.handlePointer({ type: 'DOWN', pointerId: 1, point: { east, north: 0 } });
    expect(direct.finish().ok).toBe(true);
    const before = session.snapshot(),
      depth = session.state().undoDepth;
    expect(direct.construct('GRADE', 0).ok).toBe(true);
    expect(session.state().undoDepth).toBe(depth + 1);
    expect(session.scene()?.objects.find((o) => o.id === direct.selected)?.anchor).toBe(
      'FIXED_WORLD',
    );
    expect(session.snapshot().samples).not.toEqual(before.samples);
    expect(session.undo(session.state().token).ok).toBe(true);
    expect(session.snapshot().samples).toEqual(before.samples);
    expect(session.scene()).toEqual(before.scene);
    expect(session.redo(session.state().token).ok).toBe(true);
    expect(direct.construct('NONE', 0).ok).toBe(true);
    expect(session.scene()?.objects.find((o) => o.id === direct.selected)?.anchor).toBe(
      'FOLLOW_TERRAIN',
    );
  });
  it('exports the actual off-center custom lake intersection and clips its geometry', async () => {
    const { session, direct } = fixture();
    direct.start('LAKE');
    for (const [east, north] of [
      [-20, -20],
      [10, -20],
      [10, 10],
      [-20, 10],
    ])
      direct.handlePointer({
        type: 'DOWN',
        pointerId: 1,
        point: { east: east ?? 0, north: north ?? 0 },
      });
    expect(direct.finish().ok).toBe(true);
    const selection = new DirectSelectionController(session);
    selection.start('POLYGON');
    for (const [east, north] of [
      [0, 0],
      [5, 0],
      [5, 5],
      [0, 5],
    ])
      selection.handlePointer({
        type: 'DOWN',
        pointerId: 1,
        point: { east: east ?? 0, north: north ?? 0 },
      });
    expect(selection.finish().ok).toBe(true);
    expect(selection.state().includedObjectIds).toContain(direct.selected);
    const output = await exportSceneGeometry(session.snapshot(), {
      format: 'OBJ',
      coordinates: 'GLOBAL',
      merged: false,
      geometryOnly: true,
      selection: selection.selection(),
    });
    expect(output.objectIds).toContain(direct.selected);
    const root = new OBJLoader().parse(new TextDecoder().decode(output.files.get('scene.obj'))),
      lake = root.getObjectByName('LAKE');
    if (!lake) throw new Error('Lake omitted');
    const b = new Box3().setFromObject(lake);
    expect(b.min.x).toBe(0);
    expect(b.max.x).toBe(5);
    expect(b.min.z).toBe(-5);
    expect(b.max.z).toBe(0);
  });
});
