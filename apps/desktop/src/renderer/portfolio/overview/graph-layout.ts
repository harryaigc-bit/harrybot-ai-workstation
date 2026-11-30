import type { CharacterRelationDto } from '@hairuibo/ipc-contracts';

export interface GraphSeedCharacter {
  readonly id: string;
  readonly name: string;
  readonly roleLabel?: string | null;
  readonly defaultStateId?: string | null;
}

export interface GraphNode {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly degree: number;
  readonly roleLabel?: string | null;
  readonly isolated?: boolean;
}

export interface GraphEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly label: string;
  readonly tone: CharacterRelationDto['tone'];
  readonly note: string | null;
  readonly lane: number;
  readonly lanes: number;
}

export interface VisualEdge {
  readonly id: string;
  readonly primary: GraphEdge;
  readonly reciprocal?: GraphEdge;
  readonly edgeIds: readonly string[];
  readonly from: string;
  readonly to: string;
  readonly lane: number;
  readonly lanes: number;
}

export interface Graph {
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
}

export type GraphLayoutMode = 'cluster' | 'force' | 'faction';

export interface NodePositionOverride {
  readonly x: number;
  readonly y: number;
}

export interface FactionHull {
  readonly id: string;
  readonly name: string;
  readonly shortName: string;
  readonly memberCount: number;
  readonly color: string;
  readonly path: string;
  readonly labelX: number;
  readonly labelY: number;
}

export interface ApplyLayoutOptions {
  readonly aspect?: number;
  readonly nodeRadii?: ReadonlyMap<string, number>;
}

const NODE_SPACING = 146;
const GROUP_GAP = 96;

const pairKey = (a: string, b: string): string => JSON.stringify(a < b ? [a, b] : [b, a]);

export function stripFactionParentheses(name: string): string {
  const cleaned = name.replace(/[（(][^）)]*[）)]\s*$/u, '').trim();
  return cleaned || name;
}

export function buildVisualEdges(edges: readonly GraphEdge[]): VisualEdge[] {
  const byPair = new Map<string, GraphEdge[]>();
  for (const edge of edges) {
    const key = pairKey(edge.from, edge.to);
    const list = byPair.get(key) ?? [];
    list.push(edge);
    byPair.set(key, list);
  }

  const out: VisualEdge[] = [];
  for (const group of byPair.values()) {
    const sample = group[0]!;
    const canonA = sample.from < sample.to ? sample.from : sample.to;
    const forward = group.filter((e) => e.from === canonA).sort((a, b) => a.id.localeCompare(b.id));
    const backward = group.filter((e) => e.from !== canonA).sort((a, b) => a.id.localeCompare(b.id));

    const pairedCount = Math.min(forward.length, backward.length);
    const combined: Omit<VisualEdge, 'lane' | 'lanes'>[] = [];
    for (let i = 0; i < pairedCount; i += 1) {
      const p = forward[i]!;
      const r = backward[i]!;
      combined.push({
        id: `${p.id}__${r.id}`,
        primary: p,
        reciprocal: r,
        edgeIds: [p.id, r.id],
        from: p.from,
        to: p.to,
      });
    }
    for (let i = pairedCount; i < forward.length; i += 1) {
      const p = forward[i]!;
      combined.push({
        id: p.id,
        primary: p,
        edgeIds: [p.id],
        from: p.from,
        to: p.to,
      });
    }
    for (let i = pairedCount; i < backward.length; i += 1) {
      const p = backward[i]!;
      combined.push({
        id: p.id,
        primary: p,
        edgeIds: [p.id],
        from: p.from,
        to: p.to,
      });
    }

    const totalLanes = combined.length;
    combined.forEach((item, idx) => {
      out.push({
        ...item,
        lane: idx,
        lanes: totalLanes,
      });
    });
  }

  return out;
}

