/**
 * World Map Route / Waypoint lifecycle helpers — M08-B11
 *
 * Shared by the Asset clone and import contributors (which already own the
 * World Map remap chain: WorldMap → Region → Terrain → Place). Routes extend
 * that chain; there is NO second lifecycle engine.
 *
 * Remap rules (new ids on clone / import-as-copy, no source id may leak):
 *   t_waypoint : id, route_id (→ routeRemap), world_map_id (→ worldMapRemap),
 *                place_id (→ placeRemap)
 *   t_route    : id, world_map_id (→ worldMapRemap)
 * project_id is remapped by the contributor's project-id pass (tables listed in
 * WORLD_MAP_ROUTE_PROJECT_TABLES).
 *
 * Callers run these inside the contributor's `PRAGMA foreign_keys = OFF`
 * window and verify `PRAGMA foreign_key_check` afterwards.
 *
 * Backup / restore / relocate need no remap: the project database is copied
 * verbatim (ids stable) and routes hold no filesystem paths.
 */

import type Database from 'better-sqlite3';

/**
 * Route-domain tables that carry project_id (included in the project-id remap pass).
 * t_transport_speed_profile (B12) is Project-scoped preference data: a cloned /
 * imported-as-copy Project carries its own speed profile (new ids, new project id).
 */
export const WORLD_MAP_ROUTE_PROJECT_TABLES = [
  't_route',
  't_waypoint',
  't_transport_speed_profile',
] as const;

function tableExists(db: Database.Database, name: string): boolean {
  return (
    db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?").get(name) !==
    undefined
  );
}

export interface RouteRemapResult {
  readonly routes: number;
  readonly waypoints: number;
}

/**
 * Remap Route / Waypoint ids and their relations. Tables are optional: a
 * database that predates B11 simply has nothing to remap.
 */
export function remapRouteEntityIds(
  db: Database.Database,
  projectId: string,
  worldMapRemap: ReadonlyMap<string, string>,
  placeRemap: ReadonlyMap<string, string>,
  newId: () => string,
): RouteRemapResult {
  if (!tableExists(db, 't_route') || !tableExists(db, 't_waypoint')) {
    return { routes: 0, waypoints: 0 };
  }

  const routes = db
    .prepare(`SELECT id, world_map_id FROM t_route WHERE project_id = ?`)
    .all(projectId) as Array<{ id: string; world_map_id: string }>;
  const routeRemap = new Map<string, string>();
  for (const r of routes) routeRemap.set(r.id, newId());

  const waypoints = db
    .prepare(`SELECT id, route_id, world_map_id, place_id FROM t_waypoint WHERE project_id = ?`)
    .all(projectId) as Array<{
    id: string;
    route_id: string;
    world_map_id: string;
    place_id: string | null;
  }>;

  // Leaf first: waypoints depend on route / world map / place.
  for (const w of waypoints) {
    db.prepare(
      `UPDATE t_waypoint SET id = ?, route_id = ?, world_map_id = ?, place_id = ? WHERE id = ?`,
    ).run(
      newId(),
      routeRemap.get(w.route_id) ?? w.route_id,
      worldMapRemap.get(w.world_map_id) ?? w.world_map_id,
      w.place_id === null ? null : (placeRemap.get(w.place_id) ?? w.place_id),
      w.id,
    );
  }

  // Parent: routes depend on the world map.
  for (const r of routes) {
    db.prepare(`UPDATE t_route SET id = ?, world_map_id = ? WHERE id = ?`).run(
      routeRemap.get(r.id),
      worldMapRemap.get(r.world_map_id) ?? r.world_map_id,
      r.id,
    );
  }

  return { routes: routes.length, waypoints: waypoints.length };
}

/**
 * Regenerate ids of Project transport speed profile rows (B12). The rows have no
 * cross-entity references; project_id is handled by the project-id pass.
 * Returns the number of rows re-keyed. Optional table: no-op if absent.
 */
export function remapTransportSpeedProfileIds(
  db: Database.Database,
  projectId: string,
  newId: () => string,
): number {
  if (!tableExists(db, 't_transport_speed_profile')) return 0;
  const rows = db
    .prepare(`SELECT id FROM t_transport_speed_profile WHERE project_id = ?`)
    .all(projectId) as Array<{ id: string }>;
  for (const r of rows) {
    db.prepare(`UPDATE t_transport_speed_profile SET id = ? WHERE id = ?`).run(newId(), r.id);
  }
  return rows.length;
}
