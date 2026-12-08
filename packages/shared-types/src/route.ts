import type { SpatialPosition, TransportMode, Passability } from './index';
export const ROUTE_TYPES = ['AUTO', 'HAND_DRAWN'] as const;
export type RouteType = (typeof ROUTE_TYPES)[number];
export const ROUTE_PLANNING_ALGORITHMS = ['GRID_ASTAR_V1'] as const;
export type RoutePlanningAlgorithm = (typeof ROUTE_PLANNING_ALGORITHMS)[number];
export interface RoutePlanningRecord {
  readonly algorithm: RoutePlanningAlgorithm;
  readonly cellSizeMeters: number;
  readonly restrictedRegionIds: readonly string[];
}
export interface Route {
  readonly id: string;
  readonly projectId: string;
  readonly worldMapId: string;
  readonly name: string;
  readonly routeType: RouteType;
  readonly transportMode: TransportMode;
  readonly distanceMeters: number;
  readonly planning: RoutePlanningRecord | null;
  readonly description: string | null;
  readonly metadata: string | null;
  readonly sortOrder: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
}
export interface Waypoint {
  readonly id: string;
  readonly projectId: string;
  readonly routeId: string;
  readonly worldMapId: string;
  readonly sequence: number;
  readonly position: SpatialPosition;
  readonly name: string | null;
  readonly placeId: string | null;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface WaypointInput {
  readonly position: SpatialPosition;
  readonly name?: string | null;
  readonly placeId?: string | null;
  readonly metadata?: string | null;
}
export interface CreateHandDrawnRouteInput {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly name: string;
  readonly transportMode?: TransportMode;
  readonly waypoints: readonly WaypointInput[];
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
  readonly enforcePassability?: boolean;
}
export interface PlanAutoRouteInput {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly name: string;
  readonly transportMode?: TransportMode;
  readonly from?: SpatialPosition;
  readonly to?: SpatialPosition;
  readonly fromPlaceId?: string;
  readonly toPlaceId?: string;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
  readonly cellSizeMeters?: number;
}
export interface UpdateRouteInput {
  readonly name?: string;
  readonly transportMode?: TransportMode;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}
export interface UpdateWaypointInput {
  readonly position?: SpatialPosition;
  readonly name?: string | null;
  readonly placeId?: string | null;
  readonly metadata?: string | null;
}
export interface RoutePassabilityIssue {
  readonly segmentIndex: number;
  readonly fromWaypointId: string | null;
  readonly toWaypointId: string | null;
  readonly passability: Passability;
  readonly regionId: string;
  readonly terrainId: string;
}
export interface RoutePassabilityReport {
  readonly routeId: string;
  readonly blocked: readonly RoutePassabilityIssue[];
  readonly restricted: readonly RoutePassabilityIssue[];
}
export interface RouteWithWaypoints {
  readonly route: Route;
  readonly waypoints: readonly Waypoint[];
}
export interface RouteWriteResult extends RouteWithWaypoints {
  readonly passability: RoutePassabilityReport;
}
