import type { MapEditKind, MapEditSessionState } from './map-edit';
import type {
  CreateHandDrawnRouteInput,
  PlanAutoRouteInput,
  RoutePassabilityReport,
  UpdateRouteInput,
  UpdateWaypointInput,
  WaypointInput,
} from './route';
import type { RouteWithEta } from './transport';
import type {
  CreatePlaceInput,
  Passability,
  TerrainEditRegionExtent,
  TerrainEditRegionType,
  UpdatePlaceInput,
  UpdateWorldMapInput,
} from './index';
export type MapEditRequest =
  | {
      readonly kind: 'PLACE_CREATE';
      readonly place: Omit<CreatePlaceInput, 'projectId' | 'worldMapId'>;
    }
  | { readonly kind: 'PLACE_UPDATE'; readonly placeId: string; readonly patch: UpdatePlaceInput }
  | { readonly kind: 'PLACE_DELETE'; readonly placeId: string }
  | {
      readonly kind: 'ROUTE_CREATE_HAND_DRAWN';
      readonly route: Omit<CreateHandDrawnRouteInput, 'projectId' | 'worldMapId'>;
    }
  | {
      readonly kind: 'ROUTE_PLAN_AUTO';
      readonly route: Omit<PlanAutoRouteInput, 'projectId' | 'worldMapId'>;
    }
  | { readonly kind: 'ROUTE_UPDATE'; readonly routeId: string; readonly patch: UpdateRouteInput }
  | { readonly kind: 'ROUTE_DELETE'; readonly routeId: string }
  | { readonly kind: 'ROUTE_REPLAN'; readonly routeId: string }
  | { readonly kind: 'ROUTE_CONVERT_TO_HAND_DRAWN'; readonly routeId: string }
  | {
      readonly kind: 'WAYPOINT_ADD';
      readonly routeId: string;
      readonly waypoint: WaypointInput;
      readonly atSequence?: number;
    }
  | {
      readonly kind: 'WAYPOINT_UPDATE';
      readonly waypointId: string;
      readonly patch: UpdateWaypointInput;
    }
  | { readonly kind: 'WAYPOINT_REMOVE'; readonly waypointId: string }
  | {
      readonly kind: 'WAYPOINT_REORDER';
      readonly routeId: string;
      readonly orderedWaypointIds: readonly string[];
    }
  | {
      readonly kind: 'TERRAIN_PASSABILITY_SET';
      readonly regionId: string;
      readonly passability: Passability | null;
    }
  | { readonly kind: 'MAP_SETTINGS_UPDATE'; readonly patch: UpdateWorldMapInput };
export const MAP_EDIT_REQUEST_KINDS = [
  'PLACE_CREATE',
  'PLACE_UPDATE',
  'PLACE_DELETE',
  'ROUTE_CREATE_HAND_DRAWN',
  'ROUTE_PLAN_AUTO',
  'ROUTE_UPDATE',
  'ROUTE_DELETE',
  'ROUTE_REPLAN',
  'ROUTE_CONVERT_TO_HAND_DRAWN',
  'WAYPOINT_ADD',
  'WAYPOINT_UPDATE',
  'WAYPOINT_REMOVE',
  'WAYPOINT_REORDER',
  'TERRAIN_PASSABILITY_SET',
  'MAP_SETTINGS_UPDATE',
] as const;
export type MapEditRequestKind = (typeof MAP_EDIT_REQUEST_KINDS)[number];
export type MapEditEntityKind = 'PLACE' | 'ROUTE' | 'WAYPOINT' | 'TERRAIN_REGION' | 'WORLD_MAP';
export interface MapEditResult {
  readonly kind: MapEditKind;
  readonly entityKind: MapEditEntityKind;
  readonly entityId: string | null;
  readonly passability: RoutePassabilityReport | null;
}
export interface WorldMapEditApplyResult {
  readonly result: MapEditResult;
  readonly state: MapEditSessionState;
}
export interface WorldMapEditStepResult {
  readonly changed: boolean;
  readonly state: MapEditSessionState;
}
export interface WorldMapTerrainRegionView {
  readonly id: string;
  readonly terrainId: string;
  readonly name: string;
  readonly type: TerrainEditRegionType;
  readonly extent: TerrainEditRegionExtent | null;
  readonly passability: Passability | null;
}
export interface WorldMapRouteDetail {
  readonly route: RouteWithEta;
  readonly passability: RoutePassabilityReport;
}
export interface WorldMapExportFile {
  readonly fileNameHint: string;
  readonly contentHash: string;
  readonly json: string;
  readonly schemaVersion: string;
  readonly selfContained: boolean;
  readonly assetDependencyCount: number;
  readonly assetBytesIncludedCount: number;
}
export interface WorldMapLimits {
  readonly maxPackageBytes: number;
  readonly maxUndoDepth: number;
  readonly maxStagedImports: number;
  readonly maxSearchPageSize: number;
}
export interface WorldMapResourceStats {
  readonly editSessions: number;
  readonly stagedImports: number;
}
