/**
 * M13 Generation Execution Task. One task executes exactly one generation unit of one completed
 * workflow package; the generation execution package it references is owned by Director Core
 * (via M09/M10) and is never rebuilt here.
 */
import { ExecutionContractError } from './execution-contract-error';
import { assertExecutionTask } from './execution-task-validation';
import { assertExecutionTransition, isTerminalExecutionStatus } from './execution-status';
import type { ExecutionRuntimePhase, ExecutionStatus } from './execution-status';
import type { ExecutionFailure } from './execution-failure';

export const EXECUTION_TASK_SCHEMA = 'hairuibo-generation-execution-task/1' as const;
export type ExecutionWorkKind = 'MOVIE' | 'SHORT_DRAMA';
export type ExecutionRuntimeKind = 'COMFYUI';

/** Exact source identities. Film and short drama use the same fields and the same pipeline. */
export interface ExecutionSourceRef {
  projectId: string;
  workKind: ExecutionWorkKind;
  workId: string;
  /** Act (MOVIE) or Episode (SHORT_DRAMA). */
  divisionId: string;
  /** Business Portfolio segment. */
  segmentId: string;
  segmentOrder: number;
  /** Director Core scene identity carried by the generation execution package. */
  sceneId: string;
  shotId: string;
  coreShotId: string;
  generationSegmentId: string;
  coreGenerationSegmentId: string;
  /** Canonical GenerationExecutionPackage id (M09) and its M10 binding. */
  generationPackageId: string;
  packageBindingId: string;
  /** M11 workflow package (its export id), the M11 export record and the unit's position. */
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

/** Runtime information persisted so a restart can resume tracking the same runtime execution. */
export interface ExecutionRuntimeInfo {
  kind: ExecutionRuntimeKind;
  /** Display form of the endpoint (no credentials). */
  endpoint: string | null;
  runtimeVersion: string | null;
  /** ComfyUI prompt id once the queue accepted the task. */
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
  /** Optimistic concurrency revision, incremented by every persisted change. */
  revision: number;
  /** Set when the task was copied from another project by clone/import (history only). */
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

/**
 * Pure transition: validates the state machine, stamps timestamps and returns the next task with the
 * transition record to persist alongside it. FAILED requires a failure; no other state carries one.
 */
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
