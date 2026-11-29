const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('spikeOverlay', {
  frame: (request) => ipcRenderer.invoke('spike:overlay-frame', request),
  onContext: (listener) => {
    ipcRenderer.on('spike:overlay-context', (_event, u3) => listener(u3));
  },
});
