/**
 * Preload for the workstation-owned ComfyUI import overlay ONLY (M12).
 * Exposes exactly the overlay channels; never raw ipcRenderer, Node, files or other domains.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { COMFYUI_OVERLAY_CHANNELS, COMFYUI_OVERLAY_EVENTS } from '@hairuibo/ipc-contracts';
import type {
  ColabStateView,
  ComfyOverlayApi,
  ExecutionChangedEvent,
  ComfyOverlayContext,
  ComfyOverlayIpcResponseMap,
  ComfyOverlayRequestMap,
  ComfyOverlayViewMap,
} from '@hairuibo/ipc-contracts';
import type { ComfyImportProgress } from '@hairuibo/workflow-domain';

async function invoke<T extends keyof ComfyOverlayRequestMap>(
  channel: T,
  request: ComfyOverlayRequestMap[T],
): Promise<ComfyOverlayViewMap[T]> {
  let result: ComfyOverlayIpcResponseMap[T];
  try {
    result = (await ipcRenderer.invoke(channel, request)) as ComfyOverlayIpcResponseMap[T];
  } catch {
    throw new Error('导入通道中断，请重试。');
  }
  if (result.ok) return result.value;
  throw Object.assign(new Error(result.error.message), { code: result.error.code });
}

function on(channel: string, listener: (payload: unknown) => void): () => void {
  const wrapped = (_event: unknown, payload: unknown): void => listener(payload);
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
  };
}

export function createComfyOverlayApi(): ComfyOverlayApi {
  return {
    CONTEXT: (r) => invoke(COMFYUI_OVERLAY_CHANNELS.CONTEXT, r),
    FRAME: (r) => invoke(COMFYUI_OVERLAY_CHANNELS.FRAME, r),
    IMPORT_JSON: (r) => invoke(COMFYUI_OVERLAY_CHANNELS.IMPORT_JSON, r),
    IMPORT_PACKAGE: (r) => invoke(COMFYUI_OVERLAY_CHANNELS.IMPORT_PACKAGE, r),
    CANCEL_IMPORT: (r) => invoke(COMFYUI_OVERLAY_CHANNELS.CANCEL_IMPORT, r),
    TASKS: (r) => invoke(COMFYUI_OVERLAY_CHANNELS.TASKS, r),
    COLAB: (r) => invoke(COMFYUI_OVERLAY_CHANNELS.COLAB, r),
    onContextChanged: (listener) =>
      on(COMFYUI_OVERLAY_EVENTS.CONTEXT_CHANGED, (payload) =>
        listener(payload as ComfyOverlayContext),
      ),
    onProgress: (listener) =>
      on(COMFYUI_OVERLAY_EVENTS.PROGRESS, (payload) => listener(payload as ComfyImportProgress)),
    onTasksChanged: (listener) =>
      on(COMFYUI_OVERLAY_EVENTS.TASKS_CHANGED, (payload) =>
        listener(payload as ExecutionChangedEvent),
      ),
    onColabChanged: (listener) =>
      on(COMFYUI_OVERLAY_EVENTS.COLAB_CHANGED, (payload) => listener(payload as ColabStateView)),
  };
}

contextBridge.exposeInMainWorld('hairuiboComfyOverlay', createComfyOverlayApi());
