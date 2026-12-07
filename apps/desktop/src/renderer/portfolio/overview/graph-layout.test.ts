import { describe, expect, it } from 'vitest';
import type { CharacterRelationDto } from '@hairuibo/ipc-contracts';
import {
  applyGraphLayout,
  buildVisualEdges,
  computeFactionHulls,
  computeNeighborhood,
  layoutGraph,
  matches,
} from './graph-layout';
import {
  DEFAULT_VIEW,
  MAX_PITCH,
  MIN_PITCH,
  clampPitch,
  computeNodeRadii,
  edgeCurve,
  nodeRadiusForDegree,
  projectGraph,
  screenDeltaToWorldDelta,
} from './graph-projection';
import {
  computeGalaxyOverviewCamera,
  computeGalaxyLayout,
  computePlanetFlyInCamera,
} from './galaxy-layout';

const relation = (
  id: string,
  from: [string, string],
  to: [string, string],
  label: string,
  tone: CharacterRelationDto['tone'] = 'POSITIVE',
): CharacterRelationDto => ({
  id,
  projectId: 'p',
  fromCharacterId: from[0],
  fromName: from[1],
  toCharacterId: to[0],
  toName: to[1],
  label,
  tone,
  note: null,
  createdAt: '',
  updatedAt: '',
});

const A: [string, string] = ['a', '林见月'];
const B: [string, string] = ['b', '陆沉舟'];
const C: [string, string] = ['c', '周叙'];

describe('layoutGraph', () => {
  it('places each related character once, most connected first, the same way every time', () => {
    const relations = [
      relation('1', A, B, '同盟'),
      relation('2', A, C, '对立', 'NEGATIVE'),
      relation('3', B, C, '调查对象'),
    ];
    const first = layoutGraph(relations);
    expect(first.nodes.map((node) => node.name)).toEqual(['林见月', '陆沉舟', '周叙']);
    expect(first.nodes.map((node) => node.degree)).toEqual([2, 2, 2]);
    expect(layoutGraph(relations)).toEqual(first);
    for (const node of first.nodes) {
      expect(node.x).toBeGreaterThan(0);
      expect(node.y).toBeGreaterThan(0);
    }
  });

  it('numbers parallel relations between the same two characters', () => {
    const graph = layoutGraph([
      relation('1', A, B, '同盟'),
      relation('2', B, A, '旧识', 'NEUTRAL'),
    ]);
    expect(graph.edges.map((edge) => [edge.lane, edge.lanes])).toEqual([
      [0, 2],
      [1, 2],
    ]);
  });

  it('an empty set of relations is an empty graph', () => {
    expect(layoutGraph([])).toEqual({ nodes: [], edges: [] });
  });
});

describe('matches', () => {
  it('an empty search matches everything; otherwise any text containing it', () => {
    expect(matches('', '林见月')).toBe(true);
    expect(matches('  ', '林见月')).toBe(true);
    expect(matches('林', '周叙', '林见月')).toBe(true);
    expect(matches('盟', '同盟')).toBe(true);
    expect(matches('盟', '对立')).toBe(false);
  });
});

describe('graph projection', () => {
  it('places the most connected character inside its cluster and separates unrelated clusters', () => {
    const relations = [
      relation('1', A, B, '同盟'),
      relation('2', A, C, '对立'),
      relation('3', ['d', '陈望'], ['e', '陈乐'], '亲属'),
    ];
    const graph = layoutGraph(relations);
    const byId = new Map(graph.nodes.map((node) => [node.id, node]));
    const [hub, a, b, other] = [A[0], B[0], C[0], 'd'].map((id) => byId.get(id));
    expect(graph.nodes[0]?.id).toBe(A[0]);
    expect(hub?.x).toBeCloseTo(((a?.x ?? 0) + (b?.x ?? 0)) / 2);
    expect(other?.y).not.toBe(hub?.y);
    expect(layoutGraph([...relations].reverse()).nodes).toEqual(graph.nodes);
  });

  it('separates reciprocal arrows and projects real depth when the camera rotates', () => {
    const graph = layoutGraph([relation('1', A, B, '同盟'), relation('2', B, A, '旧识')]);
    const viewport = { width: 850, height: 500 };
    const [a, b] = projectGraph(graph.nodes, viewport, DEFAULT_VIEW, '2D');
    const forward = edgeCurve(a!, b!, graph.edges[0]!);
    const reverse = edgeCurve(b!, a!, graph.edges[1]!);
    expect(forward).not.toBeNull();
    expect(reverse).not.toBeNull();
    expect(forward?.y).not.toBe(reverse?.y);
    const initial = projectGraph(graph.nodes, viewport, DEFAULT_VIEW, '3D');
    const rotated = projectGraph(graph.nodes, viewport, { ...DEFAULT_VIEW, yaw: 1.1 }, '3D');
    expect(initial[0]?.depth).not.toBe(initial[1]?.depth);
    expect(rotated[0]?.scale).not.toBe(initial[0]?.scale);
    expect(rotated[1]?.x).not.toBe(initial[1]?.x);
  });
});

