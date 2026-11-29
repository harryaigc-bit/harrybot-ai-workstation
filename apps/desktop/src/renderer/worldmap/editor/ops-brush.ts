/**
 * Terrain brush: one pointer stroke is one reversible patch (one undo entry), planned from exact pages by
 * the engine. The design's percent strength maps onto the engine's real parameters: raise / lower move
 * the surface by up to strength/100 × 20 m at the brush centre; flatten / smooth blend by strength/100
 * toward the target height / the neighbourhood mean.
 */
import type { MapPoint } from '../../world-map-v2/terrain-brush';
import type { WorldEditor } from './WorldEditor';
import { explain } from './explain';

export const BRUSH_METERS_AT_FULL_STRENGTH = 20;

export function engineStrength(kind: string, percent: number): number {
  const p = Math.min(100, Math.max(1, percent)) / 100;
  return kind === 'RAISE' || kind === 'LOWER' ? p * BRUSH_METERS_AT_FULL_STRENGTH : p;
}

export async function startBrushStroke(
  ed: WorldEditor,
  pointerId: number,
  point: MapPoint,
): Promise<void> {
  const block = ed.layerEditable('terrain');
  if (!block.ok) {
    ed.setStatus('rejected', `已拒绝：${block.reason}`);
    ed.cancelGestures();
    return;
  }
  const b = ed.ui.brush;
  ed.brushStroke = {
    pointerId,
    token: ed.session.token(),
    points: [point],
    settings: {
      kind: b.kind,
      radius: b.radius,
      strength: engineStrength(b.kind, b.strength),
      height: b.target,
    },
  };
  ed.ui.sync = 'applying';
  ed.setStatus('editing', `编辑中：${brushLabel(b.kind)}`);
}

export function brushLabel(kind: string): string {
  return { RAISE: '抬高', LOWER: '降低', FLATTEN: '压平', SMOOTH: '平滑' }[kind] ?? '地形编辑';
}

export function strokeAt(ed: WorldEditor, point: MapPoint): void {
  const stroke = ed.brushStroke;
  if (!stroke) return;
  const last = stroke.points.at(-1);
  if (
    last &&
    Math.hypot(point.east - last.east, point.north - last.north) < stroke.settings.radius * 0.22
  )
    return;
  if (stroke.points.length >= 255) {
    ed.brushStroke = null;
    ed.ui.sync = 'synced';
    ed.setStatus('overbudget', '已拒绝：一笔最多 256 个路径点。请分多笔完成');
    return;
  }
  stroke.points.push(point);
  ed.updateCursor(point);
}

export async function endBrushStroke(ed: WorldEditor, point: MapPoint | null): Promise<void> {
  const stroke = ed.brushStroke;
  ed.brushStroke = null;
  if (!stroke) return;
  if (point) stroke.points.push(point);
  const { radius } = stroke.settings;
  const bounds = ed.document.describe();
  const c = bounds.coordinates;
  const b = bounds.bounds;
  const nearEdge = stroke.points.some(
    (p) =>
      p.east - radius * 0.6 < c.originEast + b.minX * c.spacingEast ||
      p.east + radius * 0.6 > c.originEast + b.maxX * c.spacingEast ||
      p.north - radius * 0.6 < c.originNorth + b.minY * c.spacingNorth ||
      p.north + radius * 0.6 > c.originNorth + b.maxY * c.spacingNorth,
  );
  const ok = await ed.execute(brushLabel(ed.ui.brush.kind), async () => {
    const result = await ed.ops.raw.brush(stroke.token, stroke.points, stroke.settings);
    if (!result.ok) return { ok: false, message: result.error.message };
    return undefined;
  });
  if (!ok) ed.ui.sync = 'synced';
  if (nearEdge) showEdgePrompt(ed);
  ed.notify();
  void explain;
}

function showEdgePrompt(ed: WorldEditor): void {
  if (ed.ui.edgePrompt) return;
  ed.ui.edgePrompt = true;
  ed.notify();
  setTimeout(() => {
    ed.ui.edgePrompt = false;
    ed.notify();
  }, 5000);
}
