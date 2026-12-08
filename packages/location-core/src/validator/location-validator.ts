import type {
  Location,
  LocationDimensions,
  LocationScaleMetadata,
  LocationVisualTrait,
  LocationBaseEnvironment,
  CoverAssetRef,
  CreateLocationInput,
  UpdateLocationInput,
} from '@hairuibo/shared-types';
import { LOCATION_ARCHIVE_STATUSES } from '@hairuibo/shared-types';
export interface ValidationError {
  readonly field: string;
  readonly message: string;
}
export interface ValidationResult {
  readonly valid: boolean;
  readonly errors: readonly ValidationError[];
}
export function isFiniteNonNegative(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}
export function validateDimensions(dimensions: LocationDimensions): ValidationError[] {
  const errors: ValidationError[] = [];
  const fields: readonly (keyof LocationDimensions)[] = ['width', 'height', 'depth'];
  for (const field of fields) {
    const value = dimensions[field];
    if (!Number.isFinite(value)) {
      errors.push({
        field: `dimensions.${field}`,
        message: `dimensions.${field} must be finite, got ${value}`,
      });
    } else if (value < 0) {
      errors.push({
        field: `dimensions.${field}`,
        message: `dimensions.${field} must be non-negative, got ${value}`,
      });
    }
  }
  return errors;
}
export function validateScaleMetadata(metadata: LocationScaleMetadata): ValidationError[] {
  const errors: ValidationError[] = [];
  const fields: readonly (keyof LocationScaleMetadata)[] = [
    'approximateArea',
    'capacity',
    'floors',
  ];
  for (const field of fields) {
    const value = metadata[field];
    if (value !== undefined) {
      if (!Number.isFinite(value)) {
        errors.push({
          field: `scaleMetadata.${field}`,
          message: `scaleMetadata.${field} must be finite, got ${value}`,
        });
      } else if (value < 0) {
        errors.push({
          field: `scaleMetadata.${field}`,
          message: `scaleMetadata.${field} must be non-negative, got ${value}`,
        });
      }
    }
  }
  return errors;
}
export function validateVisualTrait(trait: LocationVisualTrait, index: number): ValidationError[] {
  const errors: ValidationError[] = [];
  const prefix = `visualTraits[${index}]`;
  if (!trait.category || typeof trait.category !== 'string' || trait.category.trim() === '') {
    errors.push({
      field: `${prefix}.category`,
      message: 'visualTrait.category must be a non-empty string',
    });
  }
  if (!trait.value || typeof trait.value !== 'string' || trait.value.trim() === '') {
    errors.push({
      field: `${prefix}.value`,
      message: 'visualTrait.value must be a non-empty string',
    });
  }
  if (trait.priority !== undefined && !Number.isFinite(trait.priority)) {
    errors.push({
      field: `${prefix}.priority`,
      message: `visualTrait.priority must be finite, got ${trait.priority}`,
    });
  }
  return errors;
}
export function validateBaseEnvironment(env: LocationBaseEnvironment): ValidationError[] {
  const errors: ValidationError[] = [];
  const transientFields = ['weather', 'timeOfDay', 'season', 'time'] as const;
  if (env.customProperties) {
    for (const transient of transientFields) {
      if (transient in env.customProperties) {
        errors.push({
          field: `baseEnvironment.customProperties.${transient}`,
          message: `baseEnvironment must not contain transient field "${transient}" — use SceneEnvironmentState (A21) instead`,
        });
      }
    }
  }
  return errors;
}
export function validateCoverAssetRef(ref: CoverAssetRef): ValidationError[] {
  const errors: ValidationError[] = [];
  if (ref.assetId !== null) {
    if (typeof ref.assetId !== 'string' || ref.assetId.trim() === '') {
      errors.push({
        field: 'coverAssetRef.assetId',
        message: 'coverAssetRef.assetId must be a non-empty string or null',
      });
    }
    if (
      typeof ref.assetId === 'string' &&
      (ref.assetId.includes('/') || ref.assetId.includes('\\') || ref.assetId.includes('.'))
    ) {
      errors.push({
        field: 'coverAssetRef.assetId',
        message: 'coverAssetRef.assetId must be an M04 Asset Engine reference, not a file path',
      });
    }
    if (
      typeof ref.assetId === 'string' &&
      (ref.assetId.startsWith('data:') || ref.assetId.startsWith('base64:'))
    ) {
      errors.push({
        field: 'coverAssetRef.assetId',
        message: 'coverAssetRef.assetId must be an M04 Asset Engine reference, not base64 data',
      });
    }
  }
  if (ref.assetVersionId !== undefined && ref.assetVersionId !== null) {
    if (typeof ref.assetVersionId !== 'string' || ref.assetVersionId.trim() === '') {
      errors.push({
        field: 'coverAssetRef.assetVersionId',
        message: 'coverAssetRef.assetVersionId must be a non-empty string when provided',
      });
    }
  }
  return errors;
}
export function validateCreateInput(input: CreateLocationInput): ValidationResult {
  const errors: ValidationError[] = [];
  if (!input.projectId || input.projectId.trim() === '') {
    errors.push({
      field: 'projectId',
      message: 'projectId is required and must be non-empty',
    });
  }
  if (!input.name || input.name.trim() === '') {
    errors.push({
      field: 'name',
      message: 'name is required and must be non-empty',
    });
  }
  if (input.dimensions) {
    errors.push(...validateDimensions(input.dimensions));
  }
  if (input.scaleMetadata) {
    errors.push(...validateScaleMetadata(input.scaleMetadata));
  }
  if (input.visualTraits) {
    for (let i = 0; i < input.visualTraits.length; i++) {
      const trait = input.visualTraits[i];
      if (trait) errors.push(...validateVisualTrait(trait, i));
    }
  }
  if (input.baseEnvironment) {
    errors.push(...validateBaseEnvironment(input.baseEnvironment));
  }
  if (input.coverAssetRef) {
    errors.push(...validateCoverAssetRef(input.coverAssetRef));
  }
  return { valid: errors.length === 0, errors };
}
export function validateUpdateInput(input: UpdateLocationInput): ValidationResult {
  const errors: ValidationError[] = [];
  if (input.name !== undefined && input.name.trim() === '') {
    errors.push({
      field: 'name',
      message: 'name must be non-empty when provided',
    });
  }
  if (input.dimensions) {
    errors.push(...validateDimensions(input.dimensions));
  }
  if (input.scaleMetadata) {
    errors.push(...validateScaleMetadata(input.scaleMetadata));
  }
  if (input.visualTraits) {
    for (let i = 0; i < input.visualTraits.length; i++) {
      const trait = input.visualTraits[i];
      if (trait) errors.push(...validateVisualTrait(trait, i));
    }
  }
  if (input.baseEnvironment) {
    errors.push(...validateBaseEnvironment(input.baseEnvironment));
  }
  if (input.coverAssetRef) {
    errors.push(...validateCoverAssetRef(input.coverAssetRef));
  }
  if (
    input.archiveStatus !== undefined &&
    !(LOCATION_ARCHIVE_STATUSES as readonly string[]).includes(input.archiveStatus)
  ) {
    errors.push({
      field: 'archiveStatus',
      message: `archiveStatus must be one of ${LOCATION_ARCHIVE_STATUSES.join(', ')}, got "${input.archiveStatus}"`,
    });
  }
  return { valid: errors.length === 0, errors };
}
export function validateLocation(location: Location): ValidationResult {
  const errors: ValidationError[] = [];
  if (!location.id || location.id.trim() === '') {
    errors.push({ field: 'id', message: 'id is required' });
  }
  if (!location.projectId || location.projectId.trim() === '') {
    errors.push({
      field: 'projectId',
      message: 'projectId is required',
    });
  }
  if (!location.name || location.name.trim() === '') {
    errors.push({
      field: 'name',
      message: 'name must be non-empty',
    });
  }
  if (!(LOCATION_ARCHIVE_STATUSES as readonly string[]).includes(location.archiveStatus)) {
    errors.push({
      field: 'archiveStatus',
      message: `archiveStatus must be one of ${LOCATION_ARCHIVE_STATUSES.join(', ')}`,
    });
  }
  if (location.archiveStatus === 'ARCHIVED' && !location.archivedAt) {
    errors.push({
      field: 'archivedAt',
      message: 'archivedAt must be set when archiveStatus is ARCHIVED',
    });
  }
  if (location.archiveStatus === 'ACTIVE' && location.archivedAt !== null) {
    errors.push({
      field: 'archivedAt',
      message: 'archivedAt must be null when archiveStatus is ACTIVE',
    });
  }
  if (location.dimensions) {
    errors.push(...validateDimensions(location.dimensions));
  }
  if (location.scaleMetadata) {
    errors.push(...validateScaleMetadata(location.scaleMetadata));
  }
  for (let i = 0; i < location.visualTraits.length; i++) {
    const trait = location.visualTraits[i];
    if (trait) errors.push(...validateVisualTrait(trait, i));
  }
  if (location.baseEnvironment) {
    errors.push(...validateBaseEnvironment(location.baseEnvironment));
  }
  if (location.coverAssetRef) {
    errors.push(...validateCoverAssetRef(location.coverAssetRef));
  }
  return { valid: errors.length === 0, errors };
}
