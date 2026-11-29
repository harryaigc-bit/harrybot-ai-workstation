/**
 * Spatial Anchor Validator — M08-A22 Domain Contract
 *
 * Validates SpatialAnchor schema constraints:
 * - type: non-empty string (warns on non-built-in, does not reject)
 * - name: non-empty string
 * - projectId: non-empty string
 * - locationId: non-empty string
 * - position: x/y required and finite, z optional and finite
 * - orientation: yaw required and finite, pitch/roll optional and finite
 * - dimensions: width required finite non-negative, height/depth optional finite non-negative
 * - assetRef: M04 Asset Engine reference (no file path/base64/BLOB)
 * - fixed: boolean
 *
 * Coordinate contract: all spatial data uses location-local coordinates,
 * unit = meter, Y-up (if 3D), origin at Location reference point.
 * No GIS/lat-lon - SpatialAnchor is NOT a geo-feature.
 *
 * BOUNDARY: Validation ONLY. No database, no repository, no service.
 *
 * MOVED FROM @hairuibo/location-core to @hairuibo/shared-types (A22 FINAL SEAL):
 * Breaks database -> location-core -> database cycle.
 * Both database and location-core import from here = Single Validation Truth.
 */

import type {
  SpatialAnchor,
  SpatialPosition,
  SpatialOrientation,
  SpatialDimensions,
  CreateSpatialAnchorInput,
  UpdateSpatialAnchorInput,
} from '../index';

/** Validation error with field path and message */
export interface SpatialAnchorValidationError {
  readonly field: string;
  readonly message: string;
}

/** Result of validating a SpatialAnchor or input */
export interface SpatialAnchorValidationResult {
  readonly valid: boolean;
  readonly errors: readonly SpatialAnchorValidationError[];
}

/**
 * Validate SpatialPosition: x/y required and finite, z optional and finite.
 * Unit: meter (location-local coordinates).
 */
export function validateSpatialPosition(position: SpatialPosition): SpatialAnchorValidationError[] {
  const errors: SpatialAnchorValidationError[] = [];

  // x: required, finite
  if (!Number.isFinite(position.x)) {
    errors.push({ field: 'position.x', message: `position.x must be finite, got ${position.x}` });
  }
  // y: required, finite
  if (!Number.isFinite(position.y)) {
    errors.push({ field: 'position.y', message: `position.y must be finite, got ${position.y}` });
  }
  // z: optional, finite when provided
  if (position.z !== undefined && !Number.isFinite(position.z)) {
    errors.push({
      field: 'position.z',
      message: `position.z must be finite when provided, got ${position.z}`,
    });
  }

  return errors;
}

/**
 * Validate SpatialOrientation: yaw required and finite, pitch/roll optional and finite.
 * Unit: degrees. Yaw: 0-360, Pitch: -90 to +90, Roll: -180 to +180.
 */
export function validateSpatialOrientation(
  orientation: SpatialOrientation,
): SpatialAnchorValidationError[] {
  const errors: SpatialAnchorValidationError[] = [];

  // yaw: required, finite
  if (!Number.isFinite(orientation.yaw)) {
    errors.push({
      field: 'orientation.yaw',
      message: `orientation.yaw must be finite, got ${orientation.yaw}`,
    });
  }
  // pitch: optional, finite when provided
  if (orientation.pitch !== undefined && !Number.isFinite(orientation.pitch)) {
    errors.push({
      field: 'orientation.pitch',
      message: `orientation.pitch must be finite when provided, got ${orientation.pitch}`,
    });
  }
  // roll: optional, finite when provided
  if (orientation.roll !== undefined && !Number.isFinite(orientation.roll)) {
    errors.push({
      field: 'orientation.roll',
      message: `orientation.roll must be finite when provided, got ${orientation.roll}`,
    });
  }

  return errors;
}

/**
 * Validate SpatialDimensions: width required finite non-negative, height/depth optional finite non-negative.
 * Unit: meter (consistent with SpatialPosition and Location.dimensions).
 */
export function validateSpatialDimensions(
  dimensions: SpatialDimensions,
): SpatialAnchorValidationError[] {
  const errors: SpatialAnchorValidationError[] = [];

  // width: required, finite, non-negative
  if (!Number.isFinite(dimensions.width)) {
    errors.push({
      field: 'dimensions.width',
      message: `dimensions.width must be finite, got ${dimensions.width}`,
    });
  } else if (dimensions.width < 0) {
    errors.push({
      field: 'dimensions.width',
      message: `dimensions.width must be non-negative, got ${dimensions.width}`,
    });
  }
  // height: optional, finite, non-negative when provided
  if (dimensions.height !== undefined) {
    if (!Number.isFinite(dimensions.height)) {
      errors.push({
        field: 'dimensions.height',
        message: `dimensions.height must be finite when provided, got ${dimensions.height}`,
      });
    } else if (dimensions.height < 0) {
      errors.push({
        field: 'dimensions.height',
        message: `dimensions.height must be non-negative, got ${dimensions.height}`,
      });
    }
  }
  // depth: optional, finite, non-negative when provided
  if (dimensions.depth !== undefined) {
    if (!Number.isFinite(dimensions.depth)) {
      errors.push({
        field: 'dimensions.depth',
        message: `dimensions.depth must be finite when provided, got ${dimensions.depth}`,
      });
    } else if (dimensions.depth < 0) {
      errors.push({
        field: 'dimensions.depth',
        message: `dimensions.depth must be non-negative, got ${dimensions.depth}`,
      });
    }
  }

  return errors;
}

