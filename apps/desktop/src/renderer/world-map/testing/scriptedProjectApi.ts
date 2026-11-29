/**
 * Scripted multi-project WorldMap API for the cross-project isolation tests (CR-06c-B1, P1).
 *
 * `FakeWorldMapApi` models ONE project. These tests need several projects whose data differ, a
 * switchable "current project", an unreadable context, and replies that can be held and released
 * out of order. Only the reads used by init/selectMap/refresh are scripted. Never imported by
 * production code.
 */
import type { WorldMapApi } from '../worldMapApi';

export interface ScriptedMap {
  readonly id: string;
  readonly name: string;
  readonly places: readonly { id: string; name: string }[];
  readonly routes: readonly { id: string; name: string }[];
  readonly regions: readonly { id: string; name: string }[];
}
export interface ScriptedProject {
  readonly projectId: string;
  readonly readOnly?: boolean;
  readonly maps: readonly ScriptedMap[];
}

export interface Deferred {
  release(): void;
  fail(error: unknown): void;
}

export type ScriptedMethod =
  | 'getCurrentProjectContext'
  | 'listRecentProjects'
  | 'listWorldMaps'
  | 'listWorldMapPlaces'
  | 'listWorldMapRoutes'
  | 'listWorldMapTerrainRegions'
  | 'getWorldMapEditState'
  | 'getWorldMapTransportTable'
  | 'getWorldMapLimits'
  | 'resetWorldMapEditSession'
  | 'getWorldMapRoute';

export class ScriptedProjectApi {
  readonly calls: { method: ScriptedMethod; request: unknown }[] = [];
  /** Project the "main process" currently has open (null = none). */
  current: string | null;
  contextFails = false;
  failMaps = false;
  private readonly holds = new Map<ScriptedMethod, { gate: Promise<void>; deferred: Deferred }[]>();

  constructor(
    readonly projects: Record<string, ScriptedProject>,
    current: string | null,
  ) {
    this.current = current;
  }

  count(method: ScriptedMethod): number {
    return this.calls.filter((c) => c.method === method).length;
  }

  /** The next call of `method` is held until the returned handle releases (or fails) it. */
  hold(method: ScriptedMethod): Deferred {
    let release!: () => void;
    let fail!: (error: unknown) => void;
    const gate = new Promise<void>((resolve, reject) => {
      release = resolve;
      fail = reject;
    });
    gate.catch(() => {});
    const deferred: Deferred = { release, fail };
    this.holds.set(method, [...(this.holds.get(method) ?? []), { gate, deferred }]);
    return deferred;
  }

  private async call<T>(method: ScriptedMethod, request: unknown, reply: () => T): Promise<T> {
    this.calls.push({ method, request });
    // the answer is decided NOW (what the main process knew when the request arrived) ...
    const answer = reply();
    const held = this.holds.get(method)?.shift();
    // ... and delivered whenever the hold ends, which is how a late reply of a former project looks
    if (held) await held.gate;
    return answer;
  }

  private map(projectId: string, worldMapId: string): ScriptedMap {
    const found = this.projects[projectId]?.maps.find((m) => m.id === worldMapId);
    if (!found) throw new Error(`unknown map ${projectId}/${worldMapId}`);
    return found;
  }

  api(): WorldMapApi {
    const self = this;
    const scope = (r: unknown): { projectId: string; worldMapId: string } =>
      r as { projectId: string; worldMapId: string };
    const partial = {
      getCurrentProjectContext: () =>
        self.call('getCurrentProjectContext', undefined, () => {
          if (self.contextFails)
            throw Object.assign(new Error('context unreadable'), { code: 'CONTEXT_E' });
          if (self.current === null) return null;
          const p = self.projects[self.current];
          return {
            projectId: self.current,
            projectRoot: '/x',
            projectDbPath: '/x/p.db',
            openedAt: 'n',
            projectFormatVersion: 1,
            sessionId: 's',
            readOnly: p?.readOnly ?? false,
          };
        }),
      listRecentProjects: (r: unknown) =>
        self.call('listRecentProjects', r, () => ({
          projects: Object.keys(self.projects).map((projectId) => ({
            projectId,
            projectPath: '/x',
            displayName: projectId,
            lastSeenAt: 'n',
            lastOpenedAt: null,
            lastKnownStatus: 'HEALTHY',
          })),
        })),
      listWorldMaps: (r: { projectId: string }) =>
        self.call('listWorldMaps', r, () => {
          if (self.failMaps) throw Object.assign(new Error('maps unreadable'), { code: 'MAPS_E' });
          return {
            records: (self.projects[r.projectId]?.maps ?? []).map((m) => ({
              id: m.id,
              projectId: r.projectId,
              name: m.name,
              extent: null,
              scale: null,
            })),
          };
        }),
      listWorldMapPlaces: (r: unknown) =>
        self.call('listWorldMapPlaces', r, () => ({
          records: [...self.map(scope(r).projectId, scope(r).worldMapId).places],
        })),
      listWorldMapRoutes: (r: unknown) =>
        self.call('listWorldMapRoutes', r, () => ({
          records: self.map(scope(r).projectId, scope(r).worldMapId).routes.map((x) => ({
            route: { id: x.id, name: x.name },
            eta: null,
          })),
        })),
      listWorldMapTerrainRegions: (r: unknown) =>
        self.call('listWorldMapTerrainRegions', r, () => ({
          records: [...self.map(scope(r).projectId, scope(r).worldMapId).regions],
        })),
      getWorldMapEditState: (r: unknown) =>
        self.call('getWorldMapEditState', r, () => ({
          scope: scope(r),
          canUndo: false,
          canRedo: false,
          undoDepth: 0,
          redoDepth: 0,
          nextUndoLabel: null,
          nextRedoLabel: null,
          droppedUndoCount: 0,
          preview: null,
          autosave: { status: 'IDLE', lastSavedAt: null, lastError: null, revision: 0 },
        })),
      getWorldMapTransportTable: (r: unknown) =>
        self.call('getWorldMapTransportTable', r, () => ({ rows: [] })),
      getWorldMapLimits: (r: unknown) =>
        self.call('getWorldMapLimits', r, () => ({
          maxPackageBytes: 1024,
          maxUndoDepth: 10,
          maxStagedImports: 1,
          maxSearchPageSize: 10,
        })),
      resetWorldMapEditSession: (r: unknown) =>
        self.call('resetWorldMapEditSession', r, () => ({ reset: true })),
      getWorldMapRoute: (r: unknown) => self.call('getWorldMapRoute', r, () => ({ route: r })),
    };
    return partial as unknown as WorldMapApi;
  }
}

/** A project with N maps; each map carries data that is unique to the (project, map) pair. */
export function scriptedProject(
  projectId: string,
  maps: number,
  options: { readOnly?: boolean } = {},
): ScriptedProject {
  return {
    projectId,
    ...(options.readOnly === undefined ? {} : { readOnly: options.readOnly }),
    maps: Array.from({ length: maps }, (_, i) => {
      const id = `${projectId}-map${i + 1}`;
      return {
        id,
        name: `${projectId} map ${i + 1}`,
        places: [{ id: `${id}-place`, name: `${projectId} place` }],
        routes: [{ id: `${id}-route`, name: `${projectId} route` }],
        regions: [{ id: `${id}-region`, name: `${projectId} region` }],
      };
    }),
  };
}
