import { ipcRenderer, type IpcRendererEvent } from 'electron';
import {
  CODEX_CHANNEL,
  CODEX_CHANGED,
  CODEX_IMAGE_CHANNEL,
  type CodexCommand,
  type CodexView,
  type HairuiboCodexApi,
} from '../shared/codex';
export function createCodexApi(channel = CODEX_CHANNEL, changed = CODEX_CHANGED): HairuiboCodexApi {
  const invoke = (command: CodexCommand): Promise<CodexView> =>
    ipcRenderer.invoke(channel, command) as Promise<CodexView>;
  return {
    setup: () => ipcRenderer.invoke(channel, { action: 'setup' }) as Promise<CodexView>,
    ...(channel === CODEX_CHANNEL
      ? { newThread: () => ipcRenderer.invoke(channel, { action: 'newThread' }) as Promise<CodexView> }
      : {}),
    read: () => invoke({ action: 'read' }),
    connect: (projectId) => invoke({ action: 'connect', projectId }),
    send: (requestId, text, model, page) =>
      invoke({
        action: 'send',
        requestId,
        text,
        ...(model ? { model } : {}),
        ...(page ? { page } : {}),
      }),
    cancel: () => invoke({ action: 'cancel' }),
    reset: () => invoke({ action: 'reset' }),
    disconnect: () => invoke({ action: 'disconnect' }),
    image: (id, projectId) =>
      ipcRenderer.invoke(CODEX_IMAGE_CHANNEL, projectId ? { id, projectId } : id) as Promise<string>,
    onChanged: (listener) => {
      const callback = (_event: IpcRendererEvent, view: CodexView): void => listener(view);
      ipcRenderer.on(changed, callback);
      return () => {
        ipcRenderer.removeListener(changed, callback);
      };
    },
  };
}
