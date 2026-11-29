/**
 * Window-chrome contract shared by the main process, the preload and the renderer.
 * The main window is frameless: the approved M14 shell draws the minimise / maximise / close
 * buttons, and these channels are the only way they reach the real window.
 */
export const WINDOW_CONTROL_CHANNELS = {
  MINIMIZE: 'hairuibo:window:minimize',
  TOGGLE_MAXIMIZE: 'hairuibo:window:toggle-maximize',
  CLOSE: 'hairuibo:window:close',
  STATE: 'hairuibo:window:state',
} as const;

export const WINDOW_CONTROL_EVENTS = {
  STATE_CHANGED: 'hairuibo:window:state-changed',
} as const;

export interface WindowControlState {
  readonly maximized: boolean;
}

export interface HairuiboWindowApi {
  readonly minimize: () => Promise<void>;
  readonly toggleMaximize: () => Promise<WindowControlState>;
  readonly close: () => Promise<void>;
  readonly getState: () => Promise<WindowControlState>;
  /** Pushed when the window is maximised or restored (including by dragging or the keyboard). */
  readonly onStateChanged: (listener: (state: WindowControlState) => void) => () => void;
}
