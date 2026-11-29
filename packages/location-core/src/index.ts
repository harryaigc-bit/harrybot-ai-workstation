/**
 * @hairuibo/location-core
 *
 * Location Engine for Hairuibo AI Workstation — M08-A18/A34 Domain Contract.
 * Schema, validator, type definitions, and project lifecycle contributors
 * for Project Location entities.
 *
 * BOUNDARY: Schema/Contract/Validator + Project Lifecycle Contributors.
 * No repository, no service (those live in @hairuibo/database).
 */

// ---- Types (re-export from @hairuibo/shared-types) ----

export type {
  Location,
  LocationType,
  IndoorOutdoorType,
  LocationDimensions,
  LocationScaleMetadata,
  LocationVisualTrait,
  LocationBaseEnvironment,
  CoverAssetRef,
  LocationArchiveStatus,
  LocationContext,
  LocationDeleteGuardResult,
  LocationDeleteGuardReference,
  CreateLocationInput,
  UpdateLocationInput,
  SceneEnvironmentState,
  SpatialAnchor,
  BlockingPreset,
} from '@hairuibo/shared-types';

// ---- Constants (re-export from @hairuibo/shared-types) ----

export {
  LOCATION_TYPES,
  INDOOR_OUTDOOR_TYPES,
  LOCATION_ARCHIVE_STATUSES,
  LOCATION_OPERATION_TYPES,
  LOCATION_ASSET_ROLES,
} from '@hairuibo/shared-types';

export type { LocationAssetRole, LocationOperationType } from '@hairuibo/shared-types';

// ---- Schema Contract (A18) ----

export {
  BUILTIN_LOCATION_TYPES,
  BUILTIN_INDOOR_OUTDOOR_TYPES,
  DEFAULT_CREATE_LOCATION,
  isBuiltInLocationType,
  isBuiltInIndoorOutdoorType,
  createLocationFromInput,
} from './schema/project-location-schema';

// ---- Validator (A18) ----

export {
  isFiniteNonNegative,
  validateDimensions,
  validateScaleMetadata,
  validateVisualTrait,
  validateBaseEnvironment,
  validateCoverAssetRef,
  validateCreateInput,
  validateUpdateInput,
  validateLocation,
} from './validator/location-validator';

export type { ValidationError, ValidationResult } from './validator/location-validator';

// A22 SpatialAnchor types (re-export from shared-types)
export type {
  SpatialAnchorType,
  SpatialPosition,
  SpatialOrientation,
  SpatialDimensions,
  CreateSpatialAnchorInput,
  UpdateSpatialAnchorInput,
} from '@hairuibo/shared-types';
export { SPATIAL_ANCHOR_TYPES } from '@hairuibo/shared-types';

// A22 SpatialAnchor schema
export {
  isBuiltInSpatialAnchorType,
  DEFAULT_CREATE_SPATIAL_ANCHOR,
  createSpatialAnchorFromInput,
} from './schema/spatial-anchor-schema';

// A22 SpatialAnchor validator
export {
  validateSpatialAnchorCreateInput,
  validateSpatialAnchorUpdateInput,
  validateSpatialAnchor,
} from './validator/spatial-anchor-validator';
export type {
  SpatialAnchorValidationError,
  SpatialAnchorValidationResult,
} from './validator/spatial-anchor-validator';

// A34: Location Project Lifecycle Contributors
export {
  LocationCloneContributor,
  LocationBackupContributor,
  LocationRestoreContributor,
  LocationExportContributor,
  LocationImportContributor,
  verifyLocationForeignKeyIntegrity,
  registerLocationContributors,
} from './location-project-lifecycle-contributor';

export type {
  LocationInventoryManifest,
  LocationIdRemapMap,
} from './location-project-lifecycle-contributor';
