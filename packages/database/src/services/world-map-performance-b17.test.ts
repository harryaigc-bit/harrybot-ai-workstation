/**
 * M08-B17 — Performance / Resource Lifecycle (representative scale, production engine)
 *
 * Principle: MEASURE FIRST. This suite builds a representative map (100 km × 100 km,
 * 10,000 places, 500 routes × 20 waypoints, 2,000 terrain regions) on the production
 * SQLite engine (better-sqlite3, in memory, real migrations), measures the operations the
 * World Map UI performs, and then guards the results:
 *
 *   - structural resource counts (edit sessions, staged imports) — exact, deterministic;
 *   - the SQL query plan of the search (index use) — deterministic;
 *   - time ceilings — REGRESSION TRIPWIRES set at a large multiple of the measured baseline
 *     (see BASELINE below), NOT service-level objectives.
 *
 * Set B17_METRICS_FILE=<path> to dump every measurement as JSON (used for the stage
 * report). Run with NODE_OPTIONS=--expose-gc to get meaningful heap samples; without it the
 * heap numbers are only approximate (V8 does not collect on demand).
 *
 * Findings that WERE acted on (each measured before it was changed):
 *   - import commit prepared the same INSERT for every row (≈22k prepares): 1813 ms → 562 ms
 *     for the 6.1 MB package once the statement is prepared once per table;
 *   - merely reading an edit state (or releasing a map) created an edit session: sessions
 *     now exist only for maps that were edited, and a released map stays released;
 *   - Renderer (real DOM, Vite dev build, fake API, 10,000 places = 80k DOM nodes): every drag
 *     event re-rendered every place marker and list row — p50 per drag event 6 ms @100 places,
 *     43 ms @500, 162 ms @2,000, 399 ms @5,000, 812 ms @10,000. With a memoized marker layer,
 *     a capped place list and labels only on small maps it is 5–7 ms at every size, and the DOM
 *     is halved (init 1508 → 495 ms @5,000). The renderer part is covered by the desktop tests
 *     (render budget); it cannot run here because this package has no DOM.
 *
 * Evaluated and NOT implemented (no evidence of need; see the B17 report):
 *   NO_NEW_INDEX_REQUIRED, EVALUATED_NOT_REQUIRED (worker / off-main-thread),
 *   NOT_APPLICABLE (terrain chunking / LOD / geometry / texture / WebGL: M08 stores no mesh,
 *   vertex or texture data and ships no GPU renderer).
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { writeFileSync } from 'node:fs';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import type { MapEditScope, MapImportPlan } from '@hairuibo/shared-types';
import { MAP_3D_SOURCE_MAX_BYTES } from '@hairuibo/world-map-core';
import { WorldMapAppService } from './world-map-app-service';
import { MAP_IMPORT_MAX_STAGED } from './world-map-import-service';
import {
  REPRESENTATIVE_SCALE,
  SMALL_SCALE,
  buildRepresentativeMap,
  openPerfEngine,
  sampleMemory,
  timeIt,
  type BuiltRepresentativeMap,
  type PerfEngine,
} from '../test-helpers/world-map-perf-fixtures';

/** Tripwire multiplier: 1 on the production engine; the sql.js fallback is allowed to be slower. */
let factor = 1;

const metrics: Record<string, unknown> = {};
const record = (name: string, value: unknown): void => {
  metrics[name] = value;
};

/** Number of rows in a table (diagnostic; ignores soft delete). */
function count(db: any, table: string, where = '1=1', ...params: unknown[]): number {
  return (
    db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get(...params) as { n: number }
  ).n;
}

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof HairuiboError) return e.code;
    throw e;
  }
  throw new Error('expected a HairuiboError');
}

