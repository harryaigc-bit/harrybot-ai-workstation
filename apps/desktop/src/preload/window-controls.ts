/**
 * Preload bridge for the custom window controls (frameless main window).
 * Exposes exactly four commands and one event, never `ipcRenderer` itself.
 */
import { ipcRenderer } from 'electron';
import { WINDOW_CONTROL_CHANNELS, WINDOW_CONTROL_EVENTS } from '../shared/window-controls';
import type { HairuiboWindowApi, WindowControlState } from '../shared/window-controls';

export function createWindowControlsApi(): HairuiboWindowApi {
  return {
    minimize: async (): Promise<void> => {
      await ipcRenderer.invoke(WINDOW_CONTROL_CHANNELS.MINIMIZE);
    },
    toggleMaximize: (): Promise<WindowControlState> =>
      ipcRenderer.invoke(WINDOW_CONTROL_CHANNELS.TOGGLE_MAXIMIZE) as Promise<WindowControlState>,
    close: async (): Promise<void> => {
      await ipcRenderer.invoke(WINDOW_CONTROL_CHANNELS.CLOSE);
    },
    getState: (): Promise<WindowControlState> =>
      ipcRenderer.invoke(WINDOW_CONTROL_CHANNELS.STATE) as Promise<WindowControlState>,
    onStateChanged: (listener) => {
      const wrapped = (_event: unknown, state: WindowControlState): void => listener(state);
      ipcRenderer.on(WINDOW_CONTROL_EVENTS.STATE_CHANGED, wrapped);
      return () => {
        ipcRenderer.removeListener(WINDOW_CONTROL_EVENTS.STATE_CHANGED, wrapped);
      };
    },
  };
}
