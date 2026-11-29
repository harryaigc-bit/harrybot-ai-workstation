import { describe, expect, it } from 'vitest';
import {
  EXECUTION_STATUSES,
  EXECUTION_STATUS_LABELS,
  allowedExecutionTransitions,
  assertExecutionTransition,
  canTransitionExecution,
  isCancellableExecutionStatus,
  isTerminalExecutionStatus,
  projectCoreExecutionStatus,
} from './execution-status';
import type { ExecutionStatus } from './execution-status';
import { ExecutionContractError } from './execution-contract-error';

const HAPPY: ExecutionStatus[] = [
  'CREATED',
  'VALIDATING',
  'READY',
  'RUNNING',
  'PROCESSING_OUTPUT',
  'COMPLETED',
];

describe('execution state machine', () => {
  it('declares exactly the eight explicit states with Chinese labels', () => {
    expect(EXECUTION_STATUSES).toEqual([...HAPPY, 'FAILED', 'CANCELLED']);
    for (const status of EXECUTION_STATUSES)
      expect(EXECUTION_STATUS_LABELS[status]).toMatch(/\p{Script=Han}/u);
    expect(EXECUTION_STATUS_LABELS.CREATED).toBe('等待中');
    expect(EXECUTION_STATUS_LABELS.RUNNING).toBe('运行中');
    expect(EXECUTION_STATUS_LABELS.COMPLETED).toBe('完成');
    expect(EXECUTION_STATUS_LABELS.FAILED).toBe('失败');
  });

  it('allows the main path one step at a time and nothing else forward', () => {
    for (let i = 0; i < HAPPY.length - 1; i++) {
      const from = HAPPY[i] as ExecutionStatus;
      const to = HAPPY[i + 1] as ExecutionStatus;
      expect(canTransitionExecution(from, to)).toBe(true);
      for (const skip of HAPPY.slice(i + 2)) expect(canTransitionExecution(from, skip)).toBe(false);
      for (const back of HAPPY.slice(0, i + 1))
        expect(canTransitionExecution(from, back)).toBe(false);
    }
  });

  it('lets every non-terminal state fail and every pre-output state cancel', () => {
    for (const status of HAPPY.slice(0, -1))
      expect(canTransitionExecution(status, 'FAILED')).toBe(true);
    for (const status of ['CREATED', 'VALIDATING', 'READY', 'RUNNING'] as const) {
      expect(canTransitionExecution(status, 'CANCELLED')).toBe(true);
      expect(isCancellableExecutionStatus(status)).toBe(true);
    }
    expect(canTransitionExecution('PROCESSING_OUTPUT', 'CANCELLED')).toBe(false);
    expect(isCancellableExecutionStatus('PROCESSING_OUTPUT')).toBe(false);
  });

  it('treats COMPLETED, FAILED and CANCELLED as terminal with no way out', () => {
    for (const status of ['COMPLETED', 'FAILED', 'CANCELLED'] as const) {
      expect(isTerminalExecutionStatus(status)).toBe(true);
      expect(allowedExecutionTransitions(status)).toEqual([]);
      for (const to of EXECUTION_STATUSES) expect(canTransitionExecution(status, to)).toBe(false);
    }
  });

  it('rejects self transitions and reports illegal moves in Chinese', () => {
    for (const status of EXECUTION_STATUSES)
      expect(canTransitionExecution(status, status)).toBe(false);
    expect(() => assertExecutionTransition('COMPLETED', 'RUNNING')).toThrow(ExecutionContractError);
    expect(() => assertExecutionTransition('CREATED', 'RUNNING')).toThrow(
      /不能从“等待中”变为“运行中”/u,
    );
    expect(() => assertExecutionTransition('CREATED', 'VALIDATING')).not.toThrow();
  });

  it('projects onto Director Core public statuses consistently with the runtime phase', () => {
    expect(projectCoreExecutionStatus('READY', 'NOT_SUBMITTED')).toBe('created');
    expect(projectCoreExecutionStatus('RUNNING', 'QUEUED')).toBe('queued');
    expect(projectCoreExecutionStatus('RUNNING', 'EXECUTING')).toBe('running');
    expect(projectCoreExecutionStatus('PROCESSING_OUTPUT', 'FINISHED')).toBe('running');
    expect(projectCoreExecutionStatus('COMPLETED', 'FINISHED')).toBe('completed');
    expect(projectCoreExecutionStatus('FAILED', 'NOT_SUBMITTED')).toBe('failed');
    expect(projectCoreExecutionStatus('CANCELLED', 'QUEUED')).toBe('cancelled');
  });
});
