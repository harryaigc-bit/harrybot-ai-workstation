import { describe, expect, it } from 'vitest';
import {
  effectiveNodeScreenRadius,
  effectiveNodeWorldRadius,
  hitTestEdge2D,
  placeEdgeLabel2D,
  prepareEdgeGroups2D,
  routeEdges2D,
  routePreparedEdges2D,
  semanticNodeScale,
  SpatialLabelGrid2D,
} from './edge-router-2d';
import { computeFactionHulls2D } from './hull-renderer-2d';
import { computeLayout2D, radiusForTier2D, type Edge2D, type Node2D } from './layout-modes-2d';

function makeNodes(): Node2D[] {
  return [
    {
      id: 'hero',
      name: '纪朔',
      roleLabel: '男主',
      degree: 5,
      tier: 'CORE',
      radius: 34,
      factionId: 'f1',
      factionName: '潜伏组',
      factionColor: '#3b82f6',
      avatarUrl: null,
      isolated: false,
    },
    {
      id: 'ally',
      name: '林晚',
      roleLabel: '女主',
      degree: 3,
      tier: 'SUPPORT',
      radius: 25,
      factionId: 'f1',
      factionName: '潜伏组',
      factionColor: '#3b82f6',
      avatarUrl: null,
      isolated: false,
    },
    {
      id: 'rival',
      name: '无妄',
      roleLabel: '反派',
      degree: 3,
      tier: 'SUPPORT',
      radius: 25,
      factionId: 'f2',
      factionName: '暗影殿',
      factionColor: '#ef4444',
      avatarUrl: null,
      isolated: false,
    },
    {
      id: 'extra',
      name: '掌柜',
      roleLabel: null,
      degree: 0,
      tier: 'EXTRAS',
      radius: 19,
      factionId: null,
      factionName: null,
      factionColor: null,
      avatarUrl: null,
      isolated: true,
    },
  ];
}

function makeEdges(): Edge2D[] {
  return [
    {
      id: 'e1',
      from: 'hero',
      to: 'ally',
      label: '暗中保护',
      tone: 'POSITIVE',
      note: null,
      edgeIds: ['e1'],
    },
    {
      id: 'e2',
      from: 'ally',
      to: 'hero',
      label: '生死相托',
      tone: 'POSITIVE',
      note: null,
      edgeIds: ['e2'],
    },
    {
      id: 'e3',
      from: 'hero',
      to: 'rival',
      label: '宿敌追杀',
      tone: 'NEGATIVE',
      note: null,
      edgeIds: ['e3'],
    },
  ];
}

