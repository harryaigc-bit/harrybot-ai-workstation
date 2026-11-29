/**
 * Map Import Source Schema — M08-B03 Domain Contract
 *
 * Defines the stable schema contract for MapImportSource.
 * MapImportSource describes WHERE map data came from, not HOW to import it.
 *
 * BOUNDARY: Schema/Contract ONLY. No database, no repository, no service.
 * No file reading, no asset import pipeline, no 3D formats.
 * No file path as Map ID.
 */

import type { MapImportSourceType } from '@hairuibo/shared-types';

/** Built-in MapImportSourceType values — extensible, not locked */
export const BUILTIN_MAP_IMPORT_SOURCE_TYPES: readonly MapImportSourceType[] = [
  'FILE_2D',
  'MANUAL',
  'API',
  'CUSTOM',
];

/** Check if a value is a built-in map import source type */
export function isBuiltInMapImportSourceType(value: string): value is MapImportSourceType {
  return BUILTIN_MAP_IMPORT_SOURCE_TYPES.includes(value as MapImportSourceType);
}
