import type { TransportMode, TransportSpeedSource } from '@hairuibo/shared-types';
export type DefaultedTransportMode = Exclude<TransportMode, 'CUSTOM'>;
export const DEFAULT_TRANSPORT_SPEEDS_MPS: Readonly<Record<DefaultedTransportMode, number>> = {
  WALK: 1.4, // ≈ 5 km/h
  HORSE: 5.5, // ≈ 20 km/h
  CAR: 13.9, // ≈ 50 km/h
  TRAIN: 22.2, // ≈ 80 km/h
  FLIGHT: 69.4, // ≈ 250 km/h
  SHIP: 7.7, // ≈ 28 km/h
};
const METERS_PER_SECOND_PER_KMH = 1000 / 3600;
export function kmhToMetersPerSecond(kmh: number): number {
  return kmh * METERS_PER_SECOND_PER_KMH;
}
export function metersPerSecondToKmh(mps: number): number {
  return mps / METERS_PER_SECOND_PER_KMH;
}
export function getDefaultTransportSpeed(mode: TransportMode): number | null {
  return mode === 'CUSTOM' ? null : DEFAULT_TRANSPORT_SPEEDS_MPS[mode];
}
export interface ResolvedTransportSpeed {
  readonly speedMetersPerSecond: number;
  readonly source: TransportSpeedSource;
}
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
export function computeEtaSeconds(
  distanceMeters: number,
  speedMetersPerSecond: number,
): number | null {
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) return null;
  if (!Number.isFinite(speedMetersPerSecond) || speedMetersPerSecond <= 0) return null;
  const seconds = distanceMeters / speedMetersPerSecond;
  return Number.isFinite(seconds) ? seconds : null;
}
