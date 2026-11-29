/**
 * Region Schema — M08-B01 Domain Contract
 *
 * Defines the stable schema contract for Region entities.
 * Region is a sub-division of a WorldMap.
 *
 * BOUNDARY: Schema/Contract ONLY. No database, no repository, no service.
 */

import type { Region, RegionType, CreateRegionInput } from '@hairuibo/shared-types';

/** Built-in RegionType values — extensible, not locked */
export const BUILTIN_REGION_TYPES: readonly RegionType[] = [
  'DISTRICT',
  'NEIGHBORHOOD',
  'CAMPUS',
  'ZONE',
  'DISTRICT_GROUP',
  'CUSTOM',
];

/** Check if a value is a built-in region type */
export function isBuiltInRegionType(value: string): value is RegionType {
  return BUILTIN_REGION_TYPES.includes(value as RegionType);
}

/** Default values for CreateRegionInput */
export const DEFAULT_CREATE_REGION: Readonly<Required<CreateRegionInput>> = {
  projectId: '',
  worldMapId: '',
  name: '',
  type: 'ZONE',
  extent: null,
  description: null,
  metadata: null,
  sortOrder: 0,
};

/** Create a Region from input, applying defaults */
export function createRegionFromInput(
  input: CreateRegionInput,
  id: string,
  now: string,
): Omit<Region, 'deletedAt'> {
  return {
    id,
    projectId: input.projectId,
    worldMapId: input.worldMapId,
    name: input.name,
    type: input.type ?? DEFAULT_CREATE_REGION.type,
    extent: input.extent ?? DEFAULT_CREATE_REGION.extent,
    description: input.description ?? DEFAULT_CREATE_REGION.description,
    metadata: input.metadata ?? DEFAULT_CREATE_REGION.metadata,
    sortOrder: input.sortOrder ?? DEFAULT_CREATE_REGION.sortOrder,
    createdAt: now,
    updatedAt: now,
  };
}
