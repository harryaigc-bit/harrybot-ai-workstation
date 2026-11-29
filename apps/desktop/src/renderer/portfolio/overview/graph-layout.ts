/**
 * Layout of the 角色关系图: the characters that have at least one relation, placed on an ellipse in a
 * stable order (most connected first, then by name), so the same data always draws the same picture.
 * Pure data → positions; the page draws them.
 */
import type { CharacterRelationDto } from '@hairuibo/ipc-contracts';

export const GRAPH_WIDTH = 900;
export const GRAPH_HEIGHT = 540;

export interface GraphNode {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly degree: number;
}

export interface GraphEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly label: string;
  readonly tone: CharacterRelationDto['tone'];
  /** 0.. for parallel edges between the same two characters. */
  readonly lane: number;
  readonly lanes: number;
}

export interface Graph {
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
}

const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function layoutGraph(relations: readonly CharacterRelationDto[]): Graph {
  const names = new Map<string, string>();
  const degree = new Map<string, number>();
  for (const relation of relations) {
    names.set(relation.fromCharacterId, relation.fromName);
    names.set(relation.toCharacterId, relation.toName);
    degree.set(relation.fromCharacterId, (degree.get(relation.fromCharacterId) ?? 0) + 1);
    degree.set(relation.toCharacterId, (degree.get(relation.toCharacterId) ?? 0) + 1);
  }
  const ordered = [...names.entries()].sort(
    ([idA, nameA], [idB, nameB]) =>
      (degree.get(idB) ?? 0) - (degree.get(idA) ?? 0) ||
      nameA.localeCompare(nameB, 'zh') ||
      idA.localeCompare(idB),
  );
  const cx = GRAPH_WIDTH / 2;
  const cy = GRAPH_HEIGHT / 2;
  const radiusX = ordered.length <= 1 ? 0 : 330;
  const radiusY = ordered.length <= 1 ? 0 : 190;
  const nodes = ordered.map(([id, name], index): GraphNode => {
    const angle = -Math.PI / 2 + (2 * Math.PI * index) / Math.max(ordered.length, 1);
    return {
      id,
      name,
      x: Math.round(cx + radiusX * Math.cos(angle)),
      y: Math.round(cy + radiusY * Math.sin(angle)),
      degree: degree.get(id) ?? 0,
    };
  });
  const perPair = new Map<string, number>();
  for (const relation of relations) {
    const key = pairKey(relation.fromCharacterId, relation.toCharacterId);
    perPair.set(key, (perPair.get(key) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  const edges = relations.map((relation): GraphEdge => {
    const key = pairKey(relation.fromCharacterId, relation.toCharacterId);
    const lane = seen.get(key) ?? 0;
    seen.set(key, lane + 1);
    return {
      id: relation.id,
      from: relation.fromCharacterId,
      to: relation.toCharacterId,
      label: relation.label,
      tone: relation.tone,
      lane,
      lanes: perPair.get(key) ?? 1,
    };
  });
  return { nodes, edges };
}

/** Whether a character or relation matches the search text (name, relation word). */
export function matches(query: string, ...texts: readonly string[]): boolean {
  const needle = query.trim();
  return needle === '' || texts.some((text) => text.includes(needle));
}
