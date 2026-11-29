import { EXECUTION_CHANNELS, EXECUTION_EVENTS } from '@hairuibo/ipc-contracts';
import type {
  ExecutionApi,
  ExecutionChangedEvent,
  ExecutionIpcRequestMap,
  ExecutionIpcResponseMap,
  ExecutionViewMap,
  IpcChannel,
  IpcResponseMap,
} from '@hairuibo/ipc-contracts';

type Subscribe = (channel: string, listener: (payload: unknown) => void) => () => void;

/** M13 generation execution API: one method per channel plus the guarded change event. */
export function createExecutionApi(
  invokeChannel: <T extends IpcChannel>(
    channel: T,
    ...args: unknown[]
  ) => Promise<T extends keyof IpcResponseMap ? IpcResponseMap[T] : unknown>,
  subscribe: Subscribe,
): ExecutionApi {
  const invoke = async <T extends keyof ExecutionIpcRequestMap>(
    channel: T,
    request: ExecutionIpcRequestMap[T],
  ): Promise<ExecutionViewMap[T]> => {
    let result: ExecutionIpcResponseMap[T];
    try {
      result = (await invokeChannel(channel, request)) as ExecutionIpcResponseMap[T];
    } catch {
      throw new Error('生成任务连接中断，请重新打开页面后重试。');
    }
    if (result.ok) return result.value;
    throw Object.assign(new Error(result.error.message), { code: result.error.code });
  };
  return {
    SOURCES: (r) => invoke(EXECUTION_CHANNELS.SOURCES, r),
    LIST: (r) => invoke(EXECUTION_CHANNELS.LIST, r),
    DETAIL: (r) => invoke(EXECUTION_CHANNELS.DETAIL, r),
    CREATE: (r) => invoke(EXECUTION_CHANNELS.CREATE, r),
    CANCEL: (r) => invoke(EXECUTION_CHANNELS.CANCEL, r),
    RETRY: (r) => invoke(EXECUTION_CHANNELS.RETRY, r),
    OPEN_RESULT: (r) => invoke(EXECUTION_CHANNELS.OPEN_RESULT, r),
    onChanged: (listener) =>
      subscribe(EXECUTION_EVENTS.CHANGED, (payload) => listener(payload as ExecutionChangedEvent)),
  };
}
