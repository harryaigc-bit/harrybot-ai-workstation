/**
 * In-memory fake of the typed World Map API (test support, M08-B16).
 *
 * It behaves like a tiny main process: it owns the "truth" (places, routes, speeds,
 * edit history, staged imports) and answers the same typed requests the preload
 * exposes. It also records every call, so tests can prove what the UI did — and did
 * NOT do — over IPC (e.g. a drag preview causes no call at all).
 *
 * Never imported by production code.
 */

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unnecessary-type-assertion, @typescript-eslint/explicit-function-return-type */

import type { WorldMapApi } from '../worldMapApi';

/** CR-04 B14: counts of the 1.1.0-only sections (none in the fake). */
const ADDED_ZERO = {
  terrainVersions: 0,
  terrainVersionSources: 0,
  terrainVersionRecipes: 0,
  terrainVersionPlacements: 0,
  spatialObjects: 0,
  workLinks: 0,
  assetDependencies: 0,
  assetBytes: 0,
};

export const PROJECT = 'proj-1';
export const MAP = 'map-1';

/** An IPC rejection as the Renderer sees it: an Error that carries the typed code. */
function rejection(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

interface FakeRoute {
  id: string;
  name: string;
  routeType: 'AUTO' | 'HAND_DRAWN';
  transportMode: string;
  waypoints: Array<{
    id: string;
    sequence: number;
    position: { x: number; y: number };
    placeId: string | null;
    name: string | null;
  }>;
}

const DEFAULT_SPEEDS: Record<string, number> = {
  WALK: 1.4,
  HORSE: 5.5,
  CAR: 13.9,
  TRAIN: 22.2,
  FLIGHT: 69.4,
  SHIP: 7.7,
};
const MODES = ['WALK', 'HORSE', 'CAR', 'TRAIN', 'FLIGHT', 'SHIP', 'CUSTOM'];

let counter = 0;
const uid = (p: string): string => `${p}-${++counter}`;

export interface FakeOptions {
  readonly withProject?: boolean;
  readonly readOnly?: boolean;
  readonly withMap?: boolean;
}

export class FakeWorldMapApi {
  /** Every API method invoked, in order, with its request. */
  calls: Array<{ method: string; request: unknown }> = [];
  /** If set, the NEXT call (any method in `onlyMethods`, or any) rejects with this. */
  failNext: { code: string; message: string; onlyMethods?: string[] } | null = null;

  projectOpen: boolean;
  readOnly: boolean;
  /** The project the fake main process reports as current (switch it to model a project change). */
  currentProjectId = PROJECT;
  /** What `loadWorldMapRendererView` answers for capabilities.view3d. 'THROW' rejects the read. */
  view3d: 'NOT_IMPLEMENTED' | 'READY' | 'THROW' | 'MALFORMED' | 'UNKNOWN_VALUE' = 'READY';
  /** If set, the capability read waits for this promise before answering. */
  capabilityHold: Promise<void> | null = null;
  /** CR-07: persisted spatial scenes by map id (the fake main process owns them). */
  spatial = new Map<string, { revision: number; objects: any[] }>();
  /** If set, the next spatial load / save waits for this promise (race tests). */
  spatialHold: Promise<void> | null = null;
  maps: any[] = [];
  places: any[] = [];
  routes: FakeRoute[] = [];
  terrainRegions: any[] = [];
  overrides: Record<string, number> = {};
  templates: any[] = [{ id: 'tpl-1', name: 'Castle Hall' }];
  history: Array<{ before: string; after: string; label: string }> = [];
  cursor = 0;
  autosave: any = { status: 'IDLE', lastSavedAt: null, lastError: null, revision: 0 };
  staged = new Map<string, any>();
  conflictName: string | null = null;
  overwriteToken: string | null = null;
  /** CR-08 L3: what an OVERWRITE commit returns as `replacedBackup` (null = nothing was replaced). */
  overwriteBackup: object | null = null;
  /** CR-08 L3: how the fake main process answers a backup save. */
  backupSave: { outcome: 'SAVED' | 'CANCELLED' | 'FAIL'; fileName: string } = {
    outcome: 'SAVED',
    fileName: 'Realm-backup-20261019-101500.hairuibo-map.json',
  };
  /** Limits the fake main process reports (256 MiB like the real one). */
  /** Extra fields the fake main process adds to a Global → map copy result. */
  copyExtras: Record<string, unknown> = {};
  limits = {
    maxPackageBytes: 256 * 1024 * 1024,
    maxUndoDepth: 100,
    maxStagedImports: 8,
    maxSearchPageSize: 200,
  };

  constructor(options: FakeOptions = {}) {
    this.projectOpen = options.withProject ?? true;
    this.readOnly = options.readOnly ?? false;
    if (options.withMap ?? true) {
      this.maps.push({
        id: MAP,
        projectId: PROJECT,
        name: 'Realm',
        extent: { minX: 0, minY: 0, maxX: 1000, maxY: 1000 },
        scale: null,
      });
    }
  }

  // ---- helpers ----------------------------------------------------------------

  private async call<T>(method: string, request: unknown, fn: () => T): Promise<T> {
    this.calls.push({ method, request });
    const f = this.failNext;
    if (f !== null && (f.onlyMethods === undefined || f.onlyMethods.includes(method))) {
      this.failNext = null;
      throw rejection(f.code, f.message);
    }
    return fn();
  }

  count(method: string): number {
    return this.calls.filter((c) => c.method === method).length;
  }

  last(method: string): any {
    const found = [...this.calls].reverse().find((c) => c.method === method);
    return found?.request;
  }

  private snapshot(): string {
    return JSON.stringify({ places: this.places, routes: this.routes });
  }

  private restore(s: string): void {
    const d = JSON.parse(s);
    this.places = d.places;
    this.routes = d.routes;
  }

  private distance(r: FakeRoute): number {
    let total = 0;
    const w = [...r.waypoints].sort((a, b) => a.sequence - b.sequence);
    for (let i = 1; i < w.length; i++) {
      total += Math.hypot(
        w[i]!.position.x - w[i - 1]!.position.x,
        w[i]!.position.y - w[i - 1]!.position.y,
      );
    }
    return total;
  }

  private speed(mode: string): { v: number; source: 'PROJECT_PROFILE' | 'DEFAULT' } | null {
    if (this.overrides[mode] !== undefined)
      return { v: this.overrides[mode]!, source: 'PROJECT_PROFILE' };
    return DEFAULT_SPEEDS[mode] === undefined
      ? null
      : { v: DEFAULT_SPEEDS[mode]!, source: 'DEFAULT' };
  }

  private routeDto(r: FakeRoute): any {
    return {
      id: r.id,
      projectId: PROJECT,
      worldMapId: MAP,
      name: r.name,
      routeType: r.routeType,
      transportMode: r.transportMode,
      distanceMeters: this.distance(r),
      planning: null,
      description: null,
      metadata: null,
      sortOrder: 0,
    };
  }

  private eta(r: FakeRoute): any {
    const s = this.speed(r.transportMode) ?? { v: 1, source: 'DEFAULT' as const };
    const distanceMeters = this.distance(r);
    return {
      routeId: r.id,
      worldMapId: MAP,
      transportMode: r.transportMode,
      distanceMeters,
      speedMetersPerSecond: s.v,
      speedSource: s.source,
      durationSeconds: distanceMeters / s.v,
    };
  }

  private editState(): any {
    const top = this.history[this.cursor - 1];
    const next = this.history[this.cursor];
    return {
      scope: { projectId: PROJECT, worldMapId: MAP },
      canUndo: this.cursor > 0,
      canRedo: this.cursor < this.history.length,
      undoDepth: this.cursor,
      redoDepth: this.history.length - this.cursor,
      nextUndoLabel: top?.label ?? null,
      nextRedoLabel: next?.label ?? null,
      droppedUndoCount: 0,
      preview: null,
      autosave: this.autosave,
    };
  }

  private commit(label: string, mutate: () => void): void {
    const before = this.snapshot();
    mutate();
    this.history = this.history.slice(0, this.cursor);
    this.history.push({ before, after: this.snapshot(), label });
    this.cursor = this.history.length;
    this.autosave = {
      status: 'SAVED',
      lastSavedAt: 'now',
      lastError: null,
      revision: this.autosave.revision + 1,
    };
  }

  // ---- the typed API ---------------------------------------------------------------

  api(): WorldMapApi {
    const self = this;
    const scoped = (r: any) => r;
    return {
      getCurrentProjectContext: () =>
        self.call('getCurrentProjectContext', undefined, () =>
          self.projectOpen
            ? ({
                projectId: self.currentProjectId,
                projectRoot: '/x',
                projectDbPath: '/x/p.db',
                openedAt: 'n',
                projectFormatVersion: 1,
                sessionId: 's1',
                readOnly: self.readOnly,
              } as any)
            : null,
        ),
      listRecentProjects: (r) =>
        self.call('listRecentProjects', r, () => ({
          projects: [
            {
              projectId: PROJECT,
              projectPath: '/x',
              displayName: 'Epic',
              lastSeenAt: 'n',
              lastOpenedAt: null,
              lastKnownStatus: 'HEALTHY',
            },
          ],
        })),
      openProject: (r) =>
        self.call('openProject', r, () => {
          self.projectOpen = true;
          return { projectId: PROJECT } as any;
        }),
      loadWorldMapSpatialScene: async (r) => {
        self.calls.push({ method: 'loadWorldMapSpatialScene', request: r });
        const hold = self.spatialHold;
        if (hold) await hold;
        const scene = self.spatial.get(r.worldMapId) ?? { revision: 0, objects: [] };
        return {
          projectId: r.projectId,
          worldMapId: r.worldMapId,
          revision: scene.revision,
          objects: structuredClone(scene.objects),
        } as any;
      },
      saveWorldMapSpatialScene: async (r) => {
        self.calls.push({ method: 'saveWorldMapSpatialScene', request: r });
        const hold = self.spatialHold;
        if (hold) await hold;
        if (self.readOnly)
          throw rejection('HAIRUIBO_WORLDMAP_E_1607', '当前项目为只读，无法修改世界地图');
        const current = self.spatial.get(r.worldMapId) ?? { revision: 0, objects: [] };
        if (current.revision !== r.expectedRevision)
          throw rejection('HAIRUIBO_WORLDMAP_E_1621', '空间场景已在别处更改，请先重新加载');
        const next = { revision: current.revision + 1, objects: structuredClone([...r.objects]) };
        self.spatial.set(r.worldMapId, next);
        return {
          projectId: r.projectId,
          worldMapId: r.worldMapId,
          revision: next.revision,
          objects: structuredClone(next.objects),
        } as any;
      },
      loadWorldMapRendererView: async (r) => {
        // recorded when issued (before any hold) so tests can prove a read is pending
        self.calls.push({ method: 'loadWorldMapRendererView', request: r });
        if (self.capabilityHold) await self.capabilityHold;
        if (self.view3d === 'THROW') throw rejection('INTERNAL', 'capability read failed');
        if (self.view3d === 'MALFORMED') return {} as any;
        return {
          contractVersion: '1.0.0',
          capabilities: {
            map2d: 'READY',
            terrainData: 'NOT_CONFIGURED',
            view3d: self.view3d === 'UNKNOWN_VALUE' ? 'ready' : self.view3d,
            terrainEditing3d: 'NOT_IMPLEMENTED',
            supportedTerrainSourceFormats: [],
          },
        } as any;
      },
      listGlobalSceneTemplates: (r) =>
        self.call('listGlobalSceneTemplates', r, () => self.templates as any),

      listWorldMaps: (r) => self.call('listWorldMaps', r, () => ({ records: [...self.maps] })),
      getWorldMap: (r) =>
        self.call('getWorldMap', r, () => self.maps.find((m) => m.id === r.worldMapId)),
      getWorldMapLimits: (r) => self.call('getWorldMapLimits', r, () => ({ ...self.limits })),
      createWorldMap: (r) =>
        self.call('createWorldMap', r, () => {
          const m = {
            id: uid('map'),
            projectId: PROJECT,
            name: r.name,
            extent: r.extent ?? null,
            scale: null,
          };
          self.maps.push(m);
          return m as any;
        }),
      listWorldMapPlaces: (r) =>
        self.call('listWorldMapPlaces', r, () => ({ records: [...self.places] })),
      searchWorldMapPlaces: (r) =>
        self.call('searchWorldMapPlaces', r, () => {
          const q = (r.query ?? '').toLowerCase();
          const items = self.places
            .filter((p) => p.name.toLowerCase().includes(q))
            .map((p) => ({
              placeId: p.id,
              projectId: PROJECT,
              worldMapId: MAP,
              name: p.name,
              type: p.type,
              description: null,
              regionId: null,
              locationId: p.locationId,
              terrainId: null,
              terrainRegionId: null,
              sortOrder: 0,
              createdAt: 'n',
              matchKind: 'substring',
            }));
          return { items, total: items.length, limit: r.limit ?? 50, offset: 0 } as any;
        }),
      listWorldMapRoutes: (r) =>
        self.call('listWorldMapRoutes', r, () => ({
          records: self.routes.map((x) => ({ route: self.routeDto(x), eta: self.eta(x) })) as any,
        })),
      getWorldMapRoute: (r) =>
        self.call('getWorldMapRoute', r, () => {
          const x = self.routes.find((q) => q.id === r.routeId);
          if (x === undefined) throw rejection('HAIRUIBO_WORLDMAP_E_1100', 'Route not found');
          return {
            route: {
              route: self.routeDto(x),
              waypoints: [...x.waypoints]
                .sort((a, b) => a.sequence - b.sequence)
                .map((w) => ({
                  ...w,
                  projectId: PROJECT,
                  routeId: x.id,
                  worldMapId: MAP,
                  metadata: null,
                })),
              eta: self.eta(x),
            },
            passability: { routeId: x.id, blocked: [], restricted: [] },
          } as any;
        }),
      listWorldMapTerrainRegions: (r) =>
        self.call('listWorldMapTerrainRegions', r, () => ({ records: [...self.terrainRegions] })),
      getWorldMapTransportTable: (r) =>
        self.call(
          'getWorldMapTransportTable',
          r,
          () =>
            ({
              projectId: PROJECT,
              entries: MODES.map((mode) => {
                const s = self.speed(mode);
                return {
                  transportMode: mode,
                  effective:
                    s === null
                      ? null
                      : {
                          transportMode: mode,
                          speedMetersPerSecond: s.v,
                          source: s.source,
                          entryId: null,
                          label: null,
                        },
                };
              }),
            }) as any,
        ),
      setWorldMapTransportSpeed: (r) =>
        self.call('setWorldMapTransportSpeed', r, () => {
          if (!(r.speedMetersPerSecond > 0))
            throw rejection('HAIRUIBO_WORLDMAP_E_1150', 'speed must be > 0');
          self.overrides[r.transportMode] = r.speedMetersPerSecond;
          return {
            id: 's',
            projectId: PROJECT,
            transportMode: r.transportMode,
            speedMetersPerSecond: r.speedMetersPerSecond,
            label: null,
            createdAt: 'n',
            updatedAt: 'n',
          } as any;
        }),
      resetWorldMapTransportSpeed: (r) =>
        self.call('resetWorldMapTransportSpeed', r, () => {
          const had = self.overrides[r.transportMode] !== undefined;
          delete self.overrides[r.transportMode];
          return { removed: had };
        }),

      getWorldMapEditState: (r) =>
        self.call('getWorldMapEditState', scoped(r), () => self.editState()),
      applyWorldMapEdit: (r) =>
        self.call('applyWorldMapEdit', r, () => {
          const e: any = r.edit;
          let result: any = {
            kind: e.kind,
            entityKind: 'PLACE',
            entityId: null,
            passability: null,
          };
          switch (e.kind) {
            case 'PLACE_CREATE':
              self.commit('Create place', () => {
                const p = {
                  id: uid('place'),
                  name: e.place.name,
                  type: e.place.type ?? 'CUSTOM',
                  position: e.place.position ?? null,
                  locationId: null,
                  locationProvenance: null,
                  worldMapId: MAP,
                  projectId: PROJECT,
                };
                self.places.push(p);
                result = {
                  kind: 'PLACE_CREATE',
                  entityKind: 'PLACE',
                  entityId: p.id,
                  passability: null,
                };
              });
              break;
            case 'PLACE_UPDATE':
              self.commit('Edit place', () => {
                const p = self.places.find((q) => q.id === e.placeId);
                if (p === undefined) throw rejection('HAIRUIBO_WORLDMAP_E_1030', 'Place not found');
                Object.assign(p, e.patch);
                result = {
                  kind: 'PLACE_UPDATE',
                  entityKind: 'PLACE',
                  entityId: p.id,
                  passability: null,
                };
              });
              break;
            case 'PLACE_DELETE':
              self.commit('Delete place', () => {
                self.places = self.places.filter((q) => q.id !== e.placeId);
              });
              break;
            case 'ROUTE_CREATE_HAND_DRAWN':
              self.commit('Draw route', () => {
                const id = uid('route');
                self.routes.push({
                  id,
                  name: e.route.name,
                  routeType: 'HAND_DRAWN',
                  transportMode: e.route.transportMode ?? 'WALK',
                  waypoints: e.route.waypoints.map((w: any, i: number) => ({
                    id: uid('wp'),
                    sequence: i,
                    position: w.position,
                    placeId: w.placeId ?? null,
                    name: null,
                  })),
                });
                result = {
                  kind: 'ROUTE_CREATE',
                  entityKind: 'ROUTE',
                  entityId: id,
                  passability: { routeId: id, blocked: [], restricted: [] },
                };
              });
              break;
            case 'ROUTE_PLAN_AUTO':
              self.commit('Plan route', () => {
                const id = uid('route');
                const from =
                  e.route.from ?? self.places.find((p) => p.id === e.route.fromPlaceId)?.position;
                const to =
                  e.route.to ?? self.places.find((p) => p.id === e.route.toPlaceId)?.position;
                if (from === undefined || to === undefined)
                  throw rejection('HAIRUIBO_WORLDMAP_E_1105', 'unreachable');
                self.routes.push({
                  id,
                  name: e.route.name,
                  routeType: 'AUTO',
                  transportMode: e.route.transportMode ?? 'WALK',
                  waypoints: [from, to].map((position: any, i: number) => ({
                    id: uid('wp'),
                    sequence: i,
                    position,
                    placeId: null,
                    name: null,
                  })),
                });
                result = {
                  kind: 'ROUTE_CREATE',
                  entityKind: 'ROUTE',
                  entityId: id,
                  passability: null,
                };
              });
              break;
            case 'ROUTE_UPDATE':
              self.commit('Edit route', () => {
                const x = self.routes.find((q) => q.id === e.routeId)!;
                Object.assign(x, e.patch);
              });
              break;
            case 'ROUTE_DELETE':
              self.commit('Delete route', () => {
                self.routes = self.routes.filter((q) => q.id !== e.routeId);
              });
              break;
            case 'WAYPOINT_ADD':
              self.commit('Add waypoint', () => {
                const x = self.routes.find((q) => q.id === e.routeId)!;
                x.waypoints.push({
                  id: uid('wp'),
                  sequence: x.waypoints.length,
                  position: e.waypoint.position,
                  placeId: null,
                  name: null,
                });
                result = {
                  kind: 'WAYPOINT_EDIT',
                  entityKind: 'ROUTE',
                  entityId: x.id,
                  passability: null,
                };
              });
              break;
            case 'WAYPOINT_REMOVE':
              self.commit('Remove waypoint', () => {
                for (const x of self.routes) {
                  if (x.waypoints.some((w) => w.id === e.waypointId)) {
                    x.waypoints = x.waypoints
                      .filter((w) => w.id !== e.waypointId)
                      .map((w, i) => ({ ...w, sequence: i }));
                  }
                }
              });
              break;
            case 'WAYPOINT_REORDER':
              self.commit('Reorder waypoints', () => {
                const x = self.routes.find((q) => q.id === e.routeId)!;
                x.waypoints = e.orderedWaypointIds.map((id: string, i: number) => ({
                  ...x.waypoints.find((w) => w.id === id)!,
                  sequence: i,
                }));
              });
              break;
            case 'ROUTE_REPLAN':
            case 'ROUTE_CONVERT_TO_HAND_DRAWN':
              self.commit('Route change', () => {
                const x = self.routes.find((q) => q.id === e.routeId)!;
                if (e.kind === 'ROUTE_CONVERT_TO_HAND_DRAWN') x.routeType = 'HAND_DRAWN';
              });
              break;
            case 'TERRAIN_PASSABILITY_SET':
              // terrain edits are not part of the undoable place/route history of this fake
              {
                const region = self.terrainRegions.find((q) => q.id === e.regionId);
                if (region !== undefined) region.passability = e.passability;
              }
              break;
            default:
              throw rejection('HAIRUIBO_WORLDMAP_E_1201', `unsupported in fake: ${e.kind}`);
          }
          return { result, state: self.editState() } as any;
        }),
      undoWorldMapEdit: (r) =>
        self.call('undoWorldMapEdit', r, () => {
          if (self.cursor === 0) return { changed: false, state: self.editState() } as any;
          self.cursor -= 1;
          self.restore(self.history[self.cursor]!.before);
          return { changed: true, state: self.editState() } as any;
        }),
      redoWorldMapEdit: (r) =>
        self.call('redoWorldMapEdit', r, () => {
          if (self.cursor >= self.history.length)
            return { changed: false, state: self.editState() } as any;
          self.restore(self.history[self.cursor]!.after);
          self.cursor += 1;
          return { changed: true, state: self.editState() } as any;
        }),
      resetWorldMapEditSession: (r) =>
        self.call('resetWorldMapEditSession', r, () => {
          self.history = [];
          self.cursor = 0;
          return self.editState();
        }),

      exportWorldMap: (r) =>
        self.call('exportWorldMap', r, () => ({
          fileNameHint: 'Realm.hairuibo-map.json',
          contentHash: 'a'.repeat(64),
          json: '{"packageFormat":"hairuibo.world-map-package"}',
          schemaVersion: '1.1.0',
          selfContained: r.includeAssetBytes === true,
          assetDependencyCount: 0,
          assetBytesIncludedCount: 0,
        })),
      stageWorldMapImport: (r) =>
        self.call('stageWorldMapImport', r, () => {
          if (!r.packageJson.includes('packageFormat'))
            throw rejection('HAIRUIBO_WORLDMAP_E_1300', 'not a package');
          const id = uid('stage');
          const conflict = self.conflictName !== null;
          const plan = {
            stagingId: id,
            projectId: PROJECT,
            source: {
              worldMapId: 'src',
              mapName: self.conflictName ?? 'Fresh',
              exportedAt: 'e',
              schemaVersion: '1.0.0',
            },
            contentHash: 'h',
            counts: {
              regions: 0,
              spatialAreas: 0,
              spatialRelations: 0,
              terrains: 1,
              terrainSources: 0,
              terrainEditRegions: 0,
              terrainEditOperations: 0,
              terrainRegionSemantics: 0,
              places: 2,
              routes: 1,
              waypoints: 3,
              assetReferences: 0,
            },
            conflicts: conflict
              ? [{ kind: 'NAME', existingWorldMapId: MAP, existingName: 'Realm' }]
              : [],
            availableActions: conflict ? ['RENAME', 'OVERWRITE', 'CANCEL'] : ['IMPORT', 'CANCEL'],
            overwriteTarget: conflict ? { worldMapId: MAP, name: 'Realm' } : null,
            warnings: [],
            addedCounts: ADDED_ZERO,
            notCarriedByVersion: [],
            dependencies: [],
            selfContained: true,
            blockers: [],
            workLink: null,
          };
          self.staged.set(id, plan);
          return plan as any;
        }),
      confirmWorldMapOverwrite: (r) =>
        self.call('confirmWorldMapOverwrite', r, () => {
          self.overwriteToken = uid('token');
          return {
            stagingId: r.stagingId,
            confirmToken: self.overwriteToken,
            targetWorldMapId: MAP,
            targetName: 'Realm',
            willReplace: {
              regions: 0,
              spatialAreas: 0,
              spatialRelations: 0,
              terrains: 0,
              terrainSources: 0,
              terrainEditRegions: 0,
              terrainEditOperations: 0,
              terrainRegionSemantics: 0,
              places: self.places.length,
              routes: self.routes.length,
              waypoints: 4,
              assetReferences: 0,
            },
            willReplaceAdded: ADDED_ZERO,
          } as any;
        }),
      commitWorldMapImport: (r) =>
        self.call('commitWorldMapImport', r, () => {
          const d: any = r.decision;
          if (!self.staged.has(r.stagingId))
            throw rejection('HAIRUIBO_WORLDMAP_E_1303', 'no such staging');
          if (d.action === 'CANCEL') {
            self.staged.delete(r.stagingId);
            return {
              status: 'CANCELLED',
              worldMapId: null,
              mapName: null,
              counts: null,
              warnings: [],
              replacedBackup: null,
              addedCounts: null,
              workLink: { outcome: 'NOT_APPLICABLE', workId: null },
              dependencies: { exactMatches: 0, importedFromPackage: 0 },
            } as any;
          }
          if (d.action === 'IMPORT' && self.conflictName !== null)
            throw rejection('HAIRUIBO_WORLDMAP_E_1304', 'conflict unresolved');
          if (d.action === 'OVERWRITE' && d.confirmToken !== self.overwriteToken)
            throw rejection('HAIRUIBO_WORLDMAP_E_1305', 'overwrite not confirmed');
          self.staged.delete(r.stagingId);
          const name =
            d.action === 'RENAME'
              ? (d.newName ?? 'Realm (imported)')
              : d.action === 'OVERWRITE'
                ? 'Realm'
                : 'Fresh';
          let id = MAP;
          if (d.action !== 'OVERWRITE') {
            id = uid('map');
            self.maps.push({
              id,
              projectId: PROJECT,
              name,
              extent: { minX: 0, minY: 0, maxX: 1000, maxY: 1000 },
              scale: null,
            });
          }
          return {
            status:
              d.action === 'IMPORT'
                ? 'IMPORTED'
                : d.action === 'RENAME'
                  ? 'RENAMED'
                  : 'OVERWRITTEN',
            worldMapId: id,
            mapName: name,
            counts: null,
            warnings: [],
            replacedBackup: d.action === 'OVERWRITE' ? self.overwriteBackup : null,
            addedCounts: ADDED_ZERO,
            workLink: { outcome: 'NO_LINK', workId: null },
            dependencies: { exactMatches: 0, importedFromPackage: 0 },
          } as any;
        }),
      saveWorldMapBackup: (r) =>
        self.call('saveWorldMapBackup', r, () => {
          if (self.backupSave.outcome === 'CANCELLED') return { status: 'CANCELLED' } as any;
          if (self.backupSave.outcome === 'FAIL')
            throw rejection(
              'HAIRUIBO_WORLDMAP_E_1310',
              '无法保存备份文件：写入失败。备份尚未保存，请换一个位置后重试',
            );
          return {
            status: 'SAVED',
            fileName: self.backupSave.fileName,
            bytes: r.packageJson.length,
            contentHash: 'fake-hash',
          } as any;
        }),
      cancelWorldMapImport: (r) =>
        self.call('cancelWorldMapImport', r, () => ({
          cancelled: self.staged.delete(r.stagingId),
        })),

      copyWorldMapPlaceToGlobal: (r) =>
        self.call('copyWorldMapPlaceToGlobal', r, () => ({
          placeId: r.placeId,
          locationId: 'loc',
          globalEntryId: 'ge',
          templateId: 'tpl-new',
          provenance: {} as any,
          anchorCount: 0,
          presetCount: 0,
        })),
      copyGlobalTemplateToWorldMapPlace: (r) =>
        self.call('copyGlobalTemplateToWorldMapPlace', r, () => {
          const placeId =
            (r.target as any).kind === 'EXISTING_PLACE' ? (r.target as any).placeId : uid('place');
          if ((r.target as any).kind === 'NEW_PLACE') {
            self.places.push({
              id: placeId,
              name: (r.target as any).name ?? 'Castle Hall',
              type: 'CUSTOM',
              position: null,
              locationId: 'loc-new',
              locationProvenance: 'COPIED',
              worldMapId: MAP,
              projectId: PROJECT,
            });
          } else {
            Object.assign(
              self.places.find((p) => p.id === placeId)!,
              { locationId: 'loc-new', locationProvenance: 'COPIED' },
            );
          }
          return {
            placeId,
            placeCreated: (r.target as any).kind === 'NEW_PLACE',
            locationId: 'loc-new',
            provenance: {} as any,
            anchorCount: 0,
            presetCount: 0,
            ...self.copyExtras,
          };
        }),
    } as WorldMapApi;
  }
}