export function layoutGraph(
  relations: readonly CharacterRelationDto[],
  extraCharacters: readonly GraphSeedCharacter[] = [],
): Graph {
  const names = new Map<string, string>();
  const roleById = new Map<string, string | null>();
  const seedExtras: GraphSeedCharacter[] = [];
  const seenSeed = new Set<string>();
  for (const ch of extraCharacters) {
    if (!ch.id || seenSeed.has(ch.id)) continue;
    seenSeed.add(ch.id);
    if (ch.roleLabel !== undefined) roleById.set(ch.id, ch.roleLabel ?? null);
    seedExtras.push(ch);
  }
  const neighbors = new Map<string, Set<string>>();
  for (const relation of relations) {
    const { fromCharacterId: from, toCharacterId: to } = relation;
    names.set(from, relation.fromName);
    names.set(to, relation.toName);
    if (!neighbors.has(from)) neighbors.set(from, new Set());
    if (!neighbors.has(to)) neighbors.set(to, new Set());
    neighbors.get(from)?.add(to);
    neighbors.get(to)?.add(from);
  }
  const degree = (id: string): number => neighbors.get(id)?.size ?? 0;
  const compare = (a: string, b: string): number =>
    degree(b) - degree(a) ||
    (names.get(a) ?? '').localeCompare(names.get(b) ?? '', 'zh') ||
    a.localeCompare(b);
  const ordered = [...names.keys()].sort(compare);
  const visited = new Set<string>();
  const groups = [];
  for (const id of ordered) {
    if (visited.has(id)) continue;
    visited.add(id);
    const nodes: GraphNode[] = [];
    let layer = [id];
    let radius = 0;
    let depth = 0;
    while (layer.length) {
      const startAngle = layer.length > 2 ? 0.72 : 0;
      layer.forEach((member, index) => {
        const angle =
          (2 * Math.PI * index) / layer.length + startAngle + Math.max(0, depth - 1) * 0.49;
        const role = roleById.get(member);
        nodes.push({
          id: member,
          name: names.get(member) ?? member,
          x: radius * Math.cos(angle),
          y: radius * Math.sin(angle),
          z: depth === 0 ? 0 : NODE_SPACING * 0.64 * Math.cos(angle + depth * 0.87),
          degree: degree(member),
          ...(role !== undefined ? { roleLabel: role } : {}),
        });
      });
      const next: string[] = [];
      for (const member of layer) {
        for (const other of [...(neighbors.get(member) ?? [])].sort(compare)) {
          if (visited.has(other)) continue;
          visited.add(other);
          next.push(other);
        }
      }
      radius = Math.max(
        radius + NODE_SPACING,
        next.length > 1 ? NODE_SPACING / (2 * Math.sin(Math.PI / next.length)) : 0,
      );
      layer = next;
      depth += 1;
    }
    const bounds = graphBounds(nodes);
    groups.push({
      nodes,
      bounds,
      width: bounds.width + GROUP_GAP,
      height: bounds.height + GROUP_GAP,
    });
  }

  // Give unrelated clusters their own space and wrap rows to keep the full graph close to square.
  const rowWidth =
    Math.sqrt(groups.reduce((sum, group) => sum + group.width * group.height, 0)) * 1.35;
  const positions = new Map<string, GraphNode>();
  let left = GROUP_GAP / 2;
  let top = GROUP_GAP / 2;
  let rowHeight = 0;
  for (const { nodes, bounds, width, height } of groups) {
    if (rowHeight && left + width > rowWidth) {
      left = GROUP_GAP / 2;
      top += rowHeight;
      rowHeight = 0;
    }
    for (const node of nodes) {
      positions.set(node.id, {
        ...node,
        x: left + node.x - bounds.left,
        y: top + node.y - bounds.top,
      });
    }
    left += width;
    rowHeight = Math.max(rowHeight, height);
  }

  // Place unlinked seed characters in a tidy grid below linked clusters (or centered if empty).
  const isolatedChars = seedExtras
    .filter((ch) => !positions.has(ch.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh') || a.id.localeCompare(b.id));
  if (isolatedChars.length > 0) {
    const linkedNodes = [...positions.values()];
    const linkedBounds = graphBounds(linkedNodes);
    const cols = Math.min(5, Math.max(2, Math.ceil(Math.sqrt(isolatedChars.length))));
    const isoStep = NODE_SPACING * 0.88;
    const baseLeft =
      linkedNodes.length > 0
        ? Math.max(
            GROUP_GAP / 2,
            linkedBounds.left +
              linkedBounds.width / 2 -
              ((Math.min(cols, isolatedChars.length) - 1) * isoStep) / 2,
          )
        : GROUP_GAP / 2;
    const baseTop =
      linkedNodes.length > 0
        ? linkedBounds.top + linkedBounds.height + GROUP_GAP
        : GROUP_GAP / 2;
    isolatedChars.forEach((ch, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      positions.set(ch.id, {
        id: ch.id,
        name: ch.name,
        x: baseLeft + col * isoStep,
        y: baseTop + row * isoStep,
        z: ((index % 3) - 1) * 34,
        degree: 0,
        roleLabel: ch.roleLabel ?? null,
        isolated: true,
      });
    });
  }

  const pairs = new Map<string, string[]>();
  for (const relation of relations) {
    const key = pairKey(relation.fromCharacterId, relation.toCharacterId);
    const pair = pairs.get(key) ?? [];
    pair.push(relation.id);
    pairs.set(key, pair);
  }
  for (const pair of pairs.values()) pair.sort();
  const edges = relations.map((relation): GraphEdge => {
    const pair = pairs.get(pairKey(relation.fromCharacterId, relation.toCharacterId));
    return {
      id: relation.id,
      from: relation.fromCharacterId,
      to: relation.toCharacterId,
      label: relation.label,
      tone: relation.tone,
      note: relation.note,
      lane: pair?.indexOf(relation.id) ?? 0,
      lanes: pair?.length ?? 1,
    };
  });
  const sortedNodes = [...positions.values()].sort(
    (a, b) =>
      Number(Boolean(a.isolated)) - Number(Boolean(b.isolated)) ||
      compare(a.id, b.id),
  );
  return { nodes: sortedNodes, edges };
}

function resolveNodeOverlaps(
  items: { id: string; x: number; y: number }[],
  nodeRadii: ReadonlyMap<string, number> | undefined,
  rounds: number,
): void {
  if (items.length < 2) return;
  for (let pass = 0; pass < rounds; pass += 1) {
    let moved = false;
    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i]!;
        const b = items[j]!;
        const rA = nodeRadii?.get(a.id) ?? 22;
        const rB = nodeRadii?.get(b.id) ?? 22;
        // Minimum clearance includes the bottom name label footprint.
        const minDx = rA + rB + 46;
        const minDy = rA + rB + 48;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const absDx = Math.abs(dx);
        const absDy = Math.abs(dy);
        if (absDx >= minDx || absDy >= minDy) continue;
        moved = true;
        if (absDx < 0.01 && absDy < 0.01) {
          const shift = minDx * 0.52;
          a.x -= shift;
          b.x += shift;
          continue;
        }
        const ox = (minDx - absDx) / minDx;
        const oy = (minDy - absDy) / minDy;
        if (ox < oy) {
          const pushX = ((minDx - absDx) * 0.54) * (dx >= 0 ? 1 : -1);
          a.x -= pushX;
          b.x += pushX;
        } else {
          const pushY = ((minDy - absDy) * 0.54) * (dy >= 0 ? 1 : -1);
          a.y -= pushY;
          b.y += pushY;
        }
      }
    }
    if (!moved) break;
  }
}

