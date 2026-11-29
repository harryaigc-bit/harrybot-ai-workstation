import { describe, expect, it } from 'vitest';
import type { ScenePoint } from '@hairuibo/shared-types';
import { createFixture } from './fixtures';
import { SceneEditor } from './scene-editor';
import { DirectSceneController } from './direct-scene-controller';
import { DirectSelectionController } from './direct-selection-controller';
import { exportSceneGeometry } from './scene-export';

function fixture() {
  const session = createFixture('flat'),
    editor = new SceneEditor(session, () => {});
  if (!editor.initialize().ok) throw new Error('Initialize');
  return {
    session,
    editor,
    direct: new DirectSceneController(session, () => {}),
    selection: new DirectSelectionController(session),
  };
}
const polygon = [
  { east: -2, north: -2 },
  { east: 2, north: -2 },
  { east: 2, north: 2 },
  { east: -2, north: 2 },
];
function draw(selection: DirectSelectionController, points: readonly ScenePoint[]) {
  selection.start('POLYGON');
  for (const point of points) selection.handlePointer({ type: 'DOWN', pointerId: 1, point });
  expect(selection.finish().ok).toBe(true);
}

describe('world-coordinate export selection', () => {
  it('draws the identical rectangle from either view without creating document history', () => {
    const { selection, session } = fixture(),
      before = session.snapshot(),
      depth = session.state().undoDepth;
    selection.start('RECT');
    selection.gridSize = 2;
    selection.handlePointer({ type: 'DOWN', pointerId: 1, point: { east: -2.2, north: -2.1 } });
    selection.handlePointer({ type: 'MOVE', pointerId: 1, point: { east: 2.1, north: 2.2 } });
    expect(selection.state().points).toEqual(polygon);
    expect(selection.selection()).toBeNull();
    expect(
      selection.handlePointer({ type: 'UP', pointerId: 1, point: { east: 2.1, north: 2.2 } }).ok,
    ).toBe(true);
    expect(selection.selection()).toEqual(polygon);
    expect(session.snapshot()).toEqual(before);
    expect(session.state().undoDepth).toBe(depth);
  });
  it('retains whole buildings and all nested dependencies exactly as actual OBJ export', async () => {
    const { session, editor, selection, direct } = fixture();
    expect(editor.create('BUILDING', { east: 5, north: 0 }, 'NONE', 2, 2).ok).toBe(true);
    direct.start('ROAD');
    for (const east of [-15, 15])
      direct.handlePointer({ type: 'DOWN', pointerId: 1, point: { east, north: 0 } });
    expect(direct.finish().ok).toBe(true);
    draw(selection, polygon);
    const preview = selection.state();
    expect(preview.retainedBuildingIds).toHaveLength(1);
    expect(preview.includedObjectIds).toHaveLength(6);
    expect(preview.footprints.filter((footprint) => footprint.retainedWhole)).toHaveLength(5);
    const result = await exportSceneGeometry(session.snapshot(), {
      format: 'OBJ',
      coordinates: 'GLOBAL',
      merged: false,
      geometryOnly: true,
      selection: selection.selection(),
    });
    expect(
      [...new Set(result.objectIds.filter((id) => !id.startsWith('terrain:')))].sort(),
    ).toEqual([...preview.includedObjectIds].sort());
    expect(result.warnings.some((warning) => warning.includes('retained whole'))).toBe(true);
  });
  it('edits accepted vertices and cancels unfinished changes without touching accepted selection', () => {
    const { selection } = fixture();
    draw(selection, polygon);
    expect(selection.beginVertexDrag(4, 1)).toBe(true);
    selection.handlePointer({ type: 'MOVE', pointerId: 4, point: { east: 4, north: -2 } });
    expect(selection.state().handles[1]).toEqual({ east: 4, north: -2 });
    expect(selection.selection()).toEqual(polygon);
    selection.cancel();
    expect(selection.selection()).toEqual(polygon);
    selection.beginVertexDrag(4, 1);
    selection.handlePointer({ type: 'UP', pointerId: 4, point: { east: 4, north: -2 } });
    expect(selection.selection()?.[1]).toEqual({ east: 4, north: -2 });
    expect(selection.insertVertex(1, { east: 0, north: -2 }).ok).toBe(true);
    expect(selection.selection()).toHaveLength(5);
    expect(selection.removeVertex(1).ok).toBe(true);
    expect(selection.selection()).toHaveLength(4);
    selection.clear();
    expect(selection.selection()).toBeNull();
    expect(selection.state().includedObjectIds).toEqual([]);
  });
  it('rejects invalid polygons and cancels stale pointerup after unrelated document edits', () => {
    const { selection, session, editor } = fixture();
    draw(selection, polygon);
    const accepted = selection.selection();
    selection.start('POLYGON');
    for (const point of [
      { east: 0, north: 0 },
      { east: 4, north: 4 },
      { east: 0, north: 4 },
      { east: 4, north: 0 },
    ])
      selection.handlePointer({ type: 'DOWN', pointerId: 1, point });
    expect(selection.finish().ok).toBe(false);
    expect(selection.selection()).toEqual(accepted);
    selection.cancel();
    selection.start('RECT');
    selection.handlePointer({ type: 'DOWN', pointerId: 1, point: { east: -1, north: -1 } });
    expect(editor.create('TREE', { east: 12, north: 12 }, 'NONE', 2, 1).ok).toBe(true);
    const before = session.snapshot();
    expect(
      selection.handlePointer({ type: 'UP', pointerId: 1, point: { east: 1, north: 1 } }).ok,
    ).toBe(false);
    expect(selection.selection()).toEqual(accepted);
    expect(session.snapshot()).toEqual(before);
  });
  it('honors cancellation/pointer ownership and keeps returned geometry detached', () => {
    const { selection } = fixture();
    draw(selection, polygon);
    selection.start('RECT');
    selection.handlePointer({ type: 'DOWN', pointerId: 1, point: { east: 0, north: 0 } });
    selection.handlePointer({ type: 'UP', pointerId: 2, point: { east: 4, north: 4 } });
    expect(selection.selection()).toEqual(polygon);
    selection.handlePointer({ type: 'CANCEL', pointerId: 1, point: { east: 4, north: 4 } });
    expect(selection.selection()).toEqual(polygon);
    const result = selection.selection(),
      first = result?.[0];
    if (!first) throw new Error('Selection');
    first.east = 100;
    expect(selection.selection()).toEqual(polygon);
  });
});
