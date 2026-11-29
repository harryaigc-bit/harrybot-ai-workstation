/**
 * Calibration Schema — M08-B04 Coordinate/Scale
 *
 * Pure functions for scale calibration and unit conversion.
 * Consumes B03 MapScale/MapUnit contracts and produces CalibrationResult.
 *
 * Calibration algorithm:
 *   logicalDistance = sqrt((Bx - Ax)² + (By - Ay)²)  [2D only]
 *   actualDistanceMeters = actualDistance × BUILTIN_METERS_PER_UNIT[unit]
 *   metersPerUnit = actualDistanceMeters / logicalDistance
 *
 * Constraints:
 *   - logicalDistance must be > 0 (points must be distinct)
 *   - actualDistance must be > 0
 *   - unit=CUSTOM requires explicit metersPerUnit (no built-in factor)
 *     → CUSTOM calibration is rejected unless actualDistance is already in meters
 *
 * BOUNDARY: Pure computation ONLY. No database, no repository, no service.
 * No 3D calibration. No GIS projection.
 */

import type {
  MapScale,
  MapUnit,
  CalibrationInput,
  CalibrationResult,
  SpatialPosition,
} from '@hairuibo/shared-types';

import { BUILTIN_METERS_PER_UNIT } from './map-unit-schema';

// ---- 2D Distance Calculation ----

/**
 * Compute 2D Euclidean distance between two SpatialPosition points.
 * z coordinate is ignored (LOGICAL_2D only).
 */
export function logicalDistance2D(a: SpatialPosition, b: SpatialPosition): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.sqrt(dx * dx + dy * dy);
}

// ---- Calibration Computation ----

/**
 * Compute MapScale from a calibration pair.
 *
 * Given two reference points A, B in the map's logical coordinate space
 * and the actual real-world distance between them, computes metersPerUnit.
 *
 * @throws Error if logicalDistance is 0 (same point)
 * @throws Error if actualDistance is not positive
 * @throws Error if unit is CUSTOM (no built-in conversion factor)
 */
export function calibrateScale(input: CalibrationInput): CalibrationResult {
  const { pointA, pointB, actualDistance, unit, label } = input;

  // CUSTOM unit cannot be calibrated — no built-in conversion factor.
  // Use updateScale to set a CUSTOM scale directly.
  if (unit === 'CUSTOM') {
    throw new Error(
      'Calibration failed: CUSTOM unit cannot be calibrated. ' +
        'CUSTOM has no built-in conversion factor — use updateScale to set a CUSTOM scale directly.',
    );
  }

  // Compute logical distance (2D only)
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

  // Convert actualDistance to meters using built-in conversion factor
  const unitToMeters = BUILTIN_METERS_PER_UNIT[unit];
  const actualDistanceMeters = actualDistance * unitToMeters;

  // Compute metersPerUnit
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

// ---- Unit Conversion ----

/**
 * Convert a distance value from a given MapUnit to meters.
 * Uses the built-in conversion factor for the unit.
 *
 * For CUSTOM units, uses the metersPerUnit from the provided MapScale.
 */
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

/**
 * Convert a distance value from meters to a given MapUnit.
 * Uses the built-in conversion factor for the unit.
 *
 * For CUSTOM units, uses the metersPerUnit from the provided MapScale.
 */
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

/**
 * Convert a distance value from one MapUnit to another.
 * Goes through meters as the canonical intermediate unit.
 */
export function convertBetweenUnits(
  value: number,
  fromUnit: MapUnit,
  toUnit: MapUnit,
  scale?: MapScale | null,
): number {
  const meters = convertToMeters(value, fromUnit, scale);
  return convertFromMeters(meters, toUnit, scale);
}
