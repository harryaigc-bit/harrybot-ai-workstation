import { describe, expect, it } from 'vitest';
import { assertExecutionTask } from './execution-task-validation';
import { applyExecutionTransition, createExecutionTask, executionTaskName } from './execution-task';
import type { ExecutionTask } from './execution-task';
import { createExecutionFailure } from './execution-failure';
import { ExecutionContractError } from './execution-contract-error';
import { FIXTURE_AT, fixtureTaskInput } from './testing/execution-fixtures';

const at = (minute: number): string => `2026-10-11T00:${String(minute).padStart(2, '0')}:00.000Z`;

function runToCompletion(): { task: ExecutionTask; seqs: number[] } {
  let { task } = createExecutionTask(fixtureTaskInput());
  const seqs = [1];
  const step = (to: ExecutionTask['status'], patch = {}): void => {
    const next = applyExecutionTransition(task, to, at(seqs.length), seqs.length + 1, patch);
    expect(next.transition.from).toBe(task.status);
    task = next.task;
    seqs.push(next.transition.seq);
  };
  step('VALIDATING');
  step('READY');
  step('RUNNING', { runtime: { executionId: 'prompt-1', clientId: 'client-1', phase: 'QUEUED' } });
  step('PROCESSING_OUTPUT', { runtime: { phase: 'FINISHED' } });
  step('COMPLETED', { outputAssetIds: ['cccccccc-cccc-4ccc-8ccc-cccccccccccc'] });
  return { task, seqs };
}

describe('execution task', () => {
  it('records every required identity at creation, starting in CREATED', () => {
    const { task, transition } = createExecutionTask(fixtureTaskInput());
    expect(task.status).toBe('CREATED');
    expect(transition).toEqual({ seq: 1, from: null, to: 'CREATED', at: FIXTURE_AT, note: null });
    expect(task.source.projectId).toBeTruthy();
    expect(task.source.workId).toBeTruthy();
    expect(task.source.segmentId).toBeTruthy();
    expect(task.source.generationPackageId).toBeTruthy();
    expect(task.source.workflowPackageId).toBeTruthy();
    expect(task.provider.providerId).toBe('comfyui');
    expect(task.model).toMatchObject({ targetModel: 'minimax_h3', modelVersion: 'h3' });
    expect(task.createdAt).toBe(FIXTURE_AT);
    expect(task.failure).toBeNull();
    expect(task.outputAssetIds).toEqual([]);
    expect(task.runtime.phase).toBe('NOT_SUBMITTED');
    expect(task.name).toBe('电影 · 第 1 段 · 生成单元 1');
  });

  it('uses the same contract for film and short drama', () => {
    const drama = createExecutionTask(
      fixtureTaskInput({
        source: { ...fixtureTaskInput().source, workKind: 'SHORT_DRAMA', segmentOrder: 2 },
      }),
    ).task;
    expect(drama.name).toBe('短剧 · 第 3 段 · 生成单元 1');
    expect(executionTaskName(drama.source)).toBe(drama.name);
  });

  it('walks the full lifecycle, stamping timestamps and revisions', () => {
    const { task, seqs } = runToCompletion();
    expect(task.status).toBe('COMPLETED');
    expect(seqs).toEqual([1, 2, 3, 4, 5, 6]);
    expect(task.revision).toBe(6);
    expect(task.startedAt).toBe(at(3));
    expect(task.finishedAt).toBe(at(5));
    expect(task.runtime.executionId).toBe('prompt-1');
  });

  it('requires a failure exactly when entering FAILED, stamped with the failing stage', () => {
    const { task } = createExecutionTask(fixtureTaskInput());
    const validating = applyExecutionTransition(task, 'VALIDATING', at(1), 2).task;
    expect(() => applyExecutionTransition(validating, 'FAILED', at(2), 3)).toThrow(
      ExecutionContractError,
    );
    const wrongStage = createExecutionFailure({
      code: 'MODEL_MISSING',
      stage: 'READY',
      attempt: 1,
      occurredAt: at(2),
    });
    expect(() =>
      applyExecutionTransition(validating, 'FAILED', at(2), 3, { failure: wrongStage }),
    ).toThrow(/失败阶段/u);
    const failure = createExecutionFailure({
      code: 'MODEL_MISSING',
      stage: 'VALIDATING',
      attempt: 1,
      occurredAt: at(2),
    });
    const failed = applyExecutionTransition(validating, 'FAILED', at(2), 3, { failure }).task;
    expect(failed.failure?.code).toBe('MODEL_MISSING');
    expect(failed.finishedAt).toBe(at(2));
    expect(() => applyExecutionTransition(validating, 'READY', at(2), 3, { failure })).toThrow(
      ExecutionContractError,
    );
  });

  it('refuses RUNNING without an execution id and COMPLETED without outputs', () => {
    let task = createExecutionTask(fixtureTaskInput()).task;
    task = applyExecutionTransition(task, 'VALIDATING', at(1), 2).task;
    task = applyExecutionTransition(task, 'READY', at(2), 3).task;
    expect(() => applyExecutionTransition(task, 'RUNNING', at(3), 4)).toThrow(/执行编号/u);
    task = applyExecutionTransition(task, 'RUNNING', at(3), 4, {
      runtime: { executionId: 'p' },
    }).task;
    task = applyExecutionTransition(task, 'PROCESSING_OUTPUT', at(4), 5).task;
    expect(() => applyExecutionTransition(task, 'COMPLETED', at(5), 6)).toThrow(/输出素材/u);
  });

  it('never leaves a terminal state', () => {
    const { task } = runToCompletion();
    expect(() => applyExecutionTransition(task, 'RUNNING', at(9), 7)).toThrow(
      ExecutionContractError,
    );
  });

  it('validates stored task structure', () => {
    const { task } = createExecutionTask(fixtureTaskInput());
    expect(() => assertExecutionTask({ ...task, id: 'not-a-uuid' })).toThrow(
      ExecutionContractError,
    );
    expect(() =>
      assertExecutionTask({ ...task, source: { ...task.source, workKind: 'OTHER' as 'MOVIE' } }),
    ).toThrow(ExecutionContractError);
    expect(() =>
      assertExecutionTask({ ...task, schemaVersion: 'x' as typeof task.schemaVersion }),
    ).toThrow(ExecutionContractError);
    expect(() => createExecutionTask(fixtureTaskInput({ attempt: 0 }))).toThrow(
      ExecutionContractError,
    );
  });
});
