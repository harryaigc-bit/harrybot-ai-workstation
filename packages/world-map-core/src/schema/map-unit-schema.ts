import type { MapUnit } from '@hairuibo/shared-types';
export const BUILTIN_MAP_UNITS: readonly MapUnit[] = [
  'METER',
  'KILOMETER',
  'FOOT',
  'YARD',
  'MILE',
  'CUSTOM',
];
export function isBuiltInMapUnit(value: string): value is MapUnit {
  return BUILTIN_MAP_UNITS.includes(value as MapUnit);
}
export const BUILTIN_METERS_PER_UNIT: Readonly<Record<MapUnit, number>> = {
  METER: 1.0,
  KILOMETER: 1000.0,
  FOOT: 0.3048,
  YARD: 0.9144,
  MILE: 1609.344,
  CUSTOM: 1.0, // Placeholder only — CUSTOM has no implicit conversion factor; explicit metersPerUnit required via MapScale
} as const;
