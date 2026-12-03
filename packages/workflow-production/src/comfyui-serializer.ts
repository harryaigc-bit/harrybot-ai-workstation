import { WorkflowContractError } from '@hairuibo/workflow-domain';
import type {
  DeepReadonly,
  JsonValue,
  WorkflowCompiledUnit,
  WorkflowGenerationSnapshot,
  WorkflowTemplate,
  WorkflowAssetSnapshot,
} from '@hairuibo/workflow-domain';
import { validateWorkflowGraph, isObject } from './graph-validation';
import { recognizeWorkflowInputs } from './mapping-analysis';
import { inspectTemplateCapability } from './template-resolution';

const extensions: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'audio/wav': 'wav',
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
};
export function workflowAssetPath(asset: DeepReadonly<WorkflowAssetSnapshot>): string {
  const extension = extensions[asset.mimeType];
  if (!extension || !/^[0-9a-f-]{36}$/iu.test(asset.assetVersionId))
    throw new WorkflowContractError('MEDIA_UNSUPPORTED', '素材格式或版本标识未获支持。');
  const category = asset.mimeType.startsWith('image/')
    ? 'images'
    : asset.mimeType.startsWith('video/')
      ? 'videos'
      : 'audio';
  return `${category}/${asset.assetVersionId}-${asset.hashSha256}.${extension}`;
}
function fail(code: string, message: string): never {
  throw new WorkflowContractError(code, message);
}
function setPath(graph: JsonValue, path: readonly (string | number)[], value: JsonValue): void {
  let parent: JsonValue = graph;
  for (const key of path.slice(0, -1)) {
    const next: JsonValue | undefined =
      Array.isArray(parent) && typeof key === 'number'
        ? parent[key]
        : isObject(parent)
          ? parent[String(key)]
          : undefined;
    if (next === undefined) fail('MAPPING_INVALID', '输入位置已变化，请重新分析模板。');
    parent = next;
  }
  const key = path.at(-1);
  if (Array.isArray(parent) && typeof key === 'number') parent[key] = value;
  else if (isObject(parent) && typeof key === 'string') parent[key] = value;
  else fail('MAPPING_INVALID', '输入位置无效。');
}
export function serializeComfyUIUnit(
  unit: DeepReadonly<WorkflowGenerationSnapshot>,
  template: WorkflowTemplate,
  exportId: string,
): WorkflowCompiledUnit {
  const capability = inspectTemplateCapability(template);
  if (!capability) fail('TEMPLATE_UNSUPPORTED', '模板尚未通过目标适配验证。');
  const analysis = recognizeWorkflowInputs(template.analysis);
  const graph = globalThis.structuredClone(analysis.graph);
  const parsed = validateWorkflowGraph(graph);
  const h3 = parsed.nodes.find((node) => node.type === 'MiniMaxH3ImageToVideo');
  const duration = parsed.nodes.find((node) => node.type === 'PrimitiveFloat');
  const math = parsed.nodes.find((node) => node.type === 'ComfyMathExpression');
  const resolution = parsed.nodes.find((node) => node.type === 'ResolutionSelector');
  const noise = parsed.nodes.find((node) => node.type === 'RandomNoise');
  const output = parsed.nodes.find((node) => node.type === 'CreateVideo');
  if (!h3 || !duration || !math || !resolution || !noise || !output)
    fail('INVALID_GRAPH', '工作流缺少已验证的必要节点。');
  const expression = 'max(5, round(a * 24)) + (5 - (max(5, round(a * 24)) % 17)) % 17';
  if (
    !Array.isArray(math.raw['widgets_values']) ||
    math.raw['widgets_values'][0] !== expression ||
    !parsed.links.some((link) => link.from === duration.id && link.to === math.id) ||
    !parsed.links.some((link) => link.from === math.id && link.to === h3.id)
  )
    fail('INVALID_GRAPH', '时长转换链未经验证。');
  const pkg = unit.package;
  // Official nodes_math.py binds Python round (ties to even).
  const rawFrames = pkg.duration * 24;
  const lower = Math.floor(rawFrames);
  const rounded = rawFrames - lower === 0.5 ? lower + (lower % 2) : Math.round(rawFrames);
  const frames = Math.max(5, rounded);
  const alignedFrames = frames + ((5 - (frames % 17) + 17) % 17);
  const maximum = pkg.capabilityProfile.maxSingleClipDurationSeconds;
  if (
    !Number.isFinite(pkg.duration) ||
    pkg.duration <= 0 ||
    maximum === null ||
    pkg.duration > maximum ||
    alignedFrames > 3600 ||
    alignedFrames / 24 > maximum
  )
    fail('PARAMETER_BOUNDS', '帧对齐后的时长超出采纳能力上限，需要重新适配生成内容。');
  if (!unit.prompt.trim()) fail('PROMPT_MISSING', '采纳的提示词为空。');
  if (unit.negativePrompt !== undefined)
    fail('NEGATIVE_UNSUPPORTED', '当前模板没有经过验证的负向提示词输入。');
  if (
    (capability.generationMode === 't2v' && unit.assets.length) ||
    (capability.generationMode === 'i2v' &&
      (unit.assets.length !== 1 ||
        !['first_frame', 'input_image'].includes(unit.assets[0]?.role ?? '')))
  )
    fail('MEDIA_REQUIRED', '模板模式与采纳的素材角色不匹配，首帧素材必须真实可用。');
  const parameters: Record<string, JsonValue> = {
    durationSeconds: pkg.duration,
    frames: alignedFrames,
    nativeDurationSeconds: alignedFrames / 24,
    fps: 24,
    resolutionSelection: resolution.raw['widgets_values'] ?? null,
  };
  const provenance: WorkflowCompiledUnit['parameterProvenance'] = {
    durationSeconds: 'EXECUTION_PACKAGE',
    frames: 'VERIFIED_ADAPTER',
    nativeDurationSeconds: 'VERIFIED_ADAPTER',
    fps: 'TEMPLATE',
    resolutionSelection: 'TEMPLATE',
  };
  for (const [key, value] of Object.entries(pkg.modelParameters ?? {})) {
    if (
      (key === 'seed' && typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) ||
      (key === 'fps' && value === 24)
    ) {
      parameters[key] = value;
      provenance[key] = 'EXECUTION_PACKAGE';
    } else
      fail('PARAMETER_UNSUPPORTED', '执行包包含当前模板无法准确传递的参数，需要重新适配生成内容。');
  }
  if (Array.isArray(duration.raw['widgets_values']))
    duration.raw['widgets_values'][0] = pkg.duration;
  for (const mapping of template.mappings) {
    const slot = analysis.slots.find((item) => item.id === mapping.slotId);
    if (!slot || slot.linked) fail('MAPPING_INVALID', '输入映射无效。');
    if (mapping.role === 'positive_prompt') setPath(graph, slot.path, unit.prompt);
    else if (mapping.role === 'first_frame' || mapping.role === 'input_image') {
      const asset = unit.assets[0];
      if (!asset) fail('MEDIA_REQUIRED', '缺少首帧素材。');
      setPath(graph, slot.path, `hairuibo/${exportId}/${workflowAssetPath(asset)}`);
    } else if (
      mapping.role === 'parameter' &&
      mapping.parameter &&
      parameters[mapping.parameter] !== undefined
    ) {
      const value = parameters[mapping.parameter];
      if (value !== undefined) setPath(graph, slot.path, value);
    }
  }
  if (parameters['seed'] !== undefined && Array.isArray(noise.raw['widgets_values']))
    noise.raw['widgets_values'][1] = 'fixed';
  validateWorkflowGraph(graph);
  return {
    generationSegmentId: unit.generationSegmentId,
    segmentId: unit.segmentId,
    templateId: template.id,
    templateVersion: template.version,
    templateHashSha256: analysis.sourceHashSha256,
    target: 'COMFYUI',
    format: 'COMFYUI_UI',
    graph,
    parameters,
    parameterProvenance: provenance,
    dependencies: analysis.dependencies.map((dependency) => ({
      ...dependency,
      installed: 'UNKNOWN',
    })),
    adapterVersion: capability.adapterVersion,
    bindings: [
      ...template.mappings.map((mapping) => {
        const slot = analysis.slots.find((item) => item.id === mapping.slotId);
        if (!slot) fail('MAPPING_INVALID', '输入映射缺失。');
        return { mapping: globalThis.structuredClone(mapping), path: [...slot.path] };
      }),
      {
        mapping: {
          slotId: `${duration.id}:widget_0`,
          role: 'parameter',
          parameter: 'durationSeconds',
          approvedBy: 'RECOGNIZED_SCHEMA',
          evidence: 'AUDITED_H3_DURATION_CHAIN',
        },
        path: [...duration.path, 'widgets_values', 0],
      },
    ],
  };
}
