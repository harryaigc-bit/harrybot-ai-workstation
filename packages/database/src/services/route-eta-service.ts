/**
 * Route ETA Service — M08-B12
 *
 * ETA is DERIVED on every call from:
 *   Route.distanceMeters (current)  /  Project speed (current)  →  seconds.
 * Nothing is stored on the route. Changing a waypoint, the route's transport
 * mode, or the Project's speed therefore changes the next ETA query — there is
 * no second copy of the route and no stale cache.
 *
 * Project scope is enforced by RouteService (cross-project ids are rejected).
 */

import type Database from 'better-sqlite3';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import type {
  RouteEta,
  RouteSummaryWithEta,
  RouteWithEta,
  TransportMode,
} from '@hairuibo/shared-types';
import { computeEtaSeconds } from '@hairuibo/world-map-core';
import { RouteService } from './route-service';
import { TransportSpeedProfileService } from './transport-speed-profile-service';
import type { RouteRow } from '../repositories/route-repository';

export class RouteEtaService {
  private readonly routes: RouteService;
  private readonly speeds: TransportSpeedProfileService;

  constructor(db: Database.Database) {
    this.routes = new RouteService(db);
    this.speeds = new TransportSpeedProfileService(db);
  }

  private etaFor(route: RouteRow, projectId: string): RouteEta {
    const speed = this.speeds.getEffectiveSpeed(projectId, route.transportMode);
    const durationSeconds = computeEtaSeconds(route.distanceMeters, speed.speedMetersPerSecond);
    if (durationSeconds === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.ETA_COMPUTE_FAILED,
        `Cannot compute ETA for route ${route.id}`,
        {
          routeId: route.id,
          distanceMeters: route.distanceMeters,
          speedMetersPerSecond: speed.speedMetersPerSecond,
        },
      );
    }
    return {
      routeId: route.id,
      worldMapId: route.worldMapId,
      transportMode: route.transportMode,
      distanceMeters: route.distanceMeters,
      speedMetersPerSecond: speed.speedMetersPerSecond,
      speedSource: speed.source,
      durationSeconds,
    };
  }

  /** ETA of a route right now. */
  getRouteEta(routeId: string, projectId: string): RouteEta {
    const { route } = this.routes.getRoute(routeId, projectId);
    return this.etaFor(route, projectId);
  }

  /** Route + waypoints + derived ETA. */
  getRouteWithEta(routeId: string, projectId: string): RouteWithEta {
    const got = this.routes.getRoute(routeId, projectId);
    return { ...got, eta: this.etaFor(got.route, projectId) };
  }

  /** Active routes of a map with their derived ETAs (deterministic route order). */
  listRoutesWithEta(worldMapId: string, projectId: string): RouteSummaryWithEta[] {
    return this.routes
      .listRoutes(worldMapId, projectId)
      .map((route) => ({ route, eta: this.etaFor(route, projectId) }));
  }

  /**
   * What-if estimate for an arbitrary distance and mode in a Project, using the
   * Project's current speed. Does not read or write any route.
   */
  estimate(projectId: string, distanceMeters: number, mode: TransportMode): number {
    const speed = this.speeds.getEffectiveSpeed(projectId, mode);
    const seconds = computeEtaSeconds(distanceMeters, speed.speedMetersPerSecond);
    if (seconds === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.ETA_COMPUTE_FAILED,
        `Cannot compute ETA for distance ${distanceMeters}`,
        { distanceMeters, mode },
      );
    }
    return seconds;
  }
}
