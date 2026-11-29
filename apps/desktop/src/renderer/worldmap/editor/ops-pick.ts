/** Click handlers of the select, precision and place tools. */
import { sampleHeight } from '@hairuibo/world-map-core';
import type { MapPoint } from '../../world-map-v2/terrain-brush';
import type { WorldEditor } from './WorldEditor';
import {
  enterLevel,
  pickObjectAt,
  placeBuildingPreset,
  selectObject,
  selectTerrainAt,
} from './ops-scene';

export { placeAt } from './ops-scene';

export function pickAt(
  ed: WorldEditor,
  point: MapPoint | null,
  client?: { x: number; y: number },
): void {
  const id =
    (ed.ui.view === '3d' && client ? ed.projection?.pick3D(client.x, client.y) : null) ??
    (point ? pickObjectAt(ed, point) : null);
  if (!id) {
    if (point) selectTerrainAt(ed, point);
    return;
  }
  // Inside a building a click on a room enters it, and a click on furniture selects it in its room.
  if (ed.ui.hierarchy.level !== 'world') {
    const objects = ed.scene()?.objects ?? [];
    const object = objects.find((o) => o.id === id);
    const parentOf = (o: { parentId: string | null } | undefined) =>
      o?.parentId ? objects.find((p) => p.id === o.parentId) : undefined;
    if (object?.kind === 'ROOM') {
      const floor = parentOf(object);
      const building = parentOf(floor);
      if (floor && building) {
        enterLevel(ed, 'room', { buildingId: building.id, floorId: floor.id, roomId: object.id });
        return;
      }
    } else if (object?.kind === 'FURNITURE') {
      const room = parentOf(object);
      const floor = parentOf(room);
      const building = parentOf(floor);
      if (room && floor && building) {
        enterLevel(ed, 'furn', {
          buildingId: building.id,
          floorId: floor.id,
          roomId: room.id,
          furnitureId: object.id,
        });
        return;
      }
    }
  }
  selectObject(ed, id);
}

export function stampBuildingAt(ed: WorldEditor, point: MapPoint): Promise<void> {
  return placeBuildingPreset(ed, point).then(() => undefined);
}

/** Control points of the numeric elevation tool and the two ends of its slope line (drafts only). */
export function precisionClick(ed: WorldEditor, point: MapPoint): void {
  const tool = ed.ui.tool;
  const p = ed.ui.precision;
  if (tool === 'prec-pick') {
    const h = sampleHeight(ed.session.terrain, point.east, point.north);
    const points = [
      ...p.points,
      {
        east: point.east,
        north: point.north,
        elevation: h.status === 'VALID' ? Math.round(h.elevation * 10) / 10 : 0,
        radius: 220,
      },
    ];
    ed.setPrecision({ points, selected: points.length - 1 });
    ed.setStatus('editing', '数值编辑：已添加控制点（草稿）');
    return;
  }
  const slope = p.slope;
  if (!slope || !slope.a || slope.b) {
    ed.setPrecision({
      slope: { a: { east: point.east, north: point.north }, b: null, percent: slope?.percent ?? 8 },
    });
    ed.setStatus('editing', '坡度线：请点击 B 点');
    return;
  }
  const distance = Math.hypot(point.east - slope.a.east, point.north - slope.a.north);
  if (distance < 20) {
    ed.setStatus('invalid', 'A、B 两点重合，请选择更远的 B 点');
    return;
  }
  ed.setPrecision({ slope: { ...slope, b: { east: point.east, north: point.north } } });
  ed.setTool('select');
  ed.setStatus('editing', '坡度线已定义（草稿）');
}