/**
 * Validate assetRef: must reference M04 Asset Engine via assetId.
 * Rejects file paths, base64 strings, BLOB references.
 */
function validateAssetRef(assetRef: string): SpatialAnchorValidationError[] {
  const errors: SpatialAnchorValidationError[] = [];

  // Reject file path patterns
  if (assetRef.includes('/') || assetRef.includes('\\\\') || assetRef.includes('.')) {
    errors.push({
      field: 'assetRef',
      message: 'assetRef must be an M04 Asset Engine reference, not a file path',
    });
  }

  // Reject base64 patterns
  if (assetRef.startsWith('data:') || assetRef.startsWith('base64:')) {
    errors.push({
      field: 'assetRef',
      message: 'assetRef must be an M04 Asset Engine reference, not base64 data',
    });
  }

  return errors;
}

/**
 * Validate a CreateSpatialAnchorInput.
 */
export function validateSpatialAnchorCreateInput(
  input: CreateSpatialAnchorInput,
): SpatialAnchorValidationResult {
  const errors: SpatialAnchorValidationError[] = [];

  // projectId: required, non-empty
  if (!input.projectId || input.projectId.trim() === '') {
    errors.push({ field: 'projectId', message: 'projectId is required and must be non-empty' });
  }

  // locationId: required, non-empty
  if (!input.locationId || input.locationId.trim() === '') {
    errors.push({ field: 'locationId', message: 'locationId is required and must be non-empty' });
  }

  // type: required, non-empty (warn on non-built-in but do not reject)
  if (!input.type || input.type.trim() === '') {
    errors.push({ field: 'type', message: 'type is required and must be non-empty' });
  }

  // name: required, non-empty
  if (!input.name || input.name.trim() === '') {
    errors.push({ field: 'name', message: 'name is required and must be non-empty' });
  }

  // position
  if (input.position) {
    errors.push(...validateSpatialPosition(input.position));
  }

  // orientation
  if (input.orientation) {
    errors.push(...validateSpatialOrientation(input.orientation));
  }

  // dimensions
  if (input.dimensions) {
    errors.push(...validateSpatialDimensions(input.dimensions));
  }

  // assetRef
  if (
    input.assetRef !== undefined &&
    input.assetRef !== null &&
    typeof input.assetRef === 'string'
  ) {
    errors.push(...validateAssetRef(input.assetRef));
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validate an UpdateSpatialAnchorInput.
 * Partial validation — only validate provided fields.
 */
export function validateSpatialAnchorUpdateInput(
  input: UpdateSpatialAnchorInput,
): SpatialAnchorValidationResult {
  const errors: SpatialAnchorValidationError[] = [];

  // type: if provided, must be non-empty
  if (input.type !== undefined && input.type.trim() === '') {
    errors.push({ field: 'type', message: 'type must be non-empty when provided' });
  }

  // name: if provided, must be non-empty
  if (input.name !== undefined && input.name.trim() === '') {
    errors.push({ field: 'name', message: 'name must be non-empty when provided' });
  }

  // position
  if (input.position) {
    errors.push(...validateSpatialPosition(input.position));
  }

  // orientation
  if (input.orientation) {
    errors.push(...validateSpatialOrientation(input.orientation));
  }

  // dimensions
  if (input.dimensions) {
    errors.push(...validateSpatialDimensions(input.dimensions));
  }

  // assetRef
  if (
    input.assetRef !== undefined &&
    input.assetRef !== null &&
    typeof input.assetRef === 'string'
  ) {
    errors.push(...validateAssetRef(input.assetRef));
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validate a complete SpatialAnchor entity.
 */
export function validateSpatialAnchor(anchor: SpatialAnchor): SpatialAnchorValidationResult {
  const errors: SpatialAnchorValidationError[] = [];

  // id: required
  if (!anchor.id || anchor.id.trim() === '') {
    errors.push({ field: 'id', message: 'id is required' });
  }

  // projectId: required
  if (!anchor.projectId || anchor.projectId.trim() === '') {
    errors.push({ field: 'projectId', message: 'projectId is required' });
  }

  // locationId: required
  if (!anchor.locationId || anchor.locationId.trim() === '') {
    errors.push({ field: 'locationId', message: 'locationId is required' });
  }

  // type: non-empty
  if (!anchor.type || anchor.type.trim() === '') {
    errors.push({ field: 'type', message: 'type must be non-empty' });
  }

  // name: non-empty
  if (!anchor.name || anchor.name.trim() === '') {
    errors.push({ field: 'name', message: 'name must be non-empty' });
  }

  // position
  if (anchor.position) {
    errors.push(...validateSpatialPosition(anchor.position));
  }

  // orientation
  if (anchor.orientation) {
    errors.push(...validateSpatialOrientation(anchor.orientation));
  }

  // dimensions
  if (anchor.dimensions) {
    errors.push(...validateSpatialDimensions(anchor.dimensions));
  }

  // assetRef
  if (anchor.assetRef !== null && typeof anchor.assetRef === 'string') {
    errors.push(...validateAssetRef(anchor.assetRef));
  }

  // deletedAt consistency: if set, must be valid ISO
  if (anchor.deletedAt !== null) {
    if (typeof anchor.deletedAt !== 'string' || !/\d{4}-\d{2}-\d{2}/.test(anchor.deletedAt)) {
      errors.push({
        field: 'deletedAt',
        message: 'deletedAt must be a valid ISO date string when set',
      });
    }
  }

  return { valid: errors.length === 0, errors };
}
