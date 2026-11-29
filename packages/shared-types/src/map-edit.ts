// ============================================================================
// M08-B13: Map Edit Session (Autosave / Undo / Redo) — contracts
//
// Semantics (frozen by the M08 source):
//   - pointermove  → in-memory PREVIEW only (never persisted)
//   - commit/pointerup → PERSIST through the Service/DB transaction boundary
//   - Undo / Redo are SESSION-LEVEL runtime state (never persisted, no history table)
//   - Autosave ≠ Version: a successful commit is the autosave; no version is created
//   - V1 has NO Map Version History and NO Route Version History
//
// BOUNDARY: Contract/type only.
// ============================================================================

/** Identity of a map edit session: one Project, one WorldMap. */
export interface MapEditScope {
  readonly projectId: string;
  readonly worldMapId: string;
}

/** Kinds of undoable map edits. */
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

/**
 * An in-memory preview (e.g. a drag in progress). Previews are NEVER persisted
 * and are not part of the undo stack.
 */
export interface MapEditPreview {
  readonly kind: MapEditKind;
  /** The entity being previewed (null for creation previews). */
  readonly targetId: string | null;
  /** Free-form preview payload (e.g. the dragged position). Not validated as domain data. */
  readonly payload: unknown;
}

/** Autosave status of a session. */
export const MAP_EDIT_AUTOSAVE_STATUSES = ['IDLE', 'SAVING', 'SAVED', 'FAILED'] as const;
export type MapEditAutosaveStatus = (typeof MAP_EDIT_AUTOSAVE_STATUSES)[number];

export interface MapEditAutosaveState {
  readonly status: MapEditAutosaveStatus;
  /** ISO timestamp of the last successful persist (commit, undo or redo); null if none. */
  readonly lastSavedAt: string | null;
  /** Message of the last failed persist; cleared by the next success. */
  readonly lastError: string | null;
  /** Number of successful persists since the session was created/reset. */
  readonly revision: number;
}

/** Read-only snapshot of a session (safe to send over IPC). */
export interface MapEditSessionState {
  readonly scope: MapEditScope;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undoDepth: number;
  readonly redoDepth: number;
  readonly nextUndoLabel: string | null;
  readonly nextRedoLabel: string | null;
  /** Entries dropped from the bottom of the undo stack by the depth guard. */
  readonly droppedUndoCount: number;
  readonly preview: MapEditPreview | null;
  readonly autosave: MapEditAutosaveState;
}