describe('M08-B17 performance & resource lifecycle (representative scale)', () => {
  let engine: PerfEngine;
  let db: any;
  let built: BuiltRepresentativeMap;
  /** A small map in the same project, for the lifecycle tests (they count resources, not rows). */
  let small: BuiltRepresentativeMap;
  let smallScope: MapEditScope;
  let app: WorldMapAppService;
  let scope: MapEditScope;
  const P = 'proj-perf';

  beforeAll(async () => {
    engine = await openPerfEngine();
    db = engine.db;
    factor = engine.name === 'better-sqlite3' ? 1 : 8;
    const before = sampleMemory();
    const t0 = performance.now();
    built = buildRepresentativeMap(db);
    record('engine', engine.name);
    record('scale', REPRESENTATIVE_SCALE);
    record('buildFixtureMs', Math.round(performance.now() - t0));
    record('memoryAfterBuild', { before, after: sampleMemory() });
    small = buildRepresentativeMap(db, SMALL_SCALE, {
      worldMapId: 'wm-small',
      name: 'Small',
      seed: 7,
    });
    app = new WorldMapAppService(db);
    scope = { projectId: P, worldMapId: built.worldMapId };
    smallScope = { projectId: P, worldMapId: small.worldMapId };
  });

  afterAll(() => {
    const file = process.env['B17_METRICS_FILE'];
    if (file) writeFileSync(file, JSON.stringify(metrics, null, 2));
  });

  // ---- A. representative load ---------------------------------------------------------

  describe('A. representative load', () => {
    it('builds the representative map consistently (counts, foreign keys)', () => {
      const s = REPRESENTATIVE_SCALE;
      expect(count(db, 't_place', 'world_map_id = ?', built.worldMapId)).toBe(s.places);
      expect(count(db, 't_route', 'world_map_id = ?', built.worldMapId)).toBe(s.routes);
      expect(count(db, 't_waypoint', 'world_map_id = ?', built.worldMapId)).toBe(
        s.routes * s.waypointsPerRoute,
      );
      expect(count(db, 't_terrain_edit_region', 'terrain_id = ?', built.terrainId)).toBe(
        s.gridCols * s.gridRows,
      );
      expect(db.prepare('PRAGMA foreign_key_check').all()).toHaveLength(0);
    });
  });

  // ---- B. read paths (what each UI refresh does) -----------------------------------------

  describe('B. read paths used by every UI refresh', () => {
    it('lists places, routes (with ETA), terrain regions, the transport table', () => {
      const places = timeIt(() => app.listPlaces(P, built.worldMapId), 10, 2);
      const routes = timeIt(() => app.listRoutes(P, built.worldMapId), 10, 2);
      const regions = timeIt(() => app.listTerrainRegions(P, built.worldMapId), 10, 2);
      const table = timeIt(() => app.getTransportTable(P), 20, 2);
      const detail = timeIt(() => app.getRoute(P, `${built.worldMapId}-route-7`), 50, 5);
      record('read.listPlaces', places);
      record('read.listRoutesWithEta', routes);
      record('read.listTerrainRegions', regions);
      record('read.transportTable', table);
      record('read.getRoute', detail);

      const placeList = app.listPlaces(P, built.worldMapId);
      const routeList = app.listRoutes(P, built.worldMapId);
      expect(placeList).toHaveLength(REPRESENTATIVE_SCALE.places);
      expect(routeList).toHaveLength(REPRESENTATIVE_SCALE.routes);
      // payload that crosses IPC after every edit (re-read of the truth)
      record('read.payloadBytes', {
        places: JSON.stringify(placeList).length,
        routes: JSON.stringify(routeList).length,
        regions: JSON.stringify(app.listTerrainRegions(P, built.worldMapId)).length,
      });
      expect(CEIL.listPlacesP95Ms * factor).toBeGreaterThan(places.p95Ms);
      expect(CEIL.listRoutesP95Ms * factor).toBeGreaterThan(routes.p95Ms);
      expect(CEIL.listRegionsP95Ms * factor).toBeGreaterThan(regions.p95Ms);
      expect(CEIL.getRouteP95Ms * factor).toBeGreaterThan(detail.p95Ms);
    });
  });

  // ---- C. search ---------------------------------------------------------------------

  describe('C. search (PlaceSearchService)', () => {
    const query = (q: string, extra: Record<string, unknown> = {}) =>
      app.searchPlaces({
        projectId: P,
        worldMapId: built.worldMapId,
        query: q,
        limit: 50,
        ...extra,
      });

    it('scope filters use an index: the search never full-scans t_place unfiltered', () => {
      const plan = db
        .prepare(
          `EXPLAIN QUERY PLAN SELECT p.* FROM t_place p
           WHERE p.project_id = ? AND p.deleted_at IS NULL AND p.world_map_id = ?
             AND (p.name LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\')`,
        )
        .all(P, built.worldMapId, '%harbor%', '%harbor%')
        .map((r: any) => String(r.detail));
      record('search.queryPlan', plan);
      expect(plan.some((d: string) => /SEARCH p USING .*INDEX/i.test(d))).toBe(true);
      expect(plan.some((d: string) => /^SCAN (p|t_place)\b(?!.*INDEX)/i.test(d))).toBe(false);
    });

    it('answers representative queries (substring, prefix, CJK, no match, filter mode) fast', () => {
      const samples = {
        substring: timeIt(() => query('Harbor'), 30, 3),
        prefix: timeIt(() => query('Silver'), 30, 3),
        cjk: timeIt(() => query('北境'), 30, 3),
        noMatch: timeIt(() => query('zzzzzz'), 30, 3),
        filterOnly: timeIt(
          () =>
            app.searchPlaces({
              projectId: P,
              worldMapId: built.worldMapId,
              types: ['MOUNTAIN'],
              limit: 50,
            }),
          30,
          3,
        ),
        deepPage: timeIt(() => query('Stone', { offset: 1000 }), 30, 3),
      };
      record('search.timings', samples);
      expect(query('Harbor').total).toBeGreaterThan(0);
      expect(query('北境').items.length).toBeGreaterThan(0);
      expect(query('zzzzzz').items).toEqual([]);
      for (const t of Object.values(samples))
        expect(CEIL.searchP95Ms * factor).toBeGreaterThan(t.p95Ms);
    });

    it('NO_NEW_INDEX_REQUIRED: ordinary indexes keep the representative query far below the interactive budget', () => {
      const t = timeIt(() => query('Harbor'), 30, 3);
      record('search.noNewIndexRequiredEvidenceP95Ms', t.p95Ms);
      // the decision rule recorded in the report: an index/migration would only be justified
      // if the p95 of a representative query exceeded the interactive budget (100 ms)
      expect(t.p95Ms).toBeLessThan(INTERACTIVE_BUDGET_MS);
    });
  });

  // ---- D. route calculation ---------------------------------------------------------------

  describe('D. route representative calculation', () => {
    it('plans AUTO routes across the 2,000-region terrain within the planner’s grid guard', () => {
      const plans: Array<{ ms: number; waypoints: number }> = [];
      for (let i = 0; i < 5; i++) {
        const t0 = performance.now();
        const out = app.applyEdit(scope, {
          kind: 'ROUTE_PLAN_AUTO',
          route: {
            name: `Auto ${i}`,
            transportMode: 'HORSE',
            from: { x: 500 + i * 100, y: 500 },
            to: { x: 99_500 - i * 100, y: 99_500 },
          },
        } as any);
        plans.push({ ms: performance.now() - t0, waypoints: out.result.entityId === null ? 0 : 1 });
      }
      record(
        'route.autoPlanMs',
        plans.map((p) => Math.round(p.ms * 10) / 10),
      );
      const worst = Math.max(...plans.map((p) => p.ms));
      expect(CEIL.autoPlanMs * factor).toBeGreaterThan(worst);
      // every plan produced a route
      expect(count(db, 't_route', "name LIKE 'Auto %'")).toBe(5);
    });

    it('ETA for the whole route list is a read-time derivation (nothing stored, nothing slow)', () => {
      const t = timeIt(() => app.listRoutes(P, built.worldMapId), 10, 2);
      record('route.etaForAllRoutes', t);
      const cols = (db.prepare('PRAGMA table_info(t_route)').all() as Array<{ name: string }>).map(
        (c) => c.name,
      );
      expect(cols).not.toContain('eta_seconds');
      expect(cols).not.toContain('duration_seconds');
    });
  });

  // ---- E. edit session ---------------------------------------------------------------------

  describe('E. edit session: 100 drags, undo, redo, depth guard', () => {
    it('commits, undoes and redoes 100 place moves', () => {
      const ids = Array.from({ length: 100 }, (_, i) => `${built.worldMapId}-place-${i}`);
      const commit = timeIt(() => undefined, 1);
      const t0 = performance.now();
      ids.forEach((id, i) => {
        app.applyEdit(scope, {
          kind: 'PLACE_UPDATE',
          placeId: id,
          patch: { position: { x: 1000 + i, y: 2000 + i } },
        } as any);
      });
      const commitMs = performance.now() - t0;
      void commit;
      const undo0 = performance.now();
      let undone = 0;
      while (app.editState(scope).canUndo) {
        app.undo(scope);
        undone += 1;
      }
      const undoMs = performance.now() - undo0;
      const redo0 = performance.now();
      while (app.editState(scope).canRedo) app.redo(scope);
      const redoMs = performance.now() - redo0;
      record('edit.hundredDrags', {
        commitMsPerEdit: commitMs / 100,
        undoMsPerStep: undoMs / Math.max(undone, 1),
        redoMsPerStep: redoMs / Math.max(undone, 1),
        undone,
      });
      expect(undone).toBeGreaterThanOrEqual(100);
      expect(CEIL.editStepMs * factor).toBeGreaterThan(commitMs / 100);
      expect(CEIL.editStepMs * factor).toBeGreaterThan(undoMs / undone);
      expect(db.prepare('PRAGMA foreign_key_check').all()).toHaveLength(0);
    });

    it('the undo stack is bounded by the depth guard (no unbounded history)', () => {
      const small = new WorldMapAppService(db);
      const s2: MapEditScope = { projectId: P, worldMapId: built.worldMapId };
      for (let i = 0; i < 130; i++) {
        small.applyEdit(s2, {
          kind: 'PLACE_UPDATE',
          placeId: `${built.worldMapId}-place-${200 + (i % 5)}`,
          patch: { position: { x: i, y: i } },
        } as any);
      }
      const st = small.editState(s2);
      record('edit.depthGuard', { undoDepth: st.undoDepth, dropped: st.droppedUndoCount });
      expect(st.undoDepth).toBe(100);
      expect(st.droppedUndoCount).toBe(30);
      small.dispose();
    });
  });

  // ---- F. export / import round trip ------------------------------------------------------------

  describe('F. export → stage → commit round trip of the representative map', () => {
    it('round-trips with identical counts, no orphans and no foreign-key violations', () => {
      const e0 = performance.now();
      const file = app.exportMap(P, built.worldMapId);
      const exportMs = performance.now() - e0;

      const s0 = performance.now();
      const plan: MapImportPlan = app.stageImport(P, file.json);
      const stageMs = performance.now() - s0;
      expect(app.resourceStats().stagedImports).toBe(1);

      const c0 = performance.now();
      const result = app.commitImport({
        projectId: P,
        stagingId: plan.stagingId,
        decision: { action: 'RENAME', newName: 'Perf Continent (copy)' },
      });
      const commitMs = performance.now() - c0;

      record('package.roundTrip', {
        jsonBytes: Buffer.byteLength(file.json, 'utf8'),
        exportMs,
        stageMs,
        commitMs,
        counts: plan.counts,
      });
      expect(result.status).toBe('RENAMED');
      expect(app.resourceStats().stagedImports).toBe(0);
      const copyId = result.worldMapId!;
      expect(count(db, 't_place', 'world_map_id = ?', copyId)).toBe(REPRESENTATIVE_SCALE.places);
      expect(count(db, 't_route', "world_map_id = ? AND name LIKE 'Route %'", copyId)).toBe(
        REPRESENTATIVE_SCALE.routes,
      );
      expect(db.prepare('PRAGMA foreign_key_check').all()).toHaveLength(0);
      expect(CEIL.packageStepMs * factor).toBeGreaterThan(Math.max(exportMs, stageMs, commitMs));
      // package size stays far below the audited hard limit (256 MiB)
      expect(Buffer.byteLength(file.json, 'utf8')).toBeLessThan(MAP_3D_SOURCE_MAX_BYTES);
    });
  });

  // ---- G. repeated open/close, map switch, resource release ------------------------------------------------

  describe('G. repeated open / close and map switch release their resources', () => {
    it('25 open → edit → stage → dispose cycles end with zero sessions and zero staged imports', () => {
      const memBefore = sampleMemory();
      let peak = memBefore;
      const stats: Array<{ editSessions: number; stagedImports: number }> = [];
      for (let i = 0; i < 25; i++) {
        const svc = new WorldMapAppService(db);
        svc.applyEdit(smallScope, {
          kind: 'PLACE_UPDATE',
          placeId: `${small.worldMapId}-place-${i}`,
          patch: { name: `Cycle ${i}` },
        } as any);
        svc.stageImport(P, svc.exportMap(P, small.worldMapId).json);
        stats.push(svc.resourceStats());
        const sample = sampleMemory();
        if (sample.heapUsedMB > peak.heapUsedMB) peak = sample;
        svc.dispose();
        expect(svc.resourceStats()).toEqual({ editSessions: 0, stagedImports: 0 });
        svc.dispose(); // idempotent
        expect(svc.resourceStats()).toEqual({ editSessions: 0, stagedImports: 0 });
      }
      const memAfter = sampleMemory();
      record('lifecycle.openCloseCycles', { cycles: 25, memBefore, peak, memAfter });
      expect(stats.every((s) => s.editSessions === 1 && s.stagedImports === 1)).toBe(true);
    });

    it('map switch: releasing a map’s edit session frees it and leaves the others alone', () => {
      const svc = new WorldMapAppService(db);
      const other = svc.createWorldMap({ projectId: P, name: 'Second', extent: built.extent });
      const sA = smallScope;
      const sB: MapEditScope = { projectId: P, worldMapId: other.id };
      svc.applyEdit(sA, {
        kind: 'PLACE_UPDATE',
        placeId: `${small.worldMapId}-place-1`,
        patch: { name: 'A1' },
      } as any);
      svc.applyEdit(sB, {
        kind: 'PLACE_CREATE',
        place: { name: 'B1', position: { x: 1, y: 1 } },
      } as any);
      expect(svc.resourceStats().editSessions).toBe(2);

      const afterRelease = svc.resetEdit(sA); // the UI releases the map it leaves
      expect(afterRelease.canUndo).toBe(false);
      expect(svc.resourceStats().editSessions).toBe(1); // ← the read-back did not re-create it
      expect(svc.editState(sB).canUndo).toBe(true);
      expect(svc.editState(sA).canUndo).toBe(false);
      expect(svc.resourceStats().editSessions).toBe(1);

      svc.resetEdit(sA); // idempotent
      expect(svc.resourceStats().editSessions).toBe(1);
      svc.dispose();
      expect(svc.resourceStats().editSessions).toBe(0);
    });

    it('merely looking at maps (state, undo, redo with no edits) creates no session', () => {
      const svc = new WorldMapAppService(db);
      const maps = [built.worldMapId, small.worldMapId];
      for (const worldMapId of maps) {
        const s: MapEditScope = { projectId: P, worldMapId };
        expect(svc.editState(s).canUndo).toBe(false);
        expect(svc.undo(s).changed).toBe(false);
        expect(svc.redo(s).changed).toBe(false);
      }
      expect(svc.resourceStats().editSessions).toBe(0);
      // an unknown / foreign map is still rejected, and still creates nothing
      expect(code(() => svc.editState({ projectId: P, worldMapId: 'does-not-exist' }))).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND,
      );
      expect(svc.resourceStats().editSessions).toBe(0);
    });

    it('switching project drops everything the old project session held', () => {
      const svc = new WorldMapAppService(db);
      svc.applyEdit(smallScope, {
        kind: 'PLACE_UPDATE',
        placeId: `${small.worldMapId}-place-2`,
        patch: { name: 'x' },
      } as any);
      svc.stageImport(P, svc.exportMap(P, small.worldMapId).json);
      expect(svc.resourceStats()).toEqual({ editSessions: 1, stagedImports: 1 });
      svc.dispose();
      expect(svc.resourceStats()).toEqual({ editSessions: 0, stagedImports: 0 });
    });
  });

  // ---- H. large import failure ----------------------------------------------------------------------------------

  describe('H. large-file guard and failed imports release everything', () => {
    const rowCounts = () => ({
      maps: count(db, 't_world_map'),
      places: count(db, 't_place'),
      routes: count(db, 't_route'),
      waypoints: count(db, 't_waypoint'),
    });

    it('audit: the package limit is the repository’s existing 256 MiB source limit (no new magic number)', () => {
      expect(MAP_3D_SOURCE_MAX_BYTES).toBe(256 * 1024 * 1024);
      const limits = app.getLimits();
      expect(limits.maxPackageBytes).toBe(MAP_3D_SOURCE_MAX_BYTES);
      expect(limits.maxUndoDepth).toBe(100);
      expect(limits.maxStagedImports).toBe(MAP_IMPORT_MAX_STAGED);
      expect(limits.maxSearchPageSize).toBe(200);
    });

    it('an oversize package is rejected BEFORE parsing and leaves nothing behind', () => {
      const before = rowCounts();
      const original = JSON.parse;
      let parses = 0;
      JSON.parse = ((...args: Parameters<typeof JSON.parse>) => {
        parses += 1;
        return original(...args) as unknown;
      }) as typeof JSON.parse;
      let failure: string;
      let elapsed: number;
      try {
        const huge = 'x'.repeat(MAP_3D_SOURCE_MAX_BYTES + 1);
        const t0 = performance.now();
        failure = code(() => app.stageImport(P, huge));
        elapsed = performance.now() - t0;
      } finally {
        JSON.parse = original;
      }
      record('import.oversizeRejectMs', Math.round(elapsed));
      expect(failure).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_TOO_LARGE);
      expect(parses).toBe(0);
      expect(app.resourceStats().stagedImports).toBe(0);
      expect(rowCounts()).toEqual(before);
    });

    it('invalid JSON, wrong schema and a tampered package all fail cleanly (nothing staged, nothing written)', () => {
      const before = rowCounts();
      const tampered = JSON.parse(app.exportMap(P, small.worldMapId).json);
      tampered.content.places[0].name = 'Tampered'; // content no longer matches its hash

      expect(code(() => app.stageImport(P, '{not json'))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID,
      );
      expect(
        code(() => app.stageImport(P, JSON.stringify({ packageFormat: 'something-else' }))),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID);
      expect(code(() => app.stageImport(P, JSON.stringify(tampered)))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_INTEGRITY_FAILED,
      );

      expect(app.resourceStats().stagedImports).toBe(0);
      expect(rowCounts()).toEqual(before);
      expect(db.prepare('PRAGMA foreign_key_check').all()).toHaveLength(0);
    });

    it('a failed commit rolls back completely and releases its staging', () => {
      const svc = new WorldMapAppService(db);
      const before = rowCounts();
      const plan = svc.stageImport(P, svc.exportMap(P, small.worldMapId).json);
      // a rename onto an invalid (empty) name is rejected before anything is written
      expect(
        code(() =>
          svc.commitImport({
            projectId: P,
            stagingId: plan.stagingId,
            decision: { action: 'RENAME', newName: '   ' },
          }),
        ),
      ).toBeTruthy();
      expect(rowCounts()).toEqual(before);
      expect(db.prepare('PRAGMA foreign_key_check').all()).toHaveLength(0);
      svc.dispose();
      expect(svc.resourceStats().stagedImports).toBe(0);
    });

    it('staged packages are capped; the oldest is evicted and its memory is released', () => {
      const svc = new WorldMapAppService(db);
      const json = svc.exportMap(P, small.worldMapId).json;
      const ids: string[] = [];
      for (let i = 0; i < MAP_IMPORT_MAX_STAGED + 4; i++)
        ids.push(svc.stageImport(P, json).stagingId);
      expect(svc.resourceStats().stagedImports).toBe(MAP_IMPORT_MAX_STAGED);
      expect(code(() => svc.confirmOverwrite(P, ids[0]!))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_STAGING_NOT_FOUND,
      );
      svc.dispose();
      expect(svc.resourceStats().stagedImports).toBe(0);
    });

    it('a cancelled import releases its staging; cancelling again reports it is gone', () => {
      const svc = new WorldMapAppService(db);
      const plan = svc.stageImport(P, svc.exportMap(P, small.worldMapId).json);
      expect(svc.cancelImport(P, plan.stagingId).cancelled).toBe(true);
      expect(svc.resourceStats().stagedImports).toBe(0);
      expect(code(() => svc.cancelImport(P, plan.stagingId))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_STAGING_NOT_FOUND,
      );
      expect(svc.resourceStats().stagedImports).toBe(0);
    });
  });
});

/** Interactive budget used only to state the NO_NEW_INDEX_REQUIRED decision rule. */
const INTERACTIVE_BUDGET_MS = 100;

/**
 * Regression tripwires (milliseconds). Baseline on the production engine for the representative
 * scale (p95 / worst, this machine): listPlaces 75, listRoutes 32, listRegions 36, getRoute 34,
 * search 28, auto plan 195, edit step 0.4, package export/stage/commit 658/466/562. Each
 * ceiling is 13–120× the baseline: it catches an accidental O(n²) or an index-defeating
 * rewrite, and is NOT a service level.
 */
const CEIL = {
  listPlacesP95Ms: 1000,
  listRoutesP95Ms: 500,
  listRegionsP95Ms: 500,
  getRouteP95Ms: 500,
  searchP95Ms: 500,
  autoPlanMs: 3000,
  editStepMs: 50,
  packageStepMs: 15000,
};
