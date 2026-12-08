import { HairuiboError } from '@hairuibo/error-codes';
export interface SerializedIpcError {
  code: string;
  message: string;
  context?: Record<string, unknown>;
}
export function serializeIpcError(error: unknown): SerializedIpcError {
  if (error instanceof HairuiboError) {
    return {
      code: error.code,
      message: error.message,
      context: error.context,
    };
  }
  return { code: 'UNKNOWN_ERROR', message: '操作失败，请稍后重试。' };
}
