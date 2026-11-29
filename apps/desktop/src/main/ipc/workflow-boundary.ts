import { WORKFLOW_CHANNELS } from '@hairuibo/ipc-contracts';
import type { WorkflowRequestScope } from '@hairuibo/ipc-contracts';
import { WorkflowContractError } from '@hairuibo/workflow-domain';
export function workflowInvalid(): never {
  throw new WorkflowContractError('WORKFLOW_INVALID_REQUEST', '工作流请求无效，请重新操作。');
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) workflowInvalid();
  return value as Record<string, unknown>;
}
function keys(
  row: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = [],
): void {
  if (
    required.some((key) => !Object.hasOwn(row, key)) ||
    Object.keys(row).some((key) => ![...required, ...optional].includes(key))
  )
    workflowInvalid();
}
export function workflowUuid(value: unknown): void {
  if (
    typeof value !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value)
  )
    workflowInvalid();
}
function model(value: Record<string, unknown>): void {
  if (
    typeof value['modelId'] !== 'string' ||
    !/^[A-Za-z0-9_-]{1,100}$/u.test(value['modelId']) ||
    (value['generationMode'] !== undefined &&
      !['t2v', 'i2v', 'fl2v', 'r2v', 'v2v', 'rv2v'].includes(String(value['generationMode']))) ||
    (value['target'] !== undefined && value['target'] !== 'COMFYUI')
  )
    workflowInvalid();
}
export function validateWorkflowRequest(
  channel: string,
  value: unknown,
): asserts value is WorkflowRequestScope {
  const row = object(value),
    base = ['projectId', 'sessionId', 'requestId'];
  workflowUuid(row['projectId']);
  workflowUuid(row['requestId']);
  if (typeof row['sessionId'] !== 'string' || !/^[A-Za-z0-9-]{1,128}$/u.test(row['sessionId']))
    workflowInvalid();
  switch (channel) {
    case WORKFLOW_CHANNELS.CONTEXT:
      keys(row, base);
      break;
    case WORKFLOW_CHANNELS.SOURCE: {
      keys(row, [...base, 'selection']);
      const selected = object(row['selection']);
      keys(
        selected,
        ['projectId', 'workId', 'actOrEpisodeId', 'mode'],
        selected['mode'] === 'SEGMENT' ? ['segmentId'] : [],
      );
      for (const field of ['projectId', 'workId', 'actOrEpisodeId']) workflowUuid(selected[field]);
      if (
        selected['projectId'] !== row['projectId'] ||
        !['DIVISION', 'SEGMENT'].includes(String(selected['mode']))
      )
        workflowInvalid();
      if (selected['mode'] === 'SEGMENT') workflowUuid(selected['segmentId']);
      break;
    }
    case WORKFLOW_CHANNELS.IMPORT:
      keys(row, base, ['templateId']);
      if (row['templateId'] !== undefined) workflowUuid(row['templateId']);
      break;
    case WORKFLOW_CHANNELS.SAVE_TEMPLATE: {
      keys(row, [...base, 'importToken', 'choices'], ['name']);
      workflowUuid(row['importToken']);
      if (
        row['name'] !== undefined &&
        (typeof row['name'] !== 'string' || !row['name'].trim() || row['name'].length > 256)
      )
        workflowInvalid();
      const choices = row['choices'];
      if (!Array.isArray(choices) || choices.length > 2048) workflowInvalid();
      for (const raw of choices as unknown[]) {
        const choice = object(raw);
        keys(choice, ['slotId', 'role', 'approvedBy', 'evidence'], ['parameter', 'assetOrder']);
        if (
          typeof choice['slotId'] !== 'string' ||
          choice['slotId'].length > 256 ||
          typeof choice['evidence'] !== 'string' ||
          choice['evidence'].length > 500
        )
          workflowInvalid();
      }
      break;
    }
    case WORKFLOW_CHANNELS.INSPECT_TEMPLATE:
      keys(row, [...base, 'templateId']);
      workflowUuid(row['templateId']);
      break;
    case WORKFLOW_CHANNELS.CHECK: {
      keys(row, [...base, 'sourceToken', 'templateIds', 'strategy']);
      workflowUuid(row['sourceToken']);
      const ids = row['templateIds'];
      if (!Array.isArray(ids) || ids.length > 16 || !ids.length || new Set(ids).size !== ids.length)
        workflowInvalid();
      for (const id of ids as unknown[]) workflowUuid(id);
      const strategy = object(row['strategy']);
      if (strategy['kind'] === 'INHERIT') keys(strategy, ['kind']);
      else if (strategy['kind'] === 'UNIFORM') {
        keys(strategy, ['kind', 'modelId'], ['generationMode', 'target']);
        model(strategy);
      } else if (strategy['kind'] === 'PER_SEGMENT') {
        keys(strategy, ['kind', 'segments']);
        const segments = strategy['segments'];
        if (!Array.isArray(segments) || segments.length > 2048) workflowInvalid();
        const seen = new Set<unknown>();
        for (const raw of segments as unknown[]) {
          const segment = object(raw);
          keys(segment, ['segmentId', 'modelId'], ['generationMode', 'target']);
          workflowUuid(segment['segmentId']);
          model(segment);
          if (seen.has(segment['segmentId'])) workflowInvalid();
          seen.add(segment['segmentId']);
        }
      } else workflowInvalid();
      break;
    }
    case WORKFLOW_CHANNELS.EXPORT:
      keys(row, [...base, 'planToken']);
      workflowUuid(row['planToken']);
      break;
    case WORKFLOW_CHANNELS.RECORDS:
      keys(row, base, ['offset']);
      if (
        row['offset'] !== undefined &&
        (!Number.isSafeInteger(row['offset']) ||
          Number(row['offset']) < 0 ||
          Number(row['offset']) > 100000)
      )
        workflowInvalid();
      break;
    case WORKFLOW_CHANNELS.OPEN_RECORD:
      keys(row, [...base, 'recordId', 'action']);
      workflowUuid(row['recordId']);
      if (!['FOLDER', 'MANIFEST'].includes(String(row['action']))) workflowInvalid();
      break;
    case WORKFLOW_CHANNELS.CANCEL:
      keys(row, [...base, 'cancelRequestId']);
      workflowUuid(row['cancelRequestId']);
      break;
    default:
      workflowInvalid();
  }
}
export interface WorkflowActiveSession {
  projectId: string;
  sessionId: string;
  readOnly: boolean;
}
export function workflowSessionGuard(
  current: () => WorkflowActiveSession | null,
  scope: WorkflowRequestScope,
  write: boolean,
): () => void {
  const projectId = scope.projectId,
    sessionId = scope.sessionId;
  const guard = (): void => {
    const active = current();
    if (!active || active.sessionId !== sessionId || active.projectId !== projectId)
      throw new WorkflowContractError(
        'WORKFLOW_STALE_SESSION',
        '项目会话已变化，请重新打开工作流页面。',
      );
    if (write && active.readOnly)
      throw new WorkflowContractError('WORKFLOW_READ_ONLY', '当前项目为只读，无法保存模板或导出。');
  };
  guard();
  return guard;
}
