/**
 * World Map Schema — M08-B01 Domain Contract
 *
 * Defines the stable schema contract for WorldMap entities.
 * This module provides:
 * - Default values for new WorldMap creation
 * - Built-in WorldMapCoordSystem and WorldMapStatus values
 * - Schema structural constraints (documented, enforced by validator)
 *
 * BOUNDARY: Schema/Contract ONLY. No database, no repository, no service.
 */

import type {
  WorldMap,
  WorldMapCoordSystem,
  WorldMapStatus,
  CreateWorldMapInput,
} from '@hairuibo/shared-types';

/** Built-in WorldMapCoordSystem values — B01: LOGICAL_2D only */
export const BUILTIN_WORLD_MAP_COORD_SYSTEMS: readonly WorldMapCoordSystem[] = ['LOGICAL_2D'];

/** Built-in WorldMapStatus values — extensible, not locked */
export const BUILTIN_WORLD_MAP_STATUSES: readonly WorldMapStatus[] = [
  'DRAFT',
  'ACTIVE',
  'ARCHIVED',
];

/** Check if a value is a built-in coordinate system */
export function isBuiltInCoordSystem(value: string): value is WorldMapCoordSystem {
  return BUILTIN_WORLD_MAP_COORD_SYSTEMS.includes(value as WorldMapCoordSystem);
}

/** Check if a value is a built-in WorldMap status */
export function isBuiltInWorldMapStatus(value: string): value is WorldMapStatus {
  return BUILTIN_WORLD_MAP_STATUSES.includes(value as WorldMapStatus);
}

/** Default values for CreateWorldMapInput */
export const DEFAULT_CREATE_WORLD_MAP: Readonly<Required<CreateWorldMapInput>> = {
  projectId: '',
  name: '',
  coordSystem: 'LOGICAL_2D',
  status: 'DRAFT',
  extent: null,
  description: null,
  metadata: null,
  sortOrder: 0,
  scale: null,
};

/** Create a WorldMap from input, applying defaults */
export function createWorldMapFromInput(
  input: CreateWorldMapInput,
  id: string,
  now: string,
): Omit<WorldMap, 'deletedAt'> {
  return {
    id,
    projectId: input.projectId,
    name: input.name,
    coordSystem: input.coordSystem ?? DEFAULT_CREATE_WORLD_MAP.coordSystem,
    status: input.status ?? DEFAULT_CREATE_WORLD_MAP.status,
    extent: input.extent ?? DEFAULT_CREATE_WORLD_MAP.extent,
    description: input.description ?? DEFAULT_CREATE_WORLD_MAP.description,
    metadata: input.metadata ?? DEFAULT_CREATE_WORLD_MAP.metadata,
    sortOrder: input.sortOrder ?? DEFAULT_CREATE_WORLD_MAP.sortOrder,
    scale: input.scale ?? DEFAULT_CREATE_WORLD_MAP.scale,
    createdAt: now,
    updatedAt: now,
  };
}
