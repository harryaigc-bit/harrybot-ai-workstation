/**
 * M13 failure model. Every failure records a code, a Chinese message, the stage (status) where it
 * happened and retry information. Nothing fails silently.
 */
import { ExecutionContractError } from './execution-contract-error';
import { isExecutionStatus } from './execution-status';
import type { ExecutionStatus } from './execution-status';

export const EXECUTION_FAILURE_CODES = [
  'WORKFLOW_INVALID',
  'MODEL_MISSING',
  'PROVIDER_UNAVAILABLE',
  'CAPABILITY_MISMATCH',
  'PACKAGE_INVALID',
  'SOURCE_CHANGED',
  'RUNTIME_REJECTED',
  'EXECUTION_FAILED',
  'EXECUTION_TIMEOUT',
  'OUTPUT_MISSING',
  'OUTPUT_INVALID',
  'INTERRUPTED',
] as const;
export type ExecutionFailureCode = (typeof EXECUTION_FAILURE_CODES)[number];

/** A task may be re-executed at most this many times in total (first run included). */
export const MAX_EXECUTION_ATTEMPTS = 5;

export const EXECUTION_FAILURE_MESSAGES: Readonly<Record<ExecutionFailureCode, string>> = {
  WORKFLOW_INVALID: '工作流无效或已被修改，无法执行。',
  MODEL_MISSING: 'ComfyUI 缺少执行所需的模型或节点。',
  PROVIDER_UNAVAILABLE: 'ComfyUI 当前不可用，请先在 ComfyUI 页面连接。',
  CAPABILITY_MISMATCH: '执行环境的能力与生成包要求不一致。',
  PACKAGE_INVALID: '生成执行包无效或已不再可用。',
  SOURCE_CHANGED: '生成来源已变化，请重新导出工作流后再执行。',
  RUNTIME_REJECTED: 'ComfyUI 拒绝了此任务。',
  EXECUTION_FAILED: 'ComfyUI 执行失败。',
  EXECUTION_TIMEOUT: '执行超时，ComfyUI 未在限定时间内完成。',
  OUTPUT_MISSING: '执行已结束，但没有找到输出文件。',
  OUTPUT_INVALID: '输出文件无效，无法保存为素材。',
  INTERRUPTED: '执行过程被中断（应用或项目已关闭）。',
};

/** Whether running the same source again can reasonably succeed without changing the source. */
const RETRYABLE: Readonly<Record<ExecutionFailureCode, boolean>> = {
  WORKFLOW_INVALID: false,
  MODEL_MISSING: true,
  PROVIDER_UNAVAILABLE: true,
  CAPABILITY_MISMATCH: false,
  PACKAGE_INVALID: false,
  SOURCE_CHANGED: false,
  RUNTIME_REJECTED: true,
  EXECUTION_FAILED: true,
  EXECUTION_TIMEOUT: true,
  OUTPUT_MISSING: true,
  OUTPUT_INVALID: true,
  INTERRUPTED: true,
};

export interface ExecutionRetryInfo {
  /** The failure kind allows a retry and the attempt budget is not exhausted. */
  retryable: boolean;
  /** 1-based attempt number of the failed task. */
  attempt: number;
  maxAttempts: number;
}

export interface ExecutionFailure {
  code: ExecutionFailureCode;
  message: string;
  /** Status in which the failure happened. */
  stage: ExecutionStatus;
  retry: ExecutionRetryInfo;
  /** Bounded technical detail (never credentials or raw media). */
  detail: string | null;
  occurredAt: string;
}

/** Thrown by runtime adapters and services; converted into a recorded ExecutionFailure. */
export class ExecutionFailureError extends Error {
  constructor(
    readonly code: ExecutionFailureCode,
    readonly detail: string | null = null,
  ) {
    super(EXECUTION_FAILURE_MESSAGES[code]);
    this.name = 'ExecutionFailureError';
  }
}

export function isExecutionFailureCode(value: unknown): value is ExecutionFailureCode {
  return (
    typeof value === 'string' && (EXECUTION_FAILURE_CODES as readonly string[]).includes(value)
  );
}

export function isRetryableFailureCode(code: ExecutionFailureCode): boolean {
  return RETRYABLE[code];
}

const MAX_DETAIL = 1000;

export function boundedFailureDetail(detail: string | null | undefined): string | null {
  if (typeof detail !== 'string') return null;
  const cleaned = Array.from(detail)
    .filter((character) => character === '\n' || character.charCodeAt(0) >= 32)
    .join('')
    .trim();
  return cleaned ? cleaned.slice(0, MAX_DETAIL) : null;
}

export function createExecutionFailure(input: {
  code: ExecutionFailureCode;
  stage: ExecutionStatus;
  attempt: number;
  occurredAt: string;
  detail?: string | null;
}): ExecutionFailure {
  if (!isExecutionFailureCode(input.code) || !isExecutionStatus(input.stage))
    throw new ExecutionContractError('INVALID_FAILURE', '失败记录无效。');
  if (!Number.isSafeInteger(input.attempt) || input.attempt < 1)
    throw new ExecutionContractError('INVALID_FAILURE', '执行次数无效。');
  return {
    code: input.code,
    message: EXECUTION_FAILURE_MESSAGES[input.code],
    stage: input.stage,
    retry: {
      retryable: RETRYABLE[input.code] && input.attempt < MAX_EXECUTION_ATTEMPTS,
      attempt: input.attempt,
      maxAttempts: MAX_EXECUTION_ATTEMPTS,
    },
    detail: boundedFailureDetail(input.detail),
    occurredAt: input.occurredAt,
  };
}

/** Map any thrown value to a failure code; unknown errors are reported, never swallowed. */
export function failureCodeOf(
  error: unknown,
  fallback: ExecutionFailureCode,
): ExecutionFailureCode {
  return error instanceof ExecutionFailureError ? error.code : fallback;
}
