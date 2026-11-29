/**
 * The generation tasks of the unified ComfyUI panel (M14).
 *
 * The panel lives in the workstation-owned overlay view because DOM in the main window cannot paint
 * above the native ComfyUI view. The M13 execution channels stay closed to the overlay (see
 * `execution-handlers.ts`); this bridge is the single overlay channel that forwards each operation to
 * the SAME `ExecutionMainService` the main window uses, so there is no second task engine. Main adds
 * the scope (project, session) from the open project, the overlay never chooses it, and the service
 * validates the request exactly as it does for the main window.
 */
import { EXECUTION_CHANNELS } from '@hairuibo/ipc-contracts';
import type {
  ComfyOverlayTasksRequest,
  ExecutionChangedEvent,
  ComfyOverlayTasksView,
  ExecutionIpcRequestMap,
} from '@hairuibo/ipc-contracts';
import { EXECUTION_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import { executionIpcError } from '../execution/execution-boundary';

/** Carries an already renderer-safe `{ code, message }` through the overlay IPC error handling. */
export class ComfyTasksError extends Error {
  constructor(readonly payload: { code: string; message: string }) {
    super(payload.message);
  }
}

/** What Main hands to the execution side: where the overlay's task requests go and how events reach it. */
export interface ComfyOverlayTasksBridge {
  setHandler: (handler: ((input: unknown) => Promise<ComfyOverlayTasksView>) | null) => void;
  notify: (event: ExecutionChangedEvent) => void;
}

export interface OverlayTasksDeps {
  /** The open project, or null when none is open. */
  current: () => { projectId: string; sessionId: string; readOnly: boolean } | null;
  /** The execution service's own entry point (strict validation inside). */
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

/** Operations other than PROJECT, with the fields each one may carry. */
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