describe('graph enhancements (isolated nodes, multi-layout, neighborhood, hulls, projection bounds)', () => {
  it('appends unlinked seed characters as isolated degree-0 nodes without disturbing cluster nodes', () => {
    const graph = layoutGraph(
      [relation('1', A, B, '同盟')],
      [
        { id: 'a', name: '林见月', roleLabel: '主角' },
        { id: 'd', name: '赵无咎', roleLabel: '配角' },
      ],
    );
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    expect(byId.get('a')?.roleLabel).toBe('主角');
    expect(byId.get('a')?.isolated).toBeUndefined();
    expect(byId.get('d')).toMatchObject({ degree: 0, isolated: true, roleLabel: '配角' });
    expect((byId.get('d')?.y ?? 0) > (byId.get('a')?.y ?? 0)).toBe(true);
  });

  it('applies force and faction layouts deterministically and respects pinned node overrides', () => {
    const graph = layoutGraph([
      relation('1', A, B, '同盟'),
      relation('2', A, C, '对立', 'NEGATIVE'),
    ]);
    const factions = new Map([
      ['a', [{ id: 'f1', name: '青云宗', color: '#7356d8' }]],
      ['b', [{ id: 'f1', name: '青云宗', color: '#7356d8' }]],
      ['c', [{ id: 'f2', name: '黑水帮', color: '#a76817' }]],
    ]);
    const forceA = applyGraphLayout(graph, 'force', factions);
    const forceB = applyGraphLayout(graph, 'force', factions);
    expect(forceA.nodes).toEqual(forceB.nodes);

    const factionGraph = applyGraphLayout(graph, 'faction', factions, {
      c: { x: 420, y: 310 },
    });
    const pinnedC = factionGraph.nodes.find((n) => n.id === 'c');
    expect(pinnedC?.x).toBe(420);
    expect(pinnedC?.y).toBe(310);

    const hulls = computeFactionHulls(
      projectGraph(factionGraph.nodes, { width: 850, height: 500 }, DEFAULT_VIEW, '2D'),
      factions,
    );
    expect(hulls).toHaveLength(1);
    expect(hulls[0]?.name).toBe('青云宗');
    expect(hulls[0]?.path.startsWith('M ')).toBe(true);
  });

  it('computes 1-hop vs 2-hop neighborhoods cleanly', () => {
    const d: [string, string] = ['d', '陈望'];
    const graph = layoutGraph([
      relation('1', A, B, '同盟'),
      relation('2', B, C, '师徒'),
      relation('3', C, d, '旧识', 'NEUTRAL'),
    ]);
    const hop1 = computeNeighborhood(graph.edges, 'a', 1);
    expect([...hop1.nodeIds].sort()).toEqual(['a', 'b']);
    expect([...hop1.edgeIds]).toEqual(['1']);

    const hop2 = computeNeighborhood(graph.edges, 'a', 2);
    expect([...hop2.nodeIds].sort()).toEqual(['a', 'b', 'c']);
    expect([...hop2.edgeIds].sort()).toEqual(['1', '2']);
  });

  it('clamps 3D pitch, scales radius by degree, and converts screen delta accurately', () => {
    expect(clampPitch(5)).toBe(MAX_PITCH);
    expect(clampPitch(-5)).toBe(MIN_PITCH);
    expect(nodeRadiusForDegree(0)).toBe(20);
    expect(nodeRadiusForDegree(9)).toBe(26);
    const graph = layoutGraph([relation('1', A, B, '同盟')]);
    const world = screenDeltaToWorldDelta(
      100,
      50,
      graph.nodes,
      { width: 850, height: 500 },
      {
        ...DEFAULT_VIEW,
        zoom: 2,
      },
    );
    expect(world.dx).toBeGreaterThan(0);
    expect(world.dy).toBeGreaterThan(0);
  });

  it('merges reciprocal edges into bidirectional VisualEdges while separating same-pair lanes', () => {
    const graph = layoutGraph([
      relation('r1', A, B, '师父', 'POSITIVE'),
      relation('r2', B, A, '徒弟', 'POSITIVE'),
      relation('r3', A, B, '猜忌', 'NEGATIVE'),
    ]);
    const visual = buildVisualEdges(graph.edges);
    expect(visual).toHaveLength(2);
    const bi = visual.find((v) => v.reciprocal);
    expect(bi?.primary.label).toBe('师父');
    expect(bi?.reciprocal?.label).toBe('徒弟');
    expect(bi?.edgeIds).toEqual(['r1', 'r2']);
    expect(visual.map((v) => v.lane).sort()).toEqual([0, 1]);
  });

  it('computes three-tier node radii and enforces collision-free force layout + member-only hulls', () => {
    const nodes = [
      { id: '1', name: '主角', x: 0, y: 0, z: 0, degree: 4, roleLabel: '第一主角' },
      { id: '2', name: '配角', x: 5, y: 5, z: 0, degree: 2, roleLabel: '重要配角' },
      { id: '3', name: '路人', x: 8, y: 2, z: 0, degree: 1, roleLabel: '龙套' },
      { id: '4', name: '反派', x: 10, y: 10, z: 0, degree: 1, roleLabel: '对立' },
    ];
    const radii = computeNodeRadii(nodes);
    expect(radii.get('1')).toBe(28);
    expect(radii.get('2')).toBe(22);
    expect(radii.get('3')).toBe(18);

    const edges = [
      {
        id: 'e1',
        from: '1',
        to: '2',
        label: '同伴',
        tone: 'POSITIVE' as const,
        note: null,
        lane: 0,
        lanes: 1,
      },
      {
        id: 'e2',
        from: '1',
        to: '4',
        label: '对立',
        tone: 'NEGATIVE' as const,
        note: null,
        lane: 0,
        lanes: 1,
      },
    ];
    const laidOut = applyGraphLayout({ nodes, edges }, 'force', undefined, undefined, {
      aspect: 1.8,
      nodeRadii: radii,
    });
    for (let i = 0; i < laidOut.nodes.length; i += 1) {
      for (let j = i + 1; j < laidOut.nodes.length; j += 1) {
        const a = laidOut.nodes[i]!;
        const b = laidOut.nodes[j]!;
        const rA = radii.get(a.id) ?? 22;
        const rB = radii.get(b.id) ?? 22;
        const separated =
          Math.abs(a.x - b.x) >= rA + rB + 44 || Math.abs(a.y - b.y) >= rA + rB + 44;
        expect(separated).toBe(true);
      }
    }

    const hulls = computeFactionHulls(
      laidOut.nodes.map((n) => ({ ...n, scale: 1, radius: radii.get(n.id) })),
      new Map([
        ['1', [{ id: 'f1', name: '青云宗（核心派系）', color: '#7356d8' }]],
        ['2', [{ id: 'f1', name: '青云宗（核心派系）', color: '#7356d8' }]],
      ]),
    );
    expect(hulls).toHaveLength(1);
    expect(hulls[0]?.shortName).toBe('青云宗');
    expect(hulls[0]?.memberCount).toBe(2);
    expect(hulls[0]?.path.startsWith('M ')).toBe(true);
  });

  it('computes 3D planetary galaxy layout with non-overlapping orbs, clustering, and fly-in camera', () => {
    const graph = layoutGraph([
      relation('1', A, B, '同盟'),
      relation('2', A, C, '对立', 'NEGATIVE'),
      relation('3', B, C, '调查'),
    ]);
    const radii = computeNodeRadii(graph.nodes);
    const planets = computeGalaxyLayout(graph.nodes, radii, graph.edges);
    expect(planets).toHaveLength(3);
    expect(planets.some((p) => p.worldType === 'sun')).toBe(true);
    for (let i = 0; i < planets.length; i += 1) {
      const a = planets[i]!;
      expect(Math.abs(a.axialTilt)).toBeGreaterThan(0);
      for (let j = i + 1; j < planets.length; j += 1) {
        const b = planets[j]!;
        const dist = Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y, a.pos.z - b.pos.z);
        expect(dist).toBeGreaterThan(a.radius + b.radius + 10);
      }
    }

    const overview = computeGalaxyOverviewCamera(planets.length, planets);
    expect(overview.pos.z).toBeGreaterThan(100);

    const target = planets[2]!;
    const fly = computePlanetFlyInCamera(target, overview.pos);
    expect(fly.target).toEqual(target.pos);
    const flyDist = Math.hypot(
      fly.pos.x - target.pos.x,
      fly.pos.y - target.pos.y,
      fly.pos.z - target.pos.z,
    );
    expect(flyDist).toBeLessThan(85);
  });
});
