/**
 * Map Unit Schema — M08-B03 Domain Contract
 *
 * Defines the stable schema contract for MapUnit.
 * MapUnit provides the unit system for map measurements.
 * METER is the canonical base unit, consistent with SpatialPosition.
 *
 * BOUNDARY: Schema/Contract ONLY. No database, no repository, no service.
 * No UI unit conversion. No GIS unit system (lat/lon, degrees).
 */

import type { MapUnit } from '@hairuibo/shared-types';

/** Built-in MapUnit values — extensible, not locked */
export const BUILTIN_MAP_UNITS: readonly MapUnit[] = [
  'METER',
  'KILOMETER',
  'FOOT',
  'YARD',
  'MILE',
  'CUSTOM',
];

/** Check if a value is a built-in map unit */
export function isBuiltInMapUnit(value: string): value is MapUnit {
  return BUILTIN_MAP_UNITS.includes(value as MapUnit);
}

/** Built-in metersPerUnit conversion factors for each MapUnit */
export const BUILTIN_METERS_PER_UNIT: Readonly<Record<MapUnit, number>> = {
  METER: 1.0,
  KILOMETER: 1000.0,
  FOOT: 0.3048,
  YARD: 0.9144,
  MILE: 1609.344,
  CUSTOM: 1.0, // Placeholder only — CUSTOM has no implicit conversion factor; explicit metersPerUnit required via MapScale
} as const;
