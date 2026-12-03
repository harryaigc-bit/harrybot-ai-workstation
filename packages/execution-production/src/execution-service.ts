/* global AbortController, AbortSignal */
/**
 * M13 execution lifecycle. A "Generate" action creates a persisted task (CREATED); the service then
 * validates it against every source owner, Director Core and the runtime (VALIDATING → READY),
 * submits it (RUNNING), polls the runtime and collects outputs (PROCESSING_OUTPUT → COMPLETED).
 * Every status change is recorded; every failure is recorded with code, stage and retry information.
 * Film and short drama use exactly the same path.
 */
import { randomUUID } from 'node:crypto';
import {
  ExecutionFailureError,
  MAX_EXECUTION_ATTEMPTS,
  createExecutionTask,
  isCancellableExecutionStatus,
} from '@hairuibo/execution-domain';
import type { ExecutionTask } from '@hairuibo/execution-domain';
import { ExecutionRepository } from './execution-repository';
import { ExecutionSourceResolver } from './execution-source';
import type { ExecutionSourceGroupView, ResolvedExecutionSource } from './execution-source';
import { assertSameExecutionSource, runtimeWorkflowUnit } from './execution-source';
import { COMFYUI_PROVIDER, admitExecutionPackage } from './execution-provider-gate';
import { ExecutionRecorder, executionRequestError, isStaleExecution } from './execution-recorder';
import { collectTaskOutputs, pollRunningTask } from './execution-polling';
import type { PollingContext } from './execution-polling';
import type { ExecutionServiceOptions, ExecutionTaskDetail } from './execution-service.types';

export type { ExecutionServiceOptions, ExecutionTaskDetail } from './execution-service.types';

export class ExecutionService {
  readonly repository: ExecutionRepository;
  private readonly recorder: ExecutionRecorder;
  private readonly sources: ExecutionSourceResolver;
  private readonly polling: PollingContext;
  private readonly newId: () => string;
  private readonly busy = new Set<string>();
  private readonly controllers = new Map<string, AbortController>();

  constructor(private readonly options: ExecutionServiceOptions) {
    this.repository = new ExecutionRepository(options.db);
    this.recorder = new ExecutionRecorder(
      this.repository,
      options.now ?? ((): string => new Date().toISOString()),
      () => options.guard?.(),
      (task) => options.onChange?.(task),
    );
    this.sources = new ExecutionSourceResolver(options.db);
    this.newId = options.newId ?? randomUUID;
    this.polling = {
      recorder: this.recorder,
      runtime: options.runtime,
      collector: options.collector,
      timeoutMs: options.timeoutMs ?? 3 * 60 * 60 * 1000,
      unknownLimit: options.unknownLimit ?? 3,
      unknown: new Map(),
    };
  }

  listSources(projectId: string): ExecutionSourceGroupView[] {
    return this.sources.list(projectId);
  }

  list(projectId: string, offset = 0, limit = 50): ExecutionTask[] {
    return this.repository.list(projectId, { offset, limit });
  }

  detail(projectId: string, taskId: string): ExecutionTaskDetail {
    return {
      task: this.recorder.require(projectId, taskId),
      transitions: this.repository.transitions(projectId, taskId),
      results: this.repository.results(projectId, taskId),
    };
  }

  /** The "Generate" action: a persisted CREATED task for one workflow package unit. */
  async create(
    projectId: string,
    request: { workflowRecordId: string; generationSegmentId: string },
    retryOf?: ExecutionTask,
  ): Promise<ExecutionTask> {
    let resolved: ResolvedExecutionSource;
    try {
      resolved = await this.sources.resolve(
        projectId,
        request.workflowRecordId,
        request.generationSegmentId,
      );
    } catch (error) {
      if (error instanceof ExecutionFailureError)
        executionRequestError(
          'EXECUTION_SOURCE_UNAVAILABLE',
          `${error.message}${error.detail ? ` ${error.detail}` : ''}`,
        );
      throw error;
    }
    const { task, transition } = createExecutionTask({
      id: this.newId(),
      source: resolved.source,
      model: resolved.model,
      provider: {
        providerId: COMFYUI_PROVIDER.id,
        providerName: COMFYUI_PROVIDER.name,
        runtimeKind: 'COMFYUI',
      },
      endpoint: this.options.runtime.availability().endpoint,
      createdAt: this.recorder.now(),
      attempt: retryOf ? retryOf.attempt + 1 : 1,
      retryOfTaskId: retryOf?.id ?? null,
    });
    this.recorder.guard();
    this.repository.create(task, transition);
    this.recorder.emit(task);
    return task;
  }

