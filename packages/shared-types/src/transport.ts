// ============================================================================
// M08-B12: Transport Speed Profile / ETA
//
// Project-scoped transport speeds and route ETA.
//
// Units are explicit and never mixed:
//   - distance  : meters  (Route.distanceMeters)
//   - speed     : meters per second (speedMetersPerSecond) — the ONLY stored unit
//   - duration  : seconds (durationSeconds)
// km/h exists only as a pure display/input conversion helper in world-map-core.
//
// Truth boundaries:
//   - The speed profile belongs to the PROJECT (preference/domain data). It is
//     not WorldMap export truth and never writes to the Global database.
//   - ETA is DERIVED on every query from the route's current distance and the
//     project's current speed — it is never stored on the route or waypoint.
//
// BOUNDARY: Contract/type only.
// ============================================================================

import type { Route, RouteWithWaypoints } from './route';
import type { TransportMode } from './index';

/** Unit of every stored/returned speed value. */
export const TRANSPORT_SPEED_UNIT = 'METERS_PER_SECOND' as const;

/** Unit of every returned ETA duration. */
export const ETA_DURATION_UNIT = 'SECONDS' as const;

/** Where an effective speed came from. */
export const TRANSPORT_SPEED_SOURCES = ['PROJECT_PROFILE', 'DEFAULT'] as const;
export type TransportSpeedSource = (typeof TRANSPORT_SPEED_SOURCES)[number];

/** A Project's explicit speed for one transport mode (override of the default). */
export interface TransportSpeedProfileEntry {
  readonly id: string;
  readonly projectId: string;
  readonly transportMode: TransportMode;
  /** Meters per second; finite and > 0. */
  readonly speedMetersPerSecond: number;
  readonly label: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Input for setting (creating or replacing) a Project's speed for one mode. */
export interface SetTransportSpeedInput {
  readonly projectId: string;
  readonly transportMode: TransportMode;
  /** Meters per second; finite and > 0. */
  readonly speedMetersPerSecond: number;
  readonly label?: string | null;
}

/** The speed actually used for a mode in a Project, and where it came from. */
export interface EffectiveTransportSpeed {
  readonly transportMode: TransportMode;
  readonly speedMetersPerSecond: number;
  readonly source: TransportSpeedSource;
  /** Profile entry id when source = PROJECT_PROFILE, else null. */
  readonly entryId: string | null;
  readonly label: string | null;
}

/** A Project's full transport table: one row per built-in mode (CUSTOM may be unset). */
export interface TransportSpeedTable {
  readonly projectId: string;
  readonly entries: readonly {
    readonly transportMode: TransportMode;
    /** null only for CUSTOM with no project override (no default exists). */
    readonly effective: EffectiveTransportSpeed | null;
  }[];
}

/** ETA of a route, derived from its current distance and the Project's current speed. */
export interface RouteEta {
  readonly routeId: string;
  readonly worldMapId: string;
  readonly transportMode: TransportMode;
  /** Route distance at query time, meters. */
  readonly distanceMeters: number;
  /** Speed used, meters per second. */
  readonly speedMetersPerSecond: number;
  readonly speedSource: TransportSpeedSource;
  /** distanceMeters / speedMetersPerSecond, seconds. */
  readonly durationSeconds: number;
}

/** A route, its waypoints and its derived ETA (estimatedDuration = eta.durationSeconds). */
export interface RouteWithEta extends RouteWithWaypoints {
  readonly eta: RouteEta;
}

/** A listed route with its derived ETA. */
export interface RouteSummaryWithEta {
  readonly route: Route;
  readonly eta: RouteEta;
}
