/**
 * M13 execution state machine. Every state is explicit; there is no hidden status.
 *
 * CREATED → VALIDATING → READY → RUNNING → PROCESSING_OUTPUT → COMPLETED
 * Any non-terminal state may fail; every state before PROCESSING_OUTPUT may be cancelled.
 */
import { ExecutionContractError } from './execution-contract-error';

export const EXECUTION_STATUSES = [
  'CREATED',
  'VALIDATING',
  'READY',
  'RUNNING',
  'PROCESSING_OUTPUT',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
] as const;
export type ExecutionStatus = (typeof EXECUTION_STATUSES)[number];

const TRANSITIONS: Readonly<Record<ExecutionStatus, readonly ExecutionStatus[]>> = {
  CREATED: ['VALIDATING', 'FAILED', 'CANCELLED'],
  VALIDATING: ['READY', 'FAILED', 'CANCELLED'],
  READY: ['RUNNING', 'FAILED', 'CANCELLED'],
  RUNNING: ['PROCESSING_OUTPUT', 'FAILED', 'CANCELLED'],
  PROCESSING_OUTPUT: ['COMPLETED', 'FAILED'],
  COMPLETED: [],
  FAILED: [],
  CANCELLED: [],
};

/** Simplified Chinese labels shown to the user for each status. */
export const EXECUTION_STATUS_LABELS: Readonly<Record<ExecutionStatus, string>> = {
  CREATED: '等待中',
  VALIDATING: '正在验证',
  READY: '准备就绪',
  RUNNING: '运行中',
  PROCESSING_OUTPUT: '正在处理输出',
  COMPLETED: '完成',
  FAILED: '失败',
  CANCELLED: '已取消',
};

export function isExecutionStatus(value: unknown): value is ExecutionStatus {
  return typeof value === 'string' && (EXECUTION_STATUSES as readonly string[]).includes(value);
}

export function allowedExecutionTransitions(from: ExecutionStatus): readonly ExecutionStatus[] {
  return TRANSITIONS[from];
}

export function canTransitionExecution(from: ExecutionStatus, to: ExecutionStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

function statusLabel(value: unknown): string {
  return isExecutionStatus(value) ? EXECUTION_STATUS_LABELS[value] : String(value);
}

export function assertExecutionTransition(from: ExecutionStatus, to: ExecutionStatus): void {
  if (!isExecutionStatus(from) || !isExecutionStatus(to) || !canTransitionExecution(from, to))
    throw new ExecutionContractError(
      'ILLEGAL_TRANSITION',
      `执行状态不能从“${statusLabel(from)}”变为“${statusLabel(to)}”。`,
    );
}

export function isTerminalExecutionStatus(status: ExecutionStatus): boolean {
  return TRANSITIONS[status].length === 0;
}

/** Cancellation is accepted until output processing starts; collected outputs are never discarded. */
export function isCancellableExecutionStatus(status: ExecutionStatus): boolean {
  return TRANSITIONS[status].includes('CANCELLED');
}

/** Runtime phase inside RUNNING, reported by the runtime and persisted with the task. */
export type ExecutionRuntimePhase = 'NOT_SUBMITTED' | 'QUEUED' | 'EXECUTING' | 'FINISHED';

/** Director Core public ExecutionStatus vocabulary (`hairuibo-execution-task/1`). */
export type CoreExecutionStatusProjection =
  'created' | 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

/**
 * Projection of the workstation lifecycle onto Director Core's public execution status, so every
 * recorded transition can also be checked by Core's own `validateExecutionTransition`.
 */
export function projectCoreExecutionStatus(
  status: ExecutionStatus,
  phase: ExecutionRuntimePhase,
): CoreExecutionStatusProjection {
  switch (status) {
    case 'CREATED':
    case 'VALIDATING':
    case 'READY':
      return 'created';
    case 'RUNNING':
      return phase === 'EXECUTING' || phase === 'FINISHED' ? 'running' : 'queued';
    case 'PROCESSING_OUTPUT':
      return 'running';
    case 'COMPLETED':
      return 'completed';
    case 'FAILED':
      return 'failed';
    case 'CANCELLED':
      return 'cancelled';
  }
}