  /** CREATED → VALIDATING → READY → RUNNING. Never rejects: failures are recorded on the task. */
  async start(projectId: string, taskId: string): Promise<ExecutionTask | null> {
    return this.exclusive(taskId, async () => {
      const recorder = this.recorder;
      let task = recorder.require(projectId, taskId);
      if (task.status !== 'CREATED') return task;
      const controller = new AbortController();
      this.controllers.set(taskId, controller);
      let submittedId: string | null = null;
      try {
        task = await recorder.transition(task, 'VALIDATING');
        const resolved = await this.sources.resolve(
          projectId,
          task.source.workflowRecordId,
          task.source.generationSegmentId,
        );
        assertSameExecutionSource(task, resolved);
        await admitExecutionPackage({
          pkg: resolved.pkg,
          unit: resolved.unit,
          runtime: this.options.runtime.availability(),
          now: recorder.now,
        });
        const unit = runtimeWorkflowUnit(task, resolved);
        await this.options.runtime.prepare(unit, controller.signal);
        task = await recorder.transition(recorder.current(task), 'READY');
        const submission = await this.options.runtime.submit(unit, controller.signal);
        submittedId = submission.executionId;
        return await recorder.transition(recorder.current(task), 'RUNNING', {
          runtime: {
            executionId: submission.executionId,
            clientId: submission.clientId,
            endpoint: submission.endpoint,
            runtimeVersion: submission.runtimeVersion,
            workflowName: submission.workflowName,
            queuePosition: submission.queuePosition,
            phase: 'QUEUED',
            submittedAt: recorder.now(),
            lastCheckedAt: recorder.now(),
          },
        });
      } catch (error) {
        if (isStaleExecution(error) || controller.signal.aborted) {
          // Cancelled meanwhile: make sure nothing keeps running in the runtime.
          if (submittedId)
            await this.options.runtime
              .cancel(submittedId, AbortSignal.timeout(20_000))
              .catch(() => undefined);
          return this.repository.get(projectId, taskId);
        }
        return recorder.fail(projectId, taskId, error);
      } finally {
        this.controllers.delete(taskId);
      }
    });
  }

  /** One polling step for a submitted task. Never rejects: failures are recorded on the task. */
  async advance(projectId: string, taskId: string): Promise<ExecutionTask | null> {
    return this.exclusive(taskId, async () => {
      const task = this.recorder.require(projectId, taskId);
      try {
        if (task.status === 'RUNNING') return await pollRunningTask(this.polling, task);
        if (task.status === 'PROCESSING_OUTPUT')
          return await collectTaskOutputs(this.polling, task);
        return task;
      } catch (error) {
        if (isStaleExecution(error)) return this.repository.get(projectId, taskId);
        return this.recorder.fail(projectId, taskId, error);
      } finally {
        const current = this.repository.get(projectId, taskId);
        if (!current || !['RUNNING', 'PROCESSING_OUTPUT'].includes(current.status))
          this.polling.unknown.delete(taskId);
      }
    });
  }

