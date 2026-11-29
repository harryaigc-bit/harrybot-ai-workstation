import { COMFYUI_CHANNELS, COMFYUI_EVENTS } from '@hairuibo/ipc-contracts';
import type {
  ColabStateView,
  ComfyUiApi,
  ComfyUiIpcResponseMap,
  ComfyUiRequestMap,
  ComfyUiViewMap,
  IpcChannel,
  IpcResponseMap,
} from '@hairuibo/ipc-contracts';
import type { ComfyConnectionView, ComfyImportProgress } from '@hairuibo/workflow-domain';

type Subscribe = (channel: string, listener: (payload: unknown) => void) => () => void;

/** M12 ComfyUI mirror, workflow import and Colab compute API for the main renderer. */
export function createComfyUiApi(
  invokeChannel: <T extends IpcChannel>(
    channel: T,
    ...args: unknown[]
  ) => Promise<T extends keyof IpcResponseMap ? IpcResponseMap[T] : unknown>,
  subscribe: Subscribe,
): ComfyUiApi {
  const invoke = async <T extends keyof ComfyUiRequestMap>(
    channel: T,
    request: ComfyUiRequestMap[T],
  ): Promise<ComfyUiViewMap[T]> => {
    let result: ComfyUiIpcResponseMap[T];
    try {
      result = (await invokeChannel(channel, request)) as ComfyUiIpcResponseMap[T];
    } catch {
      throw new Error('ComfyUI 连接中断，请重新打开页面后重试。');
    }
    if (result.ok) return result.value;
    throw Object.assign(new Error(result.error.message), { code: result.error.code });
  };
  return {
    STATE: (r) => invoke(COMFYUI_CHANNELS.STATE, r),
    CONNECT: (r) => invoke(COMFYUI_CHANNELS.CONNECT, r),
    RECONNECT: (r) => invoke(COMFYUI_CHANNELS.RECONNECT, r),
    LAYOUT: (r) => invoke(COMFYUI_CHANNELS.LAYOUT, r),
    GENERATE_VIDEO: (r) => invoke(COMFYUI_CHANNELS.GENERATE_VIDEO, r),
    VIDEO_STATUS: (r) => invoke(COMFYUI_CHANNELS.VIDEO_STATUS, r),
    CANCEL_VIDEO: (r) => invoke(COMFYUI_CHANNELS.CANCEL_VIDEO, r),
    IMPORT_JSON: (r) => invoke(COMFYUI_CHANNELS.IMPORT_JSON, r),
    IMPORT_PACKAGE: (r) => invoke(COMFYUI_CHANNELS.IMPORT_PACKAGE, r),
    CANCEL_IMPORT: (r) => invoke(COMFYUI_CHANNELS.CANCEL_IMPORT, r),
    COLAB: (r) => invoke(COMFYUI_CHANNELS.COLAB, r),
    onStateChanged: (listener) =>
      subscribe(COMFYUI_EVENTS.STATE_CHANGED, (payload) =>
        listener(payload as ComfyConnectionView),
      ),
    onProgress: (listener) =>
      subscribe(COMFYUI_EVENTS.IMPORT_PROGRESS, (payload) =>
        listener(payload as ComfyImportProgress),
      ),
    onColabChanged: (listener) =>
      subscribe(COMFYUI_EVENTS.COLAB_CHANGED, (payload) =>
        listener(payload as ColabStateView),
      ),
  };
}
