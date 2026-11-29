import { randomUUID } from 'node:crypto';
import { WorkflowContractError } from '@hairuibo/workflow-domain';
import type { MappingDefinition, WorkflowTemplate } from '@hairuibo/workflow-domain';
import { analyzeWorkflowJson } from './template-import';
import { recognizeWorkflowInputs } from './mapping-analysis';
import { approveWorkflowMapping } from './mapping-validation';

/** Creates an unverified import revision; persistence and approval have separate boundaries. */
export function createImportedTemplate(
  projectId: string,
  text: string,
  filename: string,
  previous?: WorkflowTemplate,
): WorkflowTemplate {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
      projectId,
    ) ||
    (previous &&
      (previous.projectId !== projectId ||
        !Number.isSafeInteger(previous.version) ||
        previous.version < 1))
  )
    throw new WorkflowContractError('TEMPLATE_OWNERSHIP', '模板不属于当前项目，无法保存。');
  const analysis = analyzeWorkflowJson(text, filename);
  return {
    id: previous?.id ?? randomUUID(),
    projectId,
    name: filename.slice(0, -5),
    version: (previous?.version ?? 0) + 1,
    createdAt: new Date().toISOString(),
    origin: 'USER_IMPORT',
    analysis,
    mappings: [],
    capability: null,
  };
}
export function approveTemplateMapping(
  template: WorkflowTemplate,
  choices: readonly MappingDefinition[],
): WorkflowTemplate {
  const analysis = recognizeWorkflowInputs(template.analysis);
  const mappings = approveWorkflowMapping(analysis, choices);
  return {
    ...globalThis.structuredClone(template),
    version: template.version + 1,
    createdAt: new Date().toISOString(),
    analysis,
    mappings,
    capability: null,
  };
}
