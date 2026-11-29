/**
 * Records M13 lifecycle changes: every status change goes through the domain state machine, Director
 * Core's public transition check and the CAS repository, and every failure is recorded with code,
 * stage and retry information.
 */
import { EXECUTION_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import {
  ExecutionFailureError,
  applyExecutionTransition,
  boundedFailureDetail,
  createExecutionFailure,
  isTerminalExecutionStatus,
} from '@hairuibo/execution-domain';
import type {
  ExecutionStatus,
  ExecutionTask,
  ExecutionTransitionPatch,
} from '@hairuibo/execution-domain';
import type { ExecutionRepository } from './execution-repository';
import { assertCoreTransition } from './execution-provider-gate';

export function executionRequestError(
  code: keyof typeof EXECUTION_ERROR_CODES,
  message: string,
): never {
  throw new HairuiboError(EXECUTION_ERROR_CODES[code], message);
}

export const isStaleExecution = (error: unknown): boolean =>
  error instanceof HairuiboError && error.code === EXECUTION_ERROR_CODES.EXECUTION_STALE;

export class ExecutionRecorder {
  constructor(
    readonly repository: ExecutionRepository,
    readonly now: () => string,
    private readonly guardSession: () => void,
    private readonly notify: (task: ExecutionTask) => void,
  ) {}

  guard(): void {
    this.guardSession();
  }

  emit(task: ExecutionTask): void {
    try {
      this.notify(task);
    } catch {
      // Notification failures never affect the recorded lifecycle.
    }
  }

  async transition(
    task: ExecutionTask,
    to: ExecutionStatus,
    patch: ExecutionTransitionPatch = {},
  ): Promise<ExecutionTask> {
    this.guard();
    const next = applyExecutionTransition(
      task,
      to,
      this.now(),
      this.repository.nextSeq(task.id),
      patch,
    );
    await assertCoreTransition(
      { status: task.status, phase: task.runtime.phase },
      { status: next.task.status, phase: next.task.runtime.phase },
    );
    this.guard();
    this.repository.transition(task, next.task, next.transition);
    this.emit(next.task);
    return next.task;
  }

  /** Runtime progress without a status change (phase, queue position, check time). */
  progress(task: ExecutionTask, runtime: Partial<ExecutionTask['runtime']>): ExecutionTask {
    const next: ExecutionTask = {
      ...task,
      runtime: { ...task.runtime, ...runtime },
      updatedAt: this.now(),
      revision: task.revision + 1,
    };
    this.guard();
    this.repository.saveProgress(task, next);
    this.emit(next);
    return next;
  }

  /** Record a failure on the CURRENT persisted task; terminal tasks are left untouched. */
  async fail(projectId: string, taskId: string, error: unknown): Promise<ExecutionTask | null> {
    const task = this.repository.get(projectId, taskId);
    if (!task || isTerminalExecutionStatus(task.status)) return task;
    const failure = createExecutionFailure({
      code: error instanceof ExecutionFailureError ? error.code : 'EXECUTION_FAILED',
      stage: task.status,
      attempt: task.attempt,
      occurredAt: this.now(),
      detail:
        error instanceof ExecutionFailureError
          ? error.detail
          : boundedFailureDetail(
              `意外错误：${error instanceof Error ? `${error.name} ${error.message}` : String(error)}`,
            ),
    });
    try {
      return await this.transition(task, 'FAILED', { failure });
    } catch (persistError) {
      if (isStaleExecution(persistError)) return this.repository.get(projectId, taskId);
      throw persistError;
    }
  }

  /** The persisted version; a concurrent change (for example cancel) makes this a stale error. */
  current(task: ExecutionTask): ExecutionTask {
    const stored = this.repository.get(task.source.projectId, task.id);
    if (!stored || stored.revision !== task.revision)
      executionRequestError('EXECUTION_STALE', '生成任务已被其他操作更新。');
    return stored;
  }

  require(projectId: string, taskId: string): ExecutionTask {
    const task = this.repository.get(projectId, taskId);
    if (!task) return executionRequestError('EXECUTION_NOT_FOUND', '生成任务不存在。');
    return task;
  }
}
