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
  readonly color: string;
  readonly path: string;
  readonly labelX: number;
  readonly labelY: number;
}

const NODE_SPACING = 146;
const GROUP_GAP = 96;

const pairKey = (a: string, b: string): string => JSON.stringify(a < b ? [a, b] : [b, a]);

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
      linkedNodes.length > 0 ? linkedBounds.top + linkedBounds.height + GROUP_GAP : GROUP_GAP / 2;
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
    (a, b) => Number(Boolean(a.isolated)) - Number(Boolean(b.isolated)) || compare(a.id, b.id),
  );
  return { nodes: sortedNodes, edges };
}

export function applyGraphLayout(
  graph: Graph,
  mode: GraphLayoutMode,
  factionsByNode?: ReadonlyMap<string, readonly { readonly id: string; readonly name: string }[]>,
  pinnedPositions?: Readonly<Record<string, NodePositionOverride>>,
): Graph {
  if (graph.nodes.length === 0) return graph;
  let nodes: GraphNode[] = [...graph.nodes];

  if (mode === 'force' && nodes.length > 1) {
    const state = nodes.map((n) => ({
      node: n,
      x: n.x,
      y: n.y,
      vx: 0,
      vy: 0,
    }));
    const indexById = new Map(state.map((s, i) => [s.node.id, i]));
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

    const repulseK = NODE_SPACING * NODE_SPACING * 1.15;
    const desiredEdge = NODE_SPACING * 1.05;
    for (let iter = 0; iter < 80; iter += 1) {
      const fx = new Float64Array(state.length);
      const fy = new Float64Array(state.length);
      for (let i = 0; i < state.length; i += 1) {
        for (let j = i + 1; j < state.length; j += 1) {
          const dx = state[i]!.x - state[j]!.x;
          const dy = state[i]!.y - state[j]!.y;
          const dist = Math.hypot(dx, dy) || 1;
          if (dist > NODE_SPACING * 2.7) continue;
          const push = repulseK / (dist * dist + 140);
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
        const pull = (dist - desiredEdge) * 0.14;
        const ux = dx / dist;
        const uy = dy / dist;
        fx[ia]! += ux * pull;
        fy[ia]! += uy * pull;
        fx[ib]! -= ux * pull;
        fy[ib]! -= uy * pull;
      }
      const stepScale = 0.25 * (1 - iter / 110);
      for (let i = 0; i < state.length; i += 1) {
        const item = state[i]!;
        const clamp = 28;
        const dx = Math.max(-clamp, Math.min(clamp, fx[i]! * stepScale));
        const dy = Math.max(-clamp, Math.min(clamp, fy[i]! * stepScale));
        item.x += dx;
        item.y += dy;
      }
    }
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
          NODE_SPACING * 0.85,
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
      const b = graphBounds(localNodes);
      return {
        nodes: localNodes,
        bounds: b,
        width: b.width + GROUP_GAP * 1.15,
        height: b.height + GROUP_GAP * 1.15,
      };
    });
    const targetRowWidth =
      Math.sqrt(placedBuckets.reduce((sum, g) => sum + g.width * g.height, 0)) * 1.35;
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
    segs.push(
      `Q ${corner.x.toFixed(1)} ${corner.y.toFixed(1)} ${mid.x.toFixed(1)} ${mid.y.toFixed(1)}`,
    );
  }
  segs.push('Z');
  return segs.join(' ');
}

export function computeFactionHulls(
  nodes: readonly {
    readonly id: string;
    readonly x: number;
    readonly y: number;
    readonly scale: number;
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
      pts: { x: number; y: number }[];
      count: number;
    }
  >();
  for (const node of nodes) {
    const list = factionsByNode.get(node.id);
    if (!list || list.length === 0) continue;
    list.forEach((faction, idx) => {
      const item = byFaction.get(faction.id) ?? {
        name: faction.name,
        color: faction.color,
        pts: [],
        count: 0,
      };
      item.count += 1;
      const pad = (38 + idx * 6) * node.scale;
      for (let k = 0; k < 8; k += 1) {
        const angle = (Math.PI * 2 * k) / 8;
        item.pts.push({
          x: node.x + pad * Math.cos(angle),
          y: node.y + pad * Math.sin(angle),
        });
      }
      byFaction.set(faction.id, item);
    });
  }
  const hulls: FactionHull[] = [];
  for (const [id, entry] of byFaction) {
    if (entry.count < 2) continue;
    const hull = convexHull(entry.pts);
    const path = smoothClosedPath(hull);
    if (!path) continue;
    const minY = Math.min(...hull.map((p) => p.y));
    const avgX = hull.reduce((sum, p) => sum + p.x, 0) / hull.length;
    hulls.push({
      id,
      name: entry.name,
      color: entry.color,
      path,
      labelX: avgX,
      labelY: minY - 10,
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
