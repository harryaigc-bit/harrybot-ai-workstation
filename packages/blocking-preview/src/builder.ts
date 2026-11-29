/**
 * @hairuibo/blocking-preview — Builder (M08-A24)
 *
 * Pure function: buildBlockingPreview()
 * Converts structured Blocking data into a render-ready PreviewModel.
 *
 * Design Rules:
 * - NO database, IPC, React state, filesystem, or network access
 * - Deterministic: same input → same output (no Math.random/Date.now)
 * - Stable identity: every preview primitive carries sourceId
 * - Color is NOT identity: deterministic from stable IDs
 * - Handles empty/partial data gracefully
 * - Guards against degenerate geometry (zero-size, divide-by-zero)
 */

import type {
  SpatialPosition,
  SpatialAnchor,
  BlockingActorMark,
  BlockingMovementPath,
  BlockingActionAxis,
  BlockingCameraSetup,
  BlockingInteractionPoint,
  BlockingImpactPoint,
  BlockingParticipantSlot,
  LocationDimensions,
} from '@hairuibo/shared-types';
import type {
  BlockingPreviewInput,
  BlockingPreviewModel,
  PreviewBounds,
  PreviewAnchor,
  PreviewParticipant,
  PreviewActorMark,
  PreviewMovementPath,
  PreviewActionAxis,
  PreviewCamera,
  PreviewInteractionPoint,
  PreviewImpactPoint,
  PreviewWarning,
  PreviewWarningCode,
  LocationOutline,
  ViewportTransform,
  ScreenPoint,
} from './types';
import {
  computeBounds,
  computeBoundsFromDimensions,
  fitToViewport,
  worldToScreen,
} from './viewport';

// ---- Deterministic Color Generation ----

/** Hue values for participant colors (evenly spaced, deterministic) */
const PARTICIPANT_HUES = [
  0, 30, 60, 120, 180, 210, 270, 300, 15, 45, 90, 150, 195, 225, 255, 285, 330, 345,
];

/**
 * Generate a deterministic HSL color from a string ID.
 * Uses a simple hash to pick hue, with fixed saturation and lightness.
 */
export function deterministicColor(_id: string, index: number): string {
  const hueIndex = index % PARTICIPANT_HUES.length;
  const hue = PARTICIPANT_HUES[hueIndex];
  return `hsl(${hue}, 70%, 45%)`;
}

/**
 * Simple deterministic hash for string → number.
 * Used for stable color assignment when index is not available.
 */
function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash + char) | 0;
  }
  return Math.abs(hash);
}

// ---- Spatial Point Collection ----

/**
 * Collect all valid SpatialPositions from the input data.
 * Used for computing derived bounds when LocationDimensions is unavailable.
 */
function collectAllPositions(input: BlockingPreviewInput): SpatialPosition[] {
  const positions: SpatialPosition[] = [];

  // From anchors
  for (const anchor of input.anchors) {
    if (anchor.position) {
      positions.push(anchor.position);
    }
  }

  // From preset actor marks
  for (const mark of input.preset.actorMarks) {
    if (mark.position) {
      positions.push(mark.position);
    }
  }

  // From preset movement paths
  for (const path of input.preset.movementPaths) {
    for (const pt of path.orderedPoints) {
      positions.push(pt);
    }
  }

  // From preset action axes
  for (const axis of input.preset.actionAxes) {
    positions.push(axis.start);
    positions.push(axis.end);
  }

  // From preset camera setups
  for (const cam of input.preset.cameraSetups) {
    if (cam.position) {
      positions.push(cam.position);
    }
    if (cam.targetPosition) {
      positions.push(cam.targetPosition);
    }
  }

  // From preset interaction points
  for (const ip of input.preset.interactionPoints) {
    if (ip.position) {
      positions.push(ip.position);
    }
  }

  // From preset impact points
  for (const ip of input.preset.impactPoints) {
    if (ip.position) {
      positions.push(ip.position);
    }
  }

  return positions;
}

// ---- Slot Lookup ----

