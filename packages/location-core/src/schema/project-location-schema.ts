/**
 * Project Location Schema — M08-A18 Domain Contract
 *
 * Defines the stable schema contract for Project Location entities.
 * This module provides:
 * - Default values for new Location creation
 * - Built-in LocationType and IndoorOutdoorType values
 * - Schema structural constraints (documented, enforced by validator)
 *
 * BOUNDARY: Schema/Contract ONLY. No database, no repository, no service.
 */

import type {
  Location,
  LocationType,
  IndoorOutdoorType,
  CreateLocationInput,
} from '@hairuibo/shared-types';

/** Built-in LocationType values — extensible, not locked */
export const BUILTIN_LOCATION_TYPES: readonly LocationType[] = [
  'INTERIOR',
  'EXTERIOR',
  'MIXED',
  'UNDEFINED',
];

/** Built-in IndoorOutdoorType values — extensible, not locked */
export const BUILTIN_INDOOR_OUTDOOR_TYPES: readonly IndoorOutdoorType[] = [
  'INDOOR',
  'OUTDOOR',
  'BOTH',
  'UNDEFINED',
];

/** Default values for CreateLocationInput */
export const DEFAULT_CREATE_LOCATION: Readonly<Required<CreateLocationInput>> = {
  projectId: '',
  name: '',
  type: 'UNDEFINED',
  indoorOutdoor: 'UNDEFINED',
  description: null,
  architectureSummary: null,
  dimensions: null,
  scaleMetadata: null,
  visualTraits: [],
  baseEnvironment: null,
  coverAssetRef: null,
  sortOrder: 0,
  spatialAreaId: null,
};

/**
 * Check if a LocationType is a built-in value.
 * Extensible: custom values are valid even if not built-in.
 */
export function isBuiltInLocationType(type: string): type is LocationType {
  return BUILTIN_LOCATION_TYPES.includes(type);
}

/**
 * Check if an IndoorOutdoorType is a built-in value.
 * Extensible: custom values are valid even if not built-in.
 */
export function isBuiltInIndoorOutdoorType(type: string): type is IndoorOutdoorType {
  return BUILTIN_INDOOR_OUTDOOR_TYPES.includes(type);
}

/**
 * Create a Location entity from input with defaults applied.
 * Used by repository (A20) — provided here as contract reference.
 */
export function createLocationFromInput(
  input: CreateLocationInput,
  id: string,
  now: string,
): Location {
  return {
    id,
    projectId: input.projectId,
    name: input.name,
    type: input.type ?? DEFAULT_CREATE_LOCATION.type,
    indoorOutdoor: input.indoorOutdoor ?? DEFAULT_CREATE_LOCATION.indoorOutdoor,
    description: input.description ?? DEFAULT_CREATE_LOCATION.description,
    architectureSummary: input.architectureSummary ?? DEFAULT_CREATE_LOCATION.architectureSummary,
    dimensions: input.dimensions ?? DEFAULT_CREATE_LOCATION.dimensions,
    scaleMetadata: input.scaleMetadata ?? DEFAULT_CREATE_LOCATION.scaleMetadata,
    visualTraits: input.visualTraits ?? DEFAULT_CREATE_LOCATION.visualTraits,
    baseEnvironment: input.baseEnvironment ?? DEFAULT_CREATE_LOCATION.baseEnvironment,
    coverAssetRef: input.coverAssetRef ?? DEFAULT_CREATE_LOCATION.coverAssetRef,
    archiveStatus: 'ACTIVE',
    archivedAt: null,
    sortOrder: input.sortOrder ?? DEFAULT_CREATE_LOCATION.sortOrder,
    spatialAreaId: input.spatialAreaId ?? null,
    createdAt: now,
    updatedAt: now,
  };
}