export function applyGraphLayout(
  graph: Graph,
  mode: GraphLayoutMode,
  factionsByNode?: ReadonlyMap<string, readonly { readonly id: string; readonly name: string }[]>,
  pinnedPositions?: Readonly<Record<string, NodePositionOverride>>,
  options?: ApplyLayoutOptions,
): Graph {
  if (graph.nodes.length === 0) return graph;
  const aspect = Math.max(1.0, Math.min(2.6, options?.aspect ?? 1.85));
  const nodeRadii = options?.nodeRadii;
  let nodes: GraphNode[] = [...graph.nodes];

  if (mode === 'cluster' && nodes.length > 2) {
    const bounds = graphBounds(nodes);
    const centerX = bounds.left + bounds.width / 2;
    const xScale = Math.min(1.88, Math.max(1.15, aspect * 0.92));
    const mutable = nodes.map((n) => ({
      id: n.id,
      node: n,
      x: centerX + (n.x - centerX) * xScale,
      y: n.y,
    }));
    resolveNodeOverlaps(mutable, nodeRadii, 24);
    const minX = Math.min(...mutable.map((s) => s.x));
    const minY = Math.min(...mutable.map((s) => s.y));
    const shiftX = GROUP_GAP / 2 - minX;
    const shiftY = GROUP_GAP / 2 - minY;
    nodes = mutable.map((s) => ({
      ...s.node,
      x: s.x + shiftX,
      y: s.y + shiftY,
    }));
  } else if (mode === 'force' && nodes.length > 1) {
    const state = nodes.map((n) => ({
      id: n.id,
      node: n,
      x: n.x,
      y: n.y,
    }));
    const indexById = new Map(state.map((s, i) => [s.id, i]));
    const springPairs = new Set<string>();
    for (const e of graph.edges) {
      if (e.from !== e.to) springPairs.add(pairKey(e.from, e.to));
    }
    const edgeIndices: [number, number][] = [];
    for (const key of springPairs) {
      const [a, b] = JSON.parse(key) as [string, string];
      const ia = indexById.get(a);
      const ib = indexById.get(b);
      if (ia !== undefined && ib !== undefined) edgeIndices.push([ia, ib]);
    }

    const cx0 = state.reduce((sum, s) => sum + s.x, 0) / state.length;
    const cy0 = state.reduce((sum, s) => sum + s.y, 0) / state.length;
    const repulseK = NODE_SPACING * NODE_SPACING * 1.9;
    const desiredEdge = NODE_SPACING * 1.25;
    const gravityY = 0.032;
    const gravityX = gravityY / Math.max(1.15, aspect);

    for (let iter = 0; iter < 120; iter += 1) {
      const fx = new Float64Array(state.length);
      const fy = new Float64Array(state.length);
      for (let i = 0; i < state.length; i += 1) {
        const si = state[i]!;
        fx[i]! += (cx0 - si.x) * gravityX;
        fy[i]! += (cy0 - si.y) * gravityY;
        for (let j = i + 1; j < state.length; j += 1) {
          const sj = state[j]!;
          const dx = si.x - sj.x;
          const dy = si.y - sj.y;
          const dist = Math.hypot(dx, dy) || 1;
          if (dist > NODE_SPACING * 3.4) continue;
          const push = repulseK / (dist * dist + 160);
          const ux = dx / dist;
          const uy = dy / dist;
          fx[i]! += ux * push;
          fy[i]! += uy * push;
          fx[j]! -= ux * push;
          fy[j]! -= uy * push;
        }
      }
      for (const [ia, ib] of edgeIndices) {
        const dx = state[ib]!.x - state[ia]!.x;
        const dy = state[ib]!.y - state[ia]!.y;
        const dist = Math.hypot(dx, dy) || 1;
        const pull = (dist - desiredEdge) * 0.13;
        const ux = dx / dist;
        const uy = dy / dist;
        fx[ia]! += ux * pull;
        fy[ia]! += uy * pull;
        fx[ib]! -= ux * pull;
        fy[ib]! -= uy * pull;
      }
      const stepScale = 0.28 * (1 - iter / 140);
      for (let i = 0; i < state.length; i += 1) {
        const item = state[i]!;
        const clamp = 30;
        item.x += Math.max(-clamp, Math.min(clamp, fx[i]! * stepScale));
        item.y += Math.max(-clamp, Math.min(clamp, fy[i]! * stepScale));
      }
    }

    resolveNodeOverlaps(state, nodeRadii, 45);

    const minX = Math.min(...state.map((s) => s.x));
    const minY = Math.min(...state.map((s) => s.y));
    const shiftX = GROUP_GAP / 2 - minX;
    const shiftY = GROUP_GAP / 2 - minY;
    nodes = state.map((s) => ({
      ...s.node,
      x: s.x + shiftX,
      y: s.y + shiftY,
    }));
  } else if (mode === 'faction') {
    const buckets = new Map<string, { name: string; members: GraphNode[] }>();
    for (const node of nodes) {
      const primary = factionsByNode?.get(node.id)?.[0];
      const key = primary ? primary.id : '__unaffiliated__';
      const name = primary ? primary.name : '未分配阵营';
      const bucket = buckets.get(key) ?? { name, members: [] };
      bucket.members.push(node);
      buckets.set(key, bucket);
    }
    const orderedBuckets = [...buckets.entries()].sort((a, b) => {
      if (a[0] === '__unaffiliated__') return 1;
      if (b[0] === '__unaffiliated__') return -1;
      return b[1].members.length - a[1].members.length || a[1].name.localeCompare(b[1].name, 'zh');
    });
    const placedBuckets = orderedBuckets.map(([, bucket]) => {
      const sorted = [...bucket.members].sort(
        (a, b) =>
          b.degree - a.degree || a.name.localeCompare(b.name, 'zh') || a.id.localeCompare(b.id),
      );
      const localNodes: GraphNode[] = [];
      if (sorted.length === 1) {
        localNodes.push({ ...sorted[0]!, x: 0, y: 0 });
      } else {
        const r = Math.max(
          NODE_SPACING * 0.9,
          NODE_SPACING / (2 * Math.sin(Math.PI / sorted.length)),
        );
        sorted.forEach((n, i) => {
          const angle = (2 * Math.PI * i) / sorted.length - Math.PI / 2;
          localNodes.push({
            ...n,
            x: r * Math.cos(angle),
            y: r * Math.sin(angle),
            z: r * 0.52 * Math.cos(angle + 0.65),
          });
        });
      }
      const mutable = localNodes.map((n) => ({ id: n.id, node: n, x: n.x, y: n.y }));
      resolveNodeOverlaps(mutable, nodeRadii, 18);
      const spacedNodes = mutable.map((m) => ({ ...m.node, x: m.x, y: m.y }));
      const b = graphBounds(spacedNodes);
      return {
        nodes: spacedNodes,
        bounds: b,
        width: b.width + GROUP_GAP * 1.25,
        height: b.height + GROUP_GAP * 1.25,
      };
    });
    const totalArea = placedBuckets.reduce((sum, g) => sum + g.width * g.height, 0);
    const targetRowWidth = Math.sqrt(totalArea * Math.max(1.1, aspect)) * 1.22;
    let left = GROUP_GAP / 2;
    let top = GROUP_GAP / 2;
    let rowHeight = 0;
    const nextNodes: GraphNode[] = [];
    for (const g of placedBuckets) {
      if (rowHeight && left + g.width > targetRowWidth) {
        left = GROUP_GAP / 2;
        top += rowHeight;
        rowHeight = 0;
      }
      for (const n of g.nodes) {
        nextNodes.push({
          ...n,
          x: left + n.x - g.bounds.left,
          y: top + n.y - g.bounds.top,
        });
      }
      left += g.width;
      rowHeight = Math.max(rowHeight, g.height);
    }
    nodes = nextNodes;
  }

  if (pinnedPositions && Object.keys(pinnedPositions).length > 0) {
    nodes = nodes.map((node) => {
      const pin = pinnedPositions[node.id];
      return pin ? { ...node, x: pin.x, y: pin.y } : node;
    });
  }

  return { nodes, edges: graph.edges };
}

