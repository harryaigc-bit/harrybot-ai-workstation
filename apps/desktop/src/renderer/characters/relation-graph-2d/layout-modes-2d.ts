import type { GraphEdge } from '../../portfolio/overview/graph-layout';

export type LayoutMode2D = 'force' | 'orbits' | 'faction' | 'axis';
export type Tier2D = 'CORE' | 'SUPPORT' | 'EXTRAS';

export interface Node2D {
  readonly id: string;
  readonly name: string;
  readonly roleLabel: string | null;
  readonly degree: number;
  readonly tier: Tier2D;
  readonly radius: number;
  readonly factionId: string | null;
  readonly factionName: string | null;
  readonly factionColor: string | null;
  readonly avatarUrl: string | null;
  readonly isolated: boolean;
}

export interface Edge2D {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly label: string;
  readonly tone: GraphEdge['tone'];
  readonly note: string | null;
  readonly edgeIds: readonly string[];
}

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface Layout2DResult {
  readonly positions: ReadonlyMap<string, Point2D>;
  readonly orbitRings: readonly { readonly radius: number; readonly label: string }[];
  readonly axisGuides: boolean;
}

export function resolveTier2D(node: { degree: number; isolated?: boolean }, rank: number): Tier2D {
  if (rank === 0 && node.degree > 0) return 'CORE';
  if (rank <= 2 && node.degree >= 4) return 'CORE';
  if (node.degree <= 0 || node.isolated) return 'EXTRAS';
  return node.degree >= 2 ? 'SUPPORT' : 'EXTRAS';
}

export function radiusForTier2D(tier: Tier2D): number {
  if (tier === 'CORE') return 26;
  if (tier === 'SUPPORT') return 21;
  return 17;
}

function seededUnit(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function resolvePairOverlaps(
  ids: readonly string[],
  xs: Float64Array,
  ys: Float64Array,
  radii: Float64Array,
  pinnedSet: ReadonlySet<string>,
  minGap: number,
  passes = 14,
): void {
  const n = ids.length;
  for (let pass = 0; pass < passes; pass += 1) {
    let anyMoved = false;
    for (let i = 0; i < n; i += 1) {
      const pinA = pinnedSet.has(ids[i]!);
      for (let j = i + 1; j < n; j += 1) {
        const pinB = pinnedSet.has(ids[j]!);
        if (pinA && pinB) continue;
        const dx = xs[j]! - xs[i]!;
        const dy = ys[j]! - ys[i]!;
        const need = radii[i]! + radii[j]! + minGap;
        const distSq = dx * dx + dy * dy;
        if (distSq >= need * need) continue;

        let nx: number;
        let ny: number;
        let dist: number;
        if (distSq < 1e-4) {
          const ang = (i + j + 1) * 2.39996;
          nx = Math.cos(ang);
          ny = Math.sin(ang);
          dist = 1;
        } else {
          dist = Math.sqrt(distSq);
          nx = dx / dist;
          ny = dy / dist;
        }
        anyMoved = true;
        const push = need - dist;
        if (!pinA && !pinB) {
          xs[i] = xs[i]! - nx * push * 0.52;
          ys[i] = ys[i]! - ny * push * 0.52;
          xs[j] = xs[j]! + nx * push * 0.52;
          ys[j] = ys[j]! + ny * push * 0.52;
        } else if (pinA) {
          xs[j] = xs[j]! + nx * push;
          ys[j] = ys[j]! + ny * push;
        } else {
          xs[i] = xs[i]! - nx * push;
          ys[i] = ys[i]! - ny * push;
        }
      }
    }
    if (!anyMoved) break;
  }
}

function centerPositions(
  ids: readonly string[],
  xs: Float64Array,
  ys: Float64Array,
  pinnedSet: ReadonlySet<string>,
): void {
  let count = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < ids.length; i += 1) {
    if (pinnedSet.has(ids[i]!)) continue;
    cx += xs[i]!;
    cy += ys[i]!;
    count += 1;
  }
  if (count === 0) return;
  cx /= count;
  cy /= count;
  for (let i = 0; i < ids.length; i += 1) {
    if (pinnedSet.has(ids[i]!)) continue;
    xs[i] = xs[i]! - cx;
    ys[i] = ys[i]! - cy;
  }
}

