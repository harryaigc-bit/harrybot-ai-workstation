/**
 * World Map preload bridge tests (M08-B16)
 *
 * Every exposed World Map method maps to exactly one whitelisted channel, passes the
 * request through unchanged, and nothing path/SQL-shaped is exposed.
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

import {
  WORLD_MAP_CHANNELS,
  WORLD_MAP_INTEGRATION_CHANNELS,
  isAllowedChannel,
} from '@hairuibo/ipc-contracts';
import { WORLD_MAP_API_METHODS } from '../renderer/world-map/worldMapApi';

/** method name → channel (the 1:1 contract) */
const METHOD_TO_CHANNEL: Record<string, string> = {
  listWorldMaps: WORLD_MAP_CHANNELS.WORLD_MAP_LIST,
  getWorldMap: WORLD_MAP_CHANNELS.WORLD_MAP_GET,
  createWorldMap: WORLD_MAP_CHANNELS.WORLD_MAP_CREATE,
  getWorldMapLimits: WORLD_MAP_CHANNELS.WORLD_MAP_LIMITS,
  listWorldMapPlaces: WORLD_MAP_CHANNELS.WORLD_MAP_PLACE_LIST,
  searchWorldMapPlaces: WORLD_MAP_CHANNELS.WORLD_MAP_PLACE_SEARCH,
  listWorldMapRoutes: WORLD_MAP_CHANNELS.WORLD_MAP_ROUTE_LIST,
  getWorldMapRoute: WORLD_MAP_CHANNELS.WORLD_MAP_ROUTE_GET,
  listWorldMapTerrainRegions: WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_REGIONS,
  getWorldMapTransportTable: WORLD_MAP_CHANNELS.WORLD_MAP_TRANSPORT_TABLE,
  setWorldMapTransportSpeed: WORLD_MAP_CHANNELS.WORLD_MAP_TRANSPORT_SET,
  resetWorldMapTransportSpeed: WORLD_MAP_CHANNELS.WORLD_MAP_TRANSPORT_RESET,
  getWorldMapEditState: WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_STATE,
  applyWorldMapEdit: WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_APPLY,
  undoWorldMapEdit: WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_UNDO,
  redoWorldMapEdit: WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_REDO,
  resetWorldMapEditSession: WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_RESET,
  exportWorldMap: WORLD_MAP_CHANNELS.WORLD_MAP_EXPORT,
  stageWorldMapImport: WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_STAGE,
  confirmWorldMapOverwrite: WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_CONFIRM_OVERWRITE,
  commitWorldMapImport: WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_COMMIT,
  cancelWorldMapImport: WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_CANCEL,
  copyWorldMapPlaceToGlobal: WORLD_MAP_CHANNELS.WORLD_MAP_PLACE_COPY_TO_GLOBAL,
  copyGlobalTemplateToWorldMapPlace: WORLD_MAP_CHANNELS.WORLD_MAP_PLACE_COPY_FROM_GLOBAL,
  // CR-08 L3: save the backup of an overwritten map as a package file
  saveWorldMapBackup: WORLD_MAP_CHANNELS.WORLD_MAP_BACKUP_SAVE,
};

/**
 * Pre-M14 integration methods: exposed by the preload, wired to real handlers, but not yet
 * part of the Renderer UI surface (M14 binds them).
 */
const INTEGRATION_METHOD_TO_CHANNEL: Record<string, string> = {
  loadWorldMapRendererView: WORLD_MAP_CHANNELS.WORLD_MAP_RENDERER_LOAD,
  // CR-07 spatial scene
  loadWorldMapSpatialScene: WORLD_MAP_CHANNELS.WORLD_MAP_SPATIAL_LOAD,
  saveWorldMapSpatialScene: WORLD_MAP_CHANNELS.WORLD_MAP_SPATIAL_SAVE,
  getWorldMapTerrain: WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_GET,
  validateWorldMapTerrain: WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_VALIDATE,
  setWorldMapTerrainPlacement: WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_PLACEMENT_SET,
  resolveWorldMapFeature: WORLD_MAP_CHANNELS.WORLD_MAP_FEATURE_RESOLVE,
  getWorldMapLocationTransform: WORLD_MAP_CHANNELS.WORLD_MAP_LOCATION_TRANSFORM,
  linkWorldMapToWork: WORLD_MAP_CHANNELS.WORLD_MAP_WORK_LINK_SET,
  unlinkWorldMapFromWork: WORLD_MAP_CHANNELS.WORLD_MAP_WORK_LINK_CLEAR,
  listWorldMapsByWork: WORLD_MAP_CHANNELS.WORLD_MAP_LIST_BY_WORK,
  inspectWorldMapTerrainSource: WORLD_MAP_CHANNELS.WORLD_MAP_SOURCE_INSPECT,
  bindWorldMapTerrainSource: WORLD_MAP_CHANNELS.WORLD_MAP_SOURCE_BIND,
  unbindWorldMapTerrainSource: WORLD_MAP_CHANNELS.WORLD_MAP_SOURCE_UNBIND,
  listWorldMapTerrainSources: WORLD_MAP_CHANNELS.WORLD_MAP_SOURCE_LIST,
  normalizeWorldMapTerrain: WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_NORMALIZE,
  getWorldMapElevationMapping: WORLD_MAP_CHANNELS.WORLD_MAP_ELEVATION_MAPPING_GET,
  setWorldMapElevationMapping: WORLD_MAP_CHANNELS.WORLD_MAP_ELEVATION_MAPPING_SET,
  clearWorldMapElevationMapping: WORLD_MAP_CHANNELS.WORLD_MAP_ELEVATION_MAPPING_CLEAR,
  getWorldMapBackground: WORLD_MAP_CHANNELS.WORLD_MAP_BACKGROUND_GET,
  setWorldMapBackground: WORLD_MAP_CHANNELS.WORLD_MAP_BACKGROUND_SET,
  clearWorldMapBackground: WORLD_MAP_CHANNELS.WORLD_MAP_BACKGROUND_CLEAR,
  listWorldMapReferenceImages: WORLD_MAP_CHANNELS.WORLD_MAP_REFERENCE_LIST,
  addWorldMapReferenceImage: WORLD_MAP_CHANNELS.WORLD_MAP_REFERENCE_ADD,
  removeWorldMapReferenceImage: WORLD_MAP_CHANNELS.WORLD_MAP_REFERENCE_REMOVE,
};

