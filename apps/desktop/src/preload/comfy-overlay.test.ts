import { describe, expect, it, vi } from 'vitest';
import { COMFYUI_OVERLAY_CHANNELS, COMFYUI_OVERLAY_EVENTS } from '@hairuibo/ipc-contracts';

const exposed: Record<string, unknown> = {};
const invoke = vi.fn((channel: string) => Promise.resolve({ ok: true, value: { channel } }));
const on = vi.fn();
const removeListener = vi.fn();
vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (name: string, api: unknown) => {
      exposed[name] = api;
    },
  },
  ipcRenderer: { invoke, on, removeListener, send: vi.fn() },
}));

describe('ComfyUI overlay preload (M12)', () => {
  it('exposes only the overlay channels and two event listeners, never raw IPC or Node', async () => {
    await import('./comfy-overlay');
    expect(Object.keys(exposed)).toEqual(['hairuiboComfyOverlay']);
    const api = exposed['hairuiboComfyOverlay'] as Record<string, (...args: unknown[]) => unknown>;
    expect(Object.keys(api).sort()).toEqual(
      [
        ...Object.keys(COMFYUI_OVERLAY_CHANNELS),
        'onContextChanged',
        'onProgress',
        'onTasksChanged',
        'onColabChanged',
      ].sort(),
    );
    for (const forbidden of ['invoke', 'send', 'on', 'ipcRenderer', 'require', 'process', 'fs'])
      expect(api).not.toHaveProperty(forbidden);
    for (const key of Object.keys(
      COMFYUI_OVERLAY_CHANNELS,
    ) as (keyof typeof COMFYUI_OVERLAY_CHANNELS)[]) {
      invoke.mockClear();
      await api[key]?.({});
      expect(invoke).toHaveBeenCalledWith(COMFYUI_OVERLAY_CHANNELS[key], {});
    }
  });

  it('forwards the task channel and its change event to the overlay only', async () => {
    await import('./comfy-overlay');
    const api = exposed['hairuiboComfyOverlay'] as {
      TASKS: (r: unknown) => Promise<unknown>;
      onTasksChanged: (listener: (value: unknown) => void) => () => void;
    };
    invoke.mockClear();
    await api.TASKS({ op: 'LIST' });
    expect(invoke).toHaveBeenCalledWith(COMFYUI_OVERLAY_CHANNELS.TASKS, { op: 'LIST' });
    const seen: unknown[] = [];
    const off = api.onTasksChanged((value) => seen.push(value));
    const call = on.mock.calls.find(
      ([channel]) => channel === COMFYUI_OVERLAY_EVENTS.TASKS_CHANGED,
    );
    (call?.[1] as (event: unknown, payload: unknown) => void)(
      { sender: 'raw' },
      { projectId: 'p', taskId: 't', status: 'RUNNING' },
    );
    expect(seen).toEqual([{ projectId: 'p', taskId: 't', status: 'RUNNING' }]);
    off();
    expect(removeListener).toHaveBeenCalledWith(COMFYUI_OVERLAY_EVENTS.TASKS_CHANGED, call?.[1]);
  });

  it('surfaces Main errors as Chinese messages with their code', async () => {
    await import('./comfy-overlay');
    const api = exposed['hairuiboComfyOverlay'] as Record<string, (r: unknown) => Promise<unknown>>;
    invoke.mockResolvedValueOnce({
      ok: false,
      error: { code: 'HAIRUIBO_CFY_E_0003', message: '请求来源无效。' },
    } as never);
    await expect(api['IMPORT_JSON']?.({})).rejects.toMatchObject({
      message: '请求来源无效。',
      code: 'HAIRUIBO_CFY_E_0003',
    });
  });

  it('subscribes to overlay events without exposing the IPC event object', async () => {
    await import('./comfy-overlay');
    const api = exposed['hairuiboComfyOverlay'] as {
      onProgress: (listener: (value: unknown) => void) => () => void;
    };
    const seen: unknown[] = [];
    const off = api.onProgress((value) => seen.push(value));
    const call = on.mock.calls.find(([channel]) => channel === COMFYUI_OVERLAY_EVENTS.PROGRESS);
    (call?.[1] as (event: unknown, payload: unknown) => void)(
      { sender: 'raw' },
      { step: 'LOADING' },
    );
    expect(seen).toEqual([{ step: 'LOADING' }]);
    off();
    expect(removeListener).toHaveBeenCalledWith(COMFYUI_OVERLAY_EVENTS.PROGRESS, call?.[1]);
  });

  it('forwards the Colab channel and change event to the overlay only', async () => {
    await import('./comfy-overlay');
    const api = exposed['hairuiboComfyOverlay'] as {
      COLAB: (r: unknown) => Promise<unknown>;
      onColabChanged: (listener: (value: unknown) => void) => () => void;
    };
    invoke.mockClear();
    await api.COLAB({ op: 'GET_STATE' });
    expect(invoke).toHaveBeenCalledWith(COMFYUI_OVERLAY_CHANNELS.COLAB, { op: 'GET_STATE' });
    const seen: unknown[] = [];
    const off = api.onColabChanged((value) => seen.push(value));
    const call = on.mock.calls.find(
      ([channel]) => channel === COMFYUI_OVERLAY_EVENTS.COLAB_CHANGED,
    );
    (call?.[1] as (event: unknown, payload: unknown) => void)(
      { sender: 'raw' },
      { stage: 'CONNECTED' },
    );
    expect(seen).toEqual([{ stage: 'CONNECTED' }]);
    off();
    expect(removeListener).toHaveBeenCalledWith(COMFYUI_OVERLAY_EVENTS.COLAB_CHANGED, call?.[1]);
  });
});
