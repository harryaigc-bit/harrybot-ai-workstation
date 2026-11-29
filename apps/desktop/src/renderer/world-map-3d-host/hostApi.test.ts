// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HostApiUnavailableError, getWorldMap3DHostApi } from './hostApi';

type Bridge = { hairuiboAPI?: Record<string, unknown> };
const win = window as unknown as Bridge;

afterEach(() => {
  delete win.hairuiboAPI;
});

describe('getWorldMap3DHostApi', () => {
  it('refuses a missing or incomplete bridge', () => {
    expect(() => getWorldMap3DHostApi()).toThrow(HostApiUnavailableError);
    win.hairuiboAPI = { getCurrentProjectContext: vi.fn() };
    expect(() => getWorldMap3DHostApi()).toThrow(HostApiUnavailableError);
  });

  it('exposes exactly the four approved reads and forwards them unchanged', async () => {
    const bridge = {
      getCurrentProjectContext: vi.fn(async () => ({
        projectId: 'p',
        sessionId: 's',
        projectRoot: 'C:\\never\\exposed',
      })),
      loadWorldMapRendererView: vi.fn(async () => 'view'),
      getWorldMapTerrain: vi.fn(async () => 'terrain'),
      readAssetVersionBytes: vi.fn(async () => 'bytes'),
      openProject: vi.fn(),
      deleteProject: vi.fn(),
    };
    win.hairuiboAPI = bridge;
    const api = getWorldMap3DHostApi();
    expect(Object.keys(api).sort()).toEqual([
      'getCurrentProjectContext',
      'getWorldMapTerrain',
      'loadWorldMapRendererView',
      'readAssetVersionBytes',
    ]);
    // The context is narrowed to identity: no project path reaches the host.
    expect(await api.getCurrentProjectContext()).toEqual({ projectId: 'p', sessionId: 's' });
    await api.loadWorldMapRendererView({ projectId: 'p', worldMapId: 'm' });
    expect(bridge.loadWorldMapRendererView).toHaveBeenCalledWith({
      projectId: 'p',
      worldMapId: 'm',
    });
    await api.readAssetVersionBytes({ projectId: 'p', assetId: 'a', assetVersionId: 'v' });
    expect(bridge.readAssetVersionBytes).toHaveBeenCalledWith({
      projectId: 'p',
      assetId: 'a',
      assetVersionId: 'v',
    });
    expect(bridge.openProject).not.toHaveBeenCalled();
    expect(bridge.deleteProject).not.toHaveBeenCalled();
  });
});
