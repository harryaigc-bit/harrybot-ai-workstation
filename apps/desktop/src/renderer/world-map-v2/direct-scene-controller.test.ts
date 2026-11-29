import { describe, expect, it, vi } from 'vitest';
import type { SceneObject, TerrainV2Result } from '@hairuibo/shared-types';
import { resolveObject, transformPoint } from '@hairuibo/world-map-core';
import { createFixture } from './fixtures';
import { SceneEditor } from './scene-editor';
import { DirectSceneController } from './direct-scene-controller';

function value<TValue extends object | null>(result: TerrainV2Result<TValue>): TValue {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}
function fixture() {
  const session = createFixture('flat'),
    changed = vi.fn(),
    editor = new SceneEditor(session, changed);
  value(editor.initialize());
  changed.mockClear();
  return { session, changed, editor, direct: new DirectSceneController(session, changed) };
}
function click(direct: DirectSceneController, east: number, north: number) {
  value(direct.handlePointer({ type: 'DOWN', pointerId: 1, point: { east, north } }));
}
function square(direct: DirectSceneController) {
  for (const [east, north] of [
    [-5, -5],
    [5, -5],
    [5, 5],
    [-5, 5],
  ])
    click(direct, east ?? 0, north ?? 0);
}
function selected(direct: DirectSceneController): SceneObject {
  const object = direct.session
    .snapshot()
    .scene?.objects.find((candidate) => candidate.id === direct.selected);
  if (!object) throw new Error('Expected selected object');
  return object;
}

