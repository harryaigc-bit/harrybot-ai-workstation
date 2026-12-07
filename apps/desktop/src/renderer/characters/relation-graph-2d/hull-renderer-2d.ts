import type { Node2D, Point2D } from './layout-modes-2d';

export interface FactionHull2D {
  readonly factionId: string;
  readonly factionName: string;
  readonly color: string;
  readonly points: readonly Point2D[];
  readonly labelX: number;
  readonly labelY: number;
}

function cross(o: Point2D, a: Point2D, b: Point2D): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function monotoneConvexHull(pts: readonly Point2D[]): Point2D[] {
  if (pts.length <= 2) return [...pts];
  const sorted = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  const lower: Point2D[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Point2D[] = [];
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const p = sorted[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

export function computeFactionHulls2D(
  nodes: readonly Node2D[],
  positions: ReadonlyMap<string, Point2D>,
): FactionHull2D[] {
  const groups = new Map<
    string,
    { name: string; color: string; members: Point2D[]; radii: number[] }
  >();
  for (const node of nodes) {
    if (!node.factionId || !node.factionName) continue;
    const pos = positions.get(node.id);
    if (!pos) continue;
    const entry = groups.get(node.factionId);
    if (entry) {
      entry.members.push(pos);
      entry.radii.push(node.radius);
    } else {
      groups.set(node.factionId, {
        name: node.factionName,
        color: node.factionColor ?? '#60a5fa',
        members: [pos],
        radii: [node.radius],
      });
    }
  }

  const out: FactionHull2D[] = [];
  for (const [factionId, g] of groups) {
    if (g.members.length < 2) continue;

    // Expand each member disc by octagons at radius + 44px padding
    const paddedSamples: Point2D[] = [];
    g.members.forEach((m, idx) => {
      const pad = (g.radii[idx] ?? 24) + 44;
      for (let k = 0; k < 8; k += 1) {
        const ang = (k / 8) * Math.PI * 2;
        paddedSamples.push({ x: m.x + Math.cos(ang) * pad, y: m.y + Math.sin(ang) * pad });
      }
    });

    const hull = monotoneConvexHull(paddedSamples);
    if (hull.length < 3) continue;

    let topY = Infinity;
    let cx = 0;
    for (const p of hull) {
      cx += p.x;
      if (p.y < topY) topY = p.y;
    }
    cx /= hull.length;

    out.push({
      factionId,
      factionName: g.name,
      color: g.color,
      points: hull,
      labelX: cx,
      labelY: topY - 10,
    });
  }

  return out;
}

/**
 * Traces a smooth closed Catmull-Rom spline through polygon vertices onto CanvasRenderingContext2D.
 */
export function traceClosedCatmullRom(
  ctx: CanvasRenderingContext2D,
  pts: readonly Point2D[],
  tension = 0.5,
): void {
  const n = pts.length;
  if (n < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 0; i < n; i += 1) {
    const p0 = pts[(i - 1 + n) % n]!;
    const p1 = pts[i]!;
    const p2 = pts[(i + 1) % n]!;
    const p3 = pts[(i + 2) % n]!;

    const cp1x = p1.x + ((p2.x - p0.x) / 6) * tension;
    const cp1y = p1.y + ((p2.y - p0.y) / 6) * tension;
    const cp2x = p2.x - ((p3.x - p1.x) / 6) * tension;
    const cp2y = p2.y - ((p3.y - p1.y) / 6) * tension;
    ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
  }
  ctx.closePath();
}
