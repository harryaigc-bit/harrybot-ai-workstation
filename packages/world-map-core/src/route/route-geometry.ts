/**
 * Route geometry — M08-B11 (pure, no persistence, no IO).
 *
 * All coordinates are LOGICAL_2D meters (SpatialPosition). z is ignored for
 * distance and intersection: 3D extension points are reserved, not computed.
 */

import type { Passability, SpatialPosition } from '@hairuibo/shared-types';

/** Axis-aligned rectangle in map meters. */
export interface RouteRect {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/**
 * A terrain region that constrains routing: an extent plus its passability.
 * Built from B08 TerrainEditRegion.extent + TerrainRegionSemantics.passability
 * (the terrain truth) — routes never keep their own copy of passability.
 */
export interface PassabilityObstacle {
  readonly regionId: string;
  readonly terrainId: string;
  readonly extent: RouteRect;
  readonly passability: Passability;
}

/** Numeric tolerance for geometric comparisons (meters). */
export const ROUTE_GEOMETRY_EPSILON = 1e-9;

/** 2D Euclidean distance between two positions in meters (z ignored). */
export function distance2D(a: SpatialPosition, b: SpatialPosition): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Total route distance in meters: the sum of 2D segment lengths over the
 * ordered points. Fewer than 2 points → 0.
 */
export function routeDistanceMeters(points: readonly SpatialPosition[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += distance2D(points[i - 1] as SpatialPosition, points[i] as SpatialPosition);
  }
  return total;
}

/** True when the point lies inside or on the boundary of the rectangle. */
export function pointInRect(p: SpatialPosition, r: RouteRect): boolean {
  return p.x >= r.minX && p.x <= r.maxX && p.y >= r.minY && p.y <= r.maxY;
}

/** True when the rectangle has zero width or zero height (a wall/line). */
function isDegenerate(r: RouteRect): boolean {
  return r.maxX - r.minX <= ROUTE_GEOMETRY_EPSILON || r.maxY - r.minY <= ROUTE_GEOMETRY_EPSILON;
}

/**
 * Liang–Barsky clip of segment a→b against the closed rectangle.
 * Returns the [t0, t1] parameter interval inside the rectangle, or null.
 */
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

/**
 * True when segment a→b passes through the rectangle.
 *
 * - Positive-area rectangle: the segment must pass through the open interior
 *   (grazing an edge or touching a corner from outside is NOT a crossing).
 * - Degenerate rectangle (zero width/height, a wall): any contact is a crossing.
 */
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

/** One segment-vs-obstacle contact found by {@link findPassabilityContacts}. */
export interface PassabilityContact {
  /** Segment index: between points[segmentIndex] and points[segmentIndex + 1]. */
  readonly segmentIndex: number;
  readonly obstacle: PassabilityObstacle;
}

/**
 * Find every (segment, obstacle) contact for obstacles that are not plainly
 * PASSABLE. Deterministic order: by segment, then by regionId.
 */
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