export function computeNeighborhood(
  edges: readonly GraphEdge[],
  rootId: string,
  maxHops: 1 | 2,
): {
  readonly nodeIds: Set<string>;
  readonly edgeIds: Set<string>;
  readonly hopByNode: Map<string, number>;
} {
  const hopByNode = new Map<string, number>([[rootId, 0]]);
  const queue: string[] = [rootId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    const dist = hopByNode.get(current) ?? 0;
    if (dist >= maxHops) continue;
    for (const edge of edges) {
      const other = edge.from === current ? edge.to : edge.to === current ? edge.from : null;
      if (!other || hopByNode.has(other)) continue;
      hopByNode.set(other, dist + 1);
      queue.push(other);
    }
  }
  const nodeIds = new Set(hopByNode.keys());
  const edgeIds = new Set<string>();
  for (const edge of edges) {
    const dFrom = hopByNode.get(edge.from);
    const dTo = hopByNode.get(edge.to);
    if (dFrom === undefined || dTo === undefined) continue;
    if (maxHops === 1 ? dFrom === 0 || dTo === 0 : Math.min(dFrom, dTo) <= 1) {
      edgeIds.add(edge.id);
    }
  }
  return { nodeIds, edgeIds, hopByNode };
}

function convexHull(points: readonly { x: number; y: number }[]): { x: number; y: number }[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length <= 2) return sorted;
  const cross = (
    o: { x: number; y: number },
    a: { x: number; y: number },
    b: { x: number; y: number },
  ): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: { x: number; y: number }[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0)
      lower.pop();
    lower.push(p);
  }
  const upper: { x: number; y: number }[] = [];
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const p = sorted[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0)
      upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

