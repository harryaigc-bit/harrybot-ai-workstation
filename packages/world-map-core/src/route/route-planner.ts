/**
 * AUTO route planner — M08-B11 (pure, deterministic, no persistence, no IO).
 *
 * Plans a path across a fictional/local LOGICAL_2D map (meters) that respects
 * terrain passability. It consumes obstacles derived from the B08 terrain
 * truth (region extents + semantics passability); it never stores or copies
 * passability itself.
 *
 *  - IMPASSABLE regions are never crossed (hard constraint).
 *  - RESTRICTED / SEASONAL / CUSTOM regions are traversable at a cost penalty,
 *    so the planner prefers PASSABLE ground but may still cross them.
 *  - If the endpoints cannot be connected the planner FAILS ('UNREACHABLE').
 *    It never returns a straight line pretending to be a valid AUTO route.
 *
 * Algorithm GRID_ASTAR_V1: conservative cell rasterisation (a cell touched by
 * an IMPASSABLE rectangle is blocked), 8-connected A* without corner cutting,
 * deterministic tie-breaking, line-of-sight simplification that never crosses
 * a blocker, and a precise (non-raster) final validation of every segment.
 *
 * No GIS, no online routing service, no 3D.
 */

import type { Passability, SpatialPosition, WorldMapExtent } from '@hairuibo/shared-types';
import {
  distance2D,
  pointInRect,
  routeDistanceMeters,
  segmentCrossesRect,
  type PassabilityObstacle,
  type RouteRect,
} from './route-geometry';

/** Algorithm identifier recorded on AUTO routes. */
export const AUTO_ROUTE_ALGORITHM = 'GRID_ASTAR_V1' as const;

/** Default grid resolution: longest map side is divided into this many cells. */
export const AUTO_ROUTE_TARGET_RESOLUTION = 256;

/** Resource guard: maximum number of grid cells a single plan may allocate. */
export const AUTO_ROUTE_MAX_CELLS = 262_144;

/** Number of times the grid is halved when a coarse grid fails to connect the endpoints. */
export const AUTO_ROUTE_MAX_REFINEMENTS = 2;

/**
 * Cost multipliers for traversable-but-constrained regions (cost of crossing
 * a cell = distance × factor). IMPASSABLE is a hard block, PASSABLE is 1.
 */
export const AUTO_ROUTE_COST_FACTORS: Readonly<
  Record<Exclude<Passability, 'IMPASSABLE' | 'PASSABLE'>, number>
> = {
  RESTRICTED: 3,
  SEASONAL: 2,
  CUSTOM: 1.5,
};

export type AutoRouteFailureReason =
  | 'INVALID_INPUT'
  | 'ENDPOINT_OUT_OF_EXTENT'
  | 'ENDPOINT_BLOCKED'
  | 'UNREACHABLE'
  | 'GRID_TOO_LARGE';

export interface PlanAutoRouteParams {
  readonly from: SpatialPosition;
  readonly to: SpatialPosition;
  /** Obstacles from terrain truth. Plain PASSABLE obstacles are ignored. */
  readonly obstacles: readonly PassabilityObstacle[];
  /** World map extent; null = derive bounds from endpoints and obstacles. */
  readonly extent: WorldMapExtent | null;
  /** Optional grid cell edge in meters (default: longest side / target resolution). */
  readonly cellSizeMeters?: number;
}

export type PlanAutoRouteResult =
  | {
      readonly ok: true;
      /** Ordered path including both endpoints exactly as given. */
      readonly points: readonly SpatialPosition[];
      readonly distanceMeters: number;
      /** 0 when the direct line was valid (no grid used). */
      readonly cellSizeMeters: number;
      /** Sorted unique ids of constrained (non-IMPASSABLE) regions the path still crosses. */
      readonly restrictedRegionIds: readonly string[];
    }
  | {
      readonly ok: false;
      readonly reason: AutoRouteFailureReason;
      readonly detail: string;
    };

const SQRT2 = Math.SQRT2;

function fail(reason: AutoRouteFailureReason, detail: string): PlanAutoRouteResult {
  return { ok: false, reason, detail };
}

function isFinitePoint(p: SpatialPosition): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

function isValidRect(r: RouteRect): boolean {
  return (
    Number.isFinite(r.minX) &&
    Number.isFinite(r.minY) &&
    Number.isFinite(r.maxX) &&
    Number.isFinite(r.maxY) &&
    r.minX <= r.maxX &&
    r.minY <= r.maxY
  );
}

function byRegionId(a: PassabilityObstacle, b: PassabilityObstacle): number {
  return a.regionId < b.regionId ? -1 : a.regionId > b.regionId ? 1 : 0;
}

