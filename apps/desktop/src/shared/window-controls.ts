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
  readonly onStateChanged: (listener: (state: WindowControlState) => void) => () => void;
}
