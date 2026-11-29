/**
 * World Map IPC handler tests (M08-B16)
 *
 * Verifies the wiring of the hairuibo:worldmap:* handlers with a faked application
 * service: registration, the project boundary, request validation, request → service
 * mapping, error serialization, per-session state and Global-DB isolation.
 * (Business behaviour is tested against the real schema in @hairuibo/database.)
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ---- Mocks (native / Electron modules are not available in the node test environment) ----

const handlerMap = new Map<string, (...args: any[]) => any>();

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: any[]) => any) => {
      handlerMap.set(channel, handler);
    },
    on: vi.fn(),
  },
  app: { getPath: vi.fn().mockReturnValue('/mock/userData'), getVersion: vi.fn() },
}));

vi.mock('@hairuibo/project-core', () => ({
  ProjectSessionService: vi.fn().mockImplementation(() => ({
    getCurrentContext: vi.fn().mockReturnValue(null),
    getDb: vi.fn(),
  })),
}));

vi.mock('@hairuibo/database', () => ({
  WorldMapAppService: vi.fn(),
  DatabaseClientFactory: vi.fn(),
  DATABASE_SCOPES: { GLOBAL: 'GLOBAL', PROJECT: 'PROJECT', APP_REGISTRY: 'APP_REGISTRY' },
}));

const copyCalls: Array<{ deps: any; method: string; request: any }> = [];
vi.mock('@hairuibo/database-entry-core', () => ({
  PlaceLocationCopyService: class {
    constructor(private readonly deps: any) {}
    copyPlaceToGlobal(request: any) {
      copyCalls.push({ deps: this.deps, method: 'copyPlaceToGlobal', request });
      return { placeId: request.placeId, templateId: 'tpl-1' };
    }
    copyGlobalToPlace(request: any) {
      copyCalls.push({ deps: this.deps, method: 'copyGlobalToPlace', request });
      return { placeId: 'pl-new', placeCreated: true };
    }
  },
}));

import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import {
  WORLD_MAP_CHANNELS,
  WORLD_MAP_INTEGRATION_CHANNELS,
  WORLD_MAP_INTEGRATION_WRITE_CHANNELS,
  WORLD_MAP_PACKAGE_WRITE_CHANNELS,
  isAllowedChannel,
} from '@hairuibo/ipc-contracts';
import { registerWorldMapHandlers, type WorldMapIpcDeps } from './world-map-handlers';
import { WorldMapIpcError, type ActiveProjectRef } from './world-map-ipc-guard';
import { describeIpcError } from '../../renderer/world-map/viewModel';

/** The typed payload a handler rejection carries (decoded from the message JSON). */
async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    if (!(error instanceof WorldMapIpcError)) throw error;
    return JSON.parse(error.message) as unknown;
  }
  throw new Error('expected the call to be rejected');
}

// ---- Harness ----

const ACTIVE = { projectId: 'proj-1', sessionId: 'session-1' };
/** The webContents of the application window (the only trusted IPC sender). */
const TRUSTED_SENDER = { id: 'app-window' };
const ALL_CHANNELS = Object.values(WORLD_MAP_CHANNELS) as string[];

/** What the application service answers for a package that validates (CR-08 L3). */
const PACKAGE_CHECK = {
  contentHash: 'hash-1',
  schemaVersion: '1.1.0',
  mapName: 'Realm',
  fileNameHint: 'realm.hairuibo-map.json',
};

function makeApp() {
  const names = [
    'listWorldMaps',
    'getWorldMap',
    'createWorldMap',
    'getLimits',
    'listPlaces',
    'searchPlaces',
    'listRoutes',
    'getRoute',
    'listTerrainRegions',
    'getTransportTable',
    'setTransportSpeed',
    'resetTransportSpeed',
    'editState',
    'applyEdit',
    'undo',
    'redo',
    'resetEdit',
    'exportMap',
    'exportMapWithAssetBytes',
    'stageImport',
    'confirmOverwrite',
    'commitImportAsync',
    'cancelImport',
    // CR-08 L3
    'validatePackage',
    // Pre-M14 integration reservation
    'loadRendererView',
    // CR-07
    'loadSpatialScene',
    'saveSpatialScene',
    'getTerrainDescriptor',
    'validateTerrain',
    'setTerrainPlacement',
    'resolveFeature',
    'getLocationTransform',
    'linkWorldMapToWork',
    'unlinkWorldMapFromWork',
    'listWorldMapsByWork',
    'inspectTerrainSource',
    'bindTerrainSource',
    'unbindTerrainSource',
    'listTerrainSources',
    'normalizeTerrain',
    'getElevationMapping',
    'setElevationMapping',
    'clearElevationMapping',
    'getBackground',
    'setBackground',
    'clearBackground',
    'listReferenceImages',
    'addReferenceImage',
    'removeReferenceImage',
    'dispose',
  ];
  const app: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const n of names) app[n] = vi.fn().mockReturnValue({ ok: n });
  app['validatePackage'] = vi.fn().mockReturnValue(PACKAGE_CHECK);
  return app;
}

interface Harness {
  deps: WorldMapIpcDeps & { active: ActiveProjectRef | null };
  app: ReturnType<typeof makeApp>;
  getGlobalDb: ReturnType<typeof vi.fn>;
  createApp: ReturnType<typeof vi.fn>;
  saveBackup: ReturnType<typeof vi.fn>;
  call: (channel: string, request: unknown) => Promise<any>;
  callFrom: (sender: unknown, channel: string, request: unknown) => Promise<any>;
  dispose: () => void;
}

