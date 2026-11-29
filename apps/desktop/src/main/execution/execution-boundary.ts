/**
 * M13 IPC boundary: strict request shapes (no extra keys, UUIDs only) and renderer-safe errors.
 */
import { EXECUTION_CHANNELS, serializeIpcError } from '@hairuibo/ipc-contracts';
import type { ExecutionIpcRequestMap, ExecutionRequestScope } from '@hairuibo/ipc-contracts';
import { EXECUTION_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import { ExecutionContractError, ExecutionFailureError } from '@hairuibo/execution-domain';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export function executionInvalid(): never {
  throw new HairuiboError(
    EXECUTION_ERROR_CODES.EXECUTION_CONTRACT,
    '生成任务请求无效，请重新操作。',
  );
}

function uuid(value: unknown): void {
  if (typeof value !== 'string' || !UUID.test(value)) executionInvalid();
}

const EXTRA: Readonly<Record<string, readonly string[]>> = {
  [EXECUTION_CHANNELS.SOURCES]: [],
  [EXECUTION_CHANNELS.LIST]: ['offset?'],
  [EXECUTION_CHANNELS.DETAIL]: ['taskId'],
  [EXECUTION_CHANNELS.CREATE]: ['workflowRecordId', 'generationSegmentId'],
  [EXECUTION_CHANNELS.CANCEL]: ['taskId'],
  [EXECUTION_CHANNELS.RETRY]: ['taskId'],
  [EXECUTION_CHANNELS.OPEN_RESULT]: ['taskId', 'resultId'],
};

export function validateExecutionRequest<T extends keyof ExecutionIpcRequestMap>(
  channel: T,
  value: unknown,
): ExecutionIpcRequestMap[T] {
  const fields = EXTRA[channel];
  if (!fields || value === null || typeof value !== 'object' || Array.isArray(value))
    return executionInvalid();
  const row = value as Record<string, unknown>;
  const required = ['projectId', 'sessionId', ...fields.filter((key) => !key.endsWith('?'))];
  const allowed = [...required, ...fields.map((key) => key.replace(/\?$/u, ''))];
  if (
    required.some((key) => !Object.hasOwn(row, key)) ||
    Object.keys(row).some((key) => !allowed.includes(key))
  )
    executionInvalid();
  uuid(row['projectId']);
  if (typeof row['sessionId'] !== 'string' || !/^[A-Za-z0-9-]{1,128}$/u.test(row['sessionId']))
    executionInvalid();
  for (const key of ['taskId', 'workflowRecordId', 'generationSegmentId', 'resultId'])
    if (Object.hasOwn(row, key)) uuid(row[key]);
  if (
    Object.hasOwn(row, 'offset') &&
    (typeof row['offset'] !== 'number' ||
      !Number.isSafeInteger(row['offset']) ||
      row['offset'] < 0 ||
      row['offset'] > 100_000)
  )
    executionInvalid();
  return row as unknown as ExecutionIpcRequestMap[T];
}

export function isExecutionChannel(channel: string): channel is keyof ExecutionIpcRequestMap {
  return (Object.values(EXECUTION_CHANNELS) as string[]).includes(channel);
}

export type { ExecutionRequestScope };

/** Renderer-safe errors: registered codes keep their message; anything else is generic. */
export function executionIpcError(error: unknown): { code: string; message: string } {
  if (error instanceof HairuiboError && error.code.startsWith('HAIRUIBO_EXE_')) {
    const { code, message } = serializeIpcError(error);
    return { code, message };
  }
  if (error instanceof ExecutionFailureError || error instanceof ExecutionContractError)
    return { code: EXECUTION_ERROR_CODES.EXECUTION_OPERATION_FAILED, message: error.message };
  return {
    code: EXECUTION_ERROR_CODES.EXECUTION_OPERATION_FAILED,
    message: '生成任务操作未完成，请重试。',
  };
}
