import { beforeEach, describe, expect, it, vi } from 'vitest';

const ipc = vi.hoisted(() => ({
  invoke: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn(),
}));

vi.mock('electron', () => ({ ipcRenderer: ipc }));

import { WINDOW_CONTROL_CHANNELS, WINDOW_CONTROL_EVENTS } from '../shared/window-controls';
import { createWindowControlsApi } from './window-controls';

describe('window controls preload bridge', () => {
  beforeEach(() => {
    ipc.invoke.mockReset();
    ipc.on.mockReset();
    ipc.removeListener.mockReset();
  });

  it('maps each command to its channel', async () => {
    ipc.invoke.mockResolvedValue({ maximized: true });
    const api = createWindowControlsApi();
    await api.minimize();
    await api.close();
    expect(await api.toggleMaximize()).toEqual({ maximized: true });
    expect(await api.getState()).toEqual({ maximized: true });
    expect(ipc.invoke.mock.calls.map(([channel]) => channel)).toEqual([
      WINDOW_CONTROL_CHANNELS.MINIMIZE,
      WINDOW_CONTROL_CHANNELS.CLOSE,
      WINDOW_CONTROL_CHANNELS.TOGGLE_MAXIMIZE,
      WINDOW_CONTROL_CHANNELS.STATE,
    ]);
  });

  it('subscribes to state changes without exposing the IPC event and unsubscribes cleanly', () => {
    const listener = vi.fn();
    const stop = createWindowControlsApi().onStateChanged(listener);
    const [channel, wrapped] = ipc.on.mock.calls[0] as [string, (...args: unknown[]) => void];
    expect(channel).toBe(WINDOW_CONTROL_EVENTS.STATE_CHANGED);
    wrapped({ sender: 'ipc-event' }, { maximized: true });
    expect(listener).toHaveBeenCalledExactlyOnceWith({ maximized: true });
    stop();
    expect(ipc.removeListener).toHaveBeenCalledWith(channel, wrapped);
  });
});
