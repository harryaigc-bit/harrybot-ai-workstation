/** Renderer DTOs for M13 tasks: Chinese labels, no paths, no bytes. */
import { statSync } from 'node:fs';
import { basename, isAbsolute, join, relative, sep } from 'node:path';
import {
  EXECUTION_STATUS_LABELS,
  MAX_EXECUTION_ATTEMPTS,
  isCancellableExecutionStatus,
} from '@hairuibo/execution-domain';
import type { ExecutionResultAsset, ExecutionTask } from '@hairuibo/execution-domain';
import type { ExecutionTaskDetail } from '@hairuibo/execution-production';
import type {
  ExecutionDetailView,
  ExecutionResultView,
  ExecutionTaskView,
} from '@hairuibo/ipc-contracts';

export function canRetryTask(task: ExecutionTask): boolean {
  if (task.originProjectId) return false;
  if (task.status === 'FAILED') return task.failure?.retry.retryable === true;
  return (
    (task.status === 'CANCELLED' || task.status === 'COMPLETED') &&
    task.attempt < MAX_EXECUTION_ATTEMPTS
  );
}

export function taskView(task: ExecutionTask): ExecutionTaskView {
  const { source, failure } = task;
  return {
    id: task.id,
    name: task.name,
    status: task.status,
    statusLabel: EXECUTION_STATUS_LABELS[task.status],
    workKind: source.workKind,
    model: {
      targetModel: task.model.targetModel,
      modelVersion: task.model.modelVersion,
      generationMode: task.model.generationMode,
    },
    providerName: task.provider.providerName,
    source: {
      workId: source.workId,
      segmentId: source.segmentId,
      sceneId: source.sceneId,
      shotId: source.shotId,
      generationPackageId: source.generationPackageId,
      workflowPackageId: source.workflowPackageId,
      promptVersionId: source.promptVersionId,
    },
    runtime: {
      endpoint: task.runtime.endpoint,
      executionId: task.runtime.executionId,
      phase: task.runtime.phase,
      queuePosition: task.runtime.queuePosition,
      workflowName: task.runtime.workflowName,
    },
    attempt: task.attempt,
    retryOfTaskId: task.retryOfTaskId,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    startedAt: task.startedAt,
    finishedAt: task.finishedAt,
    failure: failure
      ? {
          code: failure.code,
          message: failure.message,
          stage: failure.stage,
          stageLabel: EXECUTION_STATUS_LABELS[failure.stage],
          detail: failure.detail,
          retryable: failure.retry.retryable,
          attempt: failure.retry.attempt,
          maxAttempts: failure.retry.maxAttempts,
        }
      : null,
    outputCount: task.outputAssetIds.length,
    canCancel: !task.originProjectId && isCancellableExecutionStatus(task.status),
    canRetry: canRetryTask(task),
    historical: Boolean(task.originProjectId),
  };
}

/** Absolute path of a stored result inside the project root, or null if it escapes the root. */
export function resultPath(projectRoot: string, result: ExecutionResultAsset): string | null {
  const path = join(projectRoot, ...result.storagePath.split('/'));
  const local = relative(projectRoot, path);
  return !local || local.startsWith('..' + sep) || local === '..' || isAbsolute(local)
    ? null
    : path;
}

function resultView(projectRoot: string, result: ExecutionResultAsset): ExecutionResultView {
  const path = resultPath(projectRoot, result);
  let available: boolean;
  try {
    available = path !== null && statSync(path).size === result.sizeBytes;
  } catch {
    available = false;
  }
  return {
    id: result.id,
    kind: result.kind,
    mimeType: result.mimeType,
    sizeBytes: result.sizeBytes,
    hashSha256: result.hashSha256,
    assetId: result.assetId,
    createdAt: result.createdAt,
    fileName: basename(result.storagePath),
    available,
  };
}

export function detailView(projectRoot: string, detail: ExecutionTaskDetail): ExecutionDetailView {
  return {
    task: taskView(detail.task),
    transitions: detail.transitions.map((item) => ({
      seq: item.seq,
      fromLabel: item.from ? EXECUTION_STATUS_LABELS[item.from] : null,
      toLabel: EXECUTION_STATUS_LABELS[item.to],
      at: item.at,
      note: item.note,
      failureCode: item.failure?.code ?? null,
    })),
    results: detail.results.map((result) => resultView(projectRoot, result)),
  };
}