function buildSlotLookup(
  slots: readonly BlockingParticipantSlot[],
): Map<string, BlockingParticipantSlot> {
  const map = new Map<string, BlockingParticipantSlot>();
  for (const slot of slots) {
    map.set(slot.slotId, slot);
  }
  return map;
}

// ---- Warning Helpers ----

function warning(code: PreviewWarningCode, message: string, sourceId?: string): PreviewWarning {
  return sourceId ? { code, message, sourceId } : { code, message };
}

// ---- Location Outline ----

function buildLocationOutline(
  dims: LocationDimensions | null,
  bounds: PreviewBounds,
  transform: ViewportTransform,
): LocationOutline {
  if (dims && Number.isFinite(dims.width) && Number.isFinite(dims.depth)) {
    // Dimensions-based outline
    const w = dims.width >= 0 ? dims.width : 0;
    const d = dims.depth >= 0 ? dims.depth : 0;
    const topLeft: SpatialPosition = { x: 0, y: 0, z: 0 };
    const screenTopLeft = worldToScreen(topLeft, transform, bounds);
    return {
      available: true,
      outlineUnavailable: false,
      x: screenTopLeft.x,
      y: screenTopLeft.y,
      width: w * transform.scale,
      height: d * transform.scale,
      worldX: 0,
      worldZ: 0,
      worldWidth: w,
      worldDepth: d,
    };
  }

  // Derived from bounds
  if (bounds.derived && (bounds.maxX > bounds.minX || bounds.maxZ > bounds.minZ)) {
    const topLeft: SpatialPosition = { x: bounds.minX, y: 0, z: bounds.minZ };
    const screenTopLeft = worldToScreen(topLeft, transform, bounds);
    return {
      available: true,
      outlineUnavailable: false,
      x: screenTopLeft.x,
      y: screenTopLeft.y,
      width: (bounds.maxX - bounds.minX) * transform.scale,
      height: (bounds.maxZ - bounds.minZ) * transform.scale,
      worldX: bounds.minX,
      worldZ: bounds.minZ,
      worldWidth: bounds.maxX - bounds.minX,
      worldDepth: bounds.maxZ - bounds.minZ,
    };
  }

  // No outline available
  return {
    available: false,
    outlineUnavailable: true,
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    worldX: 0,
    worldZ: 0,
    worldWidth: 0,
    worldDepth: 0,
  };
}

// ---- Preview Primitive Builders ----

function buildPreviewAnchors(
  anchors: readonly SpatialAnchor[],
  transform: ViewportTransform,
  bounds: PreviewBounds,
  warnings: PreviewWarning[],
): PreviewAnchor[] {
  return anchors.map((anchor): PreviewAnchor => {
    let screenPosition: ScreenPoint | null = null;
    if (anchor.position) {
      screenPosition = worldToScreen(anchor.position, transform, bounds);
    } else {
      warnings.push(
        warning('MISSING_POSITION', `Anchor "${anchor.name}" has no position`, anchor.id),
      );
    }

    const dims = anchor.dimensions;
    const sw = dims && dims.width ? dims.width * transform.scale : 0;
    const sd = dims && dims.depth ? dims.depth * transform.scale : 0;

    return {
      sourceId: anchor.id,
      name: anchor.name,
      type: anchor.type,
      screenPosition,
      facingDeg: anchor.orientation?.yaw ?? null,
      screenWidth: sw,
      screenDepth: sd,
      fixed: anchor.fixed,
    };
  });
}

function buildPreviewParticipants(slots: readonly BlockingParticipantSlot[]): PreviewParticipant[] {
  return slots.map((slot, index): PreviewParticipant => ({
    slotId: slot.slotId,
    label: slot.label,
    role: slot.role ?? null,
    color: deterministicColor(slot.slotId, index),
  }));
}

