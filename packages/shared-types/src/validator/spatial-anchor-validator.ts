import type {
  SpatialAnchor,
  SpatialPosition,
  SpatialOrientation,
  SpatialDimensions,
  CreateSpatialAnchorInput,
  UpdateSpatialAnchorInput,
} from '../index';
export interface SpatialAnchorValidationError {
  readonly field: string;
  readonly message: string;
}
export interface SpatialAnchorValidationResult {
  readonly valid: boolean;
  readonly errors: readonly SpatialAnchorValidationError[];
}
export function validateSpatialPosition(position: SpatialPosition): SpatialAnchorValidationError[] {
  const errors: SpatialAnchorValidationError[] = [];
  if (!Number.isFinite(position.x)) {
    errors.push({ field: 'position.x', message: `position.x must be finite, got ${position.x}` });
  }
  if (!Number.isFinite(position.y)) {
    errors.push({ field: 'position.y', message: `position.y must be finite, got ${position.y}` });
  }
  if (position.z !== undefined && !Number.isFinite(position.z)) {
    errors.push({
      field: 'position.z',
      message: `position.z must be finite when provided, got ${position.z}`,
    });
  }
  return errors;
}
export function validateSpatialOrientation(
  orientation: SpatialOrientation,
): SpatialAnchorValidationError[] {
  const errors: SpatialAnchorValidationError[] = [];
  if (!Number.isFinite(orientation.yaw)) {
    errors.push({
      field: 'orientation.yaw',
      message: `orientation.yaw must be finite, got ${orientation.yaw}`,
    });
  }
  if (orientation.pitch !== undefined && !Number.isFinite(orientation.pitch)) {
    errors.push({
      field: 'orientation.pitch',
      message: `orientation.pitch must be finite when provided, got ${orientation.pitch}`,
    });
  }
  if (orientation.roll !== undefined && !Number.isFinite(orientation.roll)) {
    errors.push({
      field: 'orientation.roll',
      message: `orientation.roll must be finite when provided, got ${orientation.roll}`,
    });
  }
  return errors;
}
export function validateSpatialDimensions(
  dimensions: SpatialDimensions,
): SpatialAnchorValidationError[] {
  const errors: SpatialAnchorValidationError[] = [];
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
function validateAssetRef(assetRef: string): SpatialAnchorValidationError[] {
  const errors: SpatialAnchorValidationError[] = [];
  if (assetRef.includes('/') || assetRef.includes('\\\\') || assetRef.includes('.')) {
    errors.push({
      field: 'assetRef',
      message: 'assetRef must be an M04 Asset Engine reference, not a file path',
    });
  }
  if (assetRef.startsWith('data:') || assetRef.startsWith('base64:')) {
    errors.push({
      field: 'assetRef',
      message: 'assetRef must be an M04 Asset Engine reference, not base64 data',
    });
  }
  return errors;
}
export function validateSpatialAnchorCreateInput(
  input: CreateSpatialAnchorInput,
): SpatialAnchorValidationResult {
  const errors: SpatialAnchorValidationError[] = [];
  if (!input.projectId || input.projectId.trim() === '') {
    errors.push({ field: 'projectId', message: 'projectId is required and must be non-empty' });
  }
  if (!input.locationId || input.locationId.trim() === '') {
    errors.push({ field: 'locationId', message: 'locationId is required and must be non-empty' });
  }
  if (!input.type || input.type.trim() === '') {
    errors.push({ field: 'type', message: 'type is required and must be non-empty' });
  }
  if (!input.name || input.name.trim() === '') {
    errors.push({ field: 'name', message: 'name is required and must be non-empty' });
  }
  if (input.position) {
    errors.push(...validateSpatialPosition(input.position));
  }
  if (input.orientation) {
    errors.push(...validateSpatialOrientation(input.orientation));
  }
  if (input.dimensions) {
    errors.push(...validateSpatialDimensions(input.dimensions));
  }
  if (
    input.assetRef !== undefined &&
    input.assetRef !== null &&
    typeof input.assetRef === 'string'
  ) {
    errors.push(...validateAssetRef(input.assetRef));
  }
  return { valid: errors.length === 0, errors };
}
export function validateSpatialAnchorUpdateInput(
  input: UpdateSpatialAnchorInput,
): SpatialAnchorValidationResult {
  const errors: SpatialAnchorValidationError[] = [];
  if (input.type !== undefined && input.type.trim() === '') {
    errors.push({ field: 'type', message: 'type must be non-empty when provided' });
  }
  if (input.name !== undefined && input.name.trim() === '') {
    errors.push({ field: 'name', message: 'name must be non-empty when provided' });
  }
  if (input.position) {
    errors.push(...validateSpatialPosition(input.position));
  }
  if (input.orientation) {
    errors.push(...validateSpatialOrientation(input.orientation));
  }
  if (input.dimensions) {
    errors.push(...validateSpatialDimensions(input.dimensions));
  }
  if (
    input.assetRef !== undefined &&
    input.assetRef !== null &&
    typeof input.assetRef === 'string'
  ) {
    errors.push(...validateAssetRef(input.assetRef));
  }
  return { valid: errors.length === 0, errors };
}
export function validateSpatialAnchor(anchor: SpatialAnchor): SpatialAnchorValidationResult {
  const errors: SpatialAnchorValidationError[] = [];
  if (!anchor.id || anchor.id.trim() === '') {
    errors.push({ field: 'id', message: 'id is required' });
  }
  if (!anchor.projectId || anchor.projectId.trim() === '') {
    errors.push({ field: 'projectId', message: 'projectId is required' });
  }
  if (!anchor.locationId || anchor.locationId.trim() === '') {
    errors.push({ field: 'locationId', message: 'locationId is required' });
  }
  if (!anchor.type || anchor.type.trim() === '') {
    errors.push({ field: 'type', message: 'type must be non-empty' });
  }
  if (!anchor.name || anchor.name.trim() === '') {
    errors.push({ field: 'name', message: 'name must be non-empty' });
  }
  if (anchor.position) {
    errors.push(...validateSpatialPosition(anchor.position));
  }
  if (anchor.orientation) {
    errors.push(...validateSpatialOrientation(anchor.orientation));
  }
  if (anchor.dimensions) {
    errors.push(...validateSpatialDimensions(anchor.dimensions));
  }
  if (anchor.assetRef !== null && typeof anchor.assetRef === 'string') {
    errors.push(...validateAssetRef(anchor.assetRef));
  }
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