function costFactorOf(p: Passability): number {
  if (p === 'RESTRICTED' || p === 'SEASONAL' || p === 'CUSTOM') return AUTO_ROUTE_COST_FACTORS[p];
  return 1;
}

// ---- Binary min-heap keyed by (f, h, index) for deterministic A* ----

class NodeHeap {
  private readonly f: number[] = [];
  private readonly h: number[] = [];
  private readonly idx: number[] = [];

  get size(): number {
    return this.idx.length;
  }

  private less(a: number, b: number): boolean {
    const fa = this.f[a] as number;
    const fb = this.f[b] as number;
    if (fa !== fb) return fa < fb;
    const ha = this.h[a] as number;
    const hb = this.h[b] as number;
    if (ha !== hb) return ha < hb;
    return (this.idx[a] as number) < (this.idx[b] as number);
  }

  private swap(a: number, b: number): void {
    const f = this.f[a] as number;
    const h = this.h[a] as number;
    const i = this.idx[a] as number;
    this.f[a] = this.f[b] as number;
    this.h[a] = this.h[b] as number;
    this.idx[a] = this.idx[b] as number;
    this.f[b] = f;
    this.h[b] = h;
    this.idx[b] = i;
  }

  push(f: number, h: number, index: number): void {
    this.f.push(f);
    this.h.push(h);
    this.idx.push(index);
    let child = this.idx.length - 1;
    while (child > 0) {
      const parent = (child - 1) >> 1;
      if (!this.less(child, parent)) break;
      this.swap(child, parent);
      child = parent;
    }
  }

  pop(): number {
    const top = this.idx[0] as number;
    const lastF = this.f.pop() as number;
    const lastH = this.h.pop() as number;
    const lastI = this.idx.pop() as number;
    if (this.idx.length > 0) {
      this.f[0] = lastF;
      this.h[0] = lastH;
      this.idx[0] = lastI;
      let parent = 0;
      const n = this.idx.length;
      for (;;) {
        const l = parent * 2 + 1;
        const r = l + 1;
        let smallest = parent;
        if (l < n && this.less(l, smallest)) smallest = l;
        if (r < n && this.less(r, smallest)) smallest = r;
        if (smallest === parent) break;
        this.swap(parent, smallest);
        parent = smallest;
      }
    }
    return top;
  }
}

// ---- Grid search ----

interface GridSearchOk {
  readonly ok: true;
  readonly cells: readonly number[];
}

function searchGrid(
  bounds: RouteRect,
  cell: number,
  nx: number,
  ny: number,
  blockers: readonly PassabilityObstacle[],
  weighted: readonly PassabilityObstacle[],
  from: SpatialPosition,
  to: SpatialPosition,
): GridSearchOk | { readonly ok: false } {
  const total = nx * ny;
  const blocked = new Uint8Array(total);
  const factor = new Float32Array(total).fill(1);

  const cellRange = (
    lo: number,
    hi: number,
    origin: number,
    count: number,
  ): readonly [number, number] | null => {
    if (hi < origin || lo > origin + count * cell) return null;
    let i0 = Math.floor((lo - origin) / cell);
    let i1 = Math.ceil((hi - origin) / cell) - 1;
    if (i1 < i0) i1 = i0; // zero-width rectangle (a wall) still occupies one cell
    i0 = Math.max(0, Math.min(count - 1, i0));
    i1 = Math.max(0, Math.min(count - 1, i1));
    return [i0, i1];
  };

  const apply = (o: PassabilityObstacle, fn: (cellIndex: number) => void): void => {
    const rx = cellRange(o.extent.minX, o.extent.maxX, bounds.minX, nx);
    const ry = cellRange(o.extent.minY, o.extent.maxY, bounds.minY, ny);
    if (rx === null || ry === null) return;
    for (let j = ry[0]; j <= ry[1]; j++) {
      for (let i = rx[0]; i <= rx[1]; i++) fn(j * nx + i);
    }
  };

  for (const o of weighted) {
    const f = costFactorOf(o.passability);
    apply(o, (c) => {
      if ((factor[c] as number) < f) factor[c] = f;
    });
  }
  for (const o of blockers) {
    apply(o, (c) => {
      blocked[c] = 1;
    });
  }

  const cellOf = (p: SpatialPosition): number => {
    const i = Math.max(0, Math.min(nx - 1, Math.floor((p.x - bounds.minX) / cell)));
    const j = Math.max(0, Math.min(ny - 1, Math.floor((p.y - bounds.minY) / cell)));
    return j * nx + i;
  };

  const start = cellOf(from);
  const goal = cellOf(to);
  // Endpoints are verified precise-point-free of blockers by the caller; their
  // (possibly partially overlapped) cells must stay enterable.
  blocked[start] = 0;
  blocked[goal] = 0;

  const gi = goal % nx;
  const gj = (goal - gi) / nx;
  const heuristic = (c: number): number => {
    const ci = c % nx;
    const cj = (c - ci) / nx;
    const dx = Math.abs(ci - gi);
    const dy = Math.abs(cj - gj);
    return cell * (dx + dy + (SQRT2 - 2) * Math.min(dx, dy));
  };

  const g = new Float64Array(total).fill(Infinity);
  const parent = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);
  const heap = new NodeHeap();
  g[start] = 0;
  heap.push(heuristic(start), heuristic(start), start);

  const DIRS: ReadonlyArray<readonly [number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];

  while (heap.size > 0) {
    const cur = heap.pop();
    if (closed[cur] === 1) continue;
    closed[cur] = 1;
    if (cur === goal) break;
    const ci = cur % nx;
    const cj = (cur - ci) / nx;
    for (const [di, dj] of DIRS) {
      const ni = ci + di;
      const nj = cj + dj;
      if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
      const next = nj * nx + ni;
      if (blocked[next] === 1 || closed[next] === 1) continue;
      const diagonal = di !== 0 && dj !== 0;
      if (diagonal) {
        // No corner cutting: both orthogonal neighbours must be enterable.
        if (blocked[cj * nx + ni] === 1 || blocked[nj * nx + ci] === 1) continue;
      }
      const step =
        cell * (diagonal ? SQRT2 : 1) * (((factor[cur] as number) + (factor[next] as number)) / 2);
      const candidate = (g[cur] as number) + step;
      if (candidate < (g[next] as number)) {
        g[next] = candidate;
        parent[next] = cur;
        const h = heuristic(next);
        heap.push(candidate + h, h, next);
      }
    }
  }

  if (closed[goal] !== 1) return { ok: false };
  const cells: number[] = [];
  for (let c = goal; c !== -1; c = parent[c] as number) cells.push(c);
  cells.reverse();
  return { ok: true, cells };
}

