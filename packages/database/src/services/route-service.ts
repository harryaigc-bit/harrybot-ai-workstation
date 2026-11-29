/**
 * Route Service — M08-B11
 *
 * Business logic for Route / Waypoint: HAND_DRAWN creation, AUTO planning,
 * waypoint editing, distance maintenance, passability reporting, soft delete.
 *
 * Truth boundaries:
 * - Passability truth is B08 terrain (region extents + semantics). The service
 *   PROJECTS it into planner obstacles at query time; nothing is copied onto
 *   routes. AUTO planning uses the pure planner in @hairuibo/world-map-core.
 * - Route.distanceMeters is derived truth (2D sum over ordered waypoints) and is
 *   recomputed in the same transaction as every waypoint change.
 * - ETA is NOT stored (B12 derives it from distance + the Project speed profile).
 *
 * Invariants:
 * - Project scoped: every method takes projectId; cross-project ids are rejected
 *   (ROUTE_PROJECT_MISMATCH / WAYPOINT_SCOPE_MISMATCH), never silently ignored.
 * - Stable ids: waypoint ids never derive from index or coordinates; edits keep them.
 * - Deterministic order: sequence is explicit and kept contiguous (0..n-1).
 * - HAND_DRAWN waypoints are never altered by the system. Passability crossings
 *   are WARNINGS (reported) unless the caller asks for enforcement.
 * - AUTO routes always equal planner output; editing their waypoints is refused
 *   (convertToHandDrawn first, or replan).
 * - Atomic: each public write is one transaction. No nested transactions.
 *
 * BOUNDARY: No ETA, no speed profile, no undo/redo, no renderer.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import {
  ROUTE_MAX_WAYPOINTS,
  ROUTE_MIN_WAYPOINTS,
  validateCreateHandDrawnRouteInput,
  validatePlanAutoRouteInput,
  validateUpdateRouteInput,
  validateUpdateWaypointInput,
  validateWaypointInput,
  type CreateHandDrawnRouteInput,
  type PlanAutoRouteInput,
  type RoutePassabilityIssue,
  type RoutePassabilityReport,
  type RouteWithWaypoints,
  type RouteWriteResult,
  type SpatialPosition,
  type UpdateRouteInput,
  type UpdateWaypointInput,
  type WaypointInput,
  type WorldMapExtent,
} from '@hairuibo/shared-types';
import {
  AUTO_ROUTE_ALGORITHM,
  buildPassabilityObstacles,
  findPassabilityContacts,
  planAutoRoute,
  routeDistanceMeters,
  type PassabilityObstacle,
} from '@hairuibo/world-map-core';
import { RouteRepository, type RouteRow } from '../repositories/route-repository';
import { WaypointRepository, type WaypointRow } from '../repositories/waypoint-repository';
import { WorldMapRepository, type WorldMapRow } from '../repositories/world-map-repository';
import { PlaceRepository, type PlaceRow } from '../repositories/place-repository';
import { TerrainRepository } from '../repositories/terrain-repository';
import { TerrainEditingService } from './terrain-editing-service';

export class RouteService {
  private readonly db: Database.Database;
  private readonly routeRepo: RouteRepository;
  private readonly waypointRepo: WaypointRepository;
  private readonly worldMapRepo: WorldMapRepository;
  private readonly placeRepo: PlaceRepository;
  private readonly terrainRepo: TerrainRepository;
  private readonly terrainEditing: TerrainEditingService;

  constructor(db: Database.Database) {
    this.db = db;
    this.routeRepo = new RouteRepository(db);
    this.waypointRepo = new WaypointRepository(db);
    this.worldMapRepo = new WorldMapRepository(db);
    this.placeRepo = new PlaceRepository(db);
    this.terrainRepo = new TerrainRepository(db);
    this.terrainEditing = new TerrainEditingService(db);
  }

  // ==========================================================================
  // Guards
  // ==========================================================================

  private tx<T>(fn: () => T): T {
    return this.db.transaction(fn)();
  }

  private requireWorldMap(worldMapId: string, projectId: string): WorldMapRow {
    const map = this.worldMapRepo.findById(worldMapId);
    if (map === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND,
        `WorldMap not found: ${worldMapId}`,
        { worldMapId, projectId },
      );
    }
    if (map.projectId !== projectId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_PROJECT_MISMATCH,
        `WorldMap ${worldMapId} does not belong to project ${projectId}`,
        { worldMapId, projectId },
      );
    }
    return map;
  }

  private requireRoute(routeId: string, projectId: string): RouteRow {
    const route = this.routeRepo.findById(routeId, true);
    if (route === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.ROUTE_NOT_FOUND,
        `Route not found: ${routeId}`,
        {
          routeId,
          projectId,
        },
      );
    }
    if (route.projectId !== projectId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.ROUTE_PROJECT_MISMATCH,
        `Route ${routeId} does not belong to project ${projectId}`,
        { routeId, projectId },
      );
    }
    if (route.deletedAt !== null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.ROUTE_ALREADY_DELETED,
        `Route ${routeId} is deleted`,
        { routeId, projectId },
      );
    }
    return route;
  }

  private requireWaypoint(waypointId: string, projectId: string): WaypointRow {
    const waypoint = this.waypointRepo.findById(waypointId);
    if (waypoint === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WAYPOINT_NOT_FOUND,
        `Waypoint not found: ${waypointId}`,
        { waypointId, projectId },
      );
    }
    if (waypoint.projectId !== projectId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WAYPOINT_SCOPE_MISMATCH,
        `Waypoint ${waypointId} does not belong to project ${projectId}`,
        { waypointId, projectId },
      );
    }
    return waypoint;
  }

  private requirePlace(placeId: string, projectId: string, worldMapId: string): PlaceRow {
    const place = this.placeRepo.findById(placeId);
    if (place === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WAYPOINT_PLACE_MISMATCH,
        `Place not found: ${placeId}`,
        { placeId, projectId, worldMapId },
      );
    }
    if (place.projectId !== projectId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WAYPOINT_SCOPE_MISMATCH,
        `Place ${placeId} does not belong to project ${projectId}`,
        { placeId, projectId },
      );
    }
    if (place.worldMapId !== worldMapId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WAYPOINT_PLACE_MISMATCH,
        `Place ${placeId} is not on WorldMap ${worldMapId}`,
        { placeId, worldMapId },
      );
    }
    return place;
  }

  private requireAutoRouteNotEdited(route: RouteRow, operation: string): void {
    if (route.routeType === 'AUTO') {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.ROUTE_OPERATION_NOT_ALLOWED,
        `Cannot ${operation} on AUTO route ${route.id}: use replanAutoRoute or convertToHandDrawn`,
        { routeId: route.id, operation },
      );
    }
  }

  private requirePositionsInExtent(
    positions: readonly SpatialPosition[],
    extent: WorldMapExtent | null,
  ): void {
    if (extent === null) return;
    positions.forEach((p, index) => {
      if (p.x < extent.minX || p.x > extent.maxX || p.y < extent.minY || p.y > extent.maxY) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.WAYPOINT_OUT_OF_EXTENT,
          `Waypoint position (${p.x}, ${p.y}) is outside the WorldMap extent`,
          { index, position: p, extent },
        );
      }
    });
  }

  // ==========================================================================
  // Passability (projection of B08 terrain truth)
  // ==========================================================================

  private loadObstacles(worldMapId: string, projectId: string): PassabilityObstacle[] {
    const terrain = this.terrainRepo.findByWorldMapId(worldMapId, projectId);
    if (terrain === null || terrain.status !== 'NORMALIZED') return [];
    const state = this.terrainEditing.getEditableTerrainState(terrain.id, projectId);
    return state === null ? [] : buildPassabilityObstacles([state]);
  }

  private buildReport(
    routeId: string,
    waypoints: readonly WaypointRow[],
    obstacles: readonly PassabilityObstacle[],
  ): RoutePassabilityReport {
    const contacts = findPassabilityContacts(
      waypoints.map((w) => w.position),
      obstacles,
    );
    const blocked: RoutePassabilityIssue[] = [];
    const restricted: RoutePassabilityIssue[] = [];
    for (const c of contacts) {
      const issue: RoutePassabilityIssue = {
        segmentIndex: c.segmentIndex,
        fromWaypointId: waypoints[c.segmentIndex]?.id ?? null,
        toWaypointId: waypoints[c.segmentIndex + 1]?.id ?? null,
        passability: c.obstacle.passability,
        regionId: c.obstacle.regionId,
        terrainId: c.obstacle.terrainId,
      };
      (c.obstacle.passability === 'IMPASSABLE' ? blocked : restricted).push(issue);
    }
    return { routeId, blocked, restricted };
  }

  // ==========================================================================
  // Reads
  // ==========================================================================

  /** Get a route with its ordered waypoints. */
  getRoute(routeId: string, projectId: string): RouteWithWaypoints {
    const route = this.requireRoute(routeId, projectId);
    return { route, waypoints: this.waypointRepo.findByRouteId(routeId, projectId) };
  }

  /** Get one waypoint (project scoped). */
  getWaypoint(waypointId: string, projectId: string): WaypointRow {
    return this.requireWaypoint(waypointId, projectId);
  }

  /** List active routes of a WorldMap (deterministic order). */
  listRoutes(worldMapId: string, projectId: string): RouteRow[] {
    this.requireWorldMap(worldMapId, projectId);
    return this.routeRepo.findByWorldMapId(worldMapId, projectId);
  }

  /** Active routes that pass through a Place (via waypoint.placeId). */
  listRoutesByPlace(placeId: string, projectId: string): RouteRow[] {
    const routeIds = new Set(
      this.waypointRepo.findByPlaceId(placeId, projectId).map((w) => w.routeId),
    );
    return [...routeIds]
      .map((id) => this.routeRepo.findByIdAndProject(id, projectId))
      .filter((r): r is RouteRow => r !== null);
  }

  /** Current passability report of a route (warnings; never alters waypoints). */
  getPassabilityReport(routeId: string, projectId: string): RoutePassabilityReport {
    const route = this.requireRoute(routeId, projectId);
    const waypoints = this.waypointRepo.findByRouteId(routeId, projectId);
    return this.buildReport(routeId, waypoints, this.loadObstacles(route.worldMapId, projectId));
  }

  // ==========================================================================
  // Create / plan
  // ==========================================================================

  /** Create a HAND_DRAWN route from explicit waypoints (order preserved exactly). */
  createHandDrawnRoute(input: CreateHandDrawnRouteInput): RouteWriteResult {
    const validation = validateCreateHandDrawnRouteInput(input);
    if (!validation.valid) {
      const first = validation.errors[0];
      const isWaypoint = first !== undefined && first.field.startsWith('waypoints');
      throw new HairuiboError(
        isWaypoint
          ? first.field === 'waypoints'
            ? WORLD_MAP_ERROR_CODES.ROUTE_WAYPOINT_COUNT_INVALID
            : WORLD_MAP_ERROR_CODES.WAYPOINT_INVALID
          : WORLD_MAP_ERROR_CODES.ROUTE_INVALID,
        `Invalid route input: ${validation.errors.map((e) => `${e.field}: ${e.message}`).join('; ')}`,
        { errors: validation.errors },
      );
    }
    const worldMap = this.requireWorldMap(input.worldMapId, input.projectId);
    this.requirePositionsInExtent(
      input.waypoints.map((w) => w.position),
      worldMap.extent,
    );
    for (const wp of input.waypoints) {
      if (wp.placeId) this.requirePlace(wp.placeId, input.projectId, input.worldMapId);
    }

    const obstacles = this.loadObstacles(input.worldMapId, input.projectId);
    if (input.enforcePassability === true) {
      const contacts = findPassabilityContacts(
        input.waypoints.map((w) => w.position),
        obstacles,
      ).filter((c) => c.obstacle.passability === 'IMPASSABLE');
      if (contacts.length > 0) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.ROUTE_PASSABILITY_BLOCKED,
          `Route crosses ${contacts.length} impassable region segment(s)`,
          {
            regionIds: [...new Set(contacts.map((c) => c.obstacle.regionId))].sort(),
          },
        );
      }
    }

    return this.tx(() => {
      const route = this.routeRepo.create({
        projectId: input.projectId,
        worldMapId: input.worldMapId,
        name: input.name.trim(),
        routeType: 'HAND_DRAWN',
        transportMode: input.transportMode ?? 'WALK',
        distanceMeters: routeDistanceMeters(input.waypoints.map((w) => w.position)),
        planning: null,
        description: input.description ?? null,
        metadata: input.metadata ?? null,
        sortOrder: input.sortOrder ?? 0,
      });
      const waypoints = input.waypoints.map((wp, sequence) =>
        this.waypointRepo.create({
          projectId: input.projectId,
          routeId: route.id,
          worldMapId: input.worldMapId,
          sequence,
          position: wp.position,
          name: wp.name ?? null,
          placeId: wp.placeId ?? null,
          metadata: wp.metadata ?? null,
        }),
      );
      return { route, waypoints, passability: this.buildReport(route.id, waypoints, obstacles) };
    });
  }

  private resolveEndpoint(
    position: SpatialPosition | undefined,
    placeId: string | undefined,
    projectId: string,
    worldMapId: string,
    label: string,
  ): { position: SpatialPosition; placeId: string | null } {
    if (placeId !== undefined) {
      const place = this.requirePlace(placeId, projectId, worldMapId);
      if (place.position === null) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.WAYPOINT_PLACE_MISMATCH,
          `Place ${placeId} has no position and cannot be a route ${label}`,
          { placeId, label },
        );
      }
      return { position: place.position, placeId };
    }
    return { position: position as SpatialPosition, placeId: null };
  }

  /** Plan an AUTO route between two endpoints, honouring terrain passability. */
  planAutoRoute(input: PlanAutoRouteInput): RouteWriteResult {
    const validation = validatePlanAutoRouteInput(input);
    if (!validation.valid) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.ROUTE_INVALID,
        `Invalid route input: ${validation.errors.map((e) => `${e.field}: ${e.message}`).join('; ')}`,
        { errors: validation.errors },
      );
    }
    const worldMap = this.requireWorldMap(input.worldMapId, input.projectId);
    const from = this.resolveEndpoint(
      input.from,
      input.fromPlaceId,
      input.projectId,
      input.worldMapId,
      'start',
    );
    const to = this.resolveEndpoint(
      input.to,
      input.toPlaceId,
      input.projectId,
      input.worldMapId,
      'end',
    );
    return this.persistPlan(
      {
        projectId: input.projectId,
        worldMapId: input.worldMapId,
        name: input.name.trim(),
        transportMode: input.transportMode ?? 'WALK',
        description: input.description ?? null,
        metadata: input.metadata ?? null,
        sortOrder: input.sortOrder ?? 0,
      },
      worldMap,
      from,
      to,
      input.cellSizeMeters,
      null,
    );
  }

  /**
   * Re-run the planner for an existing AUTO route using its current first/last
   * waypoints as endpoints (e.g. after terrain passability changed). Waypoint
   * ids of the new plan are new; the route id is stable.
   */
  replanAutoRoute(
    routeId: string,
    projectId: string,
    options: { readonly cellSizeMeters?: number } = {},
  ): RouteWriteResult {
    const route = this.requireRoute(routeId, projectId);
    if (route.routeType !== 'AUTO') {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.ROUTE_OPERATION_NOT_ALLOWED,
        `Route ${routeId} is not an AUTO route`,
        { routeId },
      );
    }
    const worldMap = this.requireWorldMap(route.worldMapId, projectId);
    const waypoints = this.waypointRepo.findByRouteId(routeId, projectId);
    const first = waypoints[0];
    const last = waypoints[waypoints.length - 1];
    if (first === undefined || last === undefined) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.ROUTE_WAYPOINT_COUNT_INVALID,
        `Route ${routeId} has no waypoints to replan from`,
        { routeId },
      );
    }
    return this.persistPlan(
      {
        projectId,
        worldMapId: route.worldMapId,
        name: route.name,
        transportMode: route.transportMode,
        description: route.description,
        metadata: route.metadata,
        sortOrder: route.sortOrder,
      },
      worldMap,
      { position: first.position, placeId: first.placeId },
      { position: last.position, placeId: last.placeId },
      options.cellSizeMeters,
      routeId,
    );
  }

  private persistPlan(
    meta: {
      readonly projectId: string;
      readonly worldMapId: string;
      readonly name: string;
      readonly transportMode: RouteRow['transportMode'];
      readonly description: string | null;
      readonly metadata: string | null;
      readonly sortOrder: number;
    },
    worldMap: WorldMapRow,
    from: { position: SpatialPosition; placeId: string | null },
    to: { position: SpatialPosition; placeId: string | null },
    cellSizeMeters: number | undefined,
    existingRouteId: string | null,
  ): RouteWriteResult {
    const obstacles = this.loadObstacles(meta.worldMapId, meta.projectId);
    const plan = planAutoRoute({
      from: from.position,
      to: to.position,
      obstacles,
      extent: worldMap.extent,
      cellSizeMeters,
    });
    if (!plan.ok) {
      const code =
        plan.reason === 'ENDPOINT_OUT_OF_EXTENT'
          ? WORLD_MAP_ERROR_CODES.WAYPOINT_OUT_OF_EXTENT
          : plan.reason === 'UNREACHABLE' || plan.reason === 'ENDPOINT_BLOCKED'
            ? WORLD_MAP_ERROR_CODES.ROUTE_UNREACHABLE
            : WORLD_MAP_ERROR_CODES.ROUTE_PLAN_FAILED;
      throw new HairuiboError(code, `AUTO route planning failed: ${plan.detail}`, {
        reason: plan.reason,
        worldMapId: meta.worldMapId,
      });
    }

    const planning = {
      algorithm: AUTO_ROUTE_ALGORITHM,
      cellSizeMeters: plan.cellSizeMeters,
      restrictedRegionIds: plan.restrictedRegionIds,
    };
    const lastIndex = plan.points.length - 1;

    return this.tx(() => {
      let route: RouteRow;
      if (existingRouteId === null) {
        route = this.routeRepo.create({
          projectId: meta.projectId,
          worldMapId: meta.worldMapId,
          name: meta.name,
          routeType: 'AUTO',
          transportMode: meta.transportMode,
          distanceMeters: plan.distanceMeters,
          planning,
          description: meta.description,
          metadata: meta.metadata,
          sortOrder: meta.sortOrder,
        });
      } else {
        this.waypointRepo.deleteByRouteId(existingRouteId);
        route = this.routeRepo.update(existingRouteId, {
          distanceMeters: plan.distanceMeters,
          planning,
        });
      }
      const waypoints = plan.points.map((position, sequence) =>
        this.waypointRepo.create({
          projectId: meta.projectId,
          routeId: route.id,
          worldMapId: meta.worldMapId,
          sequence,
          position,
          placeId: sequence === 0 ? from.placeId : sequence === lastIndex ? to.placeId : null,
        }),
      );
      return { route, waypoints, passability: this.buildReport(route.id, waypoints, obstacles) };
    });
  }

  /** Detach an AUTO route from the planner: it becomes HAND_DRAWN (waypoints unchanged). */
  convertToHandDrawn(routeId: string, projectId: string): RouteWithWaypoints {
    const route = this.requireRoute(routeId, projectId);
    if (route.routeType === 'HAND_DRAWN') {
      return this.getRoute(routeId, projectId);
    }
    return this.tx(() => {
      const updated = this.routeRepo.update(routeId, { routeType: 'HAND_DRAWN', planning: null });
      return { route: updated, waypoints: this.waypointRepo.findByRouteId(routeId, projectId) };
    });
  }

  // ==========================================================================
  // Route metadata
  // ==========================================================================

  /** Update route metadata (name, transport mode, description, ...). */
  updateRoute(routeId: string, projectId: string, input: UpdateRouteInput): RouteRow {
    this.requireRoute(routeId, projectId);
    const validation = validateUpdateRouteInput(input);
    if (!validation.valid) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.ROUTE_INVALID,
        `Invalid route update: ${validation.errors.map((e) => `${e.field}: ${e.message}`).join('; ')}`,
        { errors: validation.errors },
      );
    }
    return this.routeRepo.update(routeId, {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.transportMode !== undefined ? { transportMode: input.transportMode } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
    });
  }

  /** Soft-delete a route (waypoints stay with it and are hidden with it). */
  deleteRoute(routeId: string, projectId: string): void {
    this.requireRoute(routeId, projectId);
    this.routeRepo.softDelete(routeId);
  }

  /** Restore a soft-deleted route. */
  restoreRoute(routeId: string, projectId: string): RouteRow {
    const route = this.routeRepo.findById(routeId, true);
    if (route === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.ROUTE_NOT_FOUND,
        `Route not found: ${routeId}`,
        {
          routeId,
          projectId,
        },
      );
    }
    if (route.projectId !== projectId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.ROUTE_PROJECT_MISMATCH,
        `Route ${routeId} does not belong to project ${projectId}`,
        { routeId, projectId },
      );
    }
    if (route.deletedAt === null) return route;
    this.routeRepo.restore(routeId);
    const restored = this.routeRepo.findById(routeId);
    if (restored === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.ROUTE_NOT_FOUND,
        `Route not found: ${routeId}`,
        {
          routeId,
        },
      );
    }
    return restored;
  }

  // ==========================================================================
  // Waypoint editing (HAND_DRAWN routes only)
  // ==========================================================================

  private writeContiguousOrder(
    routeId: string,
    projectId: string,
    orderedIds: readonly string[],
  ): WaypointRow[] {
    orderedIds.forEach((id, sequence) => this.waypointRepo.setSequence(id, sequence));
    return this.waypointRepo.findByRouteId(routeId, projectId);
  }

  private refreshDistance(route: RouteRow, projectId: string): RouteWithWaypoints {
    const waypoints = this.waypointRepo.findByRouteId(route.id, projectId);
    const updated = this.routeRepo.update(route.id, {
      distanceMeters: routeDistanceMeters(waypoints.map((w) => w.position)),
    });
    return { route: updated, waypoints };
  }

  /** Insert a waypoint at `atSequence` (default: end). Existing waypoints keep their ids. */
  addWaypoint(
    routeId: string,
    projectId: string,
    input: WaypointInput,
    atSequence?: number,
  ): RouteWithWaypoints {
    const route = this.requireRoute(routeId, projectId);
    this.requireAutoRouteNotEdited(route, 'add a waypoint');
    const validation = validateWaypointInput(input);
    if (!validation.valid) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WAYPOINT_INVALID,
        `Invalid waypoint: ${validation.errors.map((e) => `${e.field}: ${e.message}`).join('; ')}`,
        { errors: validation.errors },
      );
    }
    const worldMap = this.requireWorldMap(route.worldMapId, projectId);
    this.requirePositionsInExtent([input.position], worldMap.extent);
    if (input.placeId) this.requirePlace(input.placeId, projectId, route.worldMapId);

    return this.tx(() => {
      const existing = this.waypointRepo.findByRouteId(routeId, projectId);
      if (existing.length + 1 > ROUTE_MAX_WAYPOINTS) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.ROUTE_WAYPOINT_COUNT_INVALID,
          `A route allows at most ${ROUTE_MAX_WAYPOINTS} waypoints`,
          { routeId },
        );
      }
      const position = atSequence ?? existing.length;
      if (!Number.isInteger(position) || position < 0 || position > existing.length) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.WAYPOINT_ORDER_INVALID,
          `Insert position ${String(atSequence)} is outside 0..${existing.length}`,
          { routeId, atSequence },
        );
      }
      const created = this.waypointRepo.create({
        projectId,
        routeId,
        worldMapId: route.worldMapId,
        sequence: existing.length, // temporary tail slot, renumbered below
        position: input.position,
        name: input.name ?? null,
        placeId: input.placeId ?? null,
        metadata: input.metadata ?? null,
      });
      const ids = existing.map((w) => w.id);
      ids.splice(position, 0, created.id);
      this.writeContiguousOrder(routeId, projectId, ids);
      return this.refreshDistance(route, projectId);
    });
  }

  /** Update a waypoint (position/name/place/metadata). Id and sequence are unchanged. */
  updateWaypoint(
    waypointId: string,
    projectId: string,
    input: UpdateWaypointInput,
  ): RouteWithWaypoints {
    const waypoint = this.requireWaypoint(waypointId, projectId);
    const route = this.requireRoute(waypoint.routeId, projectId);
    this.requireAutoRouteNotEdited(route, 'update a waypoint');
    const validation = validateUpdateWaypointInput(input);
    if (!validation.valid) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WAYPOINT_INVALID,
        `Invalid waypoint update: ${validation.errors.map((e) => `${e.field}: ${e.message}`).join('; ')}`,
        { errors: validation.errors },
      );
    }
    if (input.position !== undefined) {
      const worldMap = this.requireWorldMap(route.worldMapId, projectId);
      this.requirePositionsInExtent([input.position], worldMap.extent);
    }
    if (input.placeId) this.requirePlace(input.placeId, projectId, route.worldMapId);

    return this.tx(() => {
      this.waypointRepo.update(waypointId, {
        ...(input.position !== undefined ? { position: input.position } : {}),
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.placeId !== undefined ? { placeId: input.placeId } : {}),
        ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
      });
      return this.refreshDistance(route, projectId);
    });
  }

  /** Remove a waypoint; the route must keep at least two. Remaining ids are untouched. */
  removeWaypoint(waypointId: string, projectId: string): RouteWithWaypoints {
    const waypoint = this.requireWaypoint(waypointId, projectId);
    const route = this.requireRoute(waypoint.routeId, projectId);
    this.requireAutoRouteNotEdited(route, 'remove a waypoint');
    return this.tx(() => {
      const existing = this.waypointRepo.findByRouteId(route.id, projectId);
      if (existing.length - 1 < ROUTE_MIN_WAYPOINTS) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.ROUTE_WAYPOINT_COUNT_INVALID,
          `A route needs at least ${ROUTE_MIN_WAYPOINTS} waypoints`,
          { routeId: route.id },
        );
      }
      this.waypointRepo.deleteById(waypointId);
      this.writeContiguousOrder(
        route.id,
        projectId,
        existing.filter((w) => w.id !== waypointId).map((w) => w.id),
      );
      return this.refreshDistance(route, projectId);
    });
  }

  /**
   * Restore an ACTIVE route to a previously captured state (route fields and its
   * waypoints with their original ids, order and positions). Used by the Map Edit
   * Session so Undo/Redo of waypoint edits and replans preserve stable ids.
   * Waypoint place links to places that no longer exist are dropped (never a dangling FK).
   */
  restoreRouteSnapshot(snapshot: RouteWithWaypoints): RouteWithWaypoints {
    const { route, waypoints } = snapshot;
    const current = this.requireRoute(route.id, route.projectId);
    if (waypoints.length > ROUTE_MAX_WAYPOINTS) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.ROUTE_WAYPOINT_COUNT_INVALID,
        `A route allows at most ${ROUTE_MAX_WAYPOINTS} waypoints`,
        { routeId: route.id },
      );
    }
    return this.tx(() => {
      this.waypointRepo.deleteByRouteId(current.id);
      this.routeRepo.update(current.id, {
        name: route.name,
        routeType: route.routeType,
        transportMode: route.transportMode,
        distanceMeters: route.distanceMeters,
        planning: route.planning,
        description: route.description,
        metadata: route.metadata,
        sortOrder: route.sortOrder,
      });
      waypoints.forEach((w, sequence) => {
        const placeId =
          w.placeId !== null &&
          this.placeRepo.findByIdAndProject(w.placeId, route.projectId) !== null
            ? w.placeId
            : null;
        this.waypointRepo.create({
          id: w.id,
          projectId: route.projectId,
          routeId: route.id,
          worldMapId: route.worldMapId,
          sequence,
          position: w.position,
          name: w.name,
          placeId,
          metadata: w.metadata,
        });
      });
      return {
        route: this.routeRepo.findByIdAndProject(route.id, route.projectId) as RouteRow,
        waypoints: this.waypointRepo.findByRouteId(route.id, route.projectId),
      };
    });
  }

  /** Reorder waypoints. `orderedWaypointIds` must be exactly the route's current ids. */
  reorderWaypoints(
    routeId: string,
    projectId: string,
    orderedWaypointIds: readonly string[],
  ): RouteWithWaypoints {
    const route = this.requireRoute(routeId, projectId);
    this.requireAutoRouteNotEdited(route, 'reorder waypoints');
    return this.tx(() => {
      const existing = this.waypointRepo.findByRouteId(routeId, projectId);
      const current = new Set(existing.map((w) => w.id));
      const requested = new Set(orderedWaypointIds);
      if (
        orderedWaypointIds.length !== existing.length ||
        requested.size !== orderedWaypointIds.length ||
        [...requested].some((id) => !current.has(id))
      ) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.WAYPOINT_ORDER_INVALID,
          'Reorder must list every waypoint of the route exactly once',
          { routeId, expected: existing.length, received: orderedWaypointIds.length },
        );
      }
      this.writeContiguousOrder(routeId, projectId, orderedWaypointIds);
      return this.refreshDistance(route, projectId);
    });
  }
}
