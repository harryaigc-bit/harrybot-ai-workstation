/**
 * Spatial Area Schema — M08-B01 Domain Contract
 *
 * Defines the stable schema contract for SpatialArea entities.
 * SpatialArea is a named area within a Region.
 *
 * BOUNDARY: Schema/Contract ONLY. No database, no repository, no service.
 */

import type { SpatialArea, SpatialAreaType, CreateSpatialAreaInput } from '@hairuibo/shared-types';

/** Built-in SpatialAreaType values — extensible, not locked */
export const BUILTIN_SPATIAL_AREA_TYPES: readonly SpatialAreaType[] = [
  'BUILDING',
  'ROOM',
  'FLOOR',
  'OUTDOOR_SPACE',
  'LANDMARK',
  'INTERSECTION',
  'PATHWAY',
  'WATER_BODY',
  'VEGETATION',
  'CUSTOM',
];

/** Check if a value is a built-in spatial area type */
export function isBuiltInSpatialAreaType(value: string): value is SpatialAreaType {
  return BUILTIN_SPATIAL_AREA_TYPES.includes(value as SpatialAreaType);
}

/** Default values for CreateSpatialAreaInput */
export const DEFAULT_CREATE_SPATIAL_AREA: Readonly<Required<CreateSpatialAreaInput>> = {
  projectId: '',
  regionId: '',
  worldMapId: '',
  name: '',
  type: 'CUSTOM',
  position: null,
  extent: null,
  description: null,
  metadata: null,
  sortOrder: 0,
};

/** Create a SpatialArea from input, applying defaults */
export function createSpatialAreaFromInput(
  input: CreateSpatialAreaInput,
  id: string,
  now: string,
): Omit<SpatialArea, 'deletedAt'> {
  return {
    id,
    projectId: input.projectId,
    regionId: input.regionId,
    worldMapId: input.worldMapId,
    name: input.name,
    type: input.type ?? DEFAULT_CREATE_SPATIAL_AREA.type,
    position: input.position ?? DEFAULT_CREATE_SPATIAL_AREA.position,
    extent: input.extent ?? DEFAULT_CREATE_SPATIAL_AREA.extent,
    description: input.description ?? DEFAULT_CREATE_SPATIAL_AREA.description,
    metadata: input.metadata ?? DEFAULT_CREATE_SPATIAL_AREA.metadata,
    sortOrder: input.sortOrder ?? DEFAULT_CREATE_SPATIAL_AREA.sortOrder,
    createdAt: now,
    updatedAt: now,
  };
}
