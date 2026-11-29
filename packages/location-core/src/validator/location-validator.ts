/**
 * Location Schema Validator — M08-A18 Domain Contract
 *
 * Validates Location schema constraints:
 * - name: non-empty string
 * - projectId: non-empty string
 * - dimensions: finite, non-negative numbers
 * - scaleMetadata: finite, non-negative numbers (when provided)
 * - visualTraits: structured objects (not single mega-prompt string)
 * - coverAssetRef: M04 Asset Engine reference (no file path/base64/BLOB)
 * - baseEnvironment: stable baseline only (no weather/timeOfDay)
 * - archiveStatus: must be valid LocationArchiveStatus
 *
 * BOUNDARY: Validation ONLY. No database, no repository, no service.
 */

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

/** Validation error with field path and message */
export interface ValidationError {
  readonly field: string;
  readonly message: string;
}

/** Result of validating a Location or input */
export interface ValidationResult {
  readonly valid: boolean;
  readonly errors: readonly ValidationError[];
}

/**
 * Check if a number is finite and non-negative.
 * Rejects NaN, Infinity, -Infinity, and negative numbers.
 */
export function isFiniteNonNegative(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

/**
 * Validate LocationDimensions: all fields must be finite and non-negative.
 */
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

/**
 * Validate LocationScaleMetadata: all provided numeric fields must be finite and non-negative.
 */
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

/**
 * Validate LocationVisualTrait: must be structured with category and value.
 * Rejects single mega-prompt string patterns.
 */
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

/**
 * Validate LocationBaseEnvironment: must contain only stable baseline properties.
 * Rejects transient fields (weather, timeOfDay, season).
 */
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

/**
 * Validate CoverAssetRef: must reference M04 Asset Engine via assetId.
 * Rejects file paths, base64 strings, BLOB references.
 */
export function validateCoverAssetRef(ref: CoverAssetRef): ValidationError[] {
  const errors: ValidationError[] = [];

  if (ref.assetId !== null) {
    if (typeof ref.assetId !== 'string' || ref.assetId.trim() === '') {
      errors.push({
        field: 'coverAssetRef.assetId',
        message: 'coverAssetRef.assetId must be a non-empty string or null',
      });
    }

    // Reject file path patterns
    if (
      typeof ref.assetId === 'string' &&
      (ref.assetId.includes('/') || ref.assetId.includes('\\') || ref.assetId.includes('.'))
    ) {
      errors.push({
        field: 'coverAssetRef.assetId',
        message: 'coverAssetRef.assetId must be an M04 Asset Engine reference, not a file path',
      });
    }

    // Reject base64 patterns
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

/**
 * Validate a CreateLocationInput.
 */
export function validateCreateInput(input: CreateLocationInput): ValidationResult {
  const errors: ValidationError[] = [];

  // projectId: required, non-empty
  if (!input.projectId || input.projectId.trim() === '') {
    errors.push({
      field: 'projectId',
      message: 'projectId is required and must be non-empty',
    });
  }

  // name: required, non-empty
  if (!input.name || input.name.trim() === '') {
    errors.push({
      field: 'name',
      message: 'name is required and must be non-empty',
    });
  }

  // dimensions
  if (input.dimensions) {
    errors.push(...validateDimensions(input.dimensions));
  }

  // scaleMetadata
  if (input.scaleMetadata) {
    errors.push(...validateScaleMetadata(input.scaleMetadata));
  }

  // visualTraits
  if (input.visualTraits) {
    for (let i = 0; i < input.visualTraits.length; i++) {
      const trait = input.visualTraits[i];
      if (trait) errors.push(...validateVisualTrait(trait, i));
    }
  }

  // baseEnvironment
  if (input.baseEnvironment) {
    errors.push(...validateBaseEnvironment(input.baseEnvironment));
  }

  // coverAssetRef
  if (input.coverAssetRef) {
    errors.push(...validateCoverAssetRef(input.coverAssetRef));
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validate an UpdateLocationInput.
 * Partial validation — only validate provided fields.
 */
export function validateUpdateInput(input: UpdateLocationInput): ValidationResult {
  const errors: ValidationError[] = [];

  // name: if provided, must be non-empty
  if (input.name !== undefined && input.name.trim() === '') {
    errors.push({
      field: 'name',
      message: 'name must be non-empty when provided',
    });
  }

  // dimensions
  if (input.dimensions) {
    errors.push(...validateDimensions(input.dimensions));
  }

  // scaleMetadata
  if (input.scaleMetadata) {
    errors.push(...validateScaleMetadata(input.scaleMetadata));
  }

  // visualTraits
  if (input.visualTraits) {
    for (let i = 0; i < input.visualTraits.length; i++) {
      const trait = input.visualTraits[i];
      if (trait) errors.push(...validateVisualTrait(trait, i));
    }
  }

  // baseEnvironment
  if (input.baseEnvironment) {
    errors.push(...validateBaseEnvironment(input.baseEnvironment));
  }

  // coverAssetRef
  if (input.coverAssetRef) {
    errors.push(...validateCoverAssetRef(input.coverAssetRef));
  }

  // archiveStatus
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

/**
 * Validate a complete Location entity.
 */
export function validateLocation(location: Location): ValidationResult {
  const errors: ValidationError[] = [];

  // id: required
  if (!location.id || location.id.trim() === '') {
    errors.push({ field: 'id', message: 'id is required' });
  }

  // projectId: required
  if (!location.projectId || location.projectId.trim() === '') {
    errors.push({
      field: 'projectId',
      message: 'projectId is required',
    });
  }

  // name: non-empty
  if (!location.name || location.name.trim() === '') {
    errors.push({
      field: 'name',
      message: 'name must be non-empty',
    });
  }

  // archiveStatus: must be valid
  if (!(LOCATION_ARCHIVE_STATUSES as readonly string[]).includes(location.archiveStatus)) {
    errors.push({
      field: 'archiveStatus',
      message: `archiveStatus must be one of ${LOCATION_ARCHIVE_STATUSES.join(', ')}`,
    });
  }

  // archivedAt: must be set when ARCHIVED
  if (location.archiveStatus === 'ARCHIVED' && !location.archivedAt) {
    errors.push({
      field: 'archivedAt',
      message: 'archivedAt must be set when archiveStatus is ARCHIVED',
    });
  }

  // archivedAt: must be null when ACTIVE
  if (location.archiveStatus === 'ACTIVE' && location.archivedAt !== null) {
    errors.push({
      field: 'archivedAt',
      message: 'archivedAt must be null when archiveStatus is ACTIVE',
    });
  }

  // dimensions
  if (location.dimensions) {
    errors.push(...validateDimensions(location.dimensions));
  }

  // scaleMetadata
  if (location.scaleMetadata) {
    errors.push(...validateScaleMetadata(location.scaleMetadata));
  }

  // visualTraits
  for (let i = 0; i < location.visualTraits.length; i++) {
    const trait = location.visualTraits[i];
    if (trait) errors.push(...validateVisualTrait(trait, i));
  }

  // baseEnvironment
  if (location.baseEnvironment) {
    errors.push(...validateBaseEnvironment(location.baseEnvironment));
  }

  // coverAssetRef
  if (location.coverAssetRef) {
    errors.push(...validateCoverAssetRef(location.coverAssetRef));
  }

  return { valid: errors.length === 0, errors };
}