describe('relation-graph-2d layout & smart edge router', () => {
  it.each(['force', 'orbits', 'faction', 'axis'] as const)(
    'produces non-overlapping positions in %s mode',
    (mode) => {
      const nodes = makeNodes();
      const edges = makeEdges();
      const res = computeLayout2D(nodes, edges, mode);
      expect(res.positions.size).toBe(nodes.length);

      for (let i = 0; i < nodes.length; i += 1) {
        const a = nodes[i]!;
        const pa = res.positions.get(a.id)!;
        for (let j = i + 1; j < nodes.length; j += 1) {
          const b = nodes[j]!;
          const pb = res.positions.get(b.id)!;
          const dist = Math.hypot(pa.x - pb.x, pa.y - pb.y);
          expect(dist).toBeGreaterThan(a.radius + b.radius + 10);
        }
      }

      if (mode === 'orbits') {
        expect(res.orbitRings.length).toBeGreaterThanOrEqual(2);
        const coreR = Math.hypot(res.positions.get('hero')!.x, res.positions.get('hero')!.y);
        const extraR = Math.hypot(res.positions.get('extra')!.x, res.positions.get('extra')!.y);
        expect(coreR).toBeLessThan(extraR);
      }

      if (mode === 'axis') {
        expect(res.axisGuides).toBe(true);
        expect(res.positions.get('hero')!.x).toBeLessThan(res.positions.get('rival')!.x);
      }
    },
  );

  it('splits bidirectional edges onto distinct parallel Bezier curves and builds faction hulls', () => {
    const nodes = makeNodes();
    const edges = makeEdges();
    const layout = computeLayout2D(nodes, edges, 'force');
    const nodesById = new Map(nodes.map((n) => [n.id, n]));
    const routed = routeEdges2D(edges, layout.positions, nodesById);
    expect(routed).toHaveLength(3);

    const e1 = routed.find((r) => r.edge.id === 'e1')!;
    const e2 = routed.find((r) => r.edge.id === 'e2')!;
    expect(e1.isCovert).toBe(true);
    expect(Math.hypot(e1.cp.x - e2.cp.x, e1.cp.y - e2.cp.y)).toBeGreaterThan(20);

    const hulls = computeFactionHulls2D(nodes, layout.positions);
    expect(hulls).toHaveLength(1);
    expect(hulls[0]?.factionName).toBe('潜伏组');
  });

  it('uses compact tier radii and sublinear semantic zoom scaling so zoom-in widens spacing cleanly', () => {
    expect(radiusForTier2D('CORE')).toBe(26);
    expect(radiusForTier2D('SUPPORT')).toBe(21);
    expect(radiusForTier2D('EXTRAS')).toBe(17);

    expect(semanticNodeScale(1.0)).toBe(1);
    expect(effectiveNodeScreenRadius(26, 1.0)).toBe(26);

    // At 400% zoom, screen radius is capped at <= 1.32x so world radius shrinks cleanly while spacing opens 4x
    const scale4x = semanticNodeScale(4.0);
    expect(scale4x).toBeLessThanOrEqual(1.32);
    expect(scale4x).toBeGreaterThan(1.0);
    expect(effectiveNodeScreenRadius(26, 4.0)).toBeLessThanOrEqual(26 * 1.32 + 1e-6);
    expect(effectiveNodeWorldRadius(26, 4.0)).toBeLessThan(26 * 0.4);

    // Zooming out to 35% gently scales down without dropping below 0.72x
    const scaleOut = semanticNodeScale(0.35);
    expect(scaleOut).toBeGreaterThanOrEqual(0.72);
    expect(scaleOut).toBeLessThan(1.0);
    expect(semanticNodeScale(0.1)).toBe(0.72);
  });

  it('merges identical reciprocal labels into bidirectional arcs and places labels around obstacles', () => {
    const nodes = makeNodes();
    const edges: Edge2D[] = [
      {
        id: 'r1',
        from: 'hero',
        to: 'ally',
        label: '挚友',
        tone: 'POSITIVE',
        note: null,
        edgeIds: ['r1'],
      },
      {
        id: 'r2',
        from: 'ally',
        to: 'hero',
        label: '挚友',
        tone: 'POSITIVE',
        note: null,
        edgeIds: ['r2'],
      },
      {
        id: 'r3',
        from: 'hero',
        to: 'rival',
        label: '宿敌',
        tone: 'NEGATIVE',
        note: null,
        edgeIds: ['r3'],
      },
    ];
    const layout = computeLayout2D(nodes, edges, 'force');
    const nodesById = new Map(nodes.map((n) => [n.id, n]));
    const routed = routeEdges2D(edges, layout.positions, nodesById);
    expect(routed).toHaveLength(2);
    const bi = routed.find((r) => r.bidirectional);
    expect(bi?.displayLabel).toBe('挚友 ⇄');
    expect([...(bi?.edge.edgeIds ?? [])].sort()).toEqual(['r1', 'r2']);

    const occupied = [{ x: bi!.mid.x, y: bi!.mid.y, w: 80, h: 24, isNodeBox: true }];
    const placed = placeEdgeLabel2D(bi!, (x, y) => ({ x, y }), 64, 21, occupied, true);
    expect(placed).not.toBeNull();
  });

  it('produces identical geometry via prepared edge groups, supports spatial grid label placement, and hits curves accurately', () => {
    const nodes: Node2D[] = Array.from({ length: 60 }, (_, idx) => ({
      id: `n${idx}`,
      name: `角色${idx}`,
      roleLabel: null,
      degree: idx < 5 ? 8 : 3,
      tier: idx < 3 ? 'CORE' : idx < 20 ? 'SUPPORT' : 'EXTRAS',
      radius: idx < 3 ? 26 : idx < 20 ? 21 : 17,
      factionId: `f${idx % 4}`,
      factionName: `阵营${idx % 4}`,
      factionColor: '#3b82f6',
      avatarUrl: null,
      isolated: false,
    }));
    const edges: Edge2D[] = [];
    for (let i = 0; i < 150; i += 1) {
      const from = `n${i % 60}`;
      const to = `n${(i * 7 + 3) % 60}`;
      if (from === to) continue;
      edges.push({
        id: `e${i}`,
        from,
        to,
        label: i % 3 === 0 ? '同盟' : i % 3 === 1 ? '对立' : '旧识',
        tone: i % 3 === 0 ? 'POSITIVE' : i % 3 === 1 ? 'NEGATIVE' : 'NEUTRAL',
        note: null,
        edgeIds: [`e${i}`],
      });
    }

    const layout = computeLayout2D(nodes, edges, 'force');
    const nodesById = new Map(nodes.map((n) => [n.id, n]));
    const prepared = prepareEdgeGroups2D(edges);
    const routedPrepared = routePreparedEdges2D(prepared, layout.positions, nodesById, 1.25);
    const routedLegacy = routeEdges2D(edges, layout.positions, nodesById, 1.25);
    expect(routedPrepared).toEqual(routedLegacy);

    const grid = new SpatialLabelGrid2D(64);
    for (const n of nodes) {
      const p = layout.positions.get(n.id)!;
      grid.insert({ x: p.x, y: p.y, w: n.radius * 2 + 8, h: n.radius * 2 + 8, isNodeBox: true });
    }
    const occupied: { x: number; y: number; w: number; h: number; isNodeBox?: boolean }[] = [];
    let placedCount = 0;
    for (const item of routedPrepared) {
      const p = placeEdgeLabel2D(item, (x, y) => ({ x, y }), 52, 21, occupied, false, grid);
      if (p) placedCount += 1;
    }
    expect(placedCount).toBeGreaterThan(0);

    const sample = routedPrepared[0]!;
    const hit = hitTestEdge2D(sample.mid.x, sample.mid.y, routedPrepared, 24);
    expect(hit).not.toBeNull();
    const miss = hitTestEdge2D(999999, 999999, routedPrepared, 12);
    expect(miss).toBeNull();
  });
});