function smoothClosedPath(hull: readonly { x: number; y: number }[]): string {
  if (hull.length < 3) return '';
  const mids = hull.map((p, i) => {
    const next = hull[(i + 1) % hull.length]!;
    return { x: (p.x + next.x) / 2, y: (p.y + next.y) / 2 };
  });
  const start = mids[mids.length - 1]!;
  const segs = [`M ${start.x.toFixed(1)} ${start.y.toFixed(1)}`];
  for (let i = 0; i < hull.length; i += 1) {
    const corner = hull[i]!;
    const mid = mids[i]!;
    segs.push(`Q ${corner.x.toFixed(1)} ${corner.y.toFixed(1)} ${mid.x.toFixed(1)} ${mid.y.toFixed(1)}`);
  }
  segs.push('Z');
  return segs.join(' ');
}

interface Pt {
  readonly x: number;
  readonly y: number;
}

function chaikinClosed(pts: readonly Pt[], rounds = 2): Pt[] {
  let cur = [...pts];
  for (let r = 0; r < rounds; r += 1) {
    if (cur.length < 3) break;
    const next: Pt[] = [];
    for (let i = 0; i < cur.length; i += 1) {
      const a = cur[i]!;
      const b = cur[(i + 1) % cur.length]!;
      next.push({ x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y });
      next.push({ x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y });
    }
    cur = next;
  }
  return cur;
}

