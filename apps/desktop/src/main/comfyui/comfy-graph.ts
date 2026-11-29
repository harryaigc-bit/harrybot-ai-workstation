/** Shared graph helpers and the import error type for M12 ComfyUI imports. */
import type { ComfyImportFailureCode, JsonValue } from '@hairuibo/workflow-domain';

export class ComfyImportError extends Error {
  constructor(
    readonly code: ComfyImportFailureCode,
    readonly detail: string | null = null,
  ) {
    super(code);
    this.name = 'ComfyImportError';
  }
}

const isRecord = (value: unknown): value is Record<string, JsonValue> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export function collectSubgraphIds(graph: Record<string, JsonValue>): string[] {
  const definitions = graph['definitions'];
  const subgraphs = isRecord(definitions) ? definitions['subgraphs'] : undefined;
  return Array.isArray(subgraphs)
    ? subgraphs.flatMap((item) =>
        isRecord(item) && typeof item['id'] === 'string' ? [item['id']] : [],
      )
    : [];
}

export function graphNodeSummary(graph: Record<string, JsonValue>): {
  ids: string[];
  types: string[];
} {
  const nodes = Array.isArray(graph['nodes']) ? graph['nodes'] : [];
  const ids: string[] = [];
  const types = new Set<string>();
  for (const node of nodes) {
    if (!isRecord(node)) continue;
    ids.push(String(node['id']));
    if (typeof node['type'] === 'string') types.add(node['type']);
  }
  return { ids, types: [...types] };
}
