/**
 * Representative-scale World Map data for the B17 performance / resource tests.
 *
 * Opens the PRODUCTION engine (native better-sqlite3, in memory) with the real builtin
 * PROJECT migrations; if the native binding cannot be loaded it falls back to the sql.js
 * test adapter and says so (`engine`). Data is deterministic (seeded generator) and is
 * inserted with prepared statements inside one transaction, so building 10k places takes
 * milliseconds and the timings measured afterwards are about the services, not the setup.
 */

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access */

import { MigrationRunner } from '../migrations/migration-runner';
import { getMigrationsForScope } from '../migrations/builtin-migrations';
import { DATABASE_SCOPES } from '../contexts/database-scope';
import { createMigratedProjectDb, initSqlJsOnce } from './world-map-fixtures';

export type PerfEngineName = 'better-sqlite3' | 'sql.js';

export interface PerfEngine {
  readonly name: PerfEngineName;
  readonly db: any;
}

/** A migrated, empty Project DB on the production engine (or the sql.js fallback). */
export async function openPerfEngine(): Promise<PerfEngine> {
  try {
    const Native = require('better-sqlite3');
    const db = new Native(':memory:');
    db.pragma('foreign_keys = ON');
    const result = new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT));
    if (result.errors.length > 0) {
      throw new Error(`migration failed: ${result.errors.map((e) => e.message).join('; ')}`);
    }
    return { name: 'better-sqlite3', db };
  } catch (error) {
    if (
      !/bindings|\.node|Could not locate|MODULE_NOT_FOUND|Cannot find module/i.test(String(error))
    ) {
      throw error;
    }
    await initSqlJsOnce();
    return { name: 'sql.js', db: createMigratedProjectDb() };
  }
}

/** Deterministic pseudo-random generator (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface RepresentativeScale {
  readonly places: number;
  readonly routes: number;
  readonly waypointsPerRoute: number;
  /** Terrain edit regions (a gridCols × gridRows grid). */
  readonly gridCols: number;
  readonly gridRows: number;
  /** Map extent side in meters. */
  readonly extentMeters: number;
}

/**
 * "Representative" = a large but plausible fictional continent: 100 km × 100 km,
 * 10,000 places, 500 routes of 20 waypoints (10,000 waypoints), 2,000 terrain regions.
 */
export const REPRESENTATIVE_SCALE: RepresentativeScale = {
  places: 10_000,
  routes: 500,
  waypointsPerRoute: 20,
  gridCols: 50,
  gridRows: 40,
  extentMeters: 100_000,
};

/** A small map for lifecycle tests that count resources rather than rows. */
export const SMALL_SCALE: RepresentativeScale = {
  places: 200,
  routes: 10,
  waypointsPerRoute: 10,
  gridCols: 5,
  gridRows: 4,
  extentMeters: 10_000,
};

const PLACE_STEMS = [
  'Silverbrook',
  'North Harbor',
  'Stonebridge',
  'Ravenhold',
  'Willowmere',
  'Ironford',
  'Dawnwatch',
  '北境要塞',
  '龙脊山口',
  '落日港',
];
const PLACE_TYPES = [
  'MOUNTAIN',
  'RIVER',
  'LAKE',
  'FOREST',
  'BUILDING_ENTRANCE',
  'VIEWPOINT',
  'CUSTOM',
];
const PASSABILITIES = ['PASSABLE', 'PASSABLE', 'PASSABLE', 'RESTRICTED', 'SEASONAL', 'IMPASSABLE'];

export interface BuiltRepresentativeMap {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly terrainId: string;
  readonly scale: RepresentativeScale;
  readonly extent: { minX: number; minY: number; maxX: number; maxY: number };
}

