import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { WorkflowContractError } from '@hairuibo/workflow-domain';
import type {
  JsonValue,
  TemplateImportAnalysis,
  WorkflowDependency,
  WorkflowInputSlot,
} from '@hairuibo/workflow-domain';
import { isObject, validateWorkflowGraph } from './graph-validation';

export const MAX_WORKFLOW_JSON_BYTES = 5 * 1024 * 1024;
function securityCheck(
  value: unknown,
  depth = 0,
  budget = { remaining: 100000 },
): asserts value is JsonValue {
  if (depth > 64 || --budget.remaining < 0)
    throw new WorkflowContractError('JSON_LIMIT', '工作流内容层级或元素数量超过限制。');
  if (value === null || typeof value === 'boolean') return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value))
      throw new WorkflowContractError('JSON_NUMBER', '工作流包含无效数值。');
    return;
  }
  if (typeof value === 'string') {
    if (
      value.length > 1024 * 1024 ||
      /(?:Bearer\s+[A-Za-z0-9._-]{16,}|sk-[A-Za-z0-9_-]{20,})/u.test(value)
    )
      throw new WorkflowContractError(
        'UNSAFE_CONTENT',
        '工作流包含超长文本或凭据，请移除后再导入。',
      );
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) securityCheck(item, depth + 1, budget);
    return;
  }
  if (!isObject(value)) throw new WorkflowContractError('JSON_SHAPE', '工作流内容无效。');
  for (const [key, child] of Object.entries(value)) {
    if (
      ['__proto__', 'prototype', 'constructor'].includes(key) ||
      /^(?:api[_-]?key|access[_-]?token|refresh[_-]?token|authorization|password|secret|credentials)$/iu.test(
        key,
      )
    )
      throw new WorkflowContractError(
        'UNSAFE_CONTENT',
        '工作流包含危险字段或凭据，请移除后再导入。',
      );
    securityCheck(child, depth + 1, budget);
  }
}
export function analyzeWorkflowJson(text: string, filename: string): TemplateImportAnalysis {
  if (
    typeof text !== 'string' ||
    Buffer.byteLength(text, 'utf8') > MAX_WORKFLOW_JSON_BYTES ||
    !text.trim()
  )
    throw new WorkflowContractError('JSON_SIZE', '工作流文件为空或超过 5 MB 限制。');
  if (
    typeof filename !== 'string' ||
    !/^[^\\/:]{1,200}\.json$/iu.test(filename) ||
    Array.from(filename).some(
      (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    ) ||
    filename.startsWith('.')
  )
    throw new WorkflowContractError('INVALID_FILENAME', '请选择有效的 JSON 工作流文件。');
  let graph: unknown;
  try {
    graph = JSON.parse(text) as unknown;
  } catch {
    throw new WorkflowContractError('INVALID_JSON', '工作流文件不是有效的 JSON。');
  }
  securityCheck(graph);
  const analyzed = validateWorkflowGraph(graph);
  const slots: WorkflowInputSlot[] = [];
  const dependencies: WorkflowDependency[] = [];
  function addSlot(
    nodeId: string,
    inputName: string,
    path: (string | number)[],
    value: JsonValue,
  ): void {
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean')
      return;
    slots.push({
      id: `${nodeId}:${inputName}`,
      nodeId,
      inputName,
      path,
      valueType:
        typeof value === 'string' ? 'STRING' : typeof value === 'number' ? 'NUMBER' : 'BOOLEAN',
      semantic: 'UNKNOWN',
      required: false,
      linked: false,
      evidence: 'IMPORTED_LITERAL_ONLY',
    });
  }
  for (const node of analyzed.nodes) {
    dependencies.push({
      kind: 'NODE',
      name: node.type,
      version: null,
      sourceUrl: null,
      installed: 'UNKNOWN',
    });
    if (analyzed.format === 'COMFYUI_API') {
      const inputs = node.raw['inputs'];
      if (isObject(inputs))
        for (const [name, value] of Object.entries(inputs))
          addSlot(node.id, name, [...node.path, 'inputs', name], value);
    } else {
      const values = node.raw['widgets_values'];
      if (Array.isArray(values))
        values.forEach((value, index) =>
          addSlot(node.id, `widget_${index}`, [...node.path, 'widgets_values', index], value),
        );
      else if (isObject(values))
        for (const [name, value] of Object.entries(values))
          addSlot(node.id, name, [...node.path, 'widgets_values', name], value);
    }
    const properties = node.raw['properties'];
    const models = isObject(properties) ? properties['models'] : undefined;
    if (Array.isArray(models))
      for (const model of models) {
        if (isObject(model) && typeof model['name'] === 'string')
          dependencies.push({
            kind: 'MODEL',
            name: model['name'],
            version: null,
            sourceUrl:
              typeof model['url'] === 'string' && model['url'].startsWith('https://')
                ? model['url']
                : null,
            installed: 'UNKNOWN',
          });
      }
    const values = node.raw['widgets_values'];
    if (Array.isArray(values))
      for (const value of values)
        if (typeof value === 'string' && /\.(?:safetensors|ckpt|gguf|pt|pth)$/iu.test(value))
          dependencies.push({
            kind: 'MODEL',
            name: value,
            version: null,
            sourceUrl: null,
            installed: 'UNKNOWN',
          });
  }
  const inventory = new Map<string, WorkflowDependency>();
  for (const item of dependencies) {
    const key = `${item.kind}:${item.name}`;
    const previous = inventory.get(key);
    if (!previous || (!previous.sourceUrl && item.sourceUrl)) inventory.set(key, item);
  }
  const uniqueDependencies = [...inventory.values()];
  return {
    schemaVersion: 'hairuibo-template-analysis/1',
    sourceName: filename,
    sourceHashSha256: createHash('sha256').update(text, 'utf8').digest('hex'),
    originalJson: text,
    graph,
    format: analyzed.format,
    slots,
    dependencies: uniqueDependencies,
    unresolvedSlotIds: slots.filter((item) => item.valueType === 'STRING').map((item) => item.id),
    claimedModels: [],
    claimedModes: [],
  };
}