function extractMarchingLoops(
  field: Float64Array,
  cols: number,
  rows: number,
  originX: number,
  originY: number,
  step: number,
  iso: number,
): Pt[][] {
  const segs: [Pt, Pt][] = [];
  const interp = (a: Pt, va: number, b: Pt, vb: number): Pt => {
    const denom = vb - va;
    if (Math.abs(denom) < 1e-6) return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const t = Math.max(0.05, Math.min(0.95, (iso - va) / denom));
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  };

  for (let r = 0; r < rows - 1; r += 1) {
    for (let c = 0; c < cols - 1; c += 1) {
      const v0 = field[r * cols + c]!;
      const v1 = field[r * cols + c + 1]!;
      const v2 = field[(r + 1) * cols + c + 1]!;
      const v3 = field[(r + 1) * cols + c]!;
      const idx =
        (v0 >= iso ? 8 : 0) | (v1 >= iso ? 4 : 0) | (v2 >= iso ? 2 : 0) | (v3 >= iso ? 1 : 0);
      if (idx === 0 || idx === 15) continue;
      const x0 = originX + c * step;
      const y0 = originY + r * step;
      const p0: Pt = { x: x0, y: y0 };
      const p1: Pt = { x: x0 + step, y: y0 };
      const p2: Pt = { x: x0 + step, y: y0 + step };
      const p3: Pt = { x: x0, y: y0 + step };
      const top = interp(p0, v0, p1, v1);
      const right = interp(p1, v1, p2, v2);
      const bottom = interp(p3, v3, p2, v2);
      const left = interp(p0, v0, p3, v3);

      switch (idx) {
        case 1:
        case 14:
          segs.push([left, bottom]);
          break;
        case 2:
        case 13:
          segs.push([bottom, right]);
          break;
        case 3:
        case 12:
          segs.push([left, right]);
          break;
        case 4:
        case 11:
          segs.push([top, right]);
          break;
        case 6:
        case 9:
          segs.push([top, bottom]);
          break;
        case 7:
        case 8:
          segs.push([top, left]);
          break;
        case 5: {
          const avg = (v0 + v1 + v2 + v3) / 4;
          if (avg >= iso) {
            segs.push([top, left], [bottom, right]);
          } else {
            segs.push([top, right], [left, bottom]);
          }
          break;
        }
        case 10: {
          const avg = (v0 + v1 + v2 + v3) / 4;
          if (avg >= iso) {
            segs.push([top, right], [left, bottom]);
          } else {
            segs.push([top, left], [bottom, right]);
          }
          break;
        }
      }
    }
  }

  if (segs.length === 0) return [];
  const keyOf = (p: Pt): string => `${Math.round(p.x * 20)},${Math.round(p.y * 20)}`;
  const adj = new Map<string, number[]>();
  segs.forEach(([a, b], i) => {
    const ka = keyOf(a);
    const kb = keyOf(b);
    const la = adj.get(ka) ?? [];
    la.push(i);
    adj.set(ka, la);
    const lb = adj.get(kb) ?? [];
    lb.push(i);
    adj.set(kb, lb);
  });

  const used = new Uint8Array(segs.length);
  const loops: Pt[][] = [];
  for (let i = 0; i < segs.length; i += 1) {
    if (used[i]) continue;
    used[i] = 1;
    const [sA, sB] = segs[i]!;
    const chain: Pt[] = [sA, sB];
    let head = sB;
    const startKey = keyOf(sA);
    let safety = segs.length + 2;
    while (safety-- > 0) {
      const k = keyOf(head);
      if (k === startKey) break;
      const candidates = adj.get(k);
      if (!candidates) break;
      let nextSeg = -1;
      for (const cand of candidates) {
        if (!used[cand]) {
          nextSeg = cand;
          break;
        }
      }
      if (nextSeg === -1) break;
      used[nextSeg] = 1;
      const [nA, nB] = segs[nextSeg]!;
      head = keyOf(nA) === k ? nB : nA;
      chain.push(head);
    }
    if (chain.length >= 4) {
      // Remove duplicate closing point if identical to start.
      if (keyOf(chain[0]!) === keyOf(chain[chain.length - 1]!)) chain.pop();
      if (chain.length >= 3) loops.push(chain);
    }
  }
  return loops;
}

