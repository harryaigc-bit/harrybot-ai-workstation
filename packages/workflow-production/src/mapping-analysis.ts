import type {
  TemplateImportAnalysis,
  WorkflowBindingRole,
  WorkflowInputSlot,
} from '@hairuibo/workflow-domain';
import { analyzeWorkflowJson } from './template-import';
import { isObject, validateWorkflowGraph } from './graph-validation';
import type { AnalyzedGraph, AnalyzedNode } from './graph-validation';

function inputName(graph: AnalyzedGraph, link: AnalyzedGraph['links'][number]): string | null {
  if (typeof link.toSlot === 'string') return link.toSlot;
  const node = graph.nodes.find((item) => item.id === link.to);
  const inputs = node?.raw['inputs'];
  const input = Array.isArray(inputs) ? inputs[link.toSlot] : undefined;
  return isObject(input) && typeof input['name'] === 'string' ? input['name'] : null;
}
function reachedRoles(graph: AnalyzedGraph, node: AnalyzedNode): WorkflowBindingRole[] {
  const roles = new Set<WorkflowBindingRole>();
  const queue = [node.id];
  const visited = new Set<string>();
  while (queue.length) {
    const id = queue.shift();
    if (!id || visited.has(id)) continue;
    visited.add(id);
    for (const link of graph.links.filter((item) => item.from === id)) {
      const name = inputName(graph, link);
      if (name === 'positive' || name === 'negative')
        roles.add(name === 'positive' ? 'positive_prompt' : 'negative_prompt');
      if (name === 'first_frame' || name === 'last_frame') roles.add(name);
      if (name === 'reference_images' || name === 'reference_image') roles.add('reference_image');
      const target = graph.nodes.find((item) => item.id === link.to);
      if (
        target &&
        [
          'Reroute',
          'ImageScale',
          'ImageScaleBy',
          'ImageScaleToTotalPixels',
          'ImageCrop',
          'ConditioningCombine',
          'ConditioningConcat',
        ].includes(target.type)
      )
        queue.push(target.id);
    }
  }
  return [...roles];
}
function setRole(
  slot: WorkflowInputSlot,
  role: WorkflowBindingRole,
  evidence: string,
  required = true,
): void {
  slot.semantic = role;
  slot.required = required;
  slot.evidence = evidence;
}
/** Recognition reads preserved original JSON, never caller-provided candidate paths. */
export function recognizeWorkflowInputs(analysis: TemplateImportAnalysis): TemplateImportAnalysis {
  const result = analyzeWorkflowJson(analysis.originalJson, analysis.sourceName);
  const graph = validateWorkflowGraph(result.graph);
  for (const node of graph.nodes) {
    const slots = result.slots.filter((slot) => slot.nodeId === node.id);
    const first = slots.find(
      (slot) =>
        slot.inputName ===
        (graph.format === 'COMFYUI_UI' ? 'widget_0' : node.type === 'LoadImage' ? 'image' : 'text'),
    );
    if (first && ['CLIPTextEncode', 'LoadImage'].includes(node.type)) {
      const roles = reachedRoles(graph, node);
      if (roles.length === 1 && roles[0])
        setRole(first, roles[0], 'GRAPH_LINK_TO_TYPED_ROLE', roles[0] !== 'negative_prompt');
      else if (roles.length > 1) {
        first.required = true;
        first.evidence = 'AMBIGUOUS_CONDITIONING_OR_MEDIA';
      }
    }
    if (node.type === 'MiniMaxH3ImageToVideo' || node.type === 'MiniMaxH3ReferenceToVideo') {
      const names = ['prompt', 'width', 'height', 'length'];
      const inputs = node.raw['inputs'];
      const widgets = Array.isArray(inputs)
        ? inputs.filter((item) => isObject(item) && isObject(item['widget']))
        : [];
      const values = node.raw['widgets_values'];
      const positional =
        graph.format === 'COMFYUI_UI' &&
        Array.isArray(values) &&
        values.length === names.length &&
        widgets.length === names.length &&
        widgets.every((item, index) => isObject(item) && item['name'] === names[index]);
      for (const slot of slots) {
        const index = Number(slot.inputName.replace('widget_', ''));
        const name = positional
          ? names[index]
          : graph.format === 'COMFYUI_API'
            ? slot.inputName
            : undefined;
        if (!name) continue;
        const input = Array.isArray(inputs)
          ? inputs.find((item) => isObject(item) && item['name'] === name)
          : undefined;
        slot.linked = isObject(input) && input['link'] !== undefined && input['link'] !== null;
        slot.inputName = name;
        if (name === 'prompt')
          setRole(slot, 'positive_prompt', 'COMFYUI_OFFICIAL_MINIMAX_H3_SCHEMA');
        else {
          setRole(slot, 'parameter', 'COMFYUI_OFFICIAL_MINIMAX_H3_SCHEMA', false);
          slot.minimum = name === 'length' ? 5 : 32;
          slot.step = name === 'length' ? 17 : 32;
          if (name === 'length') slot.maximum = 3600;
        }
      }
    }
    if (node.type === 'MiniMaxH3Director')
      for (const slot of slots) slot.evidence = 'DIRECTOR_WIDGET_ORDER_REQUIRES_EXPLICIT_METADATA';
    for (const slot of slots) {
      if (node.type === 'RandomNoise' && ['widget_0', 'noise_seed'].includes(slot.inputName)) {
        slot.inputName = 'seed';
        const inputs = node.raw['inputs'];
        const input = Array.isArray(inputs)
          ? inputs.find((item) => isObject(item) && item['name'] === 'noise_seed')
          : undefined;
        slot.linked = isObject(input) && input['link'] !== undefined && input['link'] !== null;
        setRole(slot, 'parameter', 'COMFYUI_RANDOM_NOISE_SEED_SCHEMA', false);
        slot.minimum = 0;
        slot.maximum = Number.MAX_SAFE_INTEGER;
      }
      if (node.type === 'CreateVideo' && ['widget_0', 'fps'].includes(slot.inputName)) {
        slot.inputName = 'fps';
        const inputs = node.raw['inputs'];
        const input = Array.isArray(inputs)
          ? inputs.find((item) => isObject(item) && item['name'] === 'fps')
          : undefined;
        slot.linked = isObject(input) && input['link'] !== undefined && input['link'] !== null;
        setRole(slot, 'parameter', 'COMFYUI_CREATE_VIDEO_FPS_SCHEMA', false);
        slot.minimum = 1;
        slot.maximum = 240;
      }
      if (
        slot.valueType === 'STRING' &&
        ['negative_prompt', 'negative', 'negative_text'].includes(slot.inputName)
      )
        setRole(slot, 'negative_prompt', 'DECLARED_NEGATIVE_INPUT', false);
    }
  }
  result.unresolvedSlotIds = result.slots
    .filter(
      (slot) =>
        slot.semantic === 'UNKNOWN' &&
        (slot.required || slot.evidence.includes('REQUIRES_EXPLICIT')),
    )
    .map((slot) => slot.id);
  return result;
}
