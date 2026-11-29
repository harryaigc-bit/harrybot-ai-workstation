/**
 * Spatial Anchor Validator - Re-export from @hairuibo/shared-types
 *
 * A22 FINAL SEAL: Validator moved to shared-types to break
 * database -> location-core -> database cycle.
 * This file re-exports for backward compatibility.
 */

export {
  validateSpatialPosition,
  validateSpatialOrientation,
  validateSpatialDimensions,
  validateSpatialAnchorCreateInput,
  validateSpatialAnchorUpdateInput,
  validateSpatialAnchor,
} from '@hairuibo/shared-types';

export type {
  SpatialAnchorValidationError,
  SpatialAnchorValidationResult,
} from '@hairuibo/shared-types';
