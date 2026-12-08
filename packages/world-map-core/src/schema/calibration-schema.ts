import type {
  MapScale,
  MapUnit,
  CalibrationInput,
  CalibrationResult,
  SpatialPosition,
} from '@hairuibo/shared-types';
import { BUILTIN_METERS_PER_UNIT } from './map-unit-schema';
export function logicalDistance2D(a: SpatialPosition, b: SpatialPosition): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.sqrt(dx * dx + dy * dy);
}
export function calibrateScale(input: CalibrationInput): CalibrationResult {
  const { pointA, pointB, actualDistance, unit, label } = input;
  if (unit === 'CUSTOM') {
    throw new Error(
      'Calibration failed: CUSTOM unit cannot be calibrated. ' +
        'CUSTOM has no built-in conversion factor — use updateScale to set a CUSTOM scale directly.',
    );
  }
  const logicalDistance = logicalDistance2D(pointA, pointB);
  if (logicalDistance === 0) {
    throw new Error(
      'Calibration failed: pointA and pointB are the same point (logical distance is 0)',
    );
  }
  if (!isFinite(actualDistance) || actualDistance <= 0) {
    throw new Error(
      `Calibration failed: actualDistance must be a positive finite number, got ${actualDistance}`,
    );
  }
  const unitToMeters = BUILTIN_METERS_PER_UNIT[unit];
  const actualDistanceMeters = actualDistance * unitToMeters;
  const metersPerUnit = actualDistanceMeters / logicalDistance;
  if (!isFinite(metersPerUnit) || metersPerUnit <= 0) {
    throw new Error(
      `Calibration failed: computed metersPerUnit is invalid (${metersPerUnit}). This indicates a degenerate calibration input.`,
    );
  }
  const scale: MapScale = {
    metersPerUnit,
    unit,
    label: label ?? null,
  };
  return {
    scale,
    logicalDistance,
    actualDistanceMeters,
  };
}
export function convertToMeters(value: number, unit: MapUnit, scale?: MapScale | null): number {
  if (unit === 'CUSTOM') {
    if (scale !== null && scale !== undefined) {
      return value * scale.metersPerUnit;
    }
    throw new Error(
      'Cannot convert CUSTOM unit to meters without an explicit scale. ' +
        'Provide a MapScale with metersPerUnit.',
    );
  }
  return value * BUILTIN_METERS_PER_UNIT[unit];
}
export function convertFromMeters(value: number, unit: MapUnit, scale?: MapScale | null): number {
  if (unit === 'CUSTOM') {
    if (scale !== null && scale !== undefined) {
      return value / scale.metersPerUnit;
    }
    throw new Error(
      'Cannot convert meters to CUSTOM unit without an explicit scale. ' +
        'Provide a MapScale with metersPerUnit.',
    );
  }
  const factor = BUILTIN_METERS_PER_UNIT[unit];
  return value / factor;
}
export function convertBetweenUnits(
  value: number,
  fromUnit: MapUnit,
  toUnit: MapUnit,
  scale?: MapScale | null,
): number {
  const meters = convertToMeters(value, fromUnit, scale);
  return convertFromMeters(meters, toUnit, scale);
}
