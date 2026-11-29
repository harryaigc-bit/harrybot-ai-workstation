/**
 * Place Schema — M08-B09 Domain Contract
 *
 * Defines the stable schema contract for Place entities.
 * Place is a named, positioned feature on a WorldMap.
 *
 * BOUNDARY: Schema/Contract ONLY. No database, no repository, no service.
 */

import type {
  Place,
  PlaceType,
  LocationProvenance,
  CreatePlaceInput,
  UpdatePlaceInput,
  SpatialPosition,
} from '@hairuibo/shared-types';
import { PLACE_TYPES, LOCATION_PROVENANCES } from '@hairuibo/shared-types';

// ---- Built-in type constants ----

/** Built-in PlaceType values — extensible, not locked */
export const BUILTIN_PLACE_TYPES: readonly PlaceType[] = [...PLACE_TYPES];

/** Check if a value is a built-in place type */
export function isBuiltInPlaceType(value: string): value is PlaceType {
  return BUILTIN_PLACE_TYPES.includes(value as PlaceType);
}

/** Built-in LocationProvenance values */
export const BUILTIN_LOCATION_PROVENANCES: readonly LocationProvenance[] = [
  ...LOCATION_PROVENANCES,
];

/** Check if a value is a built-in location provenance */
export function isBuiltInLocationProvenance(value: string): value is LocationProvenance {
  return BUILTIN_LOCATION_PROVENANCES.includes(value as LocationProvenance);
}

// ---- Default values ----

/** Default values for CreatePlaceInput */
export const DEFAULT_CREATE_PLACE: Readonly<Required<CreatePlaceInput>> = {
  projectId: '',
  worldMapId: '',
  regionId: null,
  name: '',
  type: 'CUSTOM',
  description: null,
  position: null,
  locationId: null,
  locationProvenance: null,
  terrainId: null,
  terrainRegionId: null,
  metadata: null,
  sortOrder: 0,
};

/** Create a Place from input, applying defaults */
export function createPlaceFromInput(
  input: CreatePlaceInput,
  id: string,
  now: string,
): Omit<Place, 'deletedAt'> {
  return {
    id,
    projectId: input.projectId,
    worldMapId: input.worldMapId,
    regionId: input.regionId ?? DEFAULT_CREATE_PLACE.regionId,
    name: input.name,
    type: input.type ?? DEFAULT_CREATE_PLACE.type,
    description: input.description ?? DEFAULT_CREATE_PLACE.description,
    position: input.position ?? DEFAULT_CREATE_PLACE.position,
    locationId: input.locationId ?? DEFAULT_CREATE_PLACE.locationId,
    locationProvenance: input.locationProvenance ?? DEFAULT_CREATE_PLACE.locationProvenance,
    terrainId: input.terrainId ?? DEFAULT_CREATE_PLACE.terrainId,
    terrainRegionId: input.terrainRegionId ?? DEFAULT_CREATE_PLACE.terrainRegionId,
    metadata: input.metadata ?? DEFAULT_CREATE_PLACE.metadata,
    sortOrder: input.sortOrder ?? DEFAULT_CREATE_PLACE.sortOrder,
    createdAt: now,
    updatedAt: now,
  };
}

// ---- Re-export types for convenience ----

export type {
  Place,
  PlaceType,
  LocationProvenance,
  CreatePlaceInput,
  UpdatePlaceInput,
  SpatialPosition,
};
