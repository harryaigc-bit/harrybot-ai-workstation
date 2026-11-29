import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import type {
  WorldMapTerrainGetResponse,
  WorldMapTerrainGetRequest,
} from '@hairuibo/ipc-contracts';
import type { TerrainHeightGrid } from './terrain-types';
import type { TerrainPlacementDisplayInput } from './terrain-placement-display-adapter';
import {
  TerrainBindingController,
  type TerrainBindingApi,
  type TerrainBindingSelection,
} from './terrain-binding';
const bytes = new Uint8Array(readFileSync('tests/world-map-3d/png-fixtures/hills-16.png'));
const hash = createHash('sha256').update(bytes).digest('hex');
function setup() {
  const placement = {
    contractVersion: '1.0.0',
    origin: { x: 100, y: 200, elevation: 50 },
    scale: 2,
    rotationDegrees: 90,
  };
  const source = {
    assetId: 'a',
    assetVersionId: 'av',
    sha256: hash,
    sizeBytes: bytes.length,
    format: 'HEIGHTMAP',
    sourceType: 'HEIGHTMAP',
    availability: 'AVAILABLE',
  };
  const pin = {
    ...source,
    fileHash: hash,
    fileSize: bytes.length,
    terrainVersionId: 'v1',
    terrainId: 't',
  };
  const version = { terrainId: 't', terrainVersionId: 'v1', sources: [pin] };
  const recipe = {
    recipeSchemaVersion: '1.0.0',
    source: { ...source, format: 'PNG', bitDepth: 16, width: 33, height: 25 },
    decoder: { id: 'png-gray-lossless', version: '1.0.0', interlace: 'NONE', endianness: 'BIG' },
    grid: {
      sampleSemantics: 'PIXEL_CENTER',
      columns: 33,
      rows: 25,
      spacingX: 0.75,
      spacingZ: 0.8,
      horizontalUnit: 'METER',
      origin: { x: -12, z: -9.6 },
      columnAxis: '+X',
      rowAxis: '+Z',
    },
    elevation: {
      mapping: {
        minElevationMeters: -4,
        maxElevationMeters: 4,
        heightmapMinValue: 0,
        heightmapMaxValue: 65535,
      },
      outputFrame: 'TERRAIN_LOCAL_Y',
      verticalDatum: 'TERRAIN_LOCAL_ZERO',
      placementElevationApplied: false,
    },
    noData: { policy: 'NONE' },
  };
  const response = {
    terrainId: 't',
    worldMapId: 'm',
    placement: { ...placement, scale: 3 },
    currentVersion: version,
    sources: [pin],
    historicalView: {
      viewMode: 'HISTORICAL_VERSION',
      terrainId: 't',
      terrainVersion: version,
      sources: [source],
      placement: {
        status: 'RECORDED',
        snapshot: {
          terrainId: 't',
          terrainVersionId: 'v1',
          placement,
          capturedAsDefaultIdentity: false,
        },
      },
      samplingRecipe: { status: 'RECORDED', recipe, recipeId: 'r' },
      readiness: {
        geometryInputsReady: true,
        placementReady: true,
        historicalAppearanceReady: true,
        blockers: [],
      },
    },
  } as unknown as WorldMapTerrainGetResponse;
  const api = {
    getCurrentProjectContext: vi.fn(async () => ({ projectId: 'p', sessionId: 's' })),
    loadWorldMapRendererView: vi.fn(async () => ({
      worldMap: { id: 'm', projectId: 'p' },
      terrain: { terrainId: 't' },
    })),
    getWorldMapTerrain: vi.fn(async (_request: WorldMapTerrainGetRequest) =>
      structuredClone(response),
    ),
    readAssetVersionBytes: vi.fn(async () => ({
      assetId: 'a',
      assetVersionId: 'av',
      hashSha256: hash,
      sizeBytes: bytes.length,
      mimeType: 'image/png',
      bytes: bytes.slice(),
    })),
  };
  const renderer = {
    setTerrain: vi.fn((_grid: TerrainHeightGrid, _placement?: TerrainPlacementDisplayInput) => ({
      state: 'ready',
      bounds: { center: [0, 0, 0] },
      error: null,
    })),
    unloadTerrain: vi.fn(),
    unloadModel: vi.fn(),
    cancelModelLoad: vi.fn(),
  };
  const controller = new TerrainBindingController(
    api as unknown as TerrainBindingApi,
    renderer as never,
  );
  const selection: TerrainBindingSelection = {
    projectId: 'p',
    worldMapId: 'm',
    terrainId: 't',
    viewMode: 'HISTORICAL_VERSION',
    terrainVersionId: 'v1',
    displayOrigin: { east: 0, north: 0, elevation: 0 },
  };
  return { api, renderer, controller, selection, response };
}
describe('read-only exact TerrainVersion production binding controller (mock IPC)', () => {
  it('same-project terrain switching never cancels an independently loading model', async () => {
    const h = setup();
    await h.controller.select(h.selection);
    await h.controller.select({
      ...h.selection,
      viewMode: 'CURRENT_LIVE',
      terrainVersionId: undefined,
    });
    expect(h.renderer.cancelModelLoad).not.toHaveBeenCalled();
    expect(h.renderer.unloadModel).not.toHaveBeenCalled();
    h.controller.dispose();
    expect(h.renderer.unloadModel).toHaveBeenCalledOnce();
  });
  it('cancel while BUSY backoff settles promptly and prevents all remaining retries', async () => {
    const h = setup();
    h.api.readAssetVersionBytes.mockRejectedValue({
      code: 'HAIRUIBO_ASSET_E_0091',
      message: 'busy',
    });
    const pending = h.controller.select(h.selection);
    await vi.waitFor(() => expect(h.api.readAssetVersionBytes).toHaveBeenCalledTimes(1), {
      interval: 1,
    });
    h.controller.cancel();
    expect((await pending).state).toBe('cancelled');
    await new Promise((resolve) => setTimeout(resolve, 230));
    expect(h.api.readAssetVersionBytes).toHaveBeenCalledTimes(1);
  });
  it('historical exclusively uses snapshot, source pin and recipe; CURRENT_LIVE uses current placement', async () => {
    const h = setup();
    expect((await h.controller.select(h.selection)).state).toBe('ready');
    expect(h.renderer.setTerrain.mock.calls[0]?.[1]).toMatchObject({ placement: { scale: 2 } });
    expect(h.api.readAssetVersionBytes).toHaveBeenCalledWith({
      projectId: 'p',
      assetId: 'a',
      assetVersionId: 'av',
    });
    expect(
      (
        await h.controller.select({
          ...h.selection,
          viewMode: 'CURRENT_LIVE',
          terrainVersionId: undefined,
        })
      ).state,
    ).toBe('ready');
    expect(h.renderer.setTerrain.mock.calls.at(-1)?.[1]).toMatchObject({ placement: { scale: 3 } });
  });
  for (const status of ['MISSING', 'INTEGRITY_FAILED'])
    it(`refuses ${status} snapshot/recipe without live fallback`, async () => {
      for (const key of ['placement', 'samplingRecipe'] as const) {
        const h = setup();
        (h.response.historicalView as any)[key] = {
          status,
          blocker: key === 'placement' ? 'HISTORICAL_SNAPSHOT_MISSING' : 'SAMPLING_RECIPE_MISSING',
        };
        expect((await h.controller.select(h.selection)).state).toBe('failed');
        expect(h.renderer.setTerrain).not.toHaveBeenCalled();
      }
    });
  it.each(['SOURCE_VERSION_GONE', 'SOURCE_RECORD_MISMATCH'])(
    'refuses source %s',
    async (availability) => {
      const h = setup();
      (h.response.historicalView!.sources[0] as any).availability = availability;
      expect((await h.controller.select(h.selection)).state).toBe('failed');
      expect(h.api.readAssetVersionBytes).not.toHaveBeenCalled();
    },
  );
  it('verifies actual byte digest, size and exact asset/version before decode', async () => {
    for (const change of [
      { assetVersionId: 'current' },
      { assetId: 'other' },
      { sizeBytes: 1 },
      { hashSha256: '0'.repeat(64) },
      { bytes: bytes.slice().fill(0) },
    ]) {
      const h = setup();
      h.api.readAssetVersionBytes.mockResolvedValue({
        ...(await h.api.readAssetVersionBytes()),
        ...change,
      });
      expect((await h.controller.select(h.selection)).state).toBe('failed');
      expect(h.renderer.setTerrain).not.toHaveBeenCalled();
    }
  });
  it('late old selection cannot overwrite new selection; cancel settles promptly even if IPC never resolves', async () => {
    const h = setup();
    let finish!: (value: any) => void;
    h.api.readAssetVersionBytes.mockImplementationOnce(
      () =>
        new Promise((r) => {
          finish = r;
        }),
    );
    const old = h.controller.select(h.selection);
    await vi.waitFor(() => expect(finish).toBeDefined());
    await h.controller.select(h.selection);
    const count = h.renderer.setTerrain.mock.calls.length;
    finish({
      assetId: 'a',
      assetVersionId: 'av',
      hashSha256: hash,
      sizeBytes: bytes.length,
      mimeType: 'image/png',
      bytes,
    });
    await old;
    expect(h.renderer.setTerrain).toHaveBeenCalledTimes(count);
    h.api.readAssetVersionBytes.mockImplementationOnce(() => new Promise(() => {}));
    const pending = h.controller.select(h.selection);
    await vi.waitFor(() => expect(h.controller.snapshot().state).toBe('loading'));
    h.controller.cancel();
    await pending;
    expect(h.controller.snapshot().state).toBe('cancelled');
  });
  it('busy retry is bounded/cancellable; expired sessions never retry', async () => {
    const h = setup();
    h.api.readAssetVersionBytes.mockRejectedValue({
      code: 'HAIRUIBO_ASSET_E_0091',
      message: 'busy',
    });
    expect((await h.controller.select(h.selection)).state).toBe('failed');
    expect(h.api.readAssetVersionBytes).toHaveBeenCalledTimes(3);
    const e = setup();
    e.api.readAssetVersionBytes.mockRejectedValue({
      code: 'HAIRUIBO_ASSET_E_0090',
      message: 'expired',
    });
    expect((await e.controller.select(e.selection)).state).toBe('failed');
    expect(e.api.readAssetVersionBytes).toHaveBeenCalledTimes(1);
  });
  it('checks session again after bytes and rejects current version changes', async () => {
    const h = setup();
    h.api.getCurrentProjectContext
      .mockResolvedValueOnce({ projectId: 'p', sessionId: 's' })
      .mockResolvedValue({ projectId: 'p', sessionId: 'new' });
    expect((await h.controller.select(h.selection)).state).toBe('failed');
    expect(h.renderer.setTerrain).not.toHaveBeenCalled();
    const c = setup();
    c.api.getWorldMapTerrain.mockImplementation(async (request) => {
      const r = structuredClone(c.response);
      if (
        c.api.readAssetVersionBytes.mock.calls.length &&
        request.viewMode !== 'HISTORICAL_VERSION'
      )
        (r.currentVersion as any).terrainVersionId = 'v2';
      return r;
    });
    expect(
      (
        await c.controller.select({
          ...c.selection,
          viewMode: 'CURRENT_LIVE',
          terrainVersionId: undefined,
        })
      ).state,
    ).toBe('failed');
    expect(c.renderer.setTerrain).not.toHaveBeenCalled();
  });
  it('retains labelled previous display on same-project failure; switching project clears both owners; dispose invalidates', async () => {
    const h = setup();
    await h.controller.select(h.selection);
    h.api.readAssetVersionBytes.mockRejectedValue(new Error('broken'));
    const status = await h.controller.select(h.selection);
    expect(status.state).toBe('failed');
    expect(status.displayed?.terrainVersionId).toBe('v1');
    expect(status.stale).toBe(true);
    await h.controller.select({ ...h.selection, projectId: 'other' });
    expect(h.renderer.unloadTerrain).toHaveBeenCalled();
    expect(h.renderer.unloadModel).toHaveBeenCalled();
    h.controller.dispose();
    h.controller.dispose();
    expect(() => h.controller.select(h.selection)).toThrow(/disposed/);
  });
});
