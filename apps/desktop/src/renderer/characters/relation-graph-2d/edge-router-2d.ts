import type { Edge2D, Node2D, Point2D } from './layout-modes-2d';

export interface RoutedEdge2D {
  readonly edge: Edge2D;
  readonly displayLabel: string;
  readonly bidirectional: boolean;
  readonly p0: Point2D;
  readonly cp: Point2D;
  readonly p1: Point2D;
  readonly startTrim: Point2D;
  readonly endTrim: Point2D;
  readonly startAngle: number;
  readonly endAngle: number;
  readonly mid: Point2D;
  readonly nx: number;
  readonly ny: number;
  readonly isCovert: boolean;
  readonly laneIndex: number;
  readonly laneTotal: number;
}

export interface LabelRect2D {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly isNodeBox?: boolean;
}

export interface PlacedEdgeLabel2D {
  readonly x: number;
  readonly y: number;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly isOffset: boolean;
}

const COVERT_PATTERN = /暗|隐|卧底|秘密|未知|伪装|偷窥|背地/u;

/**
 * Semantic Zoom node scale curve:
 * - At 100% (zoom = 1): 1.00x
 * - Zoomed in up to 400-600%: capped at 1.32x so nodes stay sleek while gaps widen 4x
 * - Zoomed out to 35%: softly scales down to 0.72x
 */
export function semanticNodeScale(zoom: number): number {
  return Math.max(0.72, Math.min(1.32, Math.pow(Math.max(0.1, zoom), 0.22)));
}

export function effectiveNodeScreenRadius(baseRadius: number, zoom: number): number {
  return baseRadius * semanticNodeScale(zoom);
}

export function effectiveNodeWorldRadius(baseRadius: number, zoom: number): number {
  return effectiveNodeScreenRadius(baseRadius, zoom) / Math.max(0.1, zoom);
}

export function evalQuadBezier(p0: Point2D, cp: Point2D, p1: Point2D, t: number): Point2D {
  const omt = 1 - t;
  return {
    x: omt * omt * p0.x + 2 * omt * t * cp.x + t * t * p1.x,
    y: omt * omt * p0.y + 2 * omt * t * cp.y + t * t * p1.y,
  };
}

function trimPointAlong(from: Point2D, toward: Point2D, radius: number): Point2D {
  const dx = toward.x - from.x;
  const dy = toward.y - from.y;
  const dist = Math.sqrt(dx * dx + dy * dy) || 1;
  const shift = Math.min(dist * 0.42, radius);
  return {
    x: from.x + (dx / dist) * shift,
    y: from.y + (dy / dist) * shift,
  };
}

function rectOverlapArea(a: LabelRect2D, b: LabelRect2D): number {
  const ox = Math.max(0, (a.w + b.w) * 0.5 - Math.abs(a.x - b.x));
  const oy = Math.max(0, (a.h + b.h) * 0.5 - Math.abs(a.y - b.y));
  return ox * oy;
}

export class SpatialLabelGrid2D {
  private readonly cellSize: number;
  private readonly rects: LabelRect2D[] = [];
  private readonly buckets = new Map<number, number[]>();
  private readonly stamps: number[] = [];
  private queryStamp = 0;

  constructor(cellSize = 64) {
    this.cellSize = cellSize;
  }

  clear(): void {
    this.rects.length = 0;
    this.buckets.clear();
    this.stamps.length = 0;
    this.queryStamp = 0;
  }

  private cellKey(cx: number, cy: number): number {
    return (cx + 32768) * 65536 + (cy + 32768);
  }

  insert(rect: LabelRect2D): void {
    const idx = this.rects.length;
    this.rects.push(rect);
    this.stamps.push(0);
    const inv = 1 / this.cellSize;
    const minCx = Math.floor((rect.x - rect.w * 0.5) * inv);
    const maxCx = Math.floor((rect.x + rect.w * 0.5) * inv);
    const minCy = Math.floor((rect.y - rect.h * 0.5) * inv);
    const maxCy = Math.floor((rect.y + rect.h * 0.5) * inv);
    for (let cx = minCx; cx <= maxCx; cx += 1) {
      for (let cy = minCy; cy <= maxCy; cy += 1) {
        const key = this.cellKey(cx, cy);
        let bucket = this.buckets.get(key);
        if (!bucket) {
          bucket = [];
          this.buckets.set(key, bucket);
        }
        bucket.push(idx);
      }
    }
  }

