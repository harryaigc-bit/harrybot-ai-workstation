/**
 * Map Export Manifest Schema — M08-B03 Domain Contract
 *
 * Defines the stable schema contract for MapExportManifest.
 * MapExportManifest describes WHAT is being exported and HOW to interpret it.
 *
 * BOUNDARY: Schema/Contract ONLY. No database, no repository, no service.
 * No actual export runtime, no zip/package, no filesystem.
 * No hash/signature pipeline, no import conflict resolution.
 */

import type { MapExportFormat } from '@hairuibo/shared-types';

/** Built-in MapExportFormat values — extensible, not locked */
export const BUILTIN_MAP_EXPORT_FORMATS: readonly MapExportFormat[] = ['JSON', 'CUSTOM'];

/** Check if a value is a built-in map export format */
export function isBuiltInMapExportFormat(value: string): value is MapExportFormat {
  return BUILTIN_MAP_EXPORT_FORMATS.includes(value as MapExportFormat);
}
