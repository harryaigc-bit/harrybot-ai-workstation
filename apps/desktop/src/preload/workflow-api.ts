import { WORKFLOW_CHANNELS } from '@hairuibo/ipc-contracts';
import type {
  WorkflowApi,
  WorkflowIpcRequestMap,
  WorkflowViewMap,
  WorkflowIpcResponseMap,
  IpcChannel,
  IpcResponseMap,
} from '@hairuibo/ipc-contracts';
export function createWorkflowApi(
  invokeChannel: <T extends IpcChannel>(
    channel: T,
    ...args: unknown[]
  ) => Promise<T extends keyof IpcResponseMap ? IpcResponseMap[T] : unknown>,
): WorkflowApi {
  const invoke = async <T extends keyof WorkflowIpcRequestMap>(
    channel: T,
    request: WorkflowIpcRequestMap[T],
  ): Promise<WorkflowViewMap[T]> => {
    let result: WorkflowIpcResponseMap[T];
    try {
      result = (await invokeChannel(channel, request)) as WorkflowIpcResponseMap[T];
    } catch {
      throw new Error('工作流连接中断，请重新打开页面后重试。');
    }
    if (result.ok) return result.value;
    throw Object.assign(new Error(result.error.message), { code: result.error.code });
  };
  return {
    CONTEXT: (r) => invoke(WORKFLOW_CHANNELS.CONTEXT, r),
    SOURCE: (r) => invoke(WORKFLOW_CHANNELS.SOURCE, r),
    IMPORT: (r) => invoke(WORKFLOW_CHANNELS.IMPORT, r),
    SAVE_TEMPLATE: (r) => invoke(WORKFLOW_CHANNELS.SAVE_TEMPLATE, r),
    INSPECT_TEMPLATE: (r) => invoke(WORKFLOW_CHANNELS.INSPECT_TEMPLATE, r),
    CHECK: (r) => invoke(WORKFLOW_CHANNELS.CHECK, r),
    EXPORT: (r) => invoke(WORKFLOW_CHANNELS.EXPORT, r),
    RECORDS: (r) => invoke(WORKFLOW_CHANNELS.RECORDS, r),
    OPEN_RECORD: (r) => invoke(WORKFLOW_CHANNELS.OPEN_RECORD, r),
    CANCEL: (r) => invoke(WORKFLOW_CHANNELS.CANCEL, r),
  };
}
