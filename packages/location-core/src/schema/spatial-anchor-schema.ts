/**
 * Spatial Anchor Schema — M08-A22 Domain Contract
 *
 * Defines the stable schema contract for SpatialAnchor entities.
 * This module provides:
 * - Built-in SpatialAnchorType values (re-exported from shared-types)
 * - Default values for new SpatialAnchor creation
 * - Schema structural constraints (documented, enforced by validator)
 *
 * BOUNDARY: Schema/Contract ONLY. No database, no repository, no service.
 *
 * Coordinate contract: all spatial data uses location-local coordinates,
 * unit = meter, Y-up (if 3D), origin at Location reference point.
 * No GIS/lat-lon - SpatialAnchor is NOT a geo-feature.
 */

import type {
  SpatialAnchor,
  SpatialAnchorType,
  CreateSpatialAnchorInput,
} from '@hairuibo/shared-types';

import { SPATIAL_ANCHOR_TYPES } from '@hairuibo/shared-types';

/** Re-export for convenience — same array as shared-types SPATIAL_ANCHOR_TYPES */
export { SPATIAL_ANCHOR_TYPES as BUILTIN_SPATIAL_ANCHOR_TYPES } from '@hairuibo/shared-types';

/**
 * Check if a SpatialAnchorType is a built-in value.
 * Extensible: custom values are valid even if not built-in.
 * Validator warns on non-built-in types but does not reject.
 */
export function isBuiltInSpatialAnchorType(type: string): type is SpatialAnchorType {
  return (SPATIAL_ANCHOR_TYPES as readonly string[]).includes(type);
}

/** Default values for CreateSpatialAnchorInput */
export const DEFAULT_CREATE_SPATIAL_ANCHOR: Readonly<Required<CreateSpatialAnchorInput>> = {
  projectId: '',
  locationId: '',
  type: 'PROP',
  name: '',
  position: null,
  orientation: null,
  dimensions: null,
  fixed: false,
  assetRef: null,
  description: null,
  metadata: null,
  sortOrder: 0,
};

/**
 * Create a SpatialAnchor entity from input with defaults applied.
 * Used by repository (A22) — provided here as contract reference.
 *
 * Design notes:
 * - position/orientation/dimensions default to null (unknown placement)
 * - fixed defaults to false (not immovable)
 * - assetRef defaults to null (no linked asset)
 * - deletedAt is always null on creation (not in CreateInput)
 */
export function createSpatialAnchorFromInput(
  input: CreateSpatialAnchorInput,
  id: string,
  now: string,
): SpatialAnchor {
  return {
    id,
    projectId: input.projectId,
    locationId: input.locationId,
    type: input.type,
    name: input.name,
    position: input.position ?? DEFAULT_CREATE_SPATIAL_ANCHOR.position,
    orientation: input.orientation ?? DEFAULT_CREATE_SPATIAL_ANCHOR.orientation,
    dimensions: input.dimensions ?? DEFAULT_CREATE_SPATIAL_ANCHOR.dimensions,
    fixed: input.fixed ?? DEFAULT_CREATE_SPATIAL_ANCHOR.fixed,
    assetRef: input.assetRef ?? DEFAULT_CREATE_SPATIAL_ANCHOR.assetRef,
    description: input.description ?? DEFAULT_CREATE_SPATIAL_ANCHOR.description,
    metadata: input.metadata ?? DEFAULT_CREATE_SPATIAL_ANCHOR.metadata,
    deletedAt: null,
    sortOrder: input.sortOrder ?? DEFAULT_CREATE_SPATIAL_ANCHOR.sortOrder,
    createdAt: now,
    updatedAt: now,
  };
}