function setup(): Harness {
  handlerMap.clear();
  copyCalls.length = 0;
  const app = makeApp();
  const projectDb = { id: 'project-db' };
  const globalDb = { id: 'global-db' };
  const getGlobalDb = vi.fn().mockResolvedValue(globalDb);
  const createApp = vi.fn().mockReturnValue(app);
  const saveBackup = vi
    .fn()
    .mockResolvedValue({ status: 'SAVED', fileName: 'chosen.hairuibo-map.json', bytes: 10 });
  const deps: any = {
    active: { ...ACTIVE },
    getActiveProject: () => deps.active,
    getProjectDb: () => projectDb,
    getGlobalDb,
    createApp,
    isTrustedSender: (sender: unknown) => sender === TRUSTED_SENDER,
    saveBackup,
  };
  const dispose = registerWorldMapHandlers(deps);
  const callFrom = (sender: unknown, channel: string, request: unknown): Promise<any> => {
    const handler = handlerMap.get(channel);
    if (handler === undefined) throw new Error('no handler for ' + channel);
    return handler({ sender }, request);
  };
  return {
    deps,
    app,
    getGlobalDb,
    createApp,
    saveBackup,
    dispose,
    call: (channel, request) => callFrom(TRUSTED_SENDER, channel, request),
    callFrom,
  };
}

/** A valid request for each channel plus the facade method it must reach. */
const ELEVATION = {
  minElevationMeters: 0,
  maxElevationMeters: 1200,
  heightmapMinValue: 0,
  heightmapMaxValue: 255,
};

