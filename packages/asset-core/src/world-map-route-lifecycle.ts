import type Database from 'better-sqlite3';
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
  for (const r of routes) {
    db.prepare(`UPDATE t_route SET id = ?, world_map_id = ? WHERE id = ?`).run(
      routeRemap.get(r.id),
      worldMapRemap.get(r.world_map_id) ?? r.world_map_id,
      r.id,
    );
  }
  return { routes: routes.length, waypoints: waypoints.length };
}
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