  overlapPenalty(x: number, y: number, w: number, h: number): number {
    this.queryStamp += 1;
    const stamp = this.queryStamp;
    const inv = 1 / this.cellSize;
    const minCx = Math.floor((x - w * 0.5) * inv);
    const maxCx = Math.floor((x + w * 0.5) * inv);
    const minCy = Math.floor((y - h * 0.5) * inv);
    const maxCy = Math.floor((y + h * 0.5) * inv);

    let penalty = 0;
    for (let cx = minCx; cx <= maxCx; cx += 1) {
      for (let cy = minCy; cy <= maxCy; cy += 1) {
        const bucket = this.buckets.get(this.cellKey(cx, cy));
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k += 1) {
          const idx = bucket[k]!;
          if (this.stamps[idx] === stamp) continue;
          this.stamps[idx] = stamp;
          const box = this.rects[idx]!;
          const ox =
            Math.min(x + w * 0.5, box.x + box.w * 0.5) - Math.max(x - w * 0.5, box.x - box.w * 0.5);
          if (ox <= 0) continue;
          const oy =
            Math.min(y + h * 0.5, box.y + box.h * 0.5) - Math.max(y - h * 0.5, box.y - box.h * 0.5);
          if (oy <= 0) continue;
          penalty += ox * oy * (box.isNodeBox ? 10 : 1);
        }
      }
    }
    return penalty;
  }
}

export interface PreparedLaneSpec2D {
  readonly edge: Edge2D;
  readonly displayLabel: string;
  readonly bidirectional: boolean;
  readonly isCovert: boolean;
}

export interface PreparedEdgeGroup2D {
  readonly canonFrom: string;
  readonly canonTo: string;
  readonly specs: readonly PreparedLaneSpec2D[];
}

/**
 * Groups edges into unordered canonical pairs and merges identical reciprocal labels ONCE
 * when `edges2D` changes, avoiding Map/string allocations on zoom, drag, or hover frames.
 */
export function prepareEdgeGroups2D(edges: readonly Edge2D[]): PreparedEdgeGroup2D[] {
  const byPair = new Map<string, Edge2D[]>();
  for (const e of edges) {
    if (e.from === e.to) continue;
    const key = e.from < e.to ? `${e.from}::${e.to}` : `${e.to}::${e.from}`;
    let list = byPair.get(key);
    if (!list) {
      list = [];
      byPair.set(key, list);
    }
    list.push(e);
  }

  const groups: PreparedEdgeGroup2D[] = [];
  for (const group of byPair.values()) {
    const sample = group[0]!;
    const canonFrom = sample.from < sample.to ? sample.from : sample.to;
    const canonTo = sample.from < sample.to ? sample.to : sample.from;

    const forward: Edge2D[] = [];
    const backward: Edge2D[] = [];
    for (const e of group) {
      if (e.from === canonFrom) forward.push(e);
      else backward.push(e);
    }
    const usedBackward = new Set<number>();
    const specs: PreparedLaneSpec2D[] = [];

    for (const fwd of forward) {
      const fLabel = fwd.label.trim();
      const matchIdx = backward.findIndex(
        (b, bi) => !usedBackward.has(bi) && b.tone === fwd.tone && b.label.trim() === fLabel,
      );
      if (matchIdx >= 0) {
        const rev = backward[matchIdx]!;
        usedBackward.add(matchIdx);
        const displayLabel = `${fLabel} ⇄`;
        specs.push({
          edge: {
            ...fwd,
            edgeIds: [...fwd.edgeIds, ...rev.edgeIds],
          },
          displayLabel,
          bidirectional: true,
          isCovert: COVERT_PATTERN.test(displayLabel),
        });
      } else {
        specs.push({
          edge: fwd,
          displayLabel: fwd.label,
          bidirectional: false,
          isCovert: COVERT_PATTERN.test(fwd.label),
        });
      }
    }

    for (let bi = 0; bi < backward.length; bi += 1) {
      if (usedBackward.has(bi)) continue;
      const b = backward[bi]!;
      specs.push({
        edge: b,
        displayLabel: b.label,
        bidirectional: false,
        isCovert: COVERT_PATTERN.test(b.label),
      });
    }

    groups.push({ canonFrom, canonTo, specs });
  }

  return groups;
}

/**
 * Pure arithmetic routing over pre-grouped edge specs. Zero regexes, Map groupings, or array filters.
 */
