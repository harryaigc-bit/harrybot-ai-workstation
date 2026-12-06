import { ipcRenderer, type IpcRendererEvent } from 'electron';
import {
  CODEX_CHANNEL,
  CODEX_CHANGED,
  CODEX_IMAGE_CHANNEL,
  OLLAMA_CHANNEL,
  OLLAMA_HARDWARE_CHANNEL,
  OLLAMA_IMAGE_CHANNEL,
  type CodexCommand,
  type CodexView,
  type HairuiboCodexApi,
} from '../shared/codex';
import type { OllamaHardware } from '../shared/ollama-model-presets';
export function createCodexApi(channel = CODEX_CHANNEL, changed = CODEX_CHANGED): HairuiboCodexApi {
  const invoke = (command: CodexCommand): Promise<CodexView> =>
    ipcRenderer.invoke(channel, command) as Promise<CodexView>;
  return {
    ...(channel !== OLLAMA_CHANNEL
      ? { setup: () => ipcRenderer.invoke(channel, { action: 'setup' }) as Promise<CodexView> }
      : { getOllamaHardware: () => ipcRenderer.invoke(OLLAMA_HARDWARE_CHANNEL) as Promise<OllamaHardware | undefined> }),
    ...(channel === CODEX_CHANNEL
      ? { newThread: () => ipcRenderer.invoke(channel, { action: 'newThread' }) as Promise<CodexView> }
      : {}),
    newConversation: (projectId, title) =>
      invoke({
        action: 'newConversation',
        ...(projectId ? { projectId } : {}),
        ...(title ? { title } : {}),
      }),
    selectConversation: (conversationId, projectId) =>
      invoke({
        action: 'selectConversation',
        conversationId,
        ...(projectId ? { projectId } : {}),
      }),
    renameConversation: (conversationId, title, projectId) =>
      invoke({
        action: 'renameConversation',
        conversationId,
        title,
        ...(projectId ? { projectId } : {}),
      }),
    deleteConversation: (conversationId, projectId) =>
      invoke({
        action: 'deleteConversation',
        conversationId,
        ...(projectId ? { projectId } : {}),
      }),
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
    image: (id, projectId) => channel === OLLAMA_CHANNEL
      ? ipcRenderer.invoke(OLLAMA_IMAGE_CHANNEL, { id, ...(projectId ? { projectId } : {}) }) as Promise<string>
      : ipcRenderer.invoke(CODEX_IMAGE_CHANNEL, projectId ? { id, projectId } : id) as Promise<string>,
    onChanged: (listener) => {
      const callback = (_event: IpcRendererEvent, view: CodexView): void => listener(view);
      ipcRenderer.on(changed, callback);
      return () => {
        ipcRenderer.removeListener(changed, callback);
      };
    },
  };
}
