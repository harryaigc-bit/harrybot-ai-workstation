import type { Route, RouteWithWaypoints } from './route';
import type { TransportMode } from './index';
export const TRANSPORT_SPEED_UNIT = 'METERS_PER_SECOND' as const;
export const ETA_DURATION_UNIT = 'SECONDS' as const;
export const TRANSPORT_SPEED_SOURCES = ['PROJECT_PROFILE', 'DEFAULT'] as const;
export type TransportSpeedSource = (typeof TRANSPORT_SPEED_SOURCES)[number];
export interface TransportSpeedProfileEntry {
  readonly id: string;
  readonly projectId: string;
  readonly transportMode: TransportMode;
  readonly speedMetersPerSecond: number;
  readonly label: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface SetTransportSpeedInput {
  readonly projectId: string;
  readonly transportMode: TransportMode;
  readonly speedMetersPerSecond: number;
  readonly label?: string | null;
}
export interface EffectiveTransportSpeed {
  readonly transportMode: TransportMode;
  readonly speedMetersPerSecond: number;
  readonly source: TransportSpeedSource;
  readonly entryId: string | null;
  readonly label: string | null;
}
export interface TransportSpeedTable {
  readonly projectId: string;
  readonly entries: readonly {
    readonly transportMode: TransportMode;
    readonly effective: EffectiveTransportSpeed | null;
  }[];
}
export interface RouteEta {
  readonly routeId: string;
  readonly worldMapId: string;
  readonly transportMode: TransportMode;
  readonly distanceMeters: number;
  readonly speedMetersPerSecond: number;
  readonly speedSource: TransportSpeedSource;
  readonly durationSeconds: number;
}
export interface RouteWithEta extends RouteWithWaypoints {
  readonly eta: RouteEta;
}
export interface RouteSummaryWithEta {
  readonly route: Route;
  readonly eta: RouteEta;
}
