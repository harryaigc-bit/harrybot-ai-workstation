export interface MapEditScope {
  readonly projectId: string;
  readonly worldMapId: string;
}
export const MAP_EDIT_KINDS = [
  'PLACE_CREATE',
  'PLACE_UPDATE',
  'PLACE_DELETE',
  'ROUTE_CREATE',
  'ROUTE_UPDATE',
  'ROUTE_DELETE',
  'ROUTE_REPLAN',
  'WAYPOINT_EDIT',
  'TERRAIN_REGION_CREATE',
  'TERRAIN_REGION_UPDATE',
  'TERRAIN_PASSABILITY_SET',
  'MAP_SETTINGS_UPDATE',
] as const;
export type MapEditKind = (typeof MAP_EDIT_KINDS)[number];
export interface MapEditPreview {
  readonly kind: MapEditKind;
  readonly targetId: string | null;
  readonly payload: unknown;
}
export const MAP_EDIT_AUTOSAVE_STATUSES = ['IDLE', 'SAVING', 'SAVED', 'FAILED'] as const;
export type MapEditAutosaveStatus = (typeof MAP_EDIT_AUTOSAVE_STATUSES)[number];
export interface MapEditAutosaveState {
  readonly status: MapEditAutosaveStatus;
  readonly lastSavedAt: string | null;
  readonly lastError: string | null;
  readonly revision: number;
}
export interface MapEditSessionState {
  readonly scope: MapEditScope;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undoDepth: number;
  readonly redoDepth: number;
  readonly nextUndoLabel: string | null;
  readonly nextRedoLabel: string | null;
  readonly droppedUndoCount: number;
  readonly preview: MapEditPreview | null;
  readonly autosave: MapEditAutosaveState;
}
