import { ExecutionContractError } from './execution-contract-error';
import { assertExecutionTask } from './execution-task-validation';
import { assertExecutionTransition, isTerminalExecutionStatus } from './execution-status';
import type { ExecutionRuntimePhase, ExecutionStatus } from './execution-status';
import type { ExecutionFailure } from './execution-failure';
export const EXECUTION_TASK_SCHEMA = 'hairuibo-generation-execution-task/1' as const;
export type ExecutionWorkKind = 'MOVIE' | 'SHORT_DRAMA';
export type ExecutionRuntimeKind = 'COMFYUI';
export interface ExecutionSourceRef {
  projectId: string;
  workKind: ExecutionWorkKind;
  workId: string;
  divisionId: string;
  segmentId: string;
  segmentOrder: number;
  sceneId: string;
  shotId: string;
  coreShotId: string;
  generationSegmentId: string;
  coreGenerationSegmentId: string;
  generationPackageId: string;
  packageBindingId: string;
  workflowPackageId: string;
  workflowRecordId: string;
  workflowUnitOrder: number;
  promptBindingId: string;
  promptVersionId: string;
}
export interface ExecutionModelRef {
  targetModel: string;
  modelVersion: string;
  generationMode: string;
  capabilityVersion: string;
}
export interface ExecutionProviderRef {
  providerId: string;
  providerName: string;
  runtimeKind: ExecutionRuntimeKind;
}
export interface ExecutionRuntimeInfo {
  kind: ExecutionRuntimeKind;
  endpoint: string | null;
  runtimeVersion: string | null;
  executionId: string | null;
  clientId: string | null;
  workflowName: string | null;
  phase: ExecutionRuntimePhase;
  queuePosition: number | null;
  submittedAt: string | null;
  lastCheckedAt: string | null;
}
export interface ExecutionTransition {
  seq: number;
  from: ExecutionStatus | null;
  to: ExecutionStatus;
  at: string;
  note: string | null;
}
export interface ExecutionTask {
  schemaVersion: typeof EXECUTION_TASK_SCHEMA;
  id: string;
  name: string;
  source: ExecutionSourceRef;
  model: ExecutionModelRef;
  provider: ExecutionProviderRef;
  runtime: ExecutionRuntimeInfo;
  status: ExecutionStatus;
  attempt: number;
  retryOfTaskId: string | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  failure: ExecutionFailure | null;
  outputAssetIds: string[];
  revision: number;
  originProjectId?: string;
}
export interface CreateExecutionTaskInput {
  id: string;
  source: ExecutionSourceRef;
  model: ExecutionModelRef;
  provider: ExecutionProviderRef;
  endpoint: string | null;
  createdAt: string;
  attempt?: number;
  retryOfTaskId?: string | null;
}
export function executionTaskName(source: ExecutionSourceRef): string {
  const kind = source.workKind === 'MOVIE' ? '电影' : '短剧';
  return `${kind} · 第 ${source.segmentOrder + 1} 段 · 生成单元 ${source.workflowUnitOrder + 1}`;
}
export function createExecutionTask(input: CreateExecutionTaskInput): {
  task: ExecutionTask;
  transition: ExecutionTransition;
} {
  const attempt = input.attempt ?? 1;
  if (!Number.isSafeInteger(attempt) || attempt < 1)
    throw new ExecutionContractError('INVALID_TASK', '执行次数无效。');
  const task: ExecutionTask = {
    schemaVersion: EXECUTION_TASK_SCHEMA,
    id: input.id,
    name: executionTaskName(input.source),
    source: { ...input.source },
    model: { ...input.model },
    provider: { ...input.provider },
    runtime: {
      kind: input.provider.runtimeKind,
      endpoint: input.endpoint,
      runtimeVersion: null,
      executionId: null,
      clientId: null,
      workflowName: null,
      phase: 'NOT_SUBMITTED',
      queuePosition: null,
      submittedAt: null,
      lastCheckedAt: null,
    },
    status: 'CREATED',
    attempt,
    retryOfTaskId: input.retryOfTaskId ?? null,
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
    startedAt: null,
    finishedAt: null,
    failure: null,
    outputAssetIds: [],
    revision: 1,
  };
  assertExecutionTask(task);
  return {
    task,
    transition: { seq: 1, from: null, to: 'CREATED', at: input.createdAt, note: null },
  };
}
export interface ExecutionTransitionPatch {
  failure?: ExecutionFailure;
  runtime?: Partial<ExecutionRuntimeInfo>;
  outputAssetIds?: string[];
  note?: string | null;
}
export function applyExecutionTransition(
  task: ExecutionTask,
  to: ExecutionStatus,
  at: string,
  seq: number,
  patch: ExecutionTransitionPatch = {},
): { task: ExecutionTask; transition: ExecutionTransition } {
  assertExecutionTransition(task.status, to);
  if ((to === 'FAILED') !== (patch.failure !== undefined))
    throw new ExecutionContractError('INVALID_FAILURE', '只有失败状态需要失败记录。');
  if (patch.failure && patch.failure.stage !== task.status)
    throw new ExecutionContractError('INVALID_FAILURE', '失败阶段必须是失败发生时的状态。');
  const next: ExecutionTask = {
    ...task,
    status: to,
    runtime: { ...task.runtime, ...patch.runtime },
    updatedAt: at,
    startedAt: to === 'RUNNING' ? at : task.startedAt,
    finishedAt: isTerminalExecutionStatus(to) ? at : task.finishedAt,
    failure: patch.failure ?? null,
    outputAssetIds: patch.outputAssetIds ? [...patch.outputAssetIds] : [...task.outputAssetIds],
    revision: task.revision + 1,
  };
  assertExecutionTask(next);
  return { task: next, transition: { seq, from: task.status, to, at, note: patch.note ?? null } };
}
