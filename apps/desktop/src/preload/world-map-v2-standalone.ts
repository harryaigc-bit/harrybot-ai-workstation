import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';
contextBridge.exposeInMainWorld('worldMapV2Storage', {
  connect: (token: unknown) => ipcRenderer.invoke('wmv2:connect', token),
  request: (input: unknown) => ipcRenderer.invoke('wmv2:storage', input),
  portability: (input: unknown) => ipcRenderer.invoke('wmv2:portability', input),
  paging: (input: unknown) => ipcRenderer.invoke('wmv2:paging', input),
  onPortabilityProgress: (handler: (value: unknown) => void) => {
    const fn = (_event: IpcRendererEvent, value: unknown): void => handler(value);
    ipcRenderer.on('wmv2:portability-progress', fn);
    return () => ipcRenderer.removeListener('wmv2:portability-progress', fn);
  },
  decideClose: (allow: boolean) => ipcRenderer.invoke('wmv2:close-decision', allow),
  onExit: (handler: (reason: string) => void) => {
    const fn = (_event: IpcRendererEvent, reason: string): void => handler(reason);
    ipcRenderer.on('wmv2:exit-request', fn);
    return () => ipcRenderer.removeListener('wmv2:exit-request', fn);
  },
});
