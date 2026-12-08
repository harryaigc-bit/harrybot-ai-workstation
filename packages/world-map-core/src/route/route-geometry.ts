import type { Passability, SpatialPosition } from '@hairuibo/shared-types';
export interface RouteRect {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}
export interface PassabilityObstacle {
  readonly regionId: string;
  readonly terrainId: string;
  readonly extent: RouteRect;
  readonly passability: Passability;
}
export const ROUTE_GEOMETRY_EPSILON = 1e-9;
export function distance2D(a: SpatialPosition, b: SpatialPosition): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}
export function routeDistanceMeters(points: readonly SpatialPosition[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += distance2D(points[i - 1] as SpatialPosition, points[i] as SpatialPosition);
  }
  return total;
}
export function pointInRect(p: SpatialPosition, r: RouteRect): boolean {
  return p.x >= r.minX && p.x <= r.maxX && p.y >= r.minY && p.y <= r.maxY;
}
function isDegenerate(r: RouteRect): boolean {
  return r.maxX - r.minX <= ROUTE_GEOMETRY_EPSILON || r.maxY - r.minY <= ROUTE_GEOMETRY_EPSILON;
}
function clipSegment(
  a: SpatialPosition,
  b: SpatialPosition,
  r: RouteRect,
): readonly [number, number] | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const edges: ReadonlyArray<readonly [number, number]> = [
    [-dx, a.x - r.minX],
    [dx, r.maxX - a.x],
    [-dy, a.y - r.minY],
    [dy, r.maxY - a.y],
  ];
  for (const [p, q] of edges) {
    if (Math.abs(p) <= ROUTE_GEOMETRY_EPSILON) {
      if (q < -ROUTE_GEOMETRY_EPSILON) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return null;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return null;
      if (t < t1) t1 = t;
    }
  }
  return t0 <= t1 + ROUTE_GEOMETRY_EPSILON ? [t0, t1] : null;
}
export function segmentCrossesRect(a: SpatialPosition, b: SpatialPosition, r: RouteRect): boolean {
  const clip = clipSegment(a, b, r);
  if (clip === null) return false;
  if (isDegenerate(r)) return true;
  const tm = (clip[0] + clip[1]) / 2;
  const mx = a.x + (b.x - a.x) * tm;
  const my = a.y + (b.y - a.y) * tm;
  return (
    mx > r.minX + ROUTE_GEOMETRY_EPSILON &&
    mx < r.maxX - ROUTE_GEOMETRY_EPSILON &&
    my > r.minY + ROUTE_GEOMETRY_EPSILON &&
    my < r.maxY - ROUTE_GEOMETRY_EPSILON
  );
}
export interface PassabilityContact {
  readonly segmentIndex: number;
  readonly obstacle: PassabilityObstacle;
}
export function findPassabilityContacts(
  points: readonly SpatialPosition[],
  obstacles: readonly PassabilityObstacle[],
): PassabilityContact[] {
  const relevant = obstacles
    .filter((o) => o.passability !== 'PASSABLE')
    .slice()
    .sort((x, y) => (x.regionId < y.regionId ? -1 : x.regionId > y.regionId ? 1 : 0));
  const contacts: PassabilityContact[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i] as SpatialPosition;
    const b = points[i + 1] as SpatialPosition;
    for (const obstacle of relevant) {
      if (segmentCrossesRect(a, b, obstacle.extent)) {
        contacts.push({ segmentIndex: i, obstacle });
      }
    }
  }
  return contacts;
}
