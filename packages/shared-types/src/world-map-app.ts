// ============================================================================
// M08-B16: World Map application-level contracts (used by the IPC layer and UI)
//
// These are DTOs for the Renderer. The Renderer never receives raw database
// rows or SQL: every operation is a typed business request.
//
// BOUNDARY: Contract/type only. Truth stays in Service / DB.
// ============================================================================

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

/** A request to change the map through the edit session (undoable, autosaved on commit). */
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

/** Request kinds accepted by the edit endpoint (runtime guard list). */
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

/** What a committed edit produced (ids only; the Renderer re-reads truth). */
export interface MapEditResult {
  readonly kind: MapEditKind;
  readonly entityKind: MapEditEntityKind;
  readonly entityId: string | null;
  /** Present for route edits: passability warnings (never alter waypoints). */
  readonly passability: RoutePassabilityReport | null;
}

export interface WorldMapEditApplyResult {
  readonly result: MapEditResult;
  readonly state: MapEditSessionState;
}

export interface WorldMapEditStepResult {
  /** False when there was nothing to undo / redo. */
  readonly changed: boolean;
  readonly state: MapEditSessionState;
}

/** A terrain edit region as the map view needs it (extent + passability, read-only). */
export interface WorldMapTerrainRegionView {
  readonly id: string;
  readonly terrainId: string;
  readonly name: string;
  readonly type: TerrainEditRegionType;
  readonly extent: TerrainEditRegionExtent | null;
  readonly passability: Passability | null;
}

/** Route with ETA and the passability report (for the detail panel). */
export interface WorldMapRouteDetail {
  readonly route: RouteWithEta;
  readonly passability: RoutePassabilityReport;
}

/** Export result: JSON text plus a NAME HINT (never a file path). */
export interface WorldMapExportFile {
  readonly fileNameHint: string;
  readonly contentHash: string;
  readonly json: string;
  /** CR-04 B14: the package schema version that was written (always 1.1.0 for new exports). */
  readonly schemaVersion: string;
  /** CR-04 B14: true only when every asset dependency carries its bytes (vacuously true without any). */
  readonly selfContained: boolean;
  readonly assetDependencyCount: number;
  readonly assetBytesIncludedCount: number;
}

/**
 * Resource limits the main process enforces. The Renderer may show them and pre-check a
 * picked file against `maxPackageBytes` (so an oversize file is never read into its
 * memory), but the main process remains the one that decides.
 */
export interface WorldMapLimits {
  /** Largest package (JSON text, UTF-8 bytes) an import accepts. */
  readonly maxPackageBytes: number;
  /** Deepest undo history kept per open map. */
  readonly maxUndoDepth: number;
  /** Packages staged in memory at once (the oldest is evicted). */
  readonly maxStagedImports: number;
  /** Largest page a place search returns; the UI also uses it as its list/label budget. */
  readonly maxSearchPageSize: number;
}

/** Runtime state the application service currently holds (diagnostics / leak tests). */
export interface WorldMapResourceStats {
  /** Open edit sessions (one per map being edited). */
  readonly editSessions: number;
  /** Import packages staged in memory. */
  readonly stagedImports: number;
}