export function routePreparedEdges2D(
  groups: readonly PreparedEdgeGroup2D[],
  positions: ReadonlyMap<string, Point2D>,
  nodesById: ReadonlyMap<string, Node2D>,
  zoom = 1,
): RoutedEdge2D[] {
  const zSafe = Math.max(0.1, zoom);
  const routed: RoutedEdge2D[] = [];

  for (let gIdx = 0; gIdx < groups.length; gIdx += 1) {
    const group = groups[gIdx]!;
    const pCanonA = positions.get(group.canonFrom);
    const pCanonB = positions.get(group.canonTo);
    if (!pCanonA || !pCanonB) continue;

    const dxC = pCanonB.x - pCanonA.x;
    const dyC = pCanonB.y - pCanonA.y;
    const chord = Math.sqrt(dxC * dxC + dyC * dyC) || 1;
    const nx = -dyC / chord;
    const ny = dxC / chord;

    const specs = group.specs;
    const m = specs.length;
    for (let idx = 0; idx < m; idx += 1) {
      const spec = specs[idx]!;
      const { edge, displayLabel, bidirectional, isCovert } = spec;
      const p0 = edge.from === group.canonFrom ? pCanonA : pCanonB;
      const p1 = edge.to === group.canonTo ? pCanonB : pCanonA;
      const r0 =
        effectiveNodeWorldRadius(nodesById.get(edge.from)?.radius ?? 24, zSafe) +
        (bidirectional ? 7 : 4) / zSafe;
      const r1 = effectiveNodeWorldRadius(nodesById.get(edge.to)?.radius ?? 24, zSafe) + 7 / zSafe;

      const midX = (p0.x + p1.x) * 0.5;
      const midY = (p0.y + p1.y) * 0.5;
      const offsetDist =
        m === 1 ? Math.max(18, Math.min(48, chord * 0.13)) : 46 * (idx - (m - 1) / 2);

      const cpX = midX + nx * offsetDist;
      const cpY = midY + ny * offsetDist;
      const cp: Point2D = { x: cpX, y: cpY };
      const mid: Point2D = {
        x: 0.25 * p0.x + 0.5 * cpX + 0.25 * p1.x,
        y: 0.25 * p0.y + 0.5 * cpY + 0.25 * p1.y,
      };
      const startTrim = trimPointAlong(p0, cp, r0);
      const endTrim = trimPointAlong(p1, cp, r1);
      const startAngle = Math.atan2(startTrim.y - cpY, startTrim.x - cpX);
      const endAngle = Math.atan2(endTrim.y - cpY, endTrim.x - cpX);

      routed.push({
        edge,
        displayLabel,
        bidirectional,
        p0,
        cp,
        p1,
        startTrim,
        endTrim,
        startAngle,
        endAngle,
        mid,
        nx,
        ny,
        isCovert,
        laneIndex: idx,
        laneTotal: m,
      });
    }
  }

  return routed;
}

/**
 * Computes symmetric parallel quadratic Bezier lanes so bidirectional and multi-relation edges
 * between any pair (A, B) never overlap or collide with each other's labels.
 * Reciprocal edges carrying the exact same label and tone merge into one clean `<->` curve.
 */
export function routeEdges2D(
  edges: readonly Edge2D[],
  positions: ReadonlyMap<string, Point2D>,
  nodesById: ReadonlyMap<string, Node2D>,
  zoom = 1,
): RoutedEdge2D[] {
  return routePreparedEdges2D(prepareEdgeGroups2D(edges), positions, nodesById, zoom);
}

const ANCHOR_TS = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74] as const;
const PERP_SHIFTS = [0, 14, -14, 24, -24] as const;

const FULL_SLOT_CANDIDATES: readonly (readonly [number, number])[] = PERP_SHIFTS.flatMap((p) =>
  ANCHOR_TS.map((t) => [p, t] as const),
);

const FAST_SLOT_CANDIDATES: readonly (readonly [number, number])[] = [
  [0, 0.5],
  [0, 0.42],
  [0, 0.58],
  [0, 0.34],
  [0, 0.66],
  [16, 0.5],
  [-16, 0.5],
  [16, 0.42],
  [-16, 0.42],
  [16, 0.58],
  [-16, 0.58],
];

/**
 * Slides a relationship pill across multiple curve positions and perpendicular offsets so adjacent
 * or crossing relationships stay readable. When `forcePlace` is true (active edges or exports),
 * always commits the minimum-overlap slot rather than dropping the label.
 */