function loopAreaBounds(loop: readonly Pt[]): {
  area: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  topX: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of loop) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const topPts = loop.filter((p) => p.y <= minY + 18);
  const topX =
    topPts.length > 0
      ? topPts.reduce((s, p) => s + p.x, 0) / topPts.length
      : (minX + maxX) / 2;
  return { area: Math.max(1, (maxX - minX) * (maxY - minY)), minX, maxX, minY, maxY, topX };
}

export function computeFactionHulls(
  nodes: readonly {
    readonly id: string;
    readonly x: number;
    readonly y: number;
    readonly scale: number;
    readonly radius?: number;
  }[],
  factionsByNode: ReadonlyMap<
    string,
    readonly { readonly id: string; readonly name: string; readonly color: string }[]
  >,
): FactionHull[] {
  const byFaction = new Map<
    string,
    {
      name: string;
      color: string;
      memberIds: Set<string>;
      members: typeof nodes[number][];
    }
  >();

  for (const node of nodes) {
    const list = factionsByNode.get(node.id);
    if (!list || list.length === 0) continue;
    for (const faction of list) {
      const item = byFaction.get(faction.id) ?? {
        name: faction.name,
        color: faction.color,
        memberIds: new Set<string>(),
        members: [],
      };
      if (!item.memberIds.has(node.id)) {
        item.memberIds.add(node.id);
        item.members.push(node);
      }
      byFaction.set(faction.id, item);
    }
  }

  const hulls: FactionHull[] = [];
  for (const [id, entry] of byFaction) {
    if (entry.members.length < 2) continue;

    const nonMembers = nodes.filter((n) => !entry.memberIds.has(n.id));
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const m of entry.members) {
      const pad = (m.radius ?? 24) * m.scale + 48;
      minX = Math.min(minX, m.x - pad);
      maxX = Math.max(maxX, m.x + pad);
      minY = Math.min(minY, m.y - pad);
      maxY = Math.max(maxY, m.y + pad);
    }

    const w = maxX - minX;
    const h = maxY - minY;
    const step = Math.max(10, Math.min(14, Math.ceil(Math.max(w, h) / 46)));
    const cols = Math.max(4, Math.ceil(w / step) + 1);
    const rows = Math.max(4, Math.ceil(h / step) + 1);
    const field = new Float64Array(cols * rows);
    const iso = 0.42;

    for (let r = 0; r < rows; r += 1) {
      const py = minY + r * step;
      for (let c = 0; c < cols; c += 1) {
        const px = minX + c * step;
        let val = 0;
        for (const m of entry.members) {
          const sigma = ((m.radius ?? 22) + 14) * m.scale;
          const dx = px - m.x;
          const dy = py - m.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < sigma * sigma * 9) {
            val += Math.exp(-d2 / (2 * sigma * sigma));
          }
        }
        for (const o of nonMembers) {
          const sigmaO = ((o.radius ?? 22) + 16) * o.scale;
          const dx = px - o.x;
          const dy = py - o.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < sigmaO * sigmaO * 7) {
            val -= 1.35 * Math.exp(-d2 / (2 * sigmaO * sigmaO));
          }
        }
        field[r * cols + c] = val;
      }
    }

    const loops = extractMarchingLoops(field, cols, rows, minX, minY, step, iso);
    let path = '';
    let primaryMeta: ReturnType<typeof loopAreaBounds> | null = null;

    if (loops.length > 0) {
      const renderedLoops: string[] = [];
      for (const loop of loops) {
        const meta = loopAreaBounds(loop);
        if (meta.area < 280) continue;
        if (!primaryMeta || meta.area > primaryMeta.area) primaryMeta = meta;
        const smoothed = chaikinClosed(loop, 2);
        const d = smoothed
          .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
          .join(' ');
        renderedLoops.push(`${d} Z`);
      }
      path = renderedLoops.join(' ');
    }

    if (!path || !primaryMeta) {
      const fallbackPts: Pt[] = [];
      for (const m of entry.members) {
        const pad = ((m.radius ?? 22) + 18) * m.scale;
        for (let k = 0; k < 8; k += 1) {
          const angle = (Math.PI * 2 * k) / 8;
          fallbackPts.push({ x: m.x + pad * Math.cos(angle), y: m.y + pad * Math.sin(angle) });
        }
      }
      const hull = convexHull(fallbackPts);
      path = smoothClosedPath(hull);
      if (!path) continue;
      primaryMeta = loopAreaBounds(hull);
    }

    const shortName = stripFactionParentheses(entry.name);
    const pillHalfW = Math.min(110, Math.max(44, shortName.length * 6.5 + 16));
    const pillHalfH = 13;

    const collidesWithNode = (lx: number, ly: number): boolean =>
      nodes.some((n) => {
        const r = (n.radius ?? 22) * n.scale;
        // Check overlap with node circle and bottom name label region.
        const hitsCircle =
          Math.abs(lx - n.x) < pillHalfW + r + 4 && Math.abs(ly - n.y) < pillHalfH + r + 4;
        const labelCenterY = n.y + (r + 6) + 10;
        const hitsLabel =
          Math.abs(lx - n.x) < pillHalfW + 38 && Math.abs(ly - labelCenterY) < pillHalfH + 10;
        return hitsCircle || hitsLabel;
      });

    const candidates: readonly [number, number][] = [
      [primaryMeta.topX, primaryMeta.minY - 14],
      [primaryMeta.topX, primaryMeta.minY - 30],
      [primaryMeta.minX + pillHalfW * 0.5, primaryMeta.minY - 12],
      [primaryMeta.maxX - pillHalfW * 0.5, primaryMeta.minY - 12],
      [(primaryMeta.minX + primaryMeta.maxX) / 2, primaryMeta.maxY + 20],
    ];
    let labelX = candidates[0]![0];
    let labelY = candidates[0]![1];
    for (const [cx, cy] of candidates) {
      if (!collidesWithNode(cx, cy)) {
        labelX = cx;
        labelY = cy;
        break;
      }
    }

    hulls.push({
      id,
      name: entry.name,
      shortName,
      memberCount: entry.members.length,
      color: entry.color,
      path,
      labelX,
      labelY,
    });
  }
  return hulls;
}

export function graphBounds(nodes: readonly GraphNode[]): {
  left: number;
  top: number;
  width: number;
  height: number;
} {
  const first = nodes[0];
  if (!first) return { left: 0, top: 0, width: 0, height: 0 };
  let { x: left, y: top } = first;
  let right = left;
  let bottom = top;
  for (const { x, y } of nodes) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  return { left, top, width: right - left, height: bottom - top };
}

export function matches(query: string, ...texts: readonly string[]): boolean {
  const needle = query.trim().toLocaleLowerCase();
  return needle === '' || texts.some((text) => text.toLocaleLowerCase().includes(needle));
}
