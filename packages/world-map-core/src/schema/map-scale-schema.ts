/**
 * Map Scale Schema — M08-B03 Domain Contract
 *
 * Defines the stable schema contract for MapScale.
 * MapScale provides the scale/calibration contract for coordinate transformation.
 * B04 will consume this contract for actual scale computation.
 *
 * BOUNDARY: Schema/Contract ONLY. No database, no repository, no service.
 * No A/B calibration algorithm. No scale recalculation transaction.
 * No WorldMap data mutation.
 */

import type { MapScale, MapUnit } from '@hairuibo/shared-types';

import { BUILTIN_METERS_PER_UNIT } from './map-unit-schema';

/** Built-in MapScale presets for common units */
export const BUILTIN_MAP_SCALES: readonly MapScale[] = [
  { metersPerUnit: 1.0, unit: 'METER', label: '1 m = 1 unit' },
  { metersPerUnit: 1000.0, unit: 'KILOMETER', label: '1 km = 1 unit' },
  { metersPerUnit: 0.3048, unit: 'FOOT', label: '1 ft = 1 unit' },
  { metersPerUnit: 0.9144, unit: 'YARD', label: '1 yd = 1 unit' },
  { metersPerUnit: 1609.344, unit: 'MILE', label: '1 mi = 1 unit' },
];

/** Check if a value is a built-in MapScale preset */
export function isBuiltInMapScale(value: MapScale): boolean {
  return BUILTIN_MAP_SCALES.some(
    (s) => s.metersPerUnit === value.metersPerUnit && s.unit === value.unit,
  );
}

/**
 * Create a MapScale from a MapUnit, using built-in conversion factor.
 * CUSTOM units are rejected — they have no built-in conversion factor.
 * Use createCustomMapScale() to create a CUSTOM scale with explicit metersPerUnit.
 */
export function createMapScaleFromUnit(unit: MapUnit, label?: string): MapScale {
  if (unit === 'CUSTOM') {
    throw new Error(
      'Cannot create MapScale from CUSTOM unit: CUSTOM has no built-in conversion factor. Use createCustomMapScale() to provide an explicit metersPerUnit.',
    );
  }
  const metersPerUnit = BUILTIN_METERS_PER_UNIT[unit];
  return {
    metersPerUnit,
    unit,
    label: label ?? null,
  };
}

/**
 * Create a custom MapScale with explicit metersPerUnit.
 * metersPerUnit must be a positive finite number — validation is the caller's responsibility.
 */
export function createCustomMapScale(metersPerUnit: number, label?: string): MapScale {
  return {
    metersPerUnit,
    unit: 'CUSTOM',
    label: label ?? null,
  };
}