export function placeEdgeLabel2D(
  item: RoutedEdge2D,
  worldToScreen: (wx: number, wy: number) => Point2D,
  pillW: number,
  pillH: number,
  occupied: LabelRect2D[],
  forcePlace: boolean,
  spatialGrid?: SpatialLabelGrid2D,
): PlacedEdgeLabel2D | null {
  let bestFallback: PlacedEdgeLabel2D | null = null;
  let bestPenalty = Infinity;

  const sx = item.startTrim.x;
  const sy = item.startTrim.y;
  const cx = item.cp.x;
  const cy = item.cp.y;
  const ex = item.endTrim.x;
  const ey = item.endTrim.y;
  const candW = pillW + 4;
  const candH = pillH + 4;
  const candidates = forcePlace ? FULL_SLOT_CANDIDATES : FAST_SLOT_CANDIDATES;

  for (let c = 0; c < candidates.length; c += 1) {
    const [pShift, t] = candidates[c]!;
    const omt = 1 - t;
    const wx = omt * omt * sx + 2 * omt * t * cx + t * t * ex;
    const wy = omt * omt * sy + 2 * omt * t * cy + t * t * ey;
    const anchor = worldToScreen(wx, wy);

    const x = anchor.x + item.nx * pShift;
    const y = anchor.y + item.ny * pShift;

    let penalty = 0;
    if (spatialGrid) {
      penalty = spatialGrid.overlapPenalty(x, y, candW, candH);
    } else {
      const cand: LabelRect2D = { x, y, w: candW, h: candH };
      for (let i = 0; i < occupied.length; i += 1) {
        const box = occupied[i]!;
        const area = rectOverlapArea(box, cand);
        if (area > 0) {
          penalty += area * (box.isNodeBox ? 10 : 1);
        }
      }
    }

    if (penalty === 0) {
      const committed: LabelRect2D = { x, y, w: candW, h: candH };
      if (spatialGrid) spatialGrid.insert(committed);
      else occupied.push(committed);
      return { x, y, anchorX: anchor.x, anchorY: anchor.y, isOffset: pShift !== 0 };
    }

    if (forcePlace) {
      const weighted = penalty + Math.abs(pShift) * 6;
      if (weighted < bestPenalty) {
        bestPenalty = weighted;
        bestFallback = { x, y, anchorX: anchor.x, anchorY: anchor.y, isOffset: pShift !== 0 };
      }
    }
  }

  if (!bestFallback) return null;
  const fallbackRect: LabelRect2D = {
    x: bestFallback.x,
    y: bestFallback.y,
    w: candW,
    h: candH,
  };
  if (spatialGrid) spatialGrid.insert(fallbackRect);
  else occupied.push(fallbackRect);
  return bestFallback;
}

export function hitTestEdge2D(
  worldX: number,
  worldY: number,
  routedEdges: readonly RoutedEdge2D[],
  tolerance: number,
): RoutedEdge2D | null {
  let best: RoutedEdge2D | null = null;
  let bestDist = tolerance;
  let bestDistSq = tolerance * tolerance;

  for (let i = 0; i < routedEdges.length; i += 1) {
    const item = routedEdges[i]!;
    const sx = item.startTrim.x;
    const sy = item.startTrim.y;
    const cx = item.cp.x;
    const cy = item.cp.y;
    const ex = item.endTrim.x;
    const ey = item.endTrim.y;

    const minX = Math.min(sx, cx, ex) - bestDist;
    const maxX = Math.max(sx, cx, ex) + bestDist;
    if (worldX < minX || worldX > maxX) continue;
    const minY = Math.min(sy, cy, ey) - bestDist;
    const maxY = Math.max(sy, cy, ey) + bestDist;
    if (worldY < minY || worldY > maxY) continue;

    for (let s = 1; s <= 11; s += 1) {
      const t = s / 12;
      const omt = 1 - t;
      const px = omt * omt * sx + 2 * omt * t * cx + t * t * ex;
      const py = omt * omt * sy + 2 * omt * t * cy + t * t * ey;
      const dx = worldX - px;
      const dy = worldY - py;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestDist = Math.sqrt(dSq);
        best = item;
      }
    }
  }
  return best;
}

export function edgeColor2D(tone: Edge2D['tone'], isCovert: boolean, darkTheme: boolean): string {
  if (isCovert) return darkTheme ? '#a78bfa' : '#7c3aed';
  if (tone === 'POSITIVE') return darkTheme ? '#34d399' : '#0f766e';
  if (tone === 'NEGATIVE') return darkTheme ? '#fb7185' : '#dc2626';
  return darkTheme ? '#60a5fa' : '#2563eb';
}
