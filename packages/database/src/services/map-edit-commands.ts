/**
 * Map Edit Commands — M08-B13
 *
 * Builds reversible MapEditCommands over the existing Services. Every command
 * persists ONLY through a Service call (each Service call is one atomic
 * transaction), never through raw SQL and never from the renderer.
 *
 * Reversibility:
 *   - create    : undo = soft-delete, redo = restore the SAME id
 *   - update    : before values captured at execute time; undo re-applies them
 *   - delete    : undo = restore (soft delete only)
 *   - route structure edits (waypoints, replan, convert): whole-route
 *     before/after snapshots restored through RouteService.restoreRouteSnapshot,
 *     so waypoint ids stay stable across undo/redo
 *
 * Isolation: every entity touched must belong to the command's Project AND
 * WorldMap; otherwise MAP_EDIT_SCOPE_MISMATCH (checked at execute time, so a
 * failing check never records an undo step).
 *
 * Not undoable in V1 (by design): terrain region deletion (it cascades
 * operations/semantics) — use the Service directly.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import type {
  CreatePlaceInput,
  CreateHandDrawnRouteInput,
  MapEditKind,
  MapEditScope,
  Passability,
  PlanAutoRouteInput,
  RouteWithWaypoints,
  RouteWriteResult,
  UpdatePlaceInput,
  UpdateRouteInput,
  UpdateWaypointInput,
  UpdateWorldMapInput,
  WaypointInput,
} from '@hairuibo/shared-types';
import type { MapEditCommand } from '@hairuibo/world-map-core';
import { PlaceService } from './place-service';
import { RouteService } from './route-service';
import { TerrainEditingService } from './terrain-editing-service';
import { WorldMapService } from './world-map-service';
import { TerrainRepository } from '../repositories/terrain-repository';
import type { PlaceRow } from '../repositories/place-repository';
import type { RouteRow } from '../repositories/route-repository';
import type {
  CreateTerrainEditRegionInput,
  TerrainEditRegionRow,
  UpdateTerrainEditRegionInput,
} from '../repositories/terrain-edit-region-repository';

/** Keys of `patch` that are present (value may be null). */
function presentKeys<T extends object>(patch: T): Array<keyof T> {
  return (Object.keys(patch) as Array<keyof T>).filter((k) => patch[k] !== undefined);
}

/** Copy the values of the patched keys from `source`. */
function pickBefore<TSource extends object, TPatch extends object>(
  source: TSource,
  patch: TPatch,
): Partial<TPatch> {
  const out: Record<string, unknown> = {};
  for (const key of presentKeys(patch)) {
    out[key as string] = (source as Record<string, unknown>)[key as string];
  }
  return out as Partial<TPatch>;
}

export class MapEditCommandFactory {
  readonly scope: MapEditScope;
  private readonly places: PlaceService;
  private readonly routes: RouteService;
  private readonly terrain: TerrainEditingService;
  private readonly worldMaps: WorldMapService;
  private readonly terrainRepo: TerrainRepository;

  constructor(db: Database.Database, scope: MapEditScope) {
    this.scope = { projectId: scope.projectId, worldMapId: scope.worldMapId };
    this.places = new PlaceService(db);
    this.routes = new RouteService(db);
    this.terrain = new TerrainEditingService(db);
    this.worldMaps = new WorldMapService(db);
    this.terrainRepo = new TerrainRepository(db);
  }

  // ---- Scope guards ---------------------------------------------------------

  private mismatch(what: string, id: string): HairuiboError {
    return new HairuiboError(
      WORLD_MAP_ERROR_CODES.MAP_EDIT_SCOPE_MISMATCH,
      `${what} ${id} does not belong to WorldMap ${this.scope.worldMapId}`,
      { entity: what, id, scope: this.scope },
    );
  }

  private placeInScope(placeId: string): PlaceRow {
    const place = this.places.getPlace(placeId, this.scope.projectId);
    if (place.worldMapId !== this.scope.worldMapId) throw this.mismatch('Place', placeId);
    return place;
  }

  private routeInScope(routeId: string): RouteRow {
    const { route } = this.routes.getRoute(routeId, this.scope.projectId);
    if (route.worldMapId !== this.scope.worldMapId) throw this.mismatch('Route', routeId);
    return route;
  }

