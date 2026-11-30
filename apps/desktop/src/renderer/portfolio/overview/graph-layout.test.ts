import { describe, expect, it } from 'vitest';
import type { CharacterRelationDto } from '@hairuibo/ipc-contracts';
import {
  applyGraphLayout,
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
  edgeCurve,
  nodeRadiusForDegree,
  projectGraph,
  screenDeltaToWorldDelta,
} from './graph-projection';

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
});