function buildPreviewActorMarks(
  marks: readonly BlockingActorMark[],
  slotLookup: Map<string, BlockingParticipantSlot>,
  participantColors: Map<string, string>,
  transform: ViewportTransform,
  bounds: PreviewBounds,
  warnings: PreviewWarning[],
): PreviewActorMark[] {
  return marks.map((mark): PreviewActorMark => {
    let screenPosition: ScreenPoint | null = null;
    if (mark.position) {
      screenPosition = worldToScreen(mark.position, transform, bounds);
    } else {
      warnings.push(warning('MISSING_POSITION', `ActorMark has no position`, mark.id));
    }

    const slot = slotLookup.get(mark.slotId);
    const label = slot?.label ?? mark.slotId;
    const color =
      participantColors.get(mark.slotId) ??
      deterministicColor(mark.slotId, hashString(mark.slotId));

    return {
      sourceId: mark.id,
      slotId: mark.slotId,
      kind: mark.kind,
      screenPosition,
      facingDeg: mark.facing?.yaw ?? null,
      label,
      color,
    };
  });
}

function buildPreviewMovementPaths(
  paths: readonly BlockingMovementPath[],
  slotLookup: Map<string, BlockingParticipantSlot>,
  participantColors: Map<string, string>,
  transform: ViewportTransform,
  bounds: PreviewBounds,
): PreviewMovementPath[] {
  return paths.map((path): PreviewMovementPath => {
    const screenPoints: ScreenPoint[] = path.orderedPoints.map((pt) =>
      worldToScreen(pt, transform, bounds),
    );

    const slot = slotLookup.get(path.slotId);
    const label = slot ? `${slot.label} path` : `Path ${path.slotId}`;
    const color =
      participantColors.get(path.slotId) ??
      deterministicColor(path.slotId, hashString(path.slotId));

    return {
      sourceId: path.id,
      slotId: path.slotId,
      screenPoints,
      direction: path.direction ?? null,
      label,
      color,
    };
  });
}

function buildPreviewActionAxes(
  axes: readonly BlockingActionAxis[],
  transform: ViewportTransform,
  bounds: PreviewBounds,
): PreviewActionAxis[] {
  return axes.map((axis): PreviewActionAxis => ({
    sourceId: axis.id,
    screenStart: worldToScreen(axis.start, transform, bounds),
    screenEnd: worldToScreen(axis.end, transform, bounds),
    label: `Axis ${axis.id}`,
  }));
}

function buildPreviewCameras(
  cameras: readonly BlockingCameraSetup[],
  transform: ViewportTransform,
  bounds: PreviewBounds,
  warnings: PreviewWarning[],
): PreviewCamera[] {
  return cameras.map((cam): PreviewCamera => {
    let screenPosition: ScreenPoint | null = null;
    if (cam.position) {
      screenPosition = worldToScreen(cam.position, transform, bounds);
    } else {
      warnings.push(
        warning('MISSING_POSITION', `Camera "${cam.cameraSlot}" has no position`, cam.id),
      );
    }

    let targetScreenPosition: ScreenPoint | null = null;
    if (cam.targetPosition) {
      targetScreenPosition = worldToScreen(cam.targetPosition, transform, bounds);
    }

    return {
      sourceId: cam.id,
      cameraSlot: cam.cameraSlot,
      screenPosition,
      facingDeg: cam.facing?.yaw ?? null,
      targetScreenPosition,
      label: `Camera ${cam.cameraSlot}`,
    };
  });
}

function buildPreviewInteractionPoints(
  points: readonly BlockingInteractionPoint[],
  transform: ViewportTransform,
  bounds: PreviewBounds,
  warnings: PreviewWarning[],
): PreviewInteractionPoint[] {
  return points.map((ip): PreviewInteractionPoint => {
    let screenPosition: ScreenPoint | null = null;
    if (ip.position) {
      screenPosition = worldToScreen(ip.position, transform, bounds);
    } else {
      warnings.push(warning('MISSING_POSITION', `InteractionPoint has no position`, ip.id));
    }

    return {
      sourceId: ip.id,
      screenPosition,
      participantSlotIds: ip.participantSlotIds,
      type: ip.type ?? null,
      label: `Interaction ${ip.id}`,
    };
  });
}

