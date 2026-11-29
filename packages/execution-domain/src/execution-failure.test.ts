import { describe, expect, it } from 'vitest';
import {
  EXECUTION_FAILURE_CODES,
  EXECUTION_FAILURE_MESSAGES,
  MAX_EXECUTION_ATTEMPTS,
  ExecutionFailureError,
  boundedFailureDetail,
  createExecutionFailure,
  failureCodeOf,
  isRetryableFailureCode,
} from './execution-failure';
import { ExecutionContractError } from './execution-contract-error';

const AT = '2026-10-11T00:00:00.000Z';

describe('execution failure handling', () => {
  it('covers the required failure codes with Chinese messages', () => {
    for (const code of [
      'WORKFLOW_INVALID',
      'MODEL_MISSING',
      'PROVIDER_UNAVAILABLE',
      'EXECUTION_TIMEOUT',
      'OUTPUT_MISSING',
    ])
      expect(EXECUTION_FAILURE_CODES).toContain(code);
    for (const code of EXECUTION_FAILURE_CODES)
      expect(EXECUTION_FAILURE_MESSAGES[code]).toMatch(/\p{Script=Han}/u);
  });

  it('records code, message, stage and retry information', () => {
    const failure = createExecutionFailure({
      code: 'EXECUTION_TIMEOUT',
      stage: 'RUNNING',
      attempt: 2,
      occurredAt: AT,
      detail: 'no history after 3600 s',
    });
    expect(failure).toEqual({
      code: 'EXECUTION_TIMEOUT',
      message: EXECUTION_FAILURE_MESSAGES.EXECUTION_TIMEOUT,
      stage: 'RUNNING',
      retry: { retryable: true, attempt: 2, maxAttempts: MAX_EXECUTION_ATTEMPTS },
      detail: 'no history after 3600 s',
      occurredAt: AT,
    });
  });

  it('marks source/contract failures as not retryable and exhausts the attempt budget', () => {
    for (const code of [
      'WORKFLOW_INVALID',
      'CAPABILITY_MISMATCH',
      'PACKAGE_INVALID',
      'SOURCE_CHANGED',
    ] as const)
      expect(isRetryableFailureCode(code)).toBe(false);
    for (const code of [
      'MODEL_MISSING',
      'PROVIDER_UNAVAILABLE',
      'OUTPUT_MISSING',
      'INTERRUPTED',
    ] as const)
      expect(isRetryableFailureCode(code)).toBe(true);
    const last = createExecutionFailure({
      code: 'EXECUTION_FAILED',
      stage: 'RUNNING',
      attempt: MAX_EXECUTION_ATTEMPTS,
      occurredAt: AT,
    });
    expect(last.retry.retryable).toBe(false);
  });

  it('bounds technical detail and strips control characters', () => {
    expect(boundedFailureDetail('a\u0000b\u0007c')).toBe('abc');
    expect(boundedFailureDetail('   ')).toBeNull();
    expect(boundedFailureDetail(null)).toBeNull();
    expect(boundedFailureDetail('x'.repeat(5000))?.length).toBe(1000);
  });

  it('refuses malformed failure records', () => {
    expect(() =>
      createExecutionFailure({
        code: 'NOPE' as 'INTERRUPTED',
        stage: 'RUNNING',
        attempt: 1,
        occurredAt: AT,
      }),
    ).toThrow(ExecutionContractError);
    expect(() =>
      createExecutionFailure({ code: 'INTERRUPTED', stage: 'RUNNING', attempt: 0, occurredAt: AT }),
    ).toThrow(ExecutionContractError);
  });

  it('maps thrown errors to codes without swallowing unknown errors', () => {
    expect(failureCodeOf(new ExecutionFailureError('MODEL_MISSING', 'x'), 'EXECUTION_FAILED')).toBe(
      'MODEL_MISSING',
    );
    expect(failureCodeOf(new Error('boom'), 'EXECUTION_FAILED')).toBe('EXECUTION_FAILED');
    const error = new ExecutionFailureError('OUTPUT_MISSING');
    expect(error.message).toBe(EXECUTION_FAILURE_MESSAGES.OUTPUT_MISSING);
    expect(error.detail).toBeNull();
  });
});