  private terrainRegionInScope(regionId: string): TerrainEditRegionRow {
    const region = this.terrain.getEditRegion(regionId, this.scope.projectId);
    if (region === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_EDIT_REGION_NOT_FOUND,
        `Edit region ${regionId} not found in project ${this.scope.projectId}`,
        { regionId },
      );
    }
    this.terrainInScope(region.terrainId);
    return region;
  }

  private terrainInScope(terrainId: string): void {
    const terrain = this.terrainRepo.findById(terrainId);
    if (
      terrain === null ||
      terrain.projectId !== this.scope.projectId ||
      terrain.worldMapId !== this.scope.worldMapId
    ) {
      throw this.mismatch('Terrain', terrainId);
    }
  }

  private cmd<T>(
    kind: MapEditKind,
    label: string,
    impl: Pick<MapEditCommand<T>, 'execute' | 'undo' | 'redo'>,
  ): MapEditCommand<T> {
    return { kind, label, scope: this.scope, ...impl };
  }

  // ---- Places ---------------------------------------------------------------

  createPlace(input: Omit<CreatePlaceInput, 'projectId' | 'worldMapId'>): MapEditCommand<PlaceRow> {
    let created: PlaceRow | null = null;
    const need = (): string => (created as PlaceRow).id;
    return this.cmd('PLACE_CREATE', `Create place "${input.name}"`, {
      execute: () => {
        created = this.places.createPlace({
          ...input,
          projectId: this.scope.projectId,
          worldMapId: this.scope.worldMapId,
        });
        return created;
      },
      undo: () => this.places.deletePlace(need(), this.scope.projectId),
      redo: () => {
        this.places.restorePlace(need(), this.scope.projectId);
      },
    });
  }

  updatePlace(placeId: string, patch: UpdatePlaceInput): MapEditCommand<PlaceRow> {
    let before: UpdatePlaceInput | null = null;
    return this.cmd('PLACE_UPDATE', 'Edit place', {
      execute: () => {
        const current = this.placeInScope(placeId);
        const captured: Record<string, unknown> = { ...pickBefore(current, patch) };
        // Location link and provenance travel together so undo restores the exact pair.
        if (patch.locationId !== undefined || patch.locationProvenance !== undefined) {
          captured['locationId'] = current.locationId;
          captured['locationProvenance'] = current.locationProvenance;
        }
        before = captured;
        return this.places.updatePlace(placeId, this.scope.projectId, patch);
      },
      undo: () => {
        this.places.updatePlace(placeId, this.scope.projectId, before as UpdatePlaceInput);
      },
      redo: () => {
        this.places.updatePlace(placeId, this.scope.projectId, patch);
      },
    });
  }

  deletePlace(placeId: string): MapEditCommand<void> {
    return this.cmd('PLACE_DELETE', 'Delete place', {
      execute: () => {
        this.placeInScope(placeId);
        this.places.deletePlace(placeId, this.scope.projectId);
      },
      undo: () => {
        this.places.restorePlace(placeId, this.scope.projectId);
      },
      redo: () => this.places.deletePlace(placeId, this.scope.projectId),
    });
  }

  // ---- Routes ---------------------------------------------------------------

  createHandDrawnRoute(
    input: Omit<CreateHandDrawnRouteInput, 'projectId' | 'worldMapId'>,
  ): MapEditCommand<RouteWriteResult> {
    let routeId: string | null = null;
    return this.cmd('ROUTE_CREATE', `Draw route "${input.name}"`, {
      execute: () => {
        const result = this.routes.createHandDrawnRoute({
          ...input,
          projectId: this.scope.projectId,
          worldMapId: this.scope.worldMapId,
        });
        routeId = result.route.id;
        return result;
      },
      undo: () => this.routes.deleteRoute(routeId as string, this.scope.projectId),
      redo: () => {
        this.routes.restoreRoute(routeId as string, this.scope.projectId);
      },
    });
  }

  planAutoRoute(
    input: Omit<PlanAutoRouteInput, 'projectId' | 'worldMapId'>,
  ): MapEditCommand<RouteWriteResult> {
    let routeId: string | null = null;
    return this.cmd('ROUTE_CREATE', `Plan route "${input.name}"`, {
      execute: () => {
        const result = this.routes.planAutoRoute({
          ...input,
          projectId: this.scope.projectId,
          worldMapId: this.scope.worldMapId,
        });
        routeId = result.route.id;
        return result;
      },
      undo: () => this.routes.deleteRoute(routeId as string, this.scope.projectId),
      redo: () => {
        this.routes.restoreRoute(routeId as string, this.scope.projectId);
      },
    });
  }

  updateRoute(routeId: string, patch: UpdateRouteInput): MapEditCommand<RouteRow> {
    let before: UpdateRouteInput | null = null;
    return this.cmd('ROUTE_UPDATE', 'Edit route', {
      execute: () => {
        const current = this.routeInScope(routeId);
        before = pickBefore(current, patch);
        return this.routes.updateRoute(routeId, this.scope.projectId, patch);
      },
      undo: () => {
        this.routes.updateRoute(routeId, this.scope.projectId, before as UpdateRouteInput);
      },
      redo: () => {
        this.routes.updateRoute(routeId, this.scope.projectId, patch);
      },
    });
  }

  deleteRoute(routeId: string): MapEditCommand<void> {
    return this.cmd('ROUTE_DELETE', 'Delete route', {
      execute: () => {
        this.routeInScope(routeId);
        this.routes.deleteRoute(routeId, this.scope.projectId);
      },
      undo: () => {
        this.routes.restoreRoute(routeId, this.scope.projectId);
      },
      redo: () => this.routes.deleteRoute(routeId, this.scope.projectId),
    });
  }

  /** Route structure edit with whole-route before/after snapshots (stable waypoint ids). */
  private routeSnapshotCommand(
    kind: MapEditKind,
    label: string,
    resolveRouteId: () => string,
    mutate: () => void,
  ): MapEditCommand<RouteWithWaypoints> {
    let before: RouteWithWaypoints | null = null;
    let after: RouteWithWaypoints | null = null;
    return this.cmd(kind, label, {
      execute: () => {
        const routeId = resolveRouteId();
        this.routeInScope(routeId);
        before = this.routes.getRoute(routeId, this.scope.projectId);
        mutate();
        after = this.routes.getRoute(routeId, this.scope.projectId);
        return after;
      },
      undo: () => {
        this.routes.restoreRouteSnapshot(before as RouteWithWaypoints);
      },
      redo: () => {
        this.routes.restoreRouteSnapshot(after as RouteWithWaypoints);
      },
    });
  }

  addWaypoint(
    routeId: string,
    input: WaypointInput,
    atSequence?: number,
  ): MapEditCommand<RouteWithWaypoints> {
    return this.routeSnapshotCommand(
      'WAYPOINT_EDIT',
      'Add waypoint',
      () => routeId,
      () => {
        this.routes.addWaypoint(routeId, this.scope.projectId, input, atSequence);
      },
    );
  }

  updateWaypoint(
    waypointId: string,
    patch: UpdateWaypointInput,
  ): MapEditCommand<RouteWithWaypoints> {
    return this.routeSnapshotCommand(
      'WAYPOINT_EDIT',
      'Edit waypoint',
      () => this.routes.getWaypoint(waypointId, this.scope.projectId).routeId,
      () => {
        this.routes.updateWaypoint(waypointId, this.scope.projectId, patch);
      },
    );
  }

  removeWaypoint(waypointId: string): MapEditCommand<RouteWithWaypoints> {
    return this.routeSnapshotCommand(
      'WAYPOINT_EDIT',
      'Remove waypoint',
      () => this.routes.getWaypoint(waypointId, this.scope.projectId).routeId,
      () => {
        this.routes.removeWaypoint(waypointId, this.scope.projectId);
      },
    );
  }

  reorderWaypoints(
    routeId: string,
    orderedWaypointIds: readonly string[],
  ): MapEditCommand<RouteWithWaypoints> {
    return this.routeSnapshotCommand(
      'WAYPOINT_EDIT',
      'Reorder waypoints',
      () => routeId,
      () => {
        this.routes.reorderWaypoints(routeId, this.scope.projectId, orderedWaypointIds);
      },
    );
  }

  replanAutoRoute(
    routeId: string,
    options: { readonly cellSizeMeters?: number } = {},
  ): MapEditCommand<RouteWithWaypoints> {
    return this.routeSnapshotCommand(
      'ROUTE_REPLAN',
      'Replan route',
      () => routeId,
      () => {
        this.routes.replanAutoRoute(routeId, this.scope.projectId, options);
      },
    );
  }

  convertToHandDrawn(routeId: string): MapEditCommand<RouteWithWaypoints> {
    return this.routeSnapshotCommand(
      'ROUTE_UPDATE',
      'Convert route to hand-drawn',
      () => routeId,
      () => {
        this.routes.convertToHandDrawn(routeId, this.scope.projectId);
      },
    );
  }

  // ---- Terrain edit regions / passability -------------------------------------

  createTerrainRegion(
    input: Omit<CreateTerrainEditRegionInput, 'projectId'>,
  ): MapEditCommand<TerrainEditRegionRow> {
    let created: TerrainEditRegionRow | null = null;
    return this.cmd('TERRAIN_REGION_CREATE', `Create terrain region "${input.name}"`, {
      execute: () => {
        this.terrainInScope(input.terrainId);
        created = this.terrain.createEditRegion({ ...input, projectId: this.scope.projectId });
        return created;
      },
      undo: () =>
        this.terrain.deleteEditRegion((created as TerrainEditRegionRow).id, this.scope.projectId),
      redo: () => {
        this.terrain.restoreEditRegion((created as TerrainEditRegionRow).id, this.scope.projectId);
      },
    });
  }

  updateTerrainRegion(
    regionId: string,
    patch: UpdateTerrainEditRegionInput,
  ): MapEditCommand<TerrainEditRegionRow> {
    let before: UpdateTerrainEditRegionInput | null = null;
    return this.cmd('TERRAIN_REGION_UPDATE', 'Edit terrain region', {
      execute: () => {
        const current = this.terrainRegionInScope(regionId);
        before = pickBefore(current, patch);
        return this.terrain.updateEditRegion(regionId, this.scope.projectId, patch);
      },
      undo: () => {
        this.terrain.updateEditRegion(
          regionId,
          this.scope.projectId,
          before as UpdateTerrainEditRegionInput,
        );
      },
      redo: () => {
        this.terrain.updateEditRegion(regionId, this.scope.projectId, patch);
      },
    });
  }

  /** Set (or clear with null) the passability of a terrain edit region. */
  setRegionPassability(regionId: string, passability: Passability | null): MapEditCommand<void> {
    let existed: { readonly id: string; readonly passability: Passability | null } | null = null;
    const apply = (value: Passability | null): void => {
      const region = this.terrain.getEditRegion(regionId, this.scope.projectId);
      if (region === null) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.TERRAIN_EDIT_REGION_NOT_FOUND,
          `Edit region ${regionId} not found`,
          { regionId },
        );
      }
      const current = this.terrain.getRegionSemantics(regionId, this.scope.projectId);
      if (current === null) {
        this.terrain.createRegionSemantics({
          projectId: this.scope.projectId,
          terrainId: region.terrainId,
          regionId,
          passability: value,
        });
      } else {
        this.terrain.updateRegionSemantics(current.id, this.scope.projectId, {
          passability: value,
        });
      }
    };
    return this.cmd('TERRAIN_PASSABILITY_SET', 'Set region passability', {
      execute: () => {
        this.terrainRegionInScope(regionId);
        const current = this.terrain.getRegionSemantics(regionId, this.scope.projectId);
        existed = current === null ? null : { id: current.id, passability: current.passability };
        apply(passability);
      },
      undo: () => {
        if (existed === null) {
          this.terrain.deleteRegionSemantics(regionId, this.scope.projectId);
        } else {
          apply(existed.passability);
        }
      },
      redo: () => apply(passability),
    });
  }

  // ---- World map settings -----------------------------------------------------

  updateWorldMapSettings(patch: UpdateWorldMapInput): MapEditCommand<void> {
    let before: UpdateWorldMapInput | null = null;
    return this.cmd('MAP_SETTINGS_UPDATE', 'Edit map settings', {
      execute: () => {
        const current = this.worldMaps.getWorldMap(this.scope.worldMapId, this.scope.projectId);
        before = pickBefore(current, patch);
        this.worldMaps.updateWorldMap(this.scope.worldMapId, this.scope.projectId, patch);
      },
      undo: () => {
        this.worldMaps.updateWorldMap(
          this.scope.worldMapId,
          this.scope.projectId,
          before as UpdateWorldMapInput,
        );
      },
      redo: () => {
        this.worldMaps.updateWorldMap(this.scope.worldMapId, this.scope.projectId, patch);
      },
    });
  }
}
