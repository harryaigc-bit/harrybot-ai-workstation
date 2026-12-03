/* global AbortSignal */
/**
 * Polling steps for submitted tasks: runtime status → phase/progress, completion detection, timeout,
 * lost executions, and output collection into new assets (PROCESSING_OUTPUT → COMPLETED).
 */
import { ExecutionFailureError } from '@hairuibo/execution-domain';
import type {
  ExecutionTask,
  RuntimeAdapter,
  RuntimeOutputDescriptor,
} from '@hairuibo/execution-domain';
import type { ExecutionRecorder } from './execution-recorder';

/** Turns runtime outputs into NEW project assets; idempotent per output. Returns asset ids. */
export interface ExecutionResultCollector {
  collect(
    task: ExecutionTask,
    outputs: RuntimeOutputDescriptor[],
    runtime: RuntimeAdapter,
    signal: AbortSignal,
  ): Promise<string[]>;
}

export interface PollingContext {
  recorder: ExecutionRecorder;
  runtime: RuntimeAdapter;
  collector: ExecutionResultCollector;
  timeoutMs: number;
  unknownLimit: number;
  /** Consecutive UNKNOWN reports per task (in memory; restarts begin again). */
  unknown: Map<string, number>;
}

const isTransient = (error: unknown): boolean =>
  error instanceof ExecutionFailureError && error.code === 'PROVIDER_UNAVAILABLE';

export async function pollRunningTask(
  context: PollingContext,
  task: ExecutionTask,
): Promise<ExecutionTask> {
  const { recorder, runtime } = context;
  const availability = runtime.availability();
  const started = Date.parse(task.startedAt ?? task.createdAt);
  if (Date.parse(recorder.now()) - started > context.timeoutMs) {
    const outcome =
      availability.available &&
      availability.endpoint === task.runtime.endpoint &&
      task.runtime.executionId
        ? await runtime
            .cancel(task.runtime.executionId, AbortSignal.timeout(30_000))
            .catch(() => null)
        : null;
    throw new ExecutionFailureError(
      'EXECUTION_TIMEOUT',
      `运行超过 ${Math.round(context.timeoutMs / 60000)} 分钟。${
        outcome === 'CANCELLED' || outcome === 'NOT_ACTIVE'
          ? ''
          : 'ComfyUI 未确认停止此任务，它可能仍在 ComfyUI 中运行。'
      }`,
    );
  }
  // Wait (do not fail) while ComfyUI is disconnected or points at another server.
  if (!availability.available || availability.endpoint !== task.runtime.endpoint) return task;
  let report: Awaited<ReturnType<RuntimeAdapter['queryStatus']>>;
  try {
    report = await runtime.queryStatus(
      task.runtime.executionId as string,
      AbortSignal.timeout(30_000),
    );
  } catch (error) {
    // A temporary network failure is not a task failure: keep RUNNING and poll again.
    if (isTransient(error)) return task;
    throw error;
  }
  if (report.state === 'UNKNOWN') {
    const count = (context.unknown.get(task.id) ?? 0) + 1;
    context.unknown.set(task.id, count);
    if (count >= context.unknownLimit)
      throw new ExecutionFailureError(
        'EXECUTION_FAILED',
        'ComfyUI 不再记录此任务（可能已重启或清空队列）。',
      );
    return task;
  }
  context.unknown.delete(task.id);
  if (report.state === 'FAILED') throw new ExecutionFailureError('EXECUTION_FAILED', report.detail);
  if (report.state === 'CANCELLED')
    return recorder.transition(task, 'CANCELLED', { note: '任务已在 ComfyUI 中被中断' });
  if (report.state === 'SUCCEEDED') {
    const processing = await recorder.transition(task, 'PROCESSING_OUTPUT', {
      runtime: { phase: 'FINISHED', queuePosition: null, lastCheckedAt: recorder.now() },
    });
    return collectTaskOutputs(context, processing);
  }
  const phase = report.state === 'EXECUTING' ? 'EXECUTING' : 'QUEUED';
  if (phase === task.runtime.phase && report.queuePosition === task.runtime.queuePosition)
    return task;
  return recorder.progress(task, {
    phase,
    queuePosition: report.queuePosition,
    lastCheckedAt: recorder.now(),
  });
}

export async function collectTaskOutputs(
  context: PollingContext,
  task: ExecutionTask,
): Promise<ExecutionTask> {
  const { recorder, runtime } = context;
  const collectingSince = Date.parse(task.updatedAt);
  const remaining = context.timeoutMs - (Date.parse(recorder.now()) - collectingSince);
  if (remaining <= 0) {
    throw new ExecutionFailureError('EXECUTION_TIMEOUT', '等待原执行端返回成片超时，请检查连接和输出文件。');
  }
  const availability = runtime.availability();
  if (!availability.available || availability.endpoint !== task.runtime.endpoint) return task;
  const signal = AbortSignal.timeout(Math.min(remaining, 15 * 60_000));
  let assetIds: string[];
  try {
    const outputs = await runtime.collectResult(task.runtime.executionId as string, signal);
    assetIds = await context.collector.collect(task, outputs, runtime, signal);
  } catch (error) {
    // Collection is idempotent per output: stay PROCESSING_OUTPUT and continue on the next step.
    if (isTransient(error)) return task;
    throw error;
  }
  if (!assetIds.length) throw new ExecutionFailureError('OUTPUT_MISSING', '没有可保存的输出文件。');
  return recorder.transition(recorder.current(task), 'COMPLETED', { outputAssetIds: assetIds });
}
