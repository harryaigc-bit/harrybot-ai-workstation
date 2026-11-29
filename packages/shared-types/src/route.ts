// ============================================================================
// M08-B11: Route / Waypoint
//
// Stable contracts for World Map Route and Waypoint entities.
//
// Route: an ordered path across a WorldMap, either AUTO (planned by the
// passability-aware planner) or HAND_DRAWN (explicit user waypoints).
// Waypoint: a stable-ID point on a Route. Order is explicit (`sequence`),
// never an array index and never derived from UI coordinates.
//
// Distance truth: `Route.distanceMeters` is the sum of 2D segment lengths
// over the ordered waypoints (SpatialPosition is meters, LOGICAL_2D).
// ETA is NOT stored on the route — it is derived (B12) from this distance and
// the Project transport speed profile.
//
// BOUNDARY: Contract/type only. No database, no service, no planner here.
// ============================================================================

import type { SpatialPosition, TransportMode, Passability } from './index';

/** Route kind: planned by the passability-aware planner, or drawn by hand. */
export const ROUTE_TYPES = ['AUTO', 'HAND_DRAWN'] as const;
export type RouteType = (typeof ROUTE_TYPES)[number];

/** Identifier of the planning algorithm recorded on AUTO routes. */
export const ROUTE_PLANNING_ALGORITHMS = ['GRID_ASTAR_V1'] as const;
export type RoutePlanningAlgorithm = (typeof ROUTE_PLANNING_ALGORITHMS)[number];

/** Provenance of an AUTO route plan (null on HAND_DRAWN routes). */
export interface RoutePlanningRecord {
  readonly algorithm: RoutePlanningAlgorithm;
  /** Grid cell edge used by the planner, in meters (0 = direct line, no grid). */
  readonly cellSizeMeters: number;
  /** Ids of non-IMPASSABLE restricted regions the planned path still crosses. */
  readonly restrictedRegionIds: readonly string[];
}

/** Route — an ordered path on a WorldMap. */
export interface Route {
  readonly id: string;
  readonly projectId: string;
  readonly worldMapId: string;
  readonly name: string;
  readonly routeType: RouteType;
  readonly transportMode: TransportMode;
  /** Sum of 2D segment lengths over ordered waypoints, meters. */
  readonly distanceMeters: number;
  readonly planning: RoutePlanningRecord | null;
  readonly description: string | null;
  readonly metadata: string | null;
  readonly sortOrder: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
}

/** Waypoint — a stable-ID point on a Route. */
export interface Waypoint {
  readonly id: string;
  readonly projectId: string;
  readonly routeId: string;
  readonly worldMapId: string;
  /** 0-based explicit order within the route (contiguous after every write). */
  readonly sequence: number;
  readonly position: SpatialPosition;
  readonly name: string | null;
  /** Optional link to a Place on the same WorldMap. */
  readonly placeId: string | null;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** A waypoint supplied by the caller (id and sequence are assigned by the service). */
export interface WaypointInput {
  readonly position: SpatialPosition;
  readonly name?: string | null;
  readonly placeId?: string | null;
  readonly metadata?: string | null;
}

/** Input for creating a HAND_DRAWN route from explicit waypoints. */
export interface CreateHandDrawnRouteInput {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly name: string;
  readonly transportMode?: TransportMode;
  /** At least 2 waypoints; order is preserved exactly. */
  readonly waypoints: readonly WaypointInput[];
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
  /**
   * When true, a HAND_DRAWN route that crosses an IMPASSABLE region is rejected
   * (ROUTE_PASSABILITY_BLOCKED). Default false: crossings are reported as
   * warnings and the user's waypoints are never altered.
   */
  readonly enforcePassability?: boolean;
}

/** Input for planning an AUTO route. Endpoints are positions or Places. */
export interface PlanAutoRouteInput {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly name: string;
  readonly transportMode?: TransportMode;
  readonly from?: SpatialPosition;
  readonly to?: SpatialPosition;
  /** Alternative to `from`: start at this Place's position. */
  readonly fromPlaceId?: string;
  /** Alternative to `to`: end at this Place's position. */
  readonly toPlaceId?: string;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
  /** Optional planner grid override (meters). Default: derived from map extent. */
  readonly cellSizeMeters?: number;
}

/** Route metadata update (waypoints are edited through dedicated operations). */
export interface UpdateRouteInput {
  readonly name?: string;
  readonly transportMode?: TransportMode;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}

/** Waypoint field update. `position` changes recompute the route distance. */
export interface UpdateWaypointInput {
  readonly position?: SpatialPosition;
  readonly name?: string | null;
  readonly placeId?: string | null;
  readonly metadata?: string | null;
}

/** One segment of a route that touches a non-passable region. */
export interface RoutePassabilityIssue {
  /** Index of the segment (between waypoint `segmentIndex` and `segmentIndex + 1`). */
  readonly segmentIndex: number;
  readonly fromWaypointId: string | null;
  readonly toWaypointId: string | null;
  readonly passability: Passability;
  readonly regionId: string;
  readonly terrainId: string;
}

/** Passability report for a route — warnings never alter the waypoints. */
export interface RoutePassabilityReport {
  readonly routeId: string;
  /** Segments crossing IMPASSABLE regions. */
  readonly blocked: readonly RoutePassabilityIssue[];
  /** Segments crossing RESTRICTED / SEASONAL / CUSTOM regions. */
  readonly restricted: readonly RoutePassabilityIssue[];
}

/** A route together with its ordered waypoints. */
export interface RouteWithWaypoints {
  readonly route: Route;
  readonly waypoints: readonly Waypoint[];
}

/** Result of creating/planning a route. */
export interface RouteWriteResult extends RouteWithWaypoints {
  readonly passability: RoutePassabilityReport;
}