/** True when the polyline's segments cross no IMPASSABLE rectangle (precise test). */
function crossesNoBlocker(
  points: readonly SpatialPosition[],
  blockers: readonly PassabilityObstacle[],
): boolean {
  for (let i = 0; i + 1 < points.length; i++) {
    for (const b of blockers) {
      if (
        segmentCrossesRect(points[i] as SpatialPosition, points[i + 1] as SpatialPosition, b.extent)
      ) {
        return false;
      }
    }
  }
  return true;
}

/** Ids of weighted obstacles crossed by the segment a→b. */
function weightedCrossings(
  a: SpatialPosition,
  b: SpatialPosition,
  weighted: readonly PassabilityObstacle[],
): Set<string> {
  const ids = new Set<string>();
  for (const o of weighted) {
    if (segmentCrossesRect(a, b, o.extent)) ids.add(o.regionId);
  }
  return ids;
}

/**
 * Line-of-sight simplification. A shortcut i→j is taken only when it crosses
 * no blocker AND crosses no constrained region the original sub-path avoided.
 */
function simplify(
  points: readonly SpatialPosition[],
  blockers: readonly PassabilityObstacle[],
  weighted: readonly PassabilityObstacle[],
): SpatialPosition[] {
  const n = points.length;
  if (n <= 2) return points.slice();
  const original: Array<Set<string>> = [];
  for (let k = 0; k + 1 < n; k++) {
    original.push(
      weightedCrossings(points[k] as SpatialPosition, points[k + 1] as SpatialPosition, weighted),
    );
  }
  const out: SpatialPosition[] = [points[0] as SpatialPosition];
  let i = 0;
  while (i < n - 1) {
    let j = n - 1;
    while (j > i + 1) {
      const a = points[i] as SpatialPosition;
      const b = points[j] as SpatialPosition;
      let ok = true;
      for (const bl of blockers) {
        if (segmentCrossesRect(a, b, bl.extent)) {
          ok = false;
          break;
        }
      }
      if (ok && weighted.length > 0) {
        const allowed = new Set<string>();
        for (let k = i; k < j; k++) for (const id of original[k] as Set<string>) allowed.add(id);
        for (const id of weightedCrossings(a, b, weighted)) {
          if (!allowed.has(id)) {
            ok = false;
            break;
          }
        }
      }
      if (ok) break;
      j--;
    }
    out.push(points[j] as SpatialPosition);
    i = j;
  }
  return out;
}