describe('world-coordinate direct semantic editing', () => {
  it.each(['ROAD', 'RIVER'] as const)(
    'creates a custom %s path with one exact undo and redo',
    (kind) => {
      const { session, direct, changed } = fixture(),
        before = session.snapshot(),
        depth = session.state().undoDepth;
      expect(direct.start(kind)).toBe(true);
      click(direct, -8, -4);
      click(direct, 0, 3);
      click(direct, 8, 1);
      expect(session.snapshot()).toEqual(before);
      expect(direct.state().points).toEqual([
        { east: -8, north: -4 },
        { east: 0, north: 3 },
        { east: 8, north: 1 },
      ]);
      value(direct.finish());
      const after = session.snapshot();
      expect(session.state().undoDepth).toBe(depth + 1);
      expect(changed).toHaveBeenCalledTimes(1);
      expect(selected(direct).geometry.points).toHaveLength(3);
      value(session.undo(session.state().token));
      expect(session.snapshot().samples).toEqual(before.samples);
      expect(session.snapshot().scene).toEqual(before.scene);
      value(session.redo(session.state().token));
      expect(session.snapshot().scene).toEqual(after.scene);
    },
  );
  it.each(['LAKE', 'BUILDING'] as const)(
    'creates a custom %s polygon, including atomic interiors/carve',
    (kind) => {
      const { session, direct } = fixture(),
        before = session.snapshot(),
        depth = session.state().undoDepth;
      expect(direct.start(kind, { construction: 'CARVE', depth: 2, floors: 2 })).toBe(true);
      square(direct);
      value(direct.finish());
      expect(session.terrain.readSample(0, 0)).toEqual({ status: 'VALID', elevation: -2 });
      expect(session.snapshot().scene?.objects).toHaveLength(kind === 'BUILDING' ? 5 : 1);
      expect(session.state().undoDepth).toBe(depth + 1);
      value(session.undo(session.state().token));
      expect(session.snapshot().scene).toEqual(before.scene);
      expect(session.snapshot().samples).toEqual(before.samples);
    },
  );
  it('grades a custom road and rolls back its geometry and terrain together', () => {
    const { session, direct } = fixture(),
      before = session.snapshot();
    direct.start('ROAD', { construction: 'GRADE' });
    direct.updateProperties({ up: 4, width: 4 });
    click(direct, -4, 0);
    click(direct, 4, 0);
    value(direct.finish());
    expect(session.terrain.readSample(0, 0)).toEqual({ status: 'VALID', elevation: 4 });
    value(session.undo(session.state().token));
    expect(session.snapshot().samples).toEqual(before.samples);
    expect(session.snapshot().scene).toEqual(before.scene);
  });
  it('drags vertices with previews, grid snapping, one history entry and view-independent world points', () => {
    const { direct, session } = fixture();
    direct.start('ROAD');
    click(direct, -5, 0);
    click(direct, 5, 0);
    value(direct.finish());
    const original = selected(direct),
      depth = session.state().undoDepth;
    direct.gridSize = 2;
    expect(direct.beginVertexDrag(7, 1, { east: 5, north: 0 })).toBe(true);
    value(direct.handlePointer({ type: 'MOVE', pointerId: 7, point: { east: 6.2, north: 3.1 } }));
    expect(selected(direct)).toEqual(original);
    expect(direct.state().handles[1]).toEqual({ east: 6, north: 4 });
    value(direct.handlePointer({ type: 'UP', pointerId: 7, point: { east: 8.1, north: 4.1 } }));
    expect(direct.state().handles[1]).toEqual({ east: 8, north: 4 });
    expect(session.state().undoDepth).toBe(depth + 1);
    value(session.undo(session.state().token));
    expect(selected(direct)).toEqual(original);
  });
  it('inserts/removes vertices and updates width/curve/rotation/scale without replacing identity', () => {
    const { direct } = fixture();
    direct.start('ROAD');
    click(direct, 0, 0);
    click(direct, 10, 0);
    value(direct.finish());
    const id = direct.selected;
    value(direct.insertVertex(1, { east: 5, north: 4 }));
    expect(selected(direct).geometry.points).toHaveLength(3);
    value(direct.updateProperties({ width: 7, curved: true, rotation: 90, scale: 2 }));
    expect(selected(direct).geometry.width).toBe(7);
    expect(selected(direct).geometry.curved).toBe(true);
    expect(direct.state().pathLength).toBeGreaterThan(20);
    value(direct.removeVertex(1));
    expect(direct.selected).toBe(id);
    expect(direct.state().pathLength).toBeCloseTo(20);
    expect(direct.removeVertex(0).ok).toBe(false);
    expect(selected(direct).geometry.points).toHaveLength(2);
  });
  it('rejects self-intersecting and degenerate polygons without a history change', () => {
    const { session, direct } = fixture(),
      before = session.snapshot(),
      depth = session.state().undoDepth;
    direct.start('LAKE');
    click(direct, 0, 0);
    click(direct, 4, 4);
    click(direct, 0, 4);
    click(direct, 4, 0);
    expect(direct.finish().ok).toBe(false);
    expect(session.snapshot()).toEqual(before);
    expect(session.state().undoDepth).toBe(depth);
    direct.cancel();
    direct.start('BUILDING');
    click(direct, 0, 0);
    click(direct, 4, 0);
    click(direct, 8, 0);
    expect(direct.finish().ok).toBe(false);
    expect(session.snapshot()).toEqual(before);
  });
  it('cancels pointer capture loss/Escape/blur via cancel and ignores another pointer up', () => {
    const { session, direct } = fixture();
    direct.start('ROAD');
    click(direct, 0, 0);
    click(direct, 10, 0);
    value(direct.finish());
    const before = session.snapshot();
    for (const cancellation of ['pointercancel', 'Escape', 'blur']) {
      expect(direct.beginVertexDrag(1, 1, { east: 10, north: 0 })).toBe(true);
      direct.handlePointer({ type: 'MOVE', pointerId: 1, point: { east: 20, north: 5 } });
      direct.handlePointer({ type: 'UP', pointerId: 2, point: { east: 20, north: 5 } });
      expect(session.snapshot()).toEqual(before);
      if (cancellation === 'pointercancel')
        direct.handlePointer({ type: 'CANCEL', pointerId: 1, point: { east: 20, north: 5 } });
      else direct.cancel();
      direct.handlePointer({ type: 'UP', pointerId: 1, point: { east: 20, north: 5 } });
      expect(session.snapshot()).toEqual(before);
    }
  });
  it('rejects stale revision, closed session, hidden/locked layer and read-only changes', () => {
    const { session, direct, editor } = fixture();
    direct.start('ROAD');
    click(direct, 0, 0);
    click(direct, 5, 0);
    const layer = session
      .snapshot()
      .scene?.layers.find((candidate) => candidate.category === 'ROADS');
    if (!layer) throw new Error('Layer');
    value(editor.command({ kind: 'PUT_LAYER', layer: { ...layer, name: 'external edit' } }));
    const stale = session.snapshot();
    expect(direct.finish().ok).toBe(false);
    expect(session.snapshot()).toEqual(stale);
    for (const protectedLayer of [
      { ...layer, locked: true },
      { ...layer, visible: false },
    ]) {
      value(editor.command({ kind: 'PUT_LAYER', layer: protectedLayer }));
      expect(direct.start('ROAD')).toBe(false);
    }
    value(editor.command({ kind: 'PUT_LAYER', layer }));
    direct.start('ROAD');
    click(direct, 0, 0);
    click(direct, 5, 0);
    direct.readOnly = true;
    const readonly = session.snapshot();
    expect(direct.finish().ok).toBe(false);
    expect(session.snapshot()).toEqual(readonly);
    direct.readOnly = false;
    direct.start('ROAD');
    click(direct, 0, 0);
    click(direct, 5, 0);
    session.dispose();
    expect(direct.finish().ok).toBe(false);
  });
  it('rejects terrain construction when terrain or a terrain-following attachment is protected', () => {
    const { session, direct, editor } = fixture();
    editor.create('TREE', { east: 0, north: 0 }, 'NONE', 2, 1);
    const vegetation = session
      .snapshot()
      .scene?.layers.find((candidate) => candidate.category === 'VEGETATION');
    if (!vegetation) throw new Error('Layer');
    value(editor.command({ kind: 'PUT_LAYER', layer: { ...vegetation, locked: true } }));
    const before = session.snapshot();
    direct.start('ROAD', { construction: 'GRADE' });
    direct.updateProperties({ up: 3 });
    click(direct, -3, 0);
    click(direct, 3, 0);
    expect(direct.finish().ok).toBe(false);
    expect(session.snapshot()).toEqual(before);
  });
  it('creates rooms in floor coordinates and moves furniture under rotated/scaled ancestors exactly once', () => {
    const { session, direct } = fixture();
    direct.start('BUILDING');
    square(direct);
    value(direct.finish());
    value(direct.updateProperties({ rotation: 90, scale: 2 }));
    const scene = session.snapshot().scene;
    if (!scene) throw new Error('Scene');
    const floor = scene.objects.find((candidate) => candidate.kind === 'FLOOR');
    if (!floor) throw new Error('Floor');
    const floorWorld = resolveObject(scene, floor, session.terrain).transform;
    const roomPoints = [
      { east: 2, north: 2 },
      { east: 4, north: 2 },
      { east: 4, north: 4 },
      { east: 2, north: 4 },
    ].map((point) => transformPoint(point, floorWorld));
    direct.select(floor.id);
    expect(direct.start('ROOM')).toBe(true);
    for (const point of roomPoints) click(direct, point.east, point.north);
    value(direct.finish());
    const room = selected(direct);
    expect(room.parentId).toBe(floor.id);
    expect(room.transform.east).toBeCloseTo(2);
    expect(room.transform.north).toBeCloseTo(2);
    expect(direct.state().handles).toEqual(roomPoints);
    const roomScene = session.snapshot().scene;
    if (!roomScene) throw new Error('Scene');
    const position = transformPoint(
      { east: 1, north: 1 },
      resolveObject(roomScene, room, session.terrain).transform,
    );
    expect(direct.start('FURNITURE')).toBe(true);
    click(direct, position.east, position.north);
    value(direct.finish());
    const original = selected(direct);
    expect(original.transform.east).toBeCloseTo(1);
    expect(original.transform.north).toBeCloseTo(1);
    direct.beginMove(1, position);
    value(
      direct.handlePointer({
        type: 'UP',
        pointerId: 1,
        point: { east: position.east - 1, north: position.north },
      }),
    );
    expect(selected(direct).transform.north).toBeCloseTo(1.5);
    expect(selected(direct).transform.east).toBeCloseTo(1);
    expect(selected(direct).parentId).toBe(room.id);
    value(session.undo(session.state().token));
    expect(selected(direct)).toEqual(original);
  });
  it('rejects room footprints outside the parent and exposes detached preview geometry', () => {
    const { session, direct } = fixture();
    direct.start('BUILDING');
    square(direct);
    value(direct.finish());
    const floor = session.snapshot().scene?.objects.find((candidate) => candidate.kind === 'FLOOR');
    if (!floor) throw new Error('Floor');
    direct.select(floor.id);
    direct.start('ROOM');
    click(direct, 20, 20);
    click(direct, 25, 20);
    click(direct, 25, 25);
    const before = session.snapshot();
    expect(direct.finish().ok).toBe(false);
    expect(session.snapshot()).toEqual(before);
    const preview = direct.state().previewObject;
    if (!preview) throw new Error('Preview');
    preview.name = 'mutated outside';
    expect(direct.state().previewObject?.name).toBe('ROOM');
  });
});