export function computeLayout2D(
  nodes: readonly Node2D[],
  edges: readonly Edge2D[],
  mode: LayoutMode2D,
  pinnedOverrides?: Readonly<Record<string, Point2D>>,
): Layout2DResult {
  const count = nodes.length;
  const positions = new Map<string, Point2D>();
  if (count === 0) {
    return { positions, orbitRings: [], axisGuides: false };
  }

  const ordered = [...nodes].sort(
    (a, b) =>
      b.degree - a.degree || a.name.localeCompare(b.name, 'zh-CN') || a.id.localeCompare(b.id),
  );
  const ids = ordered.map((n) => n.id);
  const indexById = new Map(ids.map((id, idx) => [id, idx]));
  const radii = Float64Array.from(ordered, (n) => n.radius);
  const xs = new Float64Array(count);
  const ys = new Float64Array(count);
  const pinnedSet = new Set<string>();

  if (mode === 'force' && pinnedOverrides) {
    for (let i = 0; i < count; i += 1) {
      const ov = pinnedOverrides[ids[i]!];
      if (ov) {
        xs[i] = ov.x;
        ys[i] = ov.y;
        pinnedSet.add(ids[i]!);
      }
    }
  }

  if (mode === 'orbits') {
    const coreIdx: number[] = [];
    const supportIdx: number[] = [];
    const extrasIdx: number[] = [];
    ordered.forEach((n, idx) => {
      if (n.tier === 'CORE') coreIdx.push(idx);
      else if (n.tier === 'SUPPORT') supportIdx.push(idx);
      else extrasIdx.push(idx);
    });

    if (coreIdx.length === 1) {
      xs[coreIdx[0]!] = 0;
      ys[coreIdx[0]!] = 0;
    } else if (coreIdx.length > 1) {
      const coreR = Math.max(58, coreIdx.length * 36);
      coreIdx.forEach((idx, k) => {
        const ang = (k / coreIdx.length) * Math.PI * 2 - Math.PI / 2;
        xs[idx] = Math.cos(ang) * coreR;
        ys[idx] = Math.sin(ang) * coreR;
      });
    }

    const rSupport = Math.max(185, supportIdx.length * 19);
    supportIdx.forEach((idx, k) => {
      const ang = (k / Math.max(1, supportIdx.length)) * Math.PI * 2 - Math.PI / 2;
      xs[idx] = Math.cos(ang) * rSupport;
      ys[idx] = Math.sin(ang) * rSupport;
    });

    const rExtras = Math.max(rSupport + 145, extrasIdx.length * 16);
    extrasIdx.forEach((idx, k) => {
      const ang = (k / Math.max(1, extrasIdx.length)) * Math.PI * 2 - Math.PI / 3;
      xs[idx] = Math.cos(ang) * rExtras;
      ys[idx] = Math.sin(ang) * rExtras;
    });

    resolvePairOverlaps(ids, xs, ys, radii, pinnedSet, 30, 10);
    ids.forEach((id, idx) => positions.set(id, { x: xs[idx]!, y: ys[idx]! }));

    const orbitRings: { radius: number; label: string }[] = [];
    if (supportIdx.length > 0) orbitRings.push({ radius: rSupport, label: '主要配角圈' });
    if (extrasIdx.length > 0) orbitRings.push({ radius: rExtras, label: '外围人物圈' });
    return { positions, orbitRings, axisGuides: false };
  }

  if (mode === 'faction') {
    const groups = new Map<string, number[]>();
    ordered.forEach((n, idx) => {
      const key = n.factionId ?? '__unaffiliated__';
      const list = groups.get(key) ?? [];
      list.push(idx);
      groups.set(key, list);
    });
    const keys = [...groups.keys()];
    const sectorRadius = Math.max(170, keys.length * 52);

    keys.forEach((key, gIdx) => {
      const members = groups.get(key)!;
      const anchorAng = (gIdx / Math.max(1, keys.length)) * Math.PI * 2 - Math.PI / 2;
      const baseDist =
        keys.length === 1 ? 0 : key === '__unaffiliated__' ? sectorRadius * 1.15 : sectorRadius;
      const cx = Math.cos(anchorAng) * baseDist;
      const cy = Math.sin(anchorAng) * baseDist;
      const localStep = Math.max(82, Math.sqrt(members.length) * 52);

      members.forEach((nodeIdx, mIdx) => {
        if (members.length === 1) {
          xs[nodeIdx] = cx;
          ys[nodeIdx] = cy;
        } else {
          const ang = (mIdx / members.length) * Math.PI * 2 + gIdx * 0.4;
          const r = localStep * (0.55 + 0.45 * Math.sqrt((mIdx + 1) / members.length));
          xs[nodeIdx] = cx + Math.cos(ang) * r;
          ys[nodeIdx] = cy + Math.sin(ang) * r;
        }
      });
    });

    resolvePairOverlaps(ids, xs, ys, radii, pinnedSet, 38, 18);
    centerPositions(ids, xs, ys, pinnedSet);
    ids.forEach((id, idx) => positions.set(id, { x: xs[idx]!, y: ys[idx]! }));
    return { positions, orbitRings: [], axisGuides: false };
  }

  if (mode === 'axis') {
    const hubId = ordered[0]?.id ?? '';
    const leftGroup: number[] = [];
    const rightGroup: number[] = [];
    const centerGroup: number[] = [];

    const edgesByNode = new Map<string, Edge2D[]>();
    for (const e of edges) {
      let l1 = edgesByNode.get(e.from);
      if (!l1) {
        l1 = [];
        edgesByNode.set(e.from, l1);
      }
      l1.push(e);
      if (e.to !== e.from) {
        let l2 = edgesByNode.get(e.to);
        if (!l2) {
          l2 = [];
          edgesByNode.set(e.to, l2);
        }
        l2.push(e);
      }
    }

    const negWithHub = new Set<string>();
    const posWithHub = new Set<string>();
    for (const e of edgesByNode.get(hubId) ?? []) {
      const other = e.from === hubId ? e.to : e.from;
      if (!other || other === hubId) continue;
      if (e.tone === 'NEGATIVE') negWithHub.add(other);
      else if (e.tone === 'POSITIVE') posWithHub.add(other);
    }

    ordered.forEach((n, idx) => {
      if (idx === 0 || posWithHub.has(n.id)) {
        leftGroup.push(idx);
      } else if (negWithHub.has(n.id)) {
        rightGroup.push(idx);
      } else {
        // Secondary alignment check via existing right/left links
        let negScore = 0;
        let posScore = 0;
        for (const e of edgesByNode.get(n.id) ?? []) {
          const neighbor = e.from === n.id ? e.to : e.from;
          if (!neighbor || neighbor === n.id) continue;
          if (negWithHub.has(neighbor)) negScore += e.tone === 'POSITIVE' ? 1 : 0;
          if (posWithHub.has(neighbor) || neighbor === hubId)
            posScore += e.tone === 'POSITIVE' ? 1 : 0;
          if (e.tone === 'NEGATIVE') negScore += 1;
        }
        if (negScore > posScore) rightGroup.push(idx);
        else if (posScore > negScore && posScore > 0) leftGroup.push(idx);
        else centerGroup.push(idx);
      }
    });

    const placeColumn = (indices: number[], baseX: number, staggerX: number): void => {
      const span = Math.max(88, 420 / Math.max(1, indices.length));
      const startY = -((indices.length - 1) * span) / 2;
      indices.forEach((idx, k) => {
        const colShift = indices.length > 5 && k % 2 === 1 ? staggerX : 0;
        xs[idx] = baseX + colShift;
        ys[idx] = startY + k * span;
      });
    };

    placeColumn(leftGroup, -260, -86);
    placeColumn(centerGroup, 0, 68);
    placeColumn(rightGroup, 260, 86);

    resolvePairOverlaps(ids, xs, ys, radii, pinnedSet, 34, 14);
    centerPositions(ids, xs, ys, pinnedSet);
    ids.forEach((id, idx) => positions.set(id, { x: xs[idx]!, y: ys[idx]! }));
    return { positions, orbitRings: [], axisGuides: true };
  }

  // Default mode: 'force' (Astrolabe Free Force-Directed with Faction Cohesion & Anti-Overlap)
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i += 1) {
    if (pinnedSet.has(ids[i]!)) continue;
    const r = i === 0 && count > 2 ? 12 : 76 + Math.sqrt(i + 1) * 58 + seededUnit(i + 7) * 24;
    const ang = i * golden;
    xs[i] = Math.cos(ang) * r;
    ys[i] = Math.sin(ang) * r;
  }

  const pairEdges: [number, number][] = [];
  const seenPairs = new Set<string>();
  for (const e of edges) {
    const a = indexById.get(e.from);
    const b = indexById.get(e.to);
    if (a === undefined || b === undefined || a === b) continue;
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    if (seenPairs.has(key)) continue;
    seenPairs.add(key);
    pairEdges.push([a, b]);
  }

  const factionIdsMap = new Map<string, number>();
  const factionIndex = new Int32Array(count);
  for (let i = 0; i < count; i += 1) {
    const fId = ordered[i]!.factionId;
    if (!fId) {
      factionIndex[i] = -1;
    } else {
      let idx = factionIdsMap.get(fId);
      if (idx === undefined) {
        idx = factionIdsMap.size;
        factionIdsMap.set(fId, idx);
      }
      factionIndex[i] = idx;
    }
  }

  const vx = new Float64Array(count);
  const vy = new Float64Array(count);
  const fx = new Float64Array(count);
  const fy = new Float64Array(count);

  for (let iter = 0; iter < 90; iter += 1) {
    fx.fill(0);
    fy.fill(0);

    for (let i = 0; i < count; i += 1) {
      const fA = factionIndex[i]!;
      const rA = radii[i]!;
      const xi = xs[i]!;
      const yi = ys[i]!;
      for (let j = i + 1; j < count; j += 1) {
        let dx = xs[j]! - xi;
        let dy = ys[j]! - yi;
        let distSq = dx * dx + dy * dy;
        let dist: number;
        if (distSq < 1e-4) {
          dx = Math.cos((i + 1) * golden);
          dy = Math.sin((j + 1) * golden);
          dist = 1;
          distSq = 1;
        } else {
          dist = Math.sqrt(distSq);
        }
        const minClear = rA + radii[j]! + 56;
        let repulse = 3800 / (distSq + 240);
        if (dist < minClear) repulse += (minClear - dist) * 0.36;
        // Same-faction gentle cohesion
        if (fA >= 0 && fA === factionIndex[j]!) {
          repulse -= Math.min(2.2, dist * 0.008);
        }
        const nx = dx / dist;
        const ny = dy / dist;
        fx[i]! -= nx * repulse;
        fy[i]! -= ny * repulse;
        fx[j]! += nx * repulse;
        fy[j]! += ny * repulse;
      }
    }

    for (const [a, b] of pairEdges) {
      const dx = xs[b]! - xs[a]!;
      const dy = ys[b]! - ys[a]!;
      const distSq = dx * dx + dy * dy;
      if (distSq < 1e-8) continue;
      const dist = Math.sqrt(distSq);
      const desired = radii[a]! + radii[b]! + 115;
      const pull = (dist - desired) * 0.055;
      const nx = dx / dist;
      const ny = dy / dist;
      fx[a]! += nx * pull;
      fy[a]! += ny * pull;
      fx[b]! -= nx * pull;
      fy[b]! -= ny * pull;
    }

    for (let i = 0; i < count; i += 1) {
      if (pinnedSet.has(ids[i]!)) continue;
      const pullBias = i === 0 ? 0.045 : 0.016;
      fx[i]! -= xs[i]! * pullBias;
      fy[i]! -= ys[i]! * pullBias;
      vx[i] = (vx[i]! + fx[i]!) * 0.72;
      vy[i] = (vy[i]! + fy[i]!) * 0.72;
      xs[i] = xs[i]! + vx[i]!;
      ys[i] = ys[i]! + vy[i]!;
    }
  }

  resolvePairOverlaps(ids, xs, ys, radii, pinnedSet, 38, 16);
  centerPositions(ids, xs, ys, pinnedSet);
  ids.forEach((id, idx) => positions.set(id, { x: xs[idx]!, y: ys[idx]! }));
  return { positions, orbitRings: [], axisGuides: false };
}
