/**
 * Spatial Relation Schema — M08-B01 Domain Contract
 *
 * Defines the stable schema contract for SpatialRelation entities.
 * SpatialRelation is a directional relationship between two SpatialAreas.
 *
 * BOUNDARY: Schema/Contract ONLY. No database, no repository, no service.
 */

import type {
  SpatialRelation,
  SpatialRelationDirection,
  CreateSpatialRelationInput,
} from '@hairuibo/shared-types';

/** Built-in SpatialRelationDirection values — extensible, not locked */
export const BUILTIN_SPATIAL_RELATION_DIRECTIONS: readonly SpatialRelationDirection[] = [
  'NORTH',
  'SOUTH',
  'EAST',
  'WEST',
  'NORTH_EAST',
  'NORTH_WEST',
  'SOUTH_EAST',
  'SOUTH_WEST',
  'ADJACENT',
  'CONTAINS',
  'CONTAINED_BY',
  'OVERLAPS',
  'CONNECTS',
  'CUSTOM',
];

/** Check if a value is a built-in spatial relation direction */
export function isBuiltInSpatialRelationDirection(
  value: string,
): value is SpatialRelationDirection {
  return BUILTIN_SPATIAL_RELATION_DIRECTIONS.includes(value as SpatialRelationDirection);
}

/** Default values for CreateSpatialRelationInput */
export const DEFAULT_CREATE_SPATIAL_RELATION: Readonly<Required<CreateSpatialRelationInput>> = {
  projectId: '',
  worldMapId: '',
  sourceAreaId: '',
  targetAreaId: '',
  direction: 'ADJACENT',
  distance: null,
  label: null,
  description: null,
  metadata: null,
  sortOrder: 0,
};

/** Create a SpatialRelation from input, applying defaults */
export function createSpatialRelationFromInput(
  input: CreateSpatialRelationInput,
  id: string,
  now: string,
): Omit<SpatialRelation, 'deletedAt'> {
  return {
    id,
    projectId: input.projectId,
    worldMapId: input.worldMapId,
    sourceAreaId: input.sourceAreaId,
    targetAreaId: input.targetAreaId,
    direction: input.direction,
    distance: input.distance ?? DEFAULT_CREATE_SPATIAL_RELATION.distance,
    label: input.label ?? DEFAULT_CREATE_SPATIAL_RELATION.label,
    description: input.description ?? DEFAULT_CREATE_SPATIAL_RELATION.description,
    metadata: input.metadata ?? DEFAULT_CREATE_SPATIAL_RELATION.metadata,
    sortOrder: input.sortOrder ?? DEFAULT_CREATE_SPATIAL_RELATION.sortOrder,
    createdAt: now,
    updatedAt: now,
  };
}
