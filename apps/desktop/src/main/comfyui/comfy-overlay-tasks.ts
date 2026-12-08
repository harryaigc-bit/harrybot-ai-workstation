import { EXECUTION_CHANNELS } from '@hairuibo/ipc-contracts';
import type {
  ComfyOverlayTasksRequest,
  ExecutionChangedEvent,
  ComfyOverlayTasksView,
  ExecutionIpcRequestMap,
} from '@hairuibo/ipc-contracts';
import { EXECUTION_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import { executionIpcError } from '../execution/execution-boundary';
export class ComfyTasksError extends Error {
  constructor(readonly payload: { code: string; message: string }) {
    super(payload.message);
  }
}
export interface ComfyOverlayTasksBridge {
  setHandler: (handler: ((input: unknown) => Promise<ComfyOverlayTasksView>) | null) => void;
  notify: (event: ExecutionChangedEvent) => void;
}
export interface OverlayTasksDeps {
  current: () => { projectId: string; sessionId: string; readOnly: boolean } | null;
  run: (channel: keyof ExecutionIpcRequestMap, input: unknown) => Promise<unknown>;
}
const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
function invalid(): never {
  throw new HairuiboError(
    EXECUTION_ERROR_CODES.EXECUTION_CONTRACT,
    '生成任务请求无效，请重新操作。',
  );
}
const FIELDS: Readonly<Record<string, { channel: keyof ExecutionIpcRequestMap; keys: string[] }>> =
  {
    SOURCES: { channel: EXECUTION_CHANNELS.SOURCES, keys: [] },
    LIST: { channel: EXECUTION_CHANNELS.LIST, keys: ['offset'] },
    DETAIL: { channel: EXECUTION_CHANNELS.DETAIL, keys: ['taskId'] },
    CREATE: {
      channel: EXECUTION_CHANNELS.CREATE,
      keys: ['workflowRecordId', 'generationSegmentId'],
    },
    CANCEL: { channel: EXECUTION_CHANNELS.CANCEL, keys: ['taskId'] },
    RETRY: { channel: EXECUTION_CHANNELS.RETRY, keys: ['taskId'] },
    OPEN_RESULT: { channel: EXECUTION_CHANNELS.OPEN_RESULT, keys: ['taskId', 'resultId'] },
  };
export function createOverlayTasksHandler(
  deps: OverlayTasksDeps,
): (input: unknown) => Promise<ComfyOverlayTasksView> {
  return async (input) => {
    try {
      if (!isRecord(input) || typeof input['op'] !== 'string') return invalid();
      const op = input['op'];
      const context = deps.current();
      if (op === 'PROJECT') {
        if (Object.keys(input).length !== 1) invalid();
        return {
          op: 'PROJECT',
          value: context
            ? {
                projectId: context.projectId,
                sessionId: context.sessionId,
                readOnly: context.readOnly,
              }
            : null,
        };
      }
      const known = Object.hasOwn(FIELDS, op) ? FIELDS[op] : undefined;
      if (!known) return invalid();
      if (Object.keys(input).some((key) => key !== 'op' && !known.keys.includes(key))) invalid();
      if (!context) {
        throw new HairuiboError(
          EXECUTION_ERROR_CODES.EXECUTION_CONTRACT,
          '请先在作品集中打开项目。',
        );
      }
      const fields: Record<string, unknown> = {};
      for (const key of known.keys) if (Object.hasOwn(input, key)) fields[key] = input[key];
      const value = await deps.run(known.channel, {
        ...fields,
        projectId: context.projectId,
        sessionId: context.sessionId,
      });
      return { op, value } as ComfyOverlayTasksView;
    } catch (error) {
      throw new ComfyTasksError(executionIpcError(error));
    }
  };
}
export type { ComfyOverlayTasksRequest };
