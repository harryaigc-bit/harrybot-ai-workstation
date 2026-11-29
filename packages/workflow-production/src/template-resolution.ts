import { WorkflowContractError } from '@hairuibo/workflow-domain';
import type { WorkflowTemplate, WorkflowTargetCapability } from '@hairuibo/workflow-domain';
import { recognizeWorkflowInputs } from './mapping-analysis';
import { approveWorkflowMapping } from './mapping-validation';

// Audited byte identities of actual external graphs, not a product template catalogue.
const auditedModes: Readonly<Record<string, string>> = {
  '05d8f0b9da13f0630f5941b48036103fd0d68737c65279693f8b87e57c9a6832': 't2v',
  '5394ff4415bf1a61245b1a10ad9b72356c4840ca4c521f0d37cfe7185e53c76a': 'i2v',
};
export function inspectTemplateCapability(
  template: WorkflowTemplate,
): WorkflowTargetCapability | null {
  const analysis = recognizeWorkflowInputs(template.analysis);
  if (analysis.sourceHashSha256 !== template.analysis.sourceHashSha256) return null;
  const mode = auditedModes[analysis.sourceHashSha256];
  if (!mode || analysis.format !== 'COMFYUI_UI' || !template.mappings.length) return null;
  // Audited capability covers exactly the recognized bindings, not unrelated user widgets.
  const approved = approveWorkflowMapping(analysis, []);
  if (
    approved.length !== template.mappings.length ||
    approved.some((mapping, i) => {
      const stored = template.mappings.at(i);
      return (
        !stored ||
        mapping.slotId !== stored.slotId ||
        mapping.role !== stored.role ||
        mapping.parameter !== stored.parameter ||
        mapping.assetOrder !== stored.assetOrder
      );
    })
  )
    return null;
  return {
    target: 'COMFYUI',
    adapterVersion: 'hairuibo-h3-ui/1',
    format: analysis.format,
    modelId: 'minimax_h3',
    modelVersion: 'h3',
    generationMode: mode,
    evidence: [
      'A00 genuine external graph SHA256',
      'ComfyUI official nodes_minimax_h3.py schema',
      'Audited 24fps duration PrimitiveFloat → ComfyMathExpression → H3 length',
    ],
    graphValidated: true,
    targetLoadVerified: false,
  };
}
export function resolveWorkflowTemplate(
  templates: readonly WorkflowTemplate[],
  projectId: string,
  modelId: string,
  modelVersion: string,
  mode: string,
): WorkflowTemplate {
  const matches = templates.filter((template) => {
    if (template.projectId !== projectId) return false;
    const capability = inspectTemplateCapability(template);
    return (
      capability?.modelId === modelId &&
      capability.modelVersion === modelVersion &&
      capability.generationMode === mode
    );
  });
  const match = matches.at(0);
  if (matches.length !== 1 || !match)
    throw new WorkflowContractError(
      'TEMPLATE_UNSUPPORTED',
      matches.length
        ? '匹配到多个模板，请明确选择本次导出的模板。'
        : '缺少已验证的模型、模式和目标模板。',
    );
  return match;
}
