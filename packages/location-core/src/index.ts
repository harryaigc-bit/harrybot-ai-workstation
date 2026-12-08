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
export {
  LOCATION_TYPES,
  INDOOR_OUTDOOR_TYPES,
  LOCATION_ARCHIVE_STATUSES,
  LOCATION_OPERATION_TYPES,
  LOCATION_ASSET_ROLES,
} from '@hairuibo/shared-types';
export type { LocationAssetRole, LocationOperationType } from '@hairuibo/shared-types';
export {
  BUILTIN_LOCATION_TYPES,
  BUILTIN_INDOOR_OUTDOOR_TYPES,
  DEFAULT_CREATE_LOCATION,
  isBuiltInLocationType,
  isBuiltInIndoorOutdoorType,
  createLocationFromInput,
} from './schema/project-location-schema';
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
export type {
  SpatialAnchorType,
  SpatialPosition,
  SpatialOrientation,
  SpatialDimensions,
  CreateSpatialAnchorInput,
  UpdateSpatialAnchorInput,
} from '@hairuibo/shared-types';
export { SPATIAL_ANCHOR_TYPES } from '@hairuibo/shared-types';
export {
  validateSpatialAnchorCreateInput,
  validateSpatialAnchorUpdateInput,
  validateSpatialAnchor,
} from './validator/spatial-anchor-validator';
export type {
  SpatialAnchorValidationError,
  SpatialAnchorValidationResult,
} from './validator/spatial-anchor-validator';
