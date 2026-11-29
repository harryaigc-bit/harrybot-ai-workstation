/**
 * Transport speed defaults and ETA computation — M08-B12 (pure).
 *
 * The formal M08 source does not freeze per-mode speeds, and the repository has
 * no pre-existing speed table. Therefore:
 *   - The authoritative speed for a Project is its explicit speed profile
 *     (Project-scoped rows, persisted by the database layer).
 *   - DEFAULT_TRANSPORT_SPEEDS_MPS is only a CONFIGURABLE FALLBACK so a new
 *     Project can compute an ETA before it has configured anything. It is
 *     centrally defined here (no copies in services or UI), carries explicit
 *     units, and every Project can override every entry. It is NOT domain truth.
 *   - CUSTOM has no default: it requires an explicit Project speed.
 *
 * Units: distance meters, speed meters/second, duration seconds. km/h helpers
 * exist for display/input only and are never used for storage or arithmetic
 * inside ETA computation.
 */

import type { TransportMode, TransportSpeedSource } from '@hairuibo/shared-types';

/** Modes that have a built-in fallback speed (everything except CUSTOM). */
export type DefaultedTransportMode = Exclude<TransportMode, 'CUSTOM'>;

/**
 * Fallback speeds in METERS PER SECOND (not km/h).
 * Approximate everyday cruising speeds; override per Project as needed.
 */
export const DEFAULT_TRANSPORT_SPEEDS_MPS: Readonly<Record<DefaultedTransportMode, number>> = {
  WALK: 1.4, // ≈ 5 km/h
  HORSE: 5.5, // ≈ 20 km/h
  CAR: 13.9, // ≈ 50 km/h
  TRAIN: 22.2, // ≈ 80 km/h
  FLIGHT: 69.4, // ≈ 250 km/h
  SHIP: 7.7, // ≈ 28 km/h
};

const METERS_PER_SECOND_PER_KMH = 1000 / 3600;

/** Convert km/h to m/s (display/input helper). */
export function kmhToMetersPerSecond(kmh: number): number {
  return kmh * METERS_PER_SECOND_PER_KMH;
}

/** Convert m/s to km/h (display/input helper). */
export function metersPerSecondToKmh(mps: number): number {
  return mps / METERS_PER_SECOND_PER_KMH;
}

/** The built-in fallback speed for a mode, or null for CUSTOM. */
export function getDefaultTransportSpeed(mode: TransportMode): number | null {
  return mode === 'CUSTOM' ? null : DEFAULT_TRANSPORT_SPEEDS_MPS[mode];
}

/** Result of resolving the speed for a mode. */
export interface ResolvedTransportSpeed {
  readonly speedMetersPerSecond: number;
  readonly source: TransportSpeedSource;
}

/**
 * Resolve the speed to use: the Project's explicit speed wins; otherwise the
 * built-in fallback; CUSTOM without an explicit speed resolves to null.
 */
export function resolveTransportSpeed(
  mode: TransportMode,
  projectSpeedMetersPerSecond: number | null,
): ResolvedTransportSpeed | null {
  if (projectSpeedMetersPerSecond !== null) {
    return { speedMetersPerSecond: projectSpeedMetersPerSecond, source: 'PROJECT_PROFILE' };
  }
  const fallback = getDefaultTransportSpeed(mode);
  return fallback === null ? null : { speedMetersPerSecond: fallback, source: 'DEFAULT' };
}

/**
 * ETA in seconds = distanceMeters / speedMetersPerSecond.
 * Returns null when the inputs cannot yield a finite, non-negative duration
 * (negative/non-finite distance, non-positive/non-finite speed, overflow).
 */
export function computeEtaSeconds(
  distanceMeters: number,
  speedMetersPerSecond: number,
): number | null {
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) return null;
  if (!Number.isFinite(speedMetersPerSecond) || speedMetersPerSecond <= 0) return null;
  const seconds = distanceMeters / speedMetersPerSecond;
  return Number.isFinite(seconds) ? seconds : null;
}
