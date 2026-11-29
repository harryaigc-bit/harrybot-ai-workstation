/**
 * Gives the M13 `ExecutionStore` the same shape of API it gets in the main window, over the
 * overlay's single task channel. Scope (project, session) is added by Main, so the requests here
 * leave it out; the store, and therefore every rule about tasks, is the one the main window uses.
 */
import type {
  ComfyOverlayApi,
  ComfyOverlayTasksRequest,
  ComfyOverlayTasksViewMap,
} from '@hairuibo/ipc-contracts';
import type { ExecutionPageApi } from '../execution/execution-store';

type Api = Pick<ComfyOverlayApi, 'TASKS' | 'onTasksChanged'>;

async function ask<Op extends keyof ComfyOverlayTasksViewMap>(
  api: Api,
  op: Op,
  request: ComfyOverlayTasksRequest,
): Promise<ComfyOverlayTasksViewMap[Op]> {
  const view = await api.TASKS(request);
  if (view.op !== op) throw new Error('生成任务返回的内容不符，请重新打开面板。');
  return view.value as ComfyOverlayTasksViewMap[Op];
}

export function overlayExecutionApi(api: Api): ExecutionPageApi {
  return {
    getCurrentProjectContext: () => ask(api, 'PROJECT', { op: 'PROJECT' }),
    execution: {
      SOURCES: () => ask(api, 'SOURCES', { op: 'SOURCES' }),
      LIST: (request) =>
        ask(api, 'LIST', {
          op: 'LIST',
          ...(request.offset !== undefined ? { offset: request.offset } : {}),
        }),
      DETAIL: (request) => ask(api, 'DETAIL', { op: 'DETAIL', taskId: request.taskId }),
      CREATE: (request) =>
        ask(api, 'CREATE', {
          op: 'CREATE',
          workflowRecordId: request.workflowRecordId,
          generationSegmentId: request.generationSegmentId,
        }),
      CANCEL: (request) => ask(api, 'CANCEL', { op: 'CANCEL', taskId: request.taskId }),
      RETRY: (request) => ask(api, 'RETRY', { op: 'RETRY', taskId: request.taskId }),
      OPEN_RESULT: (request) =>
        ask(api, 'OPEN_RESULT', {
          op: 'OPEN_RESULT',
          taskId: request.taskId,
          resultId: request.resultId,
        }),
      onChanged: (listener) => api.onTasksChanged(listener),
    },
  };
}
