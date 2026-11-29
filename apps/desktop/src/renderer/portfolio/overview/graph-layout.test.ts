import { describe, expect, it } from 'vitest';
import type { CharacterRelationDto } from '@hairuibo/ipc-contracts';
import { layoutGraph, matches } from './graph-layout';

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
