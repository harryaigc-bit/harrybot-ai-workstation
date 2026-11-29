import { WorkflowContractError } from '@hairuibo/workflow-domain';
import type { JsonValue, WorkflowGraphFormat } from '@hairuibo/workflow-domain';

export function invalidGraph(): never {
  throw new WorkflowContractError('INVALID_GRAPH', '工作流图结构无效，无法确定节点与输入的连接。');
}
export function isObject(value: unknown): value is Record<string, JsonValue> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
export interface AnalyzedNode {
  id: string;
  type: string;
  raw: Record<string, JsonValue>;
  path: (string | number)[];
}
export interface AnalyzedLink {
  id: string;
  from: string;
  fromSlot: number;
  to: string;
  toSlot: number | string;
}
export interface AnalyzedGraph {
  format: WorkflowGraphFormat;
  nodes: AnalyzedNode[];
  links: AnalyzedLink[];
}
function nodeType(value: JsonValue | undefined): string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > 256 ||
    Array.from(value).some(
      (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    )
  )
    invalidGraph();
  if (/python|javascript|execute|runscript|shell|terminal|subprocess/iu.test(value)) {
    throw new WorkflowContractError(
      'EXECUTABLE_NODE',
      '工作流包含执行代码或进程的节点，无法安全导入。',
    );
  }
  return value;
}
function nodeId(value: JsonValue | undefined): string {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  if (typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/u.test(value)) return value;
  return invalidGraph();
}
function slot(value: JsonValue | undefined): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 4096)
    invalidGraph();
  return value;
}
export function validateWorkflowGraph(graph: JsonValue): AnalyzedGraph {
  if (!isObject(graph)) invalidGraph();
  const result: AnalyzedGraph = { format: 'COMFYUI_API', nodes: [], links: [] };
  if ('nodes' in graph || 'links' in graph) {
    result.format = 'COMFYUI_UI';
    if (
      !Array.isArray(graph['nodes']) ||
      !Array.isArray(graph['links']) ||
      !graph['nodes'].length ||
      typeof graph['version'] !== 'number' ||
      graph['version'] < 0.4 ||
      graph['version'] > 1
    )
      invalidGraph();
    graph['nodes'].forEach((raw, index) => {
      if (
        !isObject(raw) ||
        (raw['inputs'] !== undefined && !Array.isArray(raw['inputs'])) ||
        (raw['outputs'] !== undefined && !Array.isArray(raw['outputs'])) ||
        (raw['widgets_values'] !== undefined &&
          !Array.isArray(raw['widgets_values']) &&
          !isObject(raw['widgets_values']))
      )
        invalidGraph();
      result.nodes.push({
        id: nodeId(raw['id']),
        type: nodeType(raw['type']),
        raw,
        path: ['nodes', index],
      });
    });
    for (const raw of graph['links']) {
      if (!Array.isArray(raw) || raw.length !== 6 || typeof raw[5] !== 'string') invalidGraph();
      result.links.push({
        id: nodeId(raw[0]),
        from: nodeId(raw[1]),
        fromSlot: slot(raw[2]),
        to: nodeId(raw[3]),
        toSlot: slot(raw[4]),
      });
    }
  } else {
    for (const [id, raw] of Object.entries(graph)) {
      if (!isObject(raw) || !isObject(raw['inputs'])) invalidGraph();
      const node = { id: nodeId(id), type: nodeType(raw['class_type']), raw, path: [id] };
      result.nodes.push(node);
      for (const [inputName, value] of Object.entries(raw['inputs'])) {
        if (
          Array.isArray(value) &&
          value.length === 2 &&
          typeof value[0] === 'string' &&
          typeof value[1] === 'number'
        )
          result.links.push({
            id: `${id}:${inputName}`,
            from: nodeId(value[0]),
            fromSlot: slot(value[1]),
            to: id,
            toSlot: inputName,
          });
      }
    }
  }
  if (
    !result.nodes.length ||
    result.nodes.length > 2048 ||
    result.links.length > 16384 ||
    new Set(result.nodes.map((node) => node.id)).size !== result.nodes.length ||
    new Set(result.links.map((link) => link.id)).size !== result.links.length
  )
    invalidGraph();
  const nodes = new Map(result.nodes.map((node) => [node.id, node]));
  for (const link of result.links) {
    const from = nodes.get(link.from),
      to = nodes.get(link.to);
    if (!from || !to) invalidGraph();
    if (result.format === 'COMFYUI_UI') {
      const outputs = from.raw['outputs'],
        inputs = to.raw['inputs'];
      if (!Array.isArray(outputs) || !Array.isArray(inputs) || typeof link.toSlot !== 'number')
        invalidGraph();
      const output = outputs[link.fromSlot],
        input = inputs[link.toSlot];
      if (
        !isObject(output) ||
        !isObject(input) ||
        String(input['link']) !== link.id ||
        !Array.isArray(output['links']) ||
        !output['links'].some((id) => String(id) === link.id)
      )
        invalidGraph();
    }
  }
  if (result.format === 'COMFYUI_UI') {
    for (const node of result.nodes) {
      const inputs = node.raw['inputs'];
      if (Array.isArray(inputs))
        inputs.forEach((input, index) => {
          if (!isObject(input)) invalidGraph();
          if (
            input['link'] !== undefined &&
            input['link'] !== null &&
            !result.links.some(
              (link) =>
                link.id === String(input['link']) && link.to === node.id && link.toSlot === index,
            )
          )
            invalidGraph();
        });
      const outputs = node.raw['outputs'];
      if (Array.isArray(outputs))
        outputs.forEach((output, index) => {
          if (!isObject(output)) invalidGraph();
          if (output['links'] !== undefined && output['links'] !== null) {
            if (
              !Array.isArray(output['links']) ||
              output['links'].some(
                (id) =>
                  !result.links.some(
                    (link) =>
                      link.id === String(id) && link.from === node.id && link.fromSlot === index,
                  ),
              )
            )
              invalidGraph();
          }
        });
    }
  }
  return result;
}