/** Build one representative map into `db` (prepared statements, one transaction). */
export function buildRepresentativeMap(
  db: any,
  scale: RepresentativeScale = REPRESENTATIVE_SCALE,
  ids: {
    projectId?: string;
    worldMapId?: string;
    name?: string;
    terrainId?: string;
    seed?: number;
  } = {},
): BuiltRepresentativeMap {
  const projectId = ids.projectId ?? 'proj-perf';
  const worldMapId = ids.worldMapId ?? 'wm-perf';
  const terrainId = ids.terrainId ?? `terrain-${worldMapId}`;
  const rand = seeded(ids.seed ?? 20260101);
  const side = scale.extentMeters;
  const extent = { minX: 0, minY: 0, maxX: side, maxY: side };
  const ts = '2026-01-01T00:00:00Z';

  const projectExists = db.prepare('SELECT 1 FROM t_project WHERE id = ?').get(projectId);
  if (!projectExists) {
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, 'FILM', ?)`).run(
      projectId,
      `Project ${projectId}`,
      `/perf/${projectId}`,
    );
  }

  const insertMap = db.prepare(
    `INSERT INTO t_world_map (id, project_id, name, coord_system, status, extent_json, created_at, updated_at)
     VALUES (?, ?, ?, 'LOGICAL_2D', 'ACTIVE', ?, ?, ?)`,
  );
  const insertTerrain = db.prepare(
    `INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version, created_at, updated_at)
     VALUES (?, ?, ?, 'NORMALIZED', '1.0.0', ?, ?)`,
  );
  const insertRegion = db.prepare(
    `INSERT INTO t_terrain_edit_region (id, project_id, terrain_id, name, type, extent_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'ZONE', ?, ?, ?)`,
  );
  const insertSemantics = db.prepare(
    `INSERT INTO t_terrain_region_semantics (id, project_id, terrain_id, region_id, passability, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertPlaceStmt = db.prepare(
    `INSERT INTO t_place (id, project_id, world_map_id, name, type, position_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertRoute = db.prepare(
    `INSERT INTO t_route (id, project_id, world_map_id, name, route_type, transport_mode, distance_meters, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'HAND_DRAWN', ?, ?, ?, ?, ?)`,
  );
  const insertWaypoint = db.prepare(
    `INSERT INTO t_waypoint (id, project_id, route_id, world_map_id, sequence, position_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  const build = db.transaction(() => {
    insertMap.run(
      worldMapId,
      projectId,
      ids.name ?? 'Perf Continent',
      JSON.stringify(extent),
      ts,
      ts,
    );
    insertTerrain.run(terrainId, projectId, worldMapId, ts, ts);

    const cellW = side / scale.gridCols;
    const cellH = side / scale.gridRows;
    for (let r = 0; r < scale.gridRows; r++) {
      for (let c = 0; c < scale.gridCols; c++) {
        const id = `${worldMapId}-reg-${r}-${c}`;
        insertRegion.run(
          id,
          projectId,
          terrainId,
          `Zone ${r}-${c}`,
          JSON.stringify({
            minX: c * cellW,
            minY: r * cellH,
            maxX: (c + 1) * cellW,
            maxY: (r + 1) * cellH,
          }),
          ts,
          ts,
        );
        // keep the two map corners free so representative routes can start and end there
        const nearCorner = (r < 2 && c < 2) || (r >= scale.gridRows - 2 && c >= scale.gridCols - 2);
        const passability = nearCorner
          ? 'PASSABLE'
          : (PASSABILITIES[Math.floor(rand() * PASSABILITIES.length)] as string);
        insertSemantics.run(`sem-${id}`, projectId, terrainId, id, passability, ts, ts);
      }
    }

    for (let i = 0; i < scale.places; i++) {
      const stem = PLACE_STEMS[i % PLACE_STEMS.length] as string;
      insertPlaceStmt.run(
        `${worldMapId}-place-${i}`,
        projectId,
        worldMapId,
        `${stem} ${i}`,
        PLACE_TYPES[i % PLACE_TYPES.length],
        JSON.stringify({ x: Math.round(rand() * side), y: Math.round(rand() * side) }),
        ts,
        ts,
      );
    }

    for (let i = 0; i < scale.routes; i++) {
      const routeId = `${worldMapId}-route-${i}`;
      let x = rand() * side;
      let y = rand() * side;
      const points: Array<{ x: number; y: number }> = [];
      let distance = 0;
      for (let w = 0; w < scale.waypointsPerRoute; w++) {
        const nx = Math.min(side, Math.max(0, x + (rand() - 0.5) * 4000));
        const ny = Math.min(side, Math.max(0, y + (rand() - 0.5) * 4000));
        if (w > 0) distance += Math.hypot(nx - x, ny - y);
        x = nx;
        y = ny;
        points.push({ x: Math.round(x), y: Math.round(y) });
      }
      insertRoute.run(routeId, projectId, worldMapId, `Route ${i}`, 'WALK', distance, i, ts, ts);
      points.forEach((p, w) => {
        insertWaypoint.run(
          `${routeId}-wp-${w}`,
          projectId,
          routeId,
          worldMapId,
          w,
          JSON.stringify(p),
          ts,
          ts,
        );
      });
    }
  });
  build();

  return { projectId, worldMapId, terrainId, scale, extent };
}

// ---- metrics -------------------------------------------------------------------------

export interface Timing {
  readonly runs: number;
  readonly totalMs: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly maxMs: number;
}

/** Time `fn` `runs` times (after `warmup` untimed runs) and summarise. */
export function timeIt(fn: () => unknown, runs = 1, warmup = 0): Timing {
  for (let i = 0; i < warmup; i++) fn();
  const samples: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    fn();
    samples.push(performance.now() - t0);
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (q: number): number =>
    sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] as number;
  return {
    runs,
    totalMs: samples.reduce((s, v) => s + v, 0),
    p50Ms: at(0.5),
    p95Ms: at(0.95),
    maxMs: sorted[sorted.length - 1] as number,
  };
}

export interface MemorySample {
  readonly heapUsedMB: number;
  readonly rssMB: number;
}

/** Process memory (approximate: V8 heap + OS resident set; GC is not forced unless exposed). */
export function sampleMemory(): MemorySample {
  const gc = (globalThis as { gc?: () => void }).gc;
  if (typeof gc === 'function') gc();
  const m = process.memoryUsage();
  return {
    heapUsedMB: Math.round((m.heapUsed / 1048576) * 10) / 10,
    rssMB: Math.round((m.rss / 1048576) * 10) / 10,
  };
}
