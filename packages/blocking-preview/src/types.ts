/**
 * @hairuibo/blocking-preview — Types (M08-A24)
 *
 * Render-ready preview model types for the Blocking Preview package.
 * Consumes domain types from @hairuibo/shared-types and produces
 * screen-space preview primitives for 2D top-down rendering.
 *
 * Coordinate Contract (A22):
 * - SpatialPosition: {x, y, z?} — location-local, meters, Y-up
 * - SpatialOrientation: {yaw, pitch?, roll?} — Euler angles, degrees
 * - Ground plane for top-down: X-Z (Y is up, so top-down projects X→screen-x, Z→screen-y)
 * - Unit: meter
 *
 * BOUNDARY: Type definitions ONLY. No runtime code.
 */

import type {
  SpatialPosition,
  SpatialOrientation,
  SpatialDimensions,
  SpatialAnchor,
  LocationDimensions,
  BlockingPreset,
  BlockingParticipantSlot,
  BlockingActorMark,
  BlockingMovementPath,
  BlockingActionAxis,
  BlockingCameraSetup,
  BlockingInteractionPoint,
  BlockingImpactPoint,
} from '@hairuibo/shared-types';

// ---- Re-export domain types for consumer convenience ----

export type {
  SpatialPosition,
  SpatialOrientation,
  SpatialDimensions,
  SpatialAnchor,
  LocationDimensions,
  BlockingPreset,
  BlockingParticipantSlot,
  BlockingActorMark,
  BlockingMovementPath,
  BlockingActionAxis,
  BlockingCameraSetup,
  BlockingInteractionPoint,
  BlockingImpactPoint,
};

// ---- Viewport Types ----

/** Options for viewport configuration */
export interface ViewportOptions {
  readonly screenWidth: number; // pixels, default 800
  readonly screenHeight: number; // pixels, default 600
  readonly padding: number; // pixels, margin around content, default 40
  readonly minScale?: number; // minimum pixels per meter
  readonly maxScale?: number; // maximum pixels per meter
}

/** World bounds in meters (top-down: X-Z plane) */
export interface PreviewBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number; // Z maps to screen-Y in top-down
  readonly maxZ: number;
  readonly derived: boolean; // true if computed from spatial points, false if from LocationDimensions
}

/** World→screen mapping */
export interface ViewportTransform {
  readonly worldWidth: number; // meters
  readonly worldHeight: number; // meters (depth in 3D → height in 2D top-down)
  readonly screenWidth: number; // pixels
  readonly screenHeight: number; // pixels
  readonly offsetX: number; // pixel offset for centering
  readonly offsetY: number;
  readonly scale: number; // pixels per meter
}

// ---- Location Outline ----

export interface LocationOutline {
  readonly available: boolean;
  readonly outlineUnavailable: boolean; // true if neither dimensions nor derived bounds available
  readonly x: number; // top-left X in screen coords
  readonly y: number; // top-left Y in screen coords
  readonly width: number; // screen width in pixels
  readonly height: number; // screen height in pixels
  readonly worldX: number; // world X origin (meters)
  readonly worldZ: number; // world Z origin (meters)
  readonly worldWidth: number; // meters
  readonly worldDepth: number; // meters
}

// ---- Screen Point ----

export interface ScreenPoint {
  readonly x: number; // pixels
  readonly y: number; // pixels
}

// ---- Preview Primitives ----

export interface PreviewAnchor {
  readonly sourceId: string;
  readonly name: string;
  readonly type: string;
  readonly screenPosition: ScreenPoint | null;
  readonly facingDeg: number | null; // yaw in degrees
  readonly screenWidth: number; // pixels (from SpatialDimensions.width)
  readonly screenDepth: number; // pixels (from SpatialDimensions.depth)
  readonly fixed: boolean;
}

export interface PreviewParticipant {
  readonly slotId: string;
  readonly label: string;
  readonly role: string | null;
  readonly color: string; // deterministic from slotId
}

export interface PreviewActorMark {
  readonly sourceId: string;
  readonly slotId: string;
  readonly kind: string;
  readonly screenPosition: ScreenPoint | null;
  readonly facingDeg: number | null;
  readonly label: string; // slot label
  readonly color: string; // participant color
}

export interface PreviewMovementPath {
  readonly sourceId: string;
  readonly slotId: string;
  readonly screenPoints: readonly ScreenPoint[];
  readonly direction: string | null;
  readonly label: string;
  readonly color: string;
}

export interface PreviewActionAxis {
  readonly sourceId: string;
  readonly screenStart: ScreenPoint;
  readonly screenEnd: ScreenPoint;
  readonly label: string;
}

export interface PreviewCamera {
  readonly sourceId: string;
  readonly cameraSlot: string;
  readonly screenPosition: ScreenPoint | null;
  readonly facingDeg: number | null;
  readonly targetScreenPosition: ScreenPoint | null;
  readonly label: string;
}

export interface PreviewInteractionPoint {
  readonly sourceId: string;
  readonly screenPosition: ScreenPoint | null;
  readonly participantSlotIds: readonly string[];
  readonly type: string | null;
  readonly label: string;
}

export interface PreviewImpactPoint {
  readonly sourceId: string;
  readonly screenPosition: ScreenPoint | null;
  readonly participantSlotIds: readonly string[];
  readonly type: string | null;
  readonly label: string;
}

// ---- Warnings ----

export type PreviewWarningCode =
  | 'NO_SPATIAL_DATA'
  | 'DEGENERATE_BOUNDS'
  | 'MISSING_POSITION'
  | 'MISSING_LOCATION_DIMENSIONS'
  | 'SINGLE_POINT_DATA';

export interface PreviewWarning {
  readonly code: PreviewWarningCode;
  readonly message: string;
  readonly sourceId?: string;
}

// ---- Builder Input/Output ----

export interface BlockingPreviewInput {
  readonly location: {
    readonly id: string;
    readonly name: string;
    readonly dimensions: LocationDimensions | null;
  };
  readonly anchors: readonly SpatialAnchor[];
  readonly preset: BlockingPreset;
  readonly viewportOptions?: ViewportOptions;
}

export interface BlockingPreviewModel {
  readonly bounds: PreviewBounds;
  readonly transform: ViewportTransform;
  readonly locationOutline: LocationOutline;
  readonly anchors: readonly PreviewAnchor[];
  readonly participants: readonly PreviewParticipant[];
  readonly actorMarks: readonly PreviewActorMark[];
  readonly movementPaths: readonly PreviewMovementPath[];
  readonly actionAxes: readonly PreviewActionAxis[];
  readonly cameras: readonly PreviewCamera[];
  readonly interactionPoints: readonly PreviewInteractionPoint[];
  readonly impactPoints: readonly PreviewImpactPoint[];
  readonly warnings: readonly PreviewWarning[];
}