/** Plan an AUTO route. Pure and deterministic: same input → identical output. */
export function planAutoRoute(params: PlanAutoRouteParams): PlanAutoRouteResult {
  const { from, to } = params;
  if (!isFinitePoint(from) || !isFinitePoint(to)) {
    return fail('INVALID_INPUT', 'Endpoints must have finite x/y coordinates');
  }
  if (params.cellSizeMeters !== undefined) {
    if (!Number.isFinite(params.cellSizeMeters) || params.cellSizeMeters <= 0) {
      return fail('INVALID_INPUT', 'cellSizeMeters must be a finite number > 0');
    }
  }
  for (const o of params.obstacles) {
    if (!isValidRect(o.extent)) {
      return fail('INVALID_INPUT', `Obstacle ${o.regionId} has an invalid extent`);
    }
  }
  if (params.extent !== null) {
    const e = params.extent;
    const inside = (p: SpatialPosition): boolean =>
      p.x >= e.minX && p.x <= e.maxX && p.y >= e.minY && p.y <= e.maxY;
    if (!inside(from) || !inside(to)) {
      return fail('ENDPOINT_OUT_OF_EXTENT', 'Route endpoints must lie inside the map extent');
    }
  }

  const sorted = params.obstacles.slice().sort(byRegionId);
  const blockers = sorted.filter((o) => o.passability === 'IMPASSABLE');
  const weighted = sorted.filter(
    (o) => o.passability !== 'IMPASSABLE' && o.passability !== 'PASSABLE',
  );

  for (const b of blockers) {
    if (pointInRect(from, b.extent) || pointInRect(to, b.extent)) {
      return fail('ENDPOINT_BLOCKED', `Endpoint lies inside impassable region ${b.regionId}`);
    }
  }

  // Direct line is optimal when it crosses nothing that blocks or penalises.
  const direct: SpatialPosition[] = [from, to];
  const directHitsBlocker = !crossesNoBlocker(direct, blockers);
  const directHitsWeighted = weighted.some((o) => segmentCrossesRect(from, to, o.extent));
  if (!directHitsBlocker && !directHitsWeighted) {
    return {
      ok: true,
      points: direct,
      distanceMeters: distance2D(from, to),
      cellSizeMeters: 0,
      restrictedRegionIds: [],
    };
  }

  // Grid bounds: the map extent, or a padded box over everything involved.
  let bounds: RouteRect;
  if (params.extent !== null) {
    bounds = { ...params.extent };
  } else {
    let minX = Math.min(from.x, to.x);
    let maxX = Math.max(from.x, to.x);
    let minY = Math.min(from.y, to.y);
    let maxY = Math.max(from.y, to.y);
    for (const o of sorted) {
      minX = Math.min(minX, o.extent.minX);
      maxX = Math.max(maxX, o.extent.maxX);
      minY = Math.min(minY, o.extent.minY);
      maxY = Math.max(maxY, o.extent.maxY);
    }
    const pad = Math.max(1, Math.max(maxX - minX, maxY - minY) * 0.05);
    bounds = { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
  }
  const width = Math.max(bounds.maxX - bounds.minX, 1e-6);
  const height = Math.max(bounds.maxY - bounds.minY, 1e-6);

  let cell = params.cellSizeMeters ?? Math.max(width, height) / AUTO_ROUTE_TARGET_RESOLUTION;
  for (let attempt = 0; attempt <= AUTO_ROUTE_MAX_REFINEMENTS; attempt++) {
    const nx = Math.max(1, Math.ceil(width / cell));
    const ny = Math.max(1, Math.ceil(height / cell));
    if (nx * ny > AUTO_ROUTE_MAX_CELLS) {
      if (attempt === 0) {
        return fail(
          'GRID_TOO_LARGE',
          `Planner grid ${nx}x${ny} exceeds ${AUTO_ROUTE_MAX_CELLS} cells; use a larger cellSizeMeters`,
        );
      }
      break; // refinement would exceed the guard — stop refining
    }

    const found = searchGrid(bounds, cell, nx, ny, blockers, weighted, from, to);
    if (found.ok) {
      const interior = found.cells.slice(1, -1).map((c): SpatialPosition => {
        const ci = c % nx;
        const cj = (c - ci) / nx;
        return {
          x: Math.min(bounds.maxX, bounds.minX + (ci + 0.5) * cell),
          y: Math.min(bounds.maxY, bounds.minY + (cj + 0.5) * cell),
        };
      });
      const raw: SpatialPosition[] = [from, ...interior, to];
      const points = simplify(raw, blockers, weighted);
      if (crossesNoBlocker(points, blockers)) {
        const regionIds = new Set<string>();
        for (let i = 0; i + 1 < points.length; i++) {
          for (const id of weightedCrossings(
            points[i] as SpatialPosition,
            points[i + 1] as SpatialPosition,
            weighted,
          )) {
            regionIds.add(id);
          }
        }
        return {
          ok: true,
          points,
          distanceMeters: routeDistanceMeters(points),
          cellSizeMeters: cell,
          restrictedRegionIds: [...regionIds].sort(),
        };
      }
    }
    cell /= 2; // finer grid: a coarse grid can wrongly seal a narrow gap
  }

  return fail('UNREACHABLE', 'No passable path connects the endpoints');
}
