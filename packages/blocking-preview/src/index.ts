/**
 * @hairuibo/blocking-preview — Public API (M08-A24)
 *
 * Pure-function builder + React SVG renderer for top-down blocking preview.
 * No DB, no IPC, no React state — read-only preview from structured data.
 */

// Types
export type {
  ViewportOptions,
  PreviewBounds,
  ViewportTransform,
  LocationOutline,
  ScreenPoint,
  PreviewAnchor,
  PreviewParticipant,
  PreviewActorMark,
  PreviewMovementPath,
  PreviewActionAxis,
  PreviewCamera,
  PreviewInteractionPoint,
  PreviewImpactPoint,
  PreviewWarningCode,
  PreviewWarning,
  BlockingPreviewInput,
  BlockingPreviewModel,
} from './types';

// Re-export domain types for convenience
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
} from './types';

// Viewport transforms (pure functions)
export {
  computeBounds,
  computeBoundsFromDimensions,
  fitToViewport,
  worldToScreen,
  screenToWorld,
} from './viewport';

// Builder (pure function)
export { buildBlockingPreview, deterministicColor } from './builder';

// SVG Renderer (React component)
export { BlockingPreviewSvg } from './svg-renderer';
export type { BlockingPreviewSvgProps } from './svg-renderer';