  /**
   * Cancel without ever affecting other work or misreporting the outcome. Before submission the
   * task is cancelled locally. A submitted task is marked CANCELLED only when ComfyUI confirms that
   * THIS execution was removed/interrupted or no longer exists; when ComfyUI cannot be reached,
   * cannot stop only this task, or has already finished it, the task keeps its state and a Chinese
   * error explains why. An unconfirmed targeted stop returns the still-running task; polling then
   * records the interruption.
   */
  async cancel(projectId: string, taskId: string): Promise<ExecutionTask> {
    this.recorder.guard();
    let task = this.recorder.require(projectId, taskId);
    if (!isCancellableExecutionStatus(task.status))
      executionRequestError('EXECUTION_NOT_CANCELLABLE', '此任务当前不能取消。');
    let note = '用户取消';
    const executionId = task.runtime.executionId;
    if (task.status === 'RUNNING' && executionId) {
      const runtime = this.options.runtime;
      if (
        !runtime.availability().available ||
        runtime.availability().endpoint !== task.runtime.endpoint
      )
        executionRequestError(
          'EXECUTION_NOT_CANCELLABLE',
          '无法连接执行此任务的 ComfyUI，不能确认任务状态，任务未取消。请连接后重试。',
        );
      const signal = AbortSignal.timeout(30_000);
      let outcome: Awaited<ReturnType<typeof runtime.cancel>>;
      let report: Awaited<ReturnType<typeof runtime.queryStatus>> | null = null;
      try {
        outcome = await runtime.cancel(executionId, signal);
        if (outcome === 'NOT_ACTIVE') report = await runtime.queryStatus(executionId, signal);
      } catch {
        return executionRequestError(
          'EXECUTION_NOT_CANCELLABLE',
          '与 ComfyUI 的通信中断，不能确认任务状态，任务未取消。请稍后重试。',
        );
      }
      if (outcome === 'NOT_SUPPORTED')
        executionRequestError(
          'EXECUTION_NOT_CANCELLABLE',
          '当前 ComfyUI 版本不支持只停止这一个正在运行的任务。为避免影响其他任务，未执行取消，请在 ComfyUI 中手动停止。',
        );
      if (outcome === 'REQUESTED') return this.recorder.require(projectId, taskId);
      if (report?.state === 'SUCCEEDED')
        executionRequestError(
          'EXECUTION_NOT_CANCELLABLE',
          '任务已在 ComfyUI 完成，正在保存结果，不能取消。',
        );
      if (report?.state === 'FAILED')
        executionRequestError(
          'EXECUTION_NOT_CANCELLABLE',
          '任务已在 ComfyUI 中结束，正在更新状态，不能取消。',
        );
      if (report?.state === 'QUEUED' || report?.state === 'EXECUTING')
        return this.recorder.require(projectId, taskId);
      note =
        outcome === 'CANCELLED'
          ? '用户取消，ComfyUI 已确认停止此任务'
          : '用户取消（ComfyUI 中已不再有此任务）';
    } else this.controllers.get(taskId)?.abort();
    for (;;) {
      task = this.recorder.require(projectId, taskId);
      if (!isCancellableExecutionStatus(task.status)) return task;
      try {
        return await this.recorder.transition(task, 'CANCELLED', { note });
      } catch (error) {
        if (!isStaleExecution(error)) throw error;
      }
    }
  }

  /** Re-execute a finished task as a NEW task; the old one stays unchanged as history. */
  async retry(projectId: string, taskId: string): Promise<ExecutionTask> {
    const task = this.recorder.require(projectId, taskId);
    const allowed =
      (task.status === 'FAILED' && task.failure?.retry.retryable === true) ||
      ((task.status === 'CANCELLED' || task.status === 'COMPLETED') &&
        task.attempt < MAX_EXECUTION_ATTEMPTS);
    if (!allowed || task.originProjectId)
      executionRequestError('EXECUTION_NOT_RETRYABLE', '此任务不能重新执行。');
    return this.create(
      projectId,
      {
        workflowRecordId: task.source.workflowRecordId,
        generationSegmentId: task.source.generationSegmentId,
      },
      task,
    );
  }

  /**
   * After restart or reopen: never-started tasks resume; tasks interrupted while validating or
   * submitting fail as INTERRUPTED (submission may or may not have reached the runtime); submitted
   * tasks keep RUNNING/PROCESSING_OUTPUT and are polled again.
   */
  async recover(projectId: string): Promise<{ resumed: number; interrupted: number }> {
    let interrupted = 0;
    let resumed = 0;
    for (const task of this.repository.listActive(projectId)) {
      if (this.busy.has(task.id)) continue;
      if (task.status === 'VALIDATING' || task.status === 'READY') {
        await this.recorder.fail(
          projectId,
          task.id,
          new ExecutionFailureError(
            'INTERRUPTED',
            task.status === 'READY'
              ? '提交过程中应用或项目被关闭，ComfyUI 可能已收到此任务。'
              : '验证过程中应用或项目被关闭。',
          ),
        );
        interrupted += 1;
      } else resumed += 1;
    }
    return { resumed, interrupted };
  }

  /** Drive every active task one step; resolves when the launched steps finish. */
  async tick(projectId: string): Promise<void> {
    const work: Promise<unknown>[] = [];
    for (const task of this.repository.listActive(projectId)) {
      if (this.busy.has(task.id)) continue;
      if (task.status === 'CREATED') work.push(this.start(projectId, task.id));
      else if (task.status === 'RUNNING' || task.status === 'PROCESSING_OUTPUT')
        work.push(this.advance(projectId, task.id));
    }
    await Promise.all(work);
  }

  dispose(): void {
    for (const controller of this.controllers.values()) controller.abort();
  }

  /** One in-flight step per task. Errors that could not be recorded are reported, not hidden. */
  private async exclusive<T>(taskId: string, work: () => Promise<T>): Promise<T | null> {
    if (this.busy.has(taskId)) return null;
    this.busy.add(taskId);
    try {
      return await work();
    } catch (error) {
      // Typically the project session closed mid-step; recovery on the next open handles the task.
      this.options.onError?.(error);
      return null;
    } finally {
      this.busy.delete(taskId);
    }
  }
}
