/**
 * IPC registration for M13 generation execution. Channels are accepted only from the main window's
 * renderer; the ComfyUI mirror and overlay can reach none of them.
 */
import { ipcMain, shell } from 'electron';
import type { BrowserWindow } from 'electron';
import { EXECUTION_CHANNELS, EXECUTION_EVENTS } from '@hairuibo/ipc-contracts';
import { EXECUTION_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import type { RuntimeAdapter } from '@hairuibo/execution-domain';
import { getSharedProjectSession } from '../ipc/project-session-access';
import { registerProjectCloseHook } from '../ipc/project-close-hooks';
import { executionIpcError, isExecutionChannel } from './execution-boundary';
import { ExecutionMainService } from './execution-main-service';
import { createOverlayTasksHandler } from '../comfyui/comfy-overlay-tasks';
import type { ComfyOverlayTasksBridge } from '../comfyui/comfy-overlay-tasks';

export function registerExecutionHandlers(
  window: BrowserWindow,
  runtime: RuntimeAdapter,
  /** M14: the unified ComfyUI panel (in the overlay view) shows the same tasks through the same service. */
  overlay?: ComfyOverlayTasksBridge,
): () => void {
  const owner = getSharedProjectSession();
  const service = new ExecutionMainService({
    current: () => {
      const context = owner.getCurrentContext();
      return context
        ? {
            projectId: context.projectId,
            sessionId: context.sessionId,
            projectRoot: context.projectRoot,
            readOnly: context.readOnly,
          }
        : null;
    },
    db: () => owner.getDb(),
    runtime,
    openPath: (path) => shell.openPath(path),
    notify: (event) => {
      if (!window.isDestroyed()) window.webContents.send(EXECUTION_EVENTS.CHANGED, event);
      overlay?.notify(event);
    },
    onError: (error) => {
      console.error('[生成任务] 后台步骤未完成', error instanceof Error ? error.name : 'unknown');
    },
  });

  for (const channel of Object.values(EXECUTION_CHANNELS))
    ipcMain.handle(channel, async (event, input: unknown) => {
      try {
        if (event.sender !== window.webContents)
          throw new HairuiboError(EXECUTION_ERROR_CODES.EXECUTION_CONTRACT, '请求来源无效。');
        if (!isExecutionChannel(channel))
          throw new HairuiboError(EXECUTION_ERROR_CODES.EXECUTION_CONTRACT, '生成任务请求无效。');
        return { ok: true, value: await service.run(channel, input) };
      } catch (error) {
        return { ok: false, error: executionIpcError(error) };
      }
    });

  overlay?.setHandler(
    createOverlayTasksHandler({
      current: () => {
        const context = owner.getCurrentContext();
        return context
          ? {
              projectId: context.projectId,
              sessionId: context.sessionId,
              readOnly: context.readOnly,
            }
          : null;
      },
      run: (channel, input) => service.run(channel, input),
    }),
  );

  // Closing the project releases the session's runtime state immediately (history stays in the DB).
  const removeCloseHook = registerProjectCloseHook(() => {
    void service.heartbeat();
  });
  service.start();

  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    removeCloseHook();
    overlay?.setHandler(null);
    service.dispose();
    for (const channel of Object.values(EXECUTION_CHANNELS)) ipcMain.removeHandler(channel);
  };
  window.on('closed', dispose);
  return dispose;
}