const CASES: Array<{ channel: string; request: any; method: string; args: unknown[] }> = [
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_LIST,
    request: { projectId: 'proj-1' },
    method: 'listWorldMaps',
    args: ['proj-1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_GET,
    request: { projectId: 'proj-1', worldMapId: 'm1' },
    method: 'getWorldMap',
    args: ['proj-1', 'm1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_LIMITS,
    request: { projectId: 'proj-1' },
    method: 'getLimits',
    args: [],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_CREATE,
    request: { projectId: 'proj-1', name: 'Realm' },
    method: 'createWorldMap',
    args: [{ projectId: 'proj-1', name: 'Realm' }],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_PLACE_LIST,
    request: { projectId: 'proj-1', worldMapId: 'm1' },
    method: 'listPlaces',
    args: ['proj-1', 'm1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_PLACE_SEARCH,
    request: { projectId: 'proj-1', query: 'har' },
    method: 'searchPlaces',
    args: [{ projectId: 'proj-1', query: 'har' }],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_ROUTE_LIST,
    request: { projectId: 'proj-1', worldMapId: 'm1' },
    method: 'listRoutes',
    args: ['proj-1', 'm1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_ROUTE_GET,
    request: { projectId: 'proj-1', routeId: 'r1' },
    method: 'getRoute',
    args: ['proj-1', 'r1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_REGIONS,
    request: { projectId: 'proj-1', worldMapId: 'm1' },
    method: 'listTerrainRegions',
    args: ['proj-1', 'm1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_TRANSPORT_TABLE,
    request: { projectId: 'proj-1' },
    method: 'getTransportTable',
    args: ['proj-1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_TRANSPORT_SET,
    request: { projectId: 'proj-1', transportMode: 'CAR', speedMetersPerSecond: 20 },
    method: 'setTransportSpeed',
    args: [{ projectId: 'proj-1', transportMode: 'CAR', speedMetersPerSecond: 20 }],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_TRANSPORT_RESET,
    request: { projectId: 'proj-1', transportMode: 'CAR' },
    method: 'resetTransportSpeed',
    args: ['proj-1', 'CAR'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_STATE,
    request: { projectId: 'proj-1', worldMapId: 'm1' },
    method: 'editState',
    args: [{ projectId: 'proj-1', worldMapId: 'm1' }],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_APPLY,
    request: {
      projectId: 'proj-1',
      worldMapId: 'm1',
      edit: { kind: 'PLACE_DELETE', placeId: 'x' },
    },
    method: 'applyEdit',
    args: [
      { projectId: 'proj-1', worldMapId: 'm1' },
      { kind: 'PLACE_DELETE', placeId: 'x' },
    ],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_UNDO,
    request: { projectId: 'proj-1', worldMapId: 'm1' },
    method: 'undo',
    args: [{ projectId: 'proj-1', worldMapId: 'm1' }],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_REDO,
    request: { projectId: 'proj-1', worldMapId: 'm1' },
    method: 'redo',
    args: [{ projectId: 'proj-1', worldMapId: 'm1' }],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_RESET,
    request: { projectId: 'proj-1', worldMapId: 'm1' },
    method: 'resetEdit',
    args: [{ projectId: 'proj-1', worldMapId: 'm1' }],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_EXPORT,
    request: { projectId: 'proj-1', worldMapId: 'm1' },
    method: 'exportMap',
    args: ['proj-1', 'm1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_STAGE,
    request: { projectId: 'proj-1', packageJson: '{"a":1}' },
    method: 'stageImport',
    args: ['proj-1', '{"a":1}'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_CONFIRM_OVERWRITE,
    request: { projectId: 'proj-1', stagingId: 's1' },
    method: 'confirmOverwrite',
    args: ['proj-1', 's1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_COMMIT,
    request: { projectId: 'proj-1', stagingId: 's1', decision: { action: 'RENAME', newName: 'X' } },
    method: 'commitImportAsync',
    args: [{ projectId: 'proj-1', stagingId: 's1', decision: { action: 'RENAME', newName: 'X' } }],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_CANCEL,
    request: { projectId: 'proj-1', stagingId: 's1' },
    method: 'cancelImport',
    args: ['proj-1', 's1'],
  },
  // ---- Pre-M14 integration reservation ----
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_RENDERER_LOAD,
    request: { projectId: 'proj-1', worldMapId: 'm1' },
    method: 'loadRendererView',
    args: ['proj-1', 'm1'],
  },
  // ---- CR-07 spatial scene ----
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_SPATIAL_LOAD,
    request: { projectId: 'proj-1', worldMapId: 'm1' },
    method: 'loadSpatialScene',
    args: ['proj-1', 'm1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_SPATIAL_SAVE,
    request: { projectId: 'proj-1', worldMapId: 'm1', expectedRevision: 3, objects: [] },
    method: 'saveSpatialScene',
    args: [{ projectId: 'proj-1', worldMapId: 'm1', expectedRevision: 3, objects: [] }],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_GET,
    request: { projectId: 'proj-1', terrainId: 't1' },
    method: 'getTerrainDescriptor',
    args: ['proj-1', 't1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_VALIDATE,
    request: { projectId: 'proj-1', worldMapId: 'm1' },
    method: 'validateTerrain',
    args: ['proj-1', 'm1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_PLACEMENT_SET,
    request: { projectId: 'proj-1', terrainId: 't1', placement: null },
    method: 'setTerrainPlacement',
    args: ['proj-1', 't1', null],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_FEATURE_RESOLVE,
    request: { projectId: 'proj-1', featureId: 'pl-1' },
    method: 'resolveFeature',
    args: ['proj-1', 'pl-1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_LOCATION_TRANSFORM,
    request: { projectId: 'proj-1', locationId: 'loc-1' },
    method: 'getLocationTransform',
    args: ['proj-1', 'loc-1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_WORK_LINK_SET,
    request: { projectId: 'proj-1', worldMapId: 'm1', workId: 'story-1' },
    method: 'linkWorldMapToWork',
    args: ['proj-1', 'm1', 'story-1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_WORK_LINK_CLEAR,
    request: { projectId: 'proj-1', worldMapId: 'm1' },
    method: 'unlinkWorldMapFromWork',
    args: ['proj-1', 'm1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_LIST_BY_WORK,
    request: { projectId: 'proj-1', workId: 'story-1' },
    method: 'listWorldMapsByWork',
    args: ['proj-1', 'story-1'],
  },
  // ---- CR-08 L3: the backup of an overwritten map as a file ----
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_BACKUP_SAVE,
    request: { projectId: 'proj-1', packageJson: '{"packageFormat":"x"}' },
    method: 'validatePackage',
    args: ['proj-1', '{"packageFormat":"x"}'],
  },
  // ---- Pre-M14 terrain binding bridge ----
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_SOURCE_INSPECT,
    request: { projectId: 'proj-1', assetId: 'asset-1' },
    method: 'inspectTerrainSource',
    args: ['proj-1', 'asset-1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_SOURCE_BIND,
    request: { projectId: 'proj-1', worldMapId: 'm1', assetId: 'asset-1' },
    method: 'bindTerrainSource',
    args: ['proj-1', 'm1', 'asset-1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_SOURCE_UNBIND,
    request: { projectId: 'proj-1', referenceId: 'ref-1' },
    method: 'unbindTerrainSource',
    args: ['proj-1', 'ref-1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_SOURCE_LIST,
    request: { projectId: 'proj-1', worldMapId: 'm1' },
    method: 'listTerrainSources',
    args: ['proj-1', 'm1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_NORMALIZE,
    request: { projectId: 'proj-1', worldMapId: 'm1', expectedCurrentVersionId: 'tv-1' },
    method: 'normalizeTerrain',
    args: ['proj-1', 'm1', 'tv-1'],
  },
  // ---- Pre-M14 R-6 elevation mapping / R-13 2D background + reference images ----
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_ELEVATION_MAPPING_GET,
    request: { projectId: 'proj-1', terrainId: 't1' },
    method: 'getElevationMapping',
    args: ['proj-1', 't1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_ELEVATION_MAPPING_SET,
    request: { projectId: 'proj-1', terrainId: 't1', mapping: ELEVATION },
    method: 'setElevationMapping',
    args: ['proj-1', 't1', ELEVATION],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_ELEVATION_MAPPING_CLEAR,
    request: { projectId: 'proj-1', terrainId: 't1' },
    method: 'clearElevationMapping',
    args: ['proj-1', 't1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_BACKGROUND_GET,
    request: { projectId: 'proj-1', worldMapId: 'm1' },
    method: 'getBackground',
    args: ['proj-1', 'm1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_BACKGROUND_SET,
    request: { projectId: 'proj-1', worldMapId: 'm1', assetId: 'asset-1' },
    method: 'setBackground',
    args: ['proj-1', 'm1', 'asset-1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_BACKGROUND_CLEAR,
    request: { projectId: 'proj-1', worldMapId: 'm1' },
    method: 'clearBackground',
    args: ['proj-1', 'm1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_REFERENCE_LIST,
    request: { projectId: 'proj-1', worldMapId: 'm1' },
    method: 'listReferenceImages',
    args: ['proj-1', 'm1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_REFERENCE_ADD,
    request: { projectId: 'proj-1', worldMapId: 'm1', assetId: 'asset-1' },
    method: 'addReferenceImage',
    args: ['proj-1', 'm1', 'asset-1'],
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_REFERENCE_REMOVE,
    request: { projectId: 'proj-1', referenceId: 'ref-1' },
    method: 'removeReferenceImage',
    args: ['proj-1', 'ref-1'],
  },
];

const INTEGRATION_CASES = CASES.filter((c) =>
  (Object.values(WORLD_MAP_INTEGRATION_CHANNELS) as string[]).includes(c.channel),
);

const COPY_CASES = [
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_PLACE_COPY_TO_GLOBAL,
    request: { projectId: 'proj-1', placeId: 'pl-1' },
    method: 'copyPlaceToGlobal',
  },
  {
    channel: WORLD_MAP_CHANNELS.WORLD_MAP_PLACE_COPY_FROM_GLOBAL,
    request: {
      projectId: 'proj-1',
      worldMapId: 'm1',
      templateId: 't1',
      target: { kind: 'NEW_PLACE' },
    },
    method: 'copyGlobalToPlace',
  },
];

describe('World Map IPC handlers', () => {
  let h: Harness;
  beforeEach(() => {
    h = setup();
  });
  afterEach(() => {
    // Dispose + unsubscribe the project-close hook each registration added.
    h.dispose();
  });

  describe('registration', () => {
    it('registers exactly the 50 whitelisted World Map channels (25 UI + 23 Pre-M14 + 2 CR-07 spatial)', () => {
      expect([...handlerMap.keys()].sort()).toEqual([...ALL_CHANNELS].sort());
      expect(handlerMap.size).toBe(50);
      expect(INTEGRATION_CASES).toHaveLength(25);
      for (const channel of handlerMap.keys()) expect(isAllowedChannel(channel)).toBe(true);
    });

    it('registers no raw SQL / file-system / eval handler', () => {
      for (const channel of handlerMap.keys()) {
        expect(channel).not.toMatch(/sql|query|exec|eval|shell|file|path|raw/);
      }
    });
  });

  describe('request → service mapping', () => {
    for (const c of CASES) {
      it(`${c.channel} → app.${c.method}`, async () => {
        const result = await h.call(c.channel, c.request);
        expect(h.app[c.method]).toHaveBeenCalledTimes(1);
        expect(h.app[c.method]).toHaveBeenCalledWith(...c.args);
        // list-style channels wrap the array; everything else returns the facade DTO as is
        expect(result).toBeDefined();
      });
    }

    it('list channels wrap facade arrays in { records }', async () => {
      h.app['listWorldMaps']!.mockReturnValue([{ id: 'm1' }]);
      h.app['listPlaces']!.mockReturnValue([{ id: 'p1' }]);
      h.app['listRoutes']!.mockReturnValue([{ route: { id: 'r1' } }]);
      h.app['listTerrainRegions']!.mockReturnValue([{ id: 'tr1' }]);
      expect(await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_LIST, { projectId: 'proj-1' })).toEqual({
        records: [{ id: 'm1' }],
      });
      expect(
        await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_PLACE_LIST, {
          projectId: 'proj-1',
          worldMapId: 'm1',
        }),
      ).toEqual({ records: [{ id: 'p1' }] });
      expect(
        await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_ROUTE_LIST, {
          projectId: 'proj-1',
          worldMapId: 'm1',
        }),
      ).toEqual({ records: [{ route: { id: 'r1' } }] });
      expect(
        await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_REGIONS, {
          projectId: 'proj-1',
          worldMapId: 'm1',
        }),
      ).toEqual({ records: [{ id: 'tr1' }] });
    });

    it('returns the facade result unchanged for single-DTO channels', async () => {
      h.app['getRoute']!.mockReturnValue({ route: { eta: 1 }, passability: { blocked: [] } });
      expect(
        await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_ROUTE_GET, { projectId: 'proj-1', routeId: 'r' }),
      ).toEqual({
        route: { eta: 1 },
        passability: { blocked: [] },
      });
    });
  });

  describe('project boundary (cross-project errors are surfaced, nothing reaches a service)', () => {
    const everyRequest = [
      ...CASES.map((c) => c),
      ...COPY_CASES.map((c) => ({ ...c, args: [] as unknown[] })),
    ];

    it('rejects every channel when no project is open', async () => {
      h.deps.active = null;
      for (const c of everyRequest) {
        await expect(h.call(c.channel, c.request)).rejects.toMatchObject({
          code: WORLD_MAP_ERROR_CODES.WORLD_MAP_NO_ACTIVE_PROJECT,
        });
      }
      expect(h.createApp).not.toHaveBeenCalled();
      expect(h.getGlobalDb).not.toHaveBeenCalled();
    });

    it('rejects every channel for a project that is not the active one', async () => {
      for (const c of everyRequest) {
        await expect(
          h.call(c.channel, { ...c.request, projectId: 'someone-elses-project' }),
        ).rejects.toMatchObject({
          code: WORLD_MAP_ERROR_CODES.WORLD_MAP_CROSS_PROJECT_REFERENCE,
        });
      }
      for (const fn of Object.values(h.app)) expect(fn).not.toHaveBeenCalled();
      expect(h.getGlobalDb).not.toHaveBeenCalled();
      expect(copyCalls).toEqual([]);
    });

    it('rejects malformed requests with a typed error before any service call', async () => {
      for (const c of CASES) {
        for (const bad of [undefined, null, 'x', 5, []]) {
          await expect(h.call(c.channel, bad)).rejects.toMatchObject({
            code: WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_REQUEST_INVALID,
          });
        }
      }
      for (const fn of Object.values(h.app)) expect(fn).not.toHaveBeenCalled();
    });

    it('rejects requests missing their ids / payload', async () => {
      await expect(
        h.call(WORLD_MAP_CHANNELS.WORLD_MAP_GET, { projectId: 'proj-1' }),
      ).rejects.toMatchObject({
        code: WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_REQUEST_INVALID,
      });
      await expect(
        h.call(WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_APPLY, {
          projectId: 'proj-1',
          worldMapId: 'm',
          edit: { kind: 'DROP_TABLE' },
        }),
      ).rejects.toMatchObject({ code: WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_REQUEST_INVALID });
      await expect(
        h.call(WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_STAGE, {
          projectId: 'proj-1',
          packageJson: { not: 'text' },
        }),
      ).rejects.toMatchObject({ code: WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_REQUEST_INVALID });
      expect(h.app['applyEdit']).not.toHaveBeenCalled();
      expect(h.app['stageImport']).not.toHaveBeenCalled();
    });
  });

  describe('error serialization', () => {
    it('domain errors keep code, message and context', async () => {
      h.app['getRoute']!.mockImplementation(() => {
        throw new HairuiboError(WORLD_MAP_ERROR_CODES.ROUTE_NOT_FOUND, 'no such route', {
          routeId: 'r9',
        });
      });
      const payload = await rejectionOf(
        h.call(WORLD_MAP_CHANNELS.WORLD_MAP_ROUTE_GET, { projectId: 'proj-1', routeId: 'r9' }),
      );
      // G-01: same code and context, Chinese message derived from the code
      expect(payload).toEqual({
        code: WORLD_MAP_ERROR_CODES.ROUTE_NOT_FOUND,
        message: '路线不存在',
        context: { routeId: 'r9' },
      });
    });

    it('unexpected errors become UNKNOWN_ERROR with a generic Chinese message (no raw text)', async () => {
      h.app['listWorldMaps']!.mockImplementation(() => {
        throw new Error('disk exploded');
      });
      const payload = await rejectionOf(
        h.call(WORLD_MAP_CHANNELS.WORLD_MAP_LIST, { projectId: 'proj-1' }),
      );
      expect(payload).toEqual({ code: 'UNKNOWN_ERROR', message: '操作失败，请稍后重试' });
    });

    it('async failures are serialized too', async () => {
      h.getGlobalDb.mockRejectedValue(new Error('global db unavailable'));
      const payload = await rejectionOf(
        h.call(WORLD_MAP_CHANNELS.WORLD_MAP_PLACE_COPY_TO_GLOBAL, {
          projectId: 'proj-1',
          placeId: 'p',
        }),
      );
      expect(payload).toEqual({ code: 'UNKNOWN_ERROR', message: '操作失败，请稍后重试' });
    });

    it('the typed error survives Electron stringifying the rejection (the Renderer can decode it)', async () => {
      h.app['getRoute']!.mockImplementation(() => {
        throw new HairuiboError(WORLD_MAP_ERROR_CODES.ROUTE_NOT_FOUND, 'no such route', {
          routeId: 'r9',
        });
      });
      let thrown: unknown;
      try {
        await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_ROUTE_GET, {
          projectId: 'proj-1',
          routeId: 'r9',
        });
      } catch (error) {
        thrown = error;
      }
      // Electron delivers `Error invoking remote method '<channel>': ${String(error)}`
      const delivered = `Error invoking remote method '${WORLD_MAP_CHANNELS.WORLD_MAP_ROUTE_GET}': ${String(thrown)}`;
      expect(describeIpcError(new Error(delivered))).toEqual({
        code: WORLD_MAP_ERROR_CODES.ROUTE_NOT_FOUND,
        message: '路线不存在',
      });
      // in-process the code is also an own property
      expect(thrown).toBeInstanceOf(WorldMapIpcError);
      expect((thrown as WorldMapIpcError).code).toBe(WORLD_MAP_ERROR_CODES.ROUTE_NOT_FOUND);
      // no stack text travels with the typed payload
      expect((thrown as Error).message).not.toContain('at ');
    });
  });

  describe('per-session runtime state', () => {
    it('reuses one application service within a project session', async () => {
      await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_LIST, { projectId: 'proj-1' });
      await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_TRANSPORT_TABLE, { projectId: 'proj-1' });
      await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_EDIT_STATE, {
        projectId: 'proj-1',
        worldMapId: 'm',
      });
      expect(h.createApp).toHaveBeenCalledTimes(1);
      expect(h.app['dispose']).not.toHaveBeenCalled();
    });

    it('a new project session drops the old runtime state (undo history, staged imports)', async () => {
      await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_LIST, { projectId: 'proj-1' });
      h.deps.active = { projectId: 'proj-1', sessionId: 'session-2' }; // reopened
      await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_LIST, { projectId: 'proj-1' });
      expect(h.createApp).toHaveBeenCalledTimes(2);
      expect(h.app['dispose']).toHaveBeenCalledTimes(1);
    });

    it('switching project also starts fresh', async () => {
      await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_LIST, { projectId: 'proj-1' });
      h.deps.active = { projectId: 'proj-2', sessionId: 'session-3' };
      await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_LIST, { projectId: 'proj-2' });
      expect(h.createApp).toHaveBeenCalledTimes(2);
      await expect(
        h.call(WORLD_MAP_CHANNELS.WORLD_MAP_LIST, { projectId: 'proj-1' }),
      ).rejects.toMatchObject({
        code: WORLD_MAP_ERROR_CODES.WORLD_MAP_CROSS_PROJECT_REFERENCE,
      });
    });

    it('the returned cleanup function disposes the cached service', async () => {
      await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_LIST, { projectId: 'proj-1' });
      h.dispose();
      expect(h.app['dispose']).toHaveBeenCalledTimes(1);
      h.dispose();
      expect(h.app['dispose']).toHaveBeenCalledTimes(1);
    });
  });

  describe('Global database access (only the two explicit copy handlers)', () => {
    it('no non-copy channel opens the Global database', async () => {
      for (const c of CASES) await h.call(c.channel, c.request);
      expect(h.getGlobalDb).not.toHaveBeenCalled();
      expect(copyCalls).toEqual([]);
    });

    for (const c of COPY_CASES) {
      it(`${c.channel} wires both databases into the copy service`, async () => {
        const result = await h.call(c.channel, c.request);
        expect(h.getGlobalDb).toHaveBeenCalledTimes(1);
        expect(copyCalls).toHaveLength(1);
        expect(copyCalls[0]).toMatchObject({ method: c.method, request: c.request });
        expect(copyCalls[0]!.deps.globalDb).toEqual({ id: 'global-db' });
        expect(copyCalls[0]!.deps.projectDb).toEqual({ id: 'project-db' });
        expect(result).toBeDefined();
      });
    }
  });

  describe('Pre-M14 integration channels: sender, read-only, validation, Chinese errors', () => {
    it('rejects every integration channel from an untrusted sender before any service call', async () => {
      for (const c of INTEGRATION_CASES) {
        for (const sender of [undefined, null, { id: 'other-window' }]) {
          const payload = (await rejectionOf(h.callFrom(sender, c.channel, c.request))) as any;
          expect(payload.code).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_SENDER_INVALID);
          expect(payload.message).toBe('请求来源无效');
        }
      }
      for (const fn of Object.values(h.app)) expect(fn).not.toHaveBeenCalled();
      expect(h.createApp).not.toHaveBeenCalled();
    });

    it('refuses the write channels of a read-only project; read channels still answer', async () => {
      h.deps.active = { ...ACTIVE, readOnly: true };
      for (const c of INTEGRATION_CASES) {
        if (WORLD_MAP_INTEGRATION_WRITE_CHANNELS.includes(c.channel)) {
          const payload = (await rejectionOf(h.call(c.channel, c.request))) as any;
          expect(payload.code).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_READ_ONLY);
          expect(payload.message).toBe('当前项目为只读，无法修改世界地图');
          expect(h.app[c.method]).not.toHaveBeenCalled();
        } else {
          await h.call(c.channel, c.request);
          expect(h.app[c.method]).toHaveBeenCalledTimes(1);
        }
      }
      expect([...WORLD_MAP_INTEGRATION_WRITE_CHANNELS].sort()).toEqual(
        [
          WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_PLACEMENT_SET,
          WORLD_MAP_CHANNELS.WORLD_MAP_WORK_LINK_SET,
          WORLD_MAP_CHANNELS.WORLD_MAP_WORK_LINK_CLEAR,
          WORLD_MAP_CHANNELS.WORLD_MAP_SOURCE_BIND,
          WORLD_MAP_CHANNELS.WORLD_MAP_SOURCE_UNBIND,
          WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_NORMALIZE,
          WORLD_MAP_CHANNELS.WORLD_MAP_ELEVATION_MAPPING_SET,
          WORLD_MAP_CHANNELS.WORLD_MAP_ELEVATION_MAPPING_CLEAR,
          WORLD_MAP_CHANNELS.WORLD_MAP_BACKGROUND_SET,
          WORLD_MAP_CHANNELS.WORLD_MAP_BACKGROUND_CLEAR,
          WORLD_MAP_CHANNELS.WORLD_MAP_REFERENCE_ADD,
          WORLD_MAP_CHANNELS.WORLD_MAP_REFERENCE_REMOVE,
          WORLD_MAP_CHANNELS.WORLD_MAP_SPATIAL_SAVE,
        ].sort(),
      );
    });

    it('CR-04 B14: the package commit is a write channel (refused in a read-only project); staging and export still answer', async () => {
      h.deps.active = { ...ACTIVE, readOnly: true };
      const commit = {
        projectId: 'proj-1',
        stagingId: 's1',
        decision: { action: 'IMPORT', workLink: { mode: 'NONE' } },
      };
      const payload = (await rejectionOf(
        h.call(WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_COMMIT, commit),
      )) as any;
      expect(payload.code).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_READ_ONLY);
      expect(h.app['commitImportAsync']).not.toHaveBeenCalled();
      await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_STAGE, {
        projectId: 'proj-1',
        packageJson: '{}',
      });
      await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_EXPORT, { projectId: 'proj-1', worldMapId: 'm1' });
      expect(h.app['stageImport']).toHaveBeenCalledTimes(1);
      expect(h.app['exportMap']).toHaveBeenCalledTimes(1);
      expect([...WORLD_MAP_PACKAGE_WRITE_CHANNELS]).toEqual([
        WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_COMMIT,
      ]);
    });

    it('CR-04 B14: includeAssetBytes selects the export with bytes; the work link resolution is validated', async () => {
      await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_EXPORT, {
        projectId: 'proj-1',
        worldMapId: 'm1',
        includeAssetBytes: true,
      });
      expect(h.app['exportMapWithAssetBytes']).toHaveBeenCalledWith('proj-1', 'm1');
      expect(h.app['exportMap']).not.toHaveBeenCalled();
      const bad = await rejectionOf(
        h.call(WORLD_MAP_CHANNELS.WORLD_MAP_EXPORT, {
          projectId: 'proj-1',
          worldMapId: 'm1',
          includeAssetBytes: 'yes',
        }),
      );
      expect((bad as any).code).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_REQUEST_INVALID);
      const commit = (workLink: unknown) => ({
        projectId: 'proj-1',
        stagingId: 's1',
        decision: { action: 'RENAME', workLink },
      });
      for (const workLink of [
        null,
        'NONE',
        [],
        {},
        { mode: 'X' },
        { mode: 'LINK' },
        { mode: 'LINK', workId: '' },
      ]) {
        const payload = (await rejectionOf(
          h.call(WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_COMMIT, commit(workLink)),
        )) as any;
        expect(payload.code, JSON.stringify(workLink)).toBe(
          WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_REQUEST_INVALID,
        );
      }
      expect(h.app['commitImportAsync']).not.toHaveBeenCalled();
      for (const workLink of [
        { mode: 'PACKAGE' },
        { mode: 'NONE' },
        { mode: 'KEEP_EXISTING' },
        { mode: 'LINK', workId: 'w1' },
      ]) {
        await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_IMPORT_COMMIT, commit(workLink));
      }
      expect(h.app['commitImportAsync']).toHaveBeenCalledTimes(4);
    });

    it('validates required ids with a Chinese message naming the field', async () => {
      for (const c of INTEGRATION_CASES) {
        const fields = Object.keys(c.request).filter(
          (k) =>
            k !== 'projectId' &&
            k !== 'placement' &&
            k !== 'mapping' &&
            k !== 'expectedCurrentVersionId' &&
            // CR-07 spatial-save has its own typed checks (next test)
            k !== 'expectedRevision' &&
            k !== 'objects',
        );
        for (const field of fields) {
          const payload = (await rejectionOf(
            h.call(c.channel, { ...c.request, [field]: '  ' }),
          )) as any;
          expect(payload.code).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_REQUEST_INVALID);
          expect(payload.message).toBe('请求无效：缺少字段 ' + field);
        }
      }
      for (const fn of Object.values(h.app)) expect(fn).not.toHaveBeenCalled();
    });

    it('CR-07 spatial-save: expectedRevision must be a non-negative integer and objects a bounded array of objects', async () => {
      const base = {
        projectId: 'proj-1',
        worldMapId: 'm1',
        expectedRevision: 0,
        objects: [] as unknown[],
      };
      for (const bad of [-1, 1.5, '1', null, undefined]) {
        const payload = (await rejectionOf(
          h.call(WORLD_MAP_CHANNELS.WORLD_MAP_SPATIAL_SAVE, { ...base, expectedRevision: bad }),
        )) as any;
        expect(payload.code).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_REQUEST_INVALID);
        expect(payload.message).toBe('请求无效：expectedRevision 必须是非负整数');
      }
      for (const bad of ['x', {}, null, [1], [[]], new Array(5001).fill({})]) {
        const payload = (await rejectionOf(
          h.call(WORLD_MAP_CHANNELS.WORLD_MAP_SPATIAL_SAVE, { ...base, objects: bad }),
        )) as any;
        expect(payload.message).toBe('请求无效：objects 必须是不超过 5000 个对象的数组');
      }
      expect(h.app['saveSpatialScene']).not.toHaveBeenCalled();
      await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_SPATIAL_SAVE, { ...base, objects: [{ id: 'a' }] });
      expect(h.app['saveSpatialScene']).toHaveBeenCalledTimes(1);
    });

    it('placement must be an object or null', async () => {
      for (const placement of ['x', 5, [], undefined]) {
        const payload = (await rejectionOf(
          h.call(WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_PLACEMENT_SET, {
            projectId: 'proj-1',
            terrainId: 't1',
            placement,
          }),
        )) as any;
        expect(payload.message).toBe('请求无效：placement 必须是对象或 null');
      }
      const placement = {
        contractVersion: '1.0.0',
        origin: { x: 1, y: 2, elevation: 0 },
        rotationDegrees: 0,
        scale: 1,
      };
      await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_TERRAIN_PLACEMENT_SET, {
        projectId: 'proj-1',
        terrainId: 't1',
        placement,
      });
      expect(h.app['setTerrainPlacement']).toHaveBeenCalledWith('proj-1', 't1', placement);
    });

    it('service errors keep their code and Chinese message across the boundary', async () => {
      h.app['resolveFeature']!.mockImplementation(() => {
        throw new HairuiboError(WORLD_MAP_ERROR_CODES.MAP_FEATURE_NOT_FOUND, '地图要素不存在', {
          featureId: 'x',
        });
      });
      const payload = (await rejectionOf(
        h.call(WORLD_MAP_CHANNELS.WORLD_MAP_FEATURE_RESOLVE, {
          projectId: 'proj-1',
          featureId: 'x',
        }),
      )) as any;
      expect(payload).toEqual({
        code: WORLD_MAP_ERROR_CODES.MAP_FEATURE_NOT_FOUND,
        message: '地图要素不存在',
        context: { featureId: 'x' },
      });
    });

    it('list-by-work wraps the facade array in { records }', async () => {
      h.app['listWorldMapsByWork']!.mockReturnValue([{ id: 'm1' }]);
      expect(
        await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_LIST_BY_WORK, {
          projectId: 'proj-1',
          workId: 's',
        }),
      ).toEqual({ records: [{ id: 'm1' }] });
    });

    it('builds the per-session service with the active session (project root for file checks)', async () => {
      h.deps.active = { ...ACTIVE, projectRoot: '/projects/p1' };
      await h.call(WORLD_MAP_CHANNELS.WORLD_MAP_RENDERER_LOAD, {
        projectId: 'proj-1',
        worldMapId: 'm1',
      });
      expect(h.createApp).toHaveBeenCalledWith({ id: 'project-db' }, h.deps.active);
    });
  });

  describe('CR-08 L3: backup-save (the replaced map as a package file)', () => {
    const PACKAGE_JSON = '{"packageFormat":"hairuibo-world-map"}';
    const request = { projectId: 'proj-1', packageJson: PACKAGE_JSON };
    const save = (): Promise<any> => h.call(WORLD_MAP_CHANNELS.WORLD_MAP_BACKUP_SAVE, request);

    it('validates the package, then saves it for the trusted sender; the answer carries a file NAME, never a path', async () => {
      const result = await save();
      expect(result).toEqual({
        status: 'SAVED',
        fileName: 'chosen.hairuibo-map.json',
        bytes: 10,
        contentHash: 'hash-1',
      });
      expect(h.app['validatePackage']).toHaveBeenCalledWith('proj-1', PACKAGE_JSON);
      expect(h.saveBackup).toHaveBeenCalledTimes(1);
      expect(h.saveBackup).toHaveBeenCalledWith(TRUSTED_SENDER, {
        suggestedName: expect.stringMatching(/^realm-backup-\d{8}-\d{6}\.hairuibo-map\.json$/),
        content: PACKAGE_JSON,
      });
      expect(JSON.stringify(result)).not.toMatch(/[\\/]/);
    });

    it('a cancelled dialog is a normal answer: CANCELLED, no file name, no claim of a saved backup', async () => {
      h.saveBackup.mockResolvedValue({ status: 'CANCELLED' });
      expect(await save()).toEqual({ status: 'CANCELLED' });
    });

    it('rejects an untrusted sender before the package is read or any dialog is shown', async () => {
      for (const sender of [undefined, null, { id: 'other-window' }]) {
        const payload = (await rejectionOf(
          h.callFrom(sender, WORLD_MAP_CHANNELS.WORLD_MAP_BACKUP_SAVE, request),
        )) as any;
        expect(payload.code).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_SENDER_INVALID);
      }
      expect(h.app['validatePackage']).not.toHaveBeenCalled();
      expect(h.saveBackup).not.toHaveBeenCalled();
      expect(h.createApp).not.toHaveBeenCalled();
    });

    it('a package that does not validate never reaches the file dialog', async () => {
      h.app['validatePackage']!.mockImplementation(() => {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.MAP_IMPORT_INTEGRITY_FAILED,
          '地图包完整性校验失败',
          {},
        );
      });
      const payload = (await rejectionOf(save())) as any;
      expect(payload.code).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_INTEGRITY_FAILED);
      expect(h.saveBackup).not.toHaveBeenCalled();
    });

    it('a failed write is reported as an error that says the backup was NOT saved (no SAVED answer)', async () => {
      h.saveBackup.mockRejectedValue(
        new HairuiboError(
          WORLD_MAP_ERROR_CODES.MAP_EXPORT_FAILED,
          '无法保存备份文件：写入失败。备份尚未保存，请换一个位置后重试',
          {},
        ),
      );
      const payload = (await rejectionOf(save())) as any;
      expect(payload.code).toBe(WORLD_MAP_ERROR_CODES.MAP_EXPORT_FAILED);
      expect(payload.message).toContain('备份尚未保存');
    });

    it('is not a project write: a read-only project can still save the backup it holds', async () => {
      h.deps.active = { ...ACTIVE, readOnly: true };
      expect((await save()).status).toBe('SAVED');
    });

    it('rejects a missing, empty or non-text package before anything else happens', async () => {
      for (const packageJson of [undefined, '', 5, { not: 'text' }, null]) {
        const payload = (await rejectionOf(
          h.call(WORLD_MAP_CHANNELS.WORLD_MAP_BACKUP_SAVE, { projectId: 'proj-1', packageJson }),
        )) as any;
        expect(payload.code, String(packageJson)).toBe(
          WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_REQUEST_INVALID,
        );
      }
      expect(h.app['validatePackage']).not.toHaveBeenCalled();
      expect(h.saveBackup).not.toHaveBeenCalled();
    });
  });
});