function buildPreviewImpactPoints(
  points: readonly BlockingImpactPoint[],
  transform: ViewportTransform,
  bounds: PreviewBounds,
  warnings: PreviewWarning[],
): PreviewImpactPoint[] {
  return points.map((ip): PreviewImpactPoint => {
    let screenPosition: ScreenPoint | null = null;
    if (ip.position) {
      screenPosition = worldToScreen(ip.position, transform, bounds);
    } else {
      warnings.push(warning('MISSING_POSITION', `ImpactPoint has no position`, ip.id));
    }

    return {
      sourceId: ip.id,
      screenPosition,
      participantSlotIds: ip.participantSlotIds,
      type: ip.type ?? null,
      label: `Impact ${ip.id}`,
    };
  });
}

// ---- Main Builder ----

/**
 * Build a render-ready BlockingPreviewModel from structured Blocking data.
 *
 * Pure function: no side effects, no external dependencies.
 * Deterministic: same input always produces same output.
 */
export function buildBlockingPreview(input: BlockingPreviewInput): BlockingPreviewModel {
  const warnings: PreviewWarning[] = [];

  // 1. Compute bounds
  let bounds: PreviewBounds;
  const dims = input.location.dimensions;

  if (
    dims &&
    Number.isFinite(dims.width) &&
    Number.isFinite(dims.depth) &&
    (dims.width > 0 || dims.depth > 0)
  ) {
    bounds = computeBoundsFromDimensions(dims);
  } else {
    const allPositions = collectAllPositions(input);
    if (allPositions.length === 0) {
      warnings.push(warning('NO_SPATIAL_DATA', 'No spatial data available to compute bounds'));
      bounds = computeBounds([]);
    } else {
      bounds = computeBounds(allPositions);
      if (dims === null) {
        warnings.push(
          warning(
            'MISSING_LOCATION_DIMENSIONS',
            'Location dimensions not available, bounds derived from spatial points',
          ),
        );
      }
    }
  }

  // Check for degenerate bounds
  const worldW = bounds.maxX - bounds.minX;
  const worldH = bounds.maxZ - bounds.minZ;
  if (worldW === 0 && worldH === 0 && warnings.length === 0) {
    // Single point or all same points
    const allPositions = collectAllPositions(input);
    if (allPositions.length === 1) {
      warnings.push(warning('SINGLE_POINT_DATA', 'Only a single spatial point provided'));
    } else if (allPositions.length > 1) {
      warnings.push(warning('DEGENERATE_BOUNDS', 'All spatial points have the same coordinates'));
    }
  }

  // 2. Compute viewport transform
  const transform = fitToViewport(bounds, input.viewportOptions);

  // 3. Build location outline
  const locationOutline = buildLocationOutline(dims, bounds, transform);

  // 4. Build slot lookup and participant color map
  const slotLookup = buildSlotLookup(input.preset.participantSlots);
  const participantColors = new Map<string, string>();
  input.preset.participantSlots.forEach((slot, index) => {
    participantColors.set(slot.slotId, deterministicColor(slot.slotId, index));
  });

  // 5. Build preview primitives
  const anchors = buildPreviewAnchors(input.anchors, transform, bounds, warnings);
  const participants = buildPreviewParticipants(input.preset.participantSlots);
  const actorMarks = buildPreviewActorMarks(
    input.preset.actorMarks,
    slotLookup,
    participantColors,
    transform,
    bounds,
    warnings,
  );
  const movementPaths = buildPreviewMovementPaths(
    input.preset.movementPaths,
    slotLookup,
    participantColors,
    transform,
    bounds,
  );
  const actionAxes = buildPreviewActionAxes(input.preset.actionAxes, transform, bounds);
  const cameras = buildPreviewCameras(input.preset.cameraSetups, transform, bounds, warnings);
  const interactionPoints = buildPreviewInteractionPoints(
    input.preset.interactionPoints,
    transform,
    bounds,
    warnings,
  );
  const impactPoints = buildPreviewImpactPoints(
    input.preset.impactPoints,
    transform,
    bounds,
    warnings,
  );

  return {
    bounds,
    transform,
    locationOutline,
    anchors,
    participants,
    actorMarks,
    movementPaths,
    actionAxes,
    cameras,
    interactionPoints,
    impactPoints,
    warnings,
  };
}