const ALL_METHOD_TO_CHANNEL: Record<string, string> = {
  ...METHOD_TO_CHANNEL,
  ...INTEGRATION_METHOD_TO_CHANNEL,
};

describe('World Map preload API', () => {
  let api: Record<string, (request: unknown) => Promise<unknown>>;

  beforeAll(async () => {
    await import('./index');
    api = exposed['hairuiboAPI'];
  });

  it('exposes hairuiboAPI through contextBridge and never the raw ipcRenderer', () => {
    expect(api).toBeDefined();
    expect(exposed['ipcRenderer']).toBeUndefined();
    for (const bad of ['ipcRenderer', 'invoke', 'send', 'on', 'require', 'process']) {
      expect(api[bad]).toBeUndefined();
    }
  });

  it('exposes exactly the 50 World Map methods (25 UI: 24 B16 + CR-08 backup save; 25 integration: 23 Pre-M14 + 2 CR-07 spatial)', () => {
    const worldMapMethods = Object.keys(api).filter(
      (k) => /WorldMap/.test(k) || k === 'copyGlobalTemplateToWorldMapPlace',
    );
    expect(worldMapMethods.sort()).toEqual(Object.keys(ALL_METHOD_TO_CHANNEL).sort());
    expect(Object.keys(METHOD_TO_CHANNEL)).toHaveLength(25);
    expect(Object.keys(INTEGRATION_METHOD_TO_CHANNEL)).toHaveLength(25);
  });

  it('preload ↔ channel parity: every World Map channel has exactly one preload method', () => {
    expect(Object.values(ALL_METHOD_TO_CHANNEL).sort()).toEqual(
      (Object.values(WORLD_MAP_CHANNELS) as string[]).sort(),
    );
    expect(Object.values(INTEGRATION_METHOD_TO_CHANNEL).sort()).toEqual(
      (Object.values(WORLD_MAP_INTEGRATION_CHANNELS) as string[]).sort(),
    );
  });

  it('the Renderer UI does not bind the Pre-M14 integration methods yet (no M14 UI)', () => {
    for (const method of Object.keys(INTEGRATION_METHOD_TO_CHANNEL)) {
      expect(WORLD_MAP_API_METHODS as readonly string[]).not.toContain(method);
    }
  });

  it('the Renderer UI API surface (WORLD_MAP_API_METHODS) is exactly what the preload exposes', () => {
    expect([...WORLD_MAP_API_METHODS].sort()).toEqual(Object.keys(METHOD_TO_CHANNEL).sort());
    for (const method of WORLD_MAP_API_METHODS) expect(typeof api[method]).toBe('function');
  });

  it('every method targets a whitelisted World Map channel, 1:1', () => {
    const channels = Object.values(ALL_METHOD_TO_CHANNEL);
    expect(new Set(channels).size).toBe(channels.length);
    for (const channel of channels) expect(isAllowedChannel(channel)).toBe(true);
  });

  for (const [method, channel] of Object.entries(ALL_METHOD_TO_CHANNEL)) {
    it(`${method} invokes ${channel} with the request unchanged`, async () => {
      invoke.mockClear();
      const request = { projectId: 'p', sentinel: method };
      const result = await api[method]!(request);
      expect(invoke).toHaveBeenCalledTimes(1);
      expect(invoke).toHaveBeenCalledWith(channel, request);
      expect(result).toEqual({ ok: true });
    });
  }

  it('no World Map method name suggests SQL, files or shell access', () => {
    for (const name of Object.keys(ALL_METHOD_TO_CHANNEL)) {
      expect(name).not.toMatch(/sql|query|exec|eval|shell|readFile|writeFile|path/i);
    }
  });

  it('the export / import methods carry text, not paths (request type contract)', async () => {
    invoke.mockClear();
    await api['stageWorldMapImport']!({ projectId: 'p', packageJson: '{"packageFormat":"x"}' });
    expect(invoke.mock.calls[0]![1]).toEqual({
      projectId: 'p',
      packageJson: '{"packageFormat":"x"}',
    });
  });
});
