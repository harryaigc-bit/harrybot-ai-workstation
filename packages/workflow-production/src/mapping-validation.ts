import { WorkflowContractError } from '@hairuibo/workflow-domain';
import type {
  MappingDefinition,
  TemplateImportAnalysis,
  WorkflowBindingRole,
  WorkflowInputSlot,
} from '@hairuibo/workflow-domain';
import { recognizeWorkflowInputs } from './mapping-analysis';

const roles: readonly WorkflowBindingRole[] = [
  'positive_prompt',
  'negative_prompt',
  'input_image',
  'first_frame',
  'last_frame',
  'reference_image',
  'reference_video',
  'reference_audio',
  'source_video',
  'parameter',
];
const parameters = [
  'width',
  'height',
  'frames',
  'length',
  'fps',
  'seed',
  'steps',
  'cfg',
  'sampler',
  'scheduler',
  'durationSeconds',
];
function fail(code: string, message: string): never {
  throw new WorkflowContractError(code, message);
}
function validateChoice(slot: WorkflowInputSlot, mapping: MappingDefinition): void {
  if (
    Object.keys(mapping).some(
      (key) =>
        !['slotId', 'role', 'parameter', 'assetOrder', 'approvedBy', 'evidence'].includes(key),
    ) ||
    !roles.includes(mapping.role) ||
    !['USER', 'RECOGNIZED_SCHEMA'].includes(mapping.approvedBy) ||
    typeof mapping.evidence !== 'string' ||
    !mapping.evidence.trim() ||
    mapping.evidence.length > 500
  )
    fail('MAPPING_INVALID', '输入映射无效，请重新选择。');
  if (slot.linked) fail('MAPPING_LINKED', '此输入由节点连线控制，不能直接修改无效的 widget 值。');
  if (slot.evidence.startsWith('AMBIGUOUS'))
    fail('MAPPING_AMBIGUOUS', '此节点同时连接多个不同角色，无法安全确定用途。');
  if (slot.semantic !== 'UNKNOWN' && slot.semantic !== mapping.role)
    fail('MAPPING_SEMANTIC', '输入角色不匹配，正向和负向提示词不能互换。');
  if (mapping.role !== 'parameter' && slot.valueType !== 'STRING')
    fail('MAPPING_TYPE', '提示词或媒体输入必须是文本类型。');
  if (
    mapping.role === 'parameter' &&
    (!mapping.parameter || !parameters.includes(mapping.parameter))
  )
    fail('MAPPING_PARAMETER', '参数名称未获支持。');
  if (
    mapping.role === 'parameter' &&
    slot.semantic === 'parameter' &&
    mapping.parameter !== slot.inputName
  )
    fail('MAPPING_PARAMETER', '参数名称与已识别的节点输入不符。');
  if (
    mapping.assetOrder !== undefined &&
    (!Number.isSafeInteger(mapping.assetOrder) ||
      mapping.assetOrder < 0 ||
      mapping.assetOrder > 1024)
  )
    fail('MAPPING_ORDER', '素材顺序无效。');
  if (mapping.role !== 'parameter' && mapping.parameter !== undefined)
    fail('MAPPING_PARAMETER', '素材和提示词不能声明生成参数。');
}
export function approveWorkflowMapping(
  analysis: TemplateImportAnalysis,
  choices: readonly MappingDefinition[],
): MappingDefinition[] {
  const recognized = recognizeWorkflowInputs(analysis);
  const rawChoices: unknown = choices;
  if (
    recognized.sourceHashSha256 !== analysis.sourceHashSha256 ||
    !Array.isArray(rawChoices) ||
    choices.length > 2048
  )
    fail('MAPPING_INVALID', '工作流来源已变化，请重新分析。');
  const result = new Map<string, MappingDefinition>();
  for (const slot of recognized.slots) {
    if (slot.semantic !== 'UNKNOWN' && !slot.linked)
      result.set(slot.id, {
        slotId: slot.id,
        role: slot.semantic,
        ...(slot.semantic === 'parameter' ? { parameter: slot.inputName } : {}),
        approvedBy: 'RECOGNIZED_SCHEMA',
        evidence: slot.evidence,
      });
  }
  const seen = new Set<string>();
  for (const choice of choices) {
    const rawChoice: unknown = choice;
    if (rawChoice === null || typeof rawChoice !== 'object' || seen.has(choice.slotId))
      fail('MAPPING_INVALID', '输入映射重复或无效。');
    seen.add(choice.slotId);
    const slot = recognized.slots.find((item) => item.id === choice.slotId);
    if (!slot) fail('MAPPING_INVALID', '映射不属于当前工作流的输入。');
    validateChoice(slot, choice);
    result.set(slot.id, {
      ...choice,
      approvedBy: slot.semantic === 'UNKNOWN' ? 'USER' : 'RECOGNIZED_SCHEMA',
      evidence: slot.semantic === 'UNKNOWN' ? choice.evidence : slot.evidence,
    });
  }
  if (recognized.slots.some((slot) => slot.evidence.startsWith('AMBIGUOUS')))
    fail('MAPPING_AMBIGUOUS', '工作流存在无法区分的输入语义。');
  if (
    !Array.from(result.values()).some((mapping) => mapping.role === 'positive_prompt') ||
    recognized.slots.some((slot) => slot.required && !slot.linked && !result.has(slot.id))
  )
    fail('MAPPING_UNRESOLVED', '请先明确提示词和必需素材的输入映射。');
  return [...result.values()];
}
