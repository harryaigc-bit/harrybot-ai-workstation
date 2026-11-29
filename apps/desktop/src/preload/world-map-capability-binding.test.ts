/**
 * CR-06c-B3: the one Pre-M14 integration method the 2D World Map page binds is the read-only capability
 * read. This test pins the two facts that make that safe: the typed UI binding names exactly that method,
 * and the method reaches Main only through the existing, whitelisted renderer-load channel (no new
 * channel). world-map-preload.test.ts keeps pinning that WORLD_MAP_API_METHODS itself contains no
 * integration method.
 */

import { describe, it, expect, vi, beforeAll } from 'vitest';

const exposed: Record<string, any> = {};
const invoke = vi.fn().mockResolvedValue({ ok: true });

vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: vi.fn((name: string, api: unknown) => {
      exposed[name] = api;
    }),
  },
  ipcRenderer: { invoke, send: vi.fn(), on: vi.fn(), once: vi.fn(), removeListener: vi.fn() },
}));

import { WORLD_MAP_CHANNELS, isAllowedChannel } from '@hairuibo/ipc-contracts';
import {
  WORLD_MAP_API_METHODS,
  WORLD_MAP_CAPABILITY_API_METHODS,
} from '../renderer/world-map/worldMapApi';

describe('CR-06c-B3 capability read binding', () => {
  let api: Record<string, (request: unknown) => Promise<unknown>>;

  beforeAll(async () => {
    await import('./index');
    api = exposed['hairuiboAPI'];
  });

  it('the UI binds exactly one extra method, and it is not part of the B16 UI method list', () => {
    expect([...WORLD_MAP_CAPABILITY_API_METHODS]).toEqual(['loadWorldMapRendererView']);
    expect(WORLD_MAP_API_METHODS as readonly string[]).not.toContain('loadWorldMapRendererView');
  });

  it('it is a function of the preload bridge that invokes only the whitelisted renderer-load channel', async () => {
    expect(typeof api['loadWorldMapRendererView']).toBe('function');
    expect(isAllowedChannel(WORLD_MAP_CHANNELS.WORLD_MAP_RENDERER_LOAD)).toBe(true);
    invoke.mockClear();
    const request = { projectId: 'p', worldMapId: 'm' };
    await api['loadWorldMapRendererView']!(request);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith(WORLD_MAP_CHANNELS.WORLD_MAP_RENDERER_LOAD, request);
  });
});
