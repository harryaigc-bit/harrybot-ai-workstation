import { describe, expect, it } from 'vitest';
import { createGalaxyPhysicsState, stepGalaxyPhysics } from './galaxy-physics';
import { BASE_GALAXY_SETTINGS, GALAXY_PRESETS, computeShortestCharacterPath } from './presets';
import type { GalaxyLink, GalaxyNode } from './types';

function makeNodes(count: number): GalaxyNode[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `n${idx}`,
    name: `角色${idx}`,
    roleLabel: idx === 0 ? '主角' : idx < 4 ? '主要角色' : '配角',
    degree: idx === 0 ? 5 : idx < 4 ? 2 : 0,
    tier: idx === 0 ? 'CORE' : idx < 4 ? 'SUPPORT' : 'EXTRAS',
    planetKind: idx === 0 ? 0 : idx < 4 ? 2 : 3,
    radius: idx === 0 ? 11 : idx < 4 ? 7 : 5,
    hasRing: idx === 1,
    seed: 100 + idx * 17,
    axialTilt: 0.2,
    spinSpeed: 0.1,
    factionId: null,
    factionName: null,
    factionColor: null,
    avatarUrl: null,
    lookCount: 1,
    isolated: idx >= 4,
  }));
}

describe('galaxy-graph-3d physics & presets', () => {
  it('converges 3D force simulation with Flatten and Orbits shaping the galactic disk', () => {
    const nodes = makeNodes(8);
    const links = [
      { sourceIndex: 0, targetIndex: 1 },
      { sourceIndex: 0, targetIndex: 2 },
      { sourceIndex: 1, targetIndex: 3 },
    ];

    const sphericalState = createGalaxyPhysicsState(
      nodes,
      links,
      { ...BASE_GALAXY_SETTINGS, flatten: 0, orbitStrength: 0 },
      false,
    );
    const diskState = createGalaxyPhysicsState(
      nodes,
      links,
      { ...BASE_GALAXY_SETTINGS, flatten: 0.92, orbitStrength: 0.85 },
      false,
    );

    for (let s = 0; s < 90; s += 1) {
      stepGalaxyPhysics(sphericalState);
      stepGalaxyPhysics(diskState);
    }

    const avgAbsY = (arr: Float32Array): number => {
      let sum = 0;
      for (let i = 1; i < arr.length; i += 3) sum += Math.abs(arr[i]!);
      return sum / (arr.length / 3);
    };
    expect(avgAbsY(diskState.positions)).toBeLessThan(avgAbsY(sphericalState.positions) * 0.45);

    // Orbits force puts CORE node closer to galactic core than EXTRAS outer nodes
    const xzR = (arr: Float32Array, idx: number): number =>
      Math.hypot(arr[idx * 3]!, arr[idx * 3 + 2]!);
    expect(xzR(diskState.positions, 0)).toBeLessThan(xzR(diskState.positions, 7));
  });

  it('defines all 8 Galaxy View presets with distinct visual/physics profiles', () => {
    expect(GALAXY_PRESETS).toHaveLength(8);
    const ids = new Set(GALAXY_PRESETS.map((p) => p.id));
    expect(ids.size).toBe(8);
    expect(ids.has('orbits')).toBe(true);
    expect(ids.has('spiral')).toBe(true);
    expect(ids.has('supernova')).toBe(true);
  });

  it('finds shortest Connect-Two path between characters via BFS', () => {
    const nodes = makeNodes(5);
    const links: GalaxyLink[] = [
      {
        id: 'l1',
        source: 'n0',
        target: 'n1',
        label: '师徒',
        tone: 'POSITIVE',
        edgeIds: ['e1'],
        lane: 0,
        lanes: 1,
      },
      {
        id: 'l2',
        source: 'n1',
        target: 'n2',
        label: '宿敌',
        tone: 'NEGATIVE',
        edgeIds: ['e2'],
        lane: 0,
        lanes: 1,
      },
      {
        id: 'l3',
        source: 'n2',
        target: 'n3',
        label: '合作',
        tone: 'NEUTRAL',
        edgeIds: ['e3'],
        lane: 0,
        lanes: 1,
      },
    ];
    const path = computeShortestCharacterPath(nodes, links, 'n0', 'n3');
    expect(path?.nodeIds).toEqual(['n0', 'n1', 'n2', 'n3']);
    expect(path?.steps.map((s) => s.label)).toEqual(['师徒', '宿敌', '合作']);

    expect(computeShortestCharacterPath(nodes, links, 'n0', 'n4')).toBeNull();
  });
});
