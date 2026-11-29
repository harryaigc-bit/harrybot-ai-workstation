/**
 * M08-B14 World Map Import / Export (real production migrations)
 *
 * A. Package spec vs real schema (drift guard)
 * B. Export content and rules
 * C. Staging: schema check, integrity, size guard, plan
 * D. Round trip (same project) with structural equality
 * E. Cross-project import (assets / locations / project ids)
 * F. Conflict decisions: IMPORT / RENAME / CANCEL
 * G. Overwrite and its second confirmation
 * H. Rollback and failure atomicity
 * I. Derived data, ids, Global DB, speed profile
 */

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import {
  MAP_PACKAGE_FORMAT,
  MAP_PACKAGE_SCHEMA_VERSION,
  MAP_PACKAGE_SECTIONS,
  TERRAIN_EDIT_OPERATION_TYPES,
  type MapPackage,
} from '@hairuibo/shared-types';
import {
  MAP_PACKAGE_SECTION_SPECS,
  getPackageSectionSpec,
  PACKAGE_WORLD_MAP_COLUMNS,
  PACKAGE_INTERNAL_ONLY_COLUMNS,
  canonicalStringify,
} from '@hairuibo/world-map-core';
import { WorldMapExportService } from './world-map-export-service';
import { MAP_PACKAGE_MAX_BYTES, WorldMapImportService } from './world-map-import-service';
import { RouteService } from './route-service';
import { TransportSpeedProfileService } from './transport-speed-profile-service';
import { Sha256Service } from './sha256-service';
import { DATABASE_SCOPES } from '../contexts/database-scope';
import { MigrationRunner } from '../migrations/migration-runner';
import { getMigrationsForScope } from '../migrations/builtin-migrations';
import {
  createMigratedProjectDb,
  foreignKeyViolations,
  initSqlJsOnce,
  insertProject,
  insertWorldMap,
  type BetterSqlite3Database,
} from '../test-helpers/world-map-fixtures';
import { createTestDatabase } from '../test-helpers/sqlite-adapter';
import { toLegacyPackage } from '../test-helpers/legacy-map-package';

const P = 'proj-1';
const P2 = 'proj-2';
const MAP = 'wm-1';
const FIXED = new Date('2026-03-01T12:00:00.000Z');
const sha = new Sha256Service();

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof HairuiboError) return e.code;
    throw e;
  }
  throw new Error('expected a HairuiboError');
}

/** A real SHA-256 identity per asset id (CR-04 B14: dependencies are identified by SHA-256). */
function assetHash(id: string): string {
  return createHash('sha256').update(id).digest('hex');
}

function insertAsset(db: BetterSqlite3Database, id: string, projectId: string, state = 'ACTIVE') {
  db.prepare(
    `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256, lifecycle_state, health_state)
     VALUES (?, ?, 'OTHER', ?, 'application/octet-stream', ?, 1, ?, ?, 'HEALTHY')`,
  ).run(id, projectId, id, `assets/${id}.bin`, assetHash(id), state);
  // a real asset always has its stored version (the exact identity CR-04 B14 pins by SHA-256)
  db.prepare(
    `INSERT INTO t_asset_version (id, asset_id, version_number, storage_path, hash_sha256, size_bytes, mime_type, created_by_operation)
     VALUES (?, ?, 1, ?, ?, 1, 'application/octet-stream', 'IMPORT')`,
  ).run(`ver-${id}`, id, `assets/${id}.bin`, assetHash(id));
  db.prepare(`UPDATE t_asset SET current_version_id = ? WHERE id = ?`).run(`ver-${id}`, id);
}

function insertLocation(db: BetterSqlite3Database, id: string, projectId: string) {
  db.prepare(
    `INSERT INTO t_location (id, project_id, name, type, indoor_outdoor) VALUES (?, ?, ?, 'BUILDING', 'INDOOR')`,
  ).run(id, projectId, `Location ${id}`);
}

interface Seed {
  readonly projectId: string;
  readonly mapId: string;
  readonly routeId: string;
  readonly deletedRouteId: string;
  readonly allSourceIds: string[];
}

/** A rich map: every package section is non-empty, plus soft-deleted rows that must NOT be exported. */
function seedMap(db: BetterSqlite3Database, projectId = P, mapId = MAP): Seed {
  const k = (s: string) => `${s}-${mapId}`;
  insertWorldMap(db, {
    id: mapId,
    projectId,
    name: 'Realm',
    extent: { minX: 0, minY: 0, maxX: 1000, maxY: 1000 },
    scale: { metersPerUnit: 0.5, unit: 'METER', label: 'half-meter' },
  });
  db.prepare(
    `UPDATE t_world_map SET description = 'the realm', metadata = '{"k":1}', sort_order = 3 WHERE id = ?`,
  ).run(mapId);

  insertLocation(db, k('loc'), projectId);
  insertAsset(db, k('asset-1'), projectId);
  insertAsset(db, k('asset-2'), projectId);

  db.prepare(
    `INSERT INTO t_region (id, project_id, world_map_id, name, type, extent_json, sort_order) VALUES (?, ?, ?, 'North', 'DISTRICT', '{"minX":0,"minY":0,"maxX":500,"maxY":500}', 1)`,
  ).run(k('reg'), projectId, mapId);
  db.prepare(
    `INSERT INTO t_region (id, project_id, world_map_id, name, type, deleted_at) VALUES (?, ?, ?, 'Gone', 'DISTRICT', '2026-01-01T00:00:00Z')`,
  ).run(k('reg-deleted'), projectId, mapId);
  for (const [id, name, order] of [
    [k('area-1'), 'Keep', 1],
    [k('area-2'), 'Gate', 2],
  ] as const) {
    db.prepare(
      `INSERT INTO t_spatial_area (id, project_id, region_id, world_map_id, name, type, position_json, sort_order) VALUES (?, ?, ?, ?, ?, 'BUILDING', '{"x":5,"y":5}', ?)`,
    ).run(id, projectId, k('reg'), mapId, name, order);
  }
  db.prepare(
    `INSERT INTO t_spatial_relation (id, project_id, world_map_id, source_area_id, target_area_id, direction, distance, label, sort_order) VALUES (?, ?, ?, ?, ?, 'NORTH_OF', 42.5, 'road', 1)`,
  ).run(k('rel'), projectId, mapId, k('area-1'), k('area-2'));

  db.prepare(
    `INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version, model_json, canonical_bounds_json, elevation_mapping_json)
     VALUES (?, ?, ?, 'NORMALIZED', '2.0.0', '{"mesh":"inline"}', '{"minX":0}', '{"min":0,"max":100}')`,
  ).run(k('terrain'), projectId, mapId);
  db.prepare(
    `INSERT INTO t_terrain_source (id, project_id, terrain_id, source_asset_id, source_type, adapter_id, source_hash_sha256, normalization_version)
     VALUES (?, ?, ?, ?, 'MODEL', 'GLB', ?, '2.0.0')`,
  ).run(k('tsrc'), projectId, k('terrain'), k('asset-1'), assetHash(k('asset-1')));
  for (const [id, name, ext, passability] of [
    [k('er-1'), 'River', '{"minX":450,"minY":0,"maxX":550,"maxY":800}', 'IMPASSABLE'],
    [k('er-2'), 'Pass', '{"minX":100,"minY":100,"maxX":200,"maxY":200}', 'RESTRICTED'],
  ] as const) {
    db.prepare(
      `INSERT INTO t_terrain_edit_region (id, project_id, terrain_id, name, type, extent_json) VALUES (?, ?, ?, ?, 'ZONE', ?)`,
    ).run(id, projectId, k('terrain'), name, ext);
    db.prepare(
      `INSERT INTO t_terrain_region_semantics (id, project_id, terrain_id, region_id, passability) VALUES (?, ?, ?, ?, ?)`,
    ).run(`sem-${id}`, projectId, k('terrain'), id, passability);
  }
  const opType = TERRAIN_EDIT_OPERATION_TYPES[0];
  db.prepare(
    `INSERT INTO t_terrain_edit_operation (id, project_id, terrain_id, region_id, operation_type, parameters_json, sort_order, enabled) VALUES (?, ?, ?, ?, ?, '{"deltaMeters":2}', 1, 1)`,
  ).run(k('op-1'), projectId, k('terrain'), k('er-1'), opType);
  db.prepare(
    `INSERT INTO t_terrain_edit_operation (id, project_id, terrain_id, region_id, operation_type, parameters_json, sort_order, enabled) VALUES (?, ?, ?, NULL, ?, '{"deltaMeters":1}', 2, 0)`,
  ).run(k('op-2'), projectId, k('terrain'), opType);

  db.prepare(
    `INSERT INTO t_place (id, project_id, world_map_id, region_id, name, type, description, position_json, location_id, location_provenance, terrain_id, terrain_region_id, metadata, sort_order)
     VALUES (?, ?, ?, ?, 'Harbor', 'ROAD', 'busy', '{"x":10,"y":20}', ?, 'MANUAL', ?, ?, '{"m":1}', 1)`,
  ).run(k('place-a'), projectId, mapId, k('reg'), k('loc'), k('terrain'), k('er-1'));
  db.prepare(
    `INSERT INTO t_place (id, project_id, world_map_id, name, type, position_json, sort_order) VALUES (?, ?, ?, 'Pass road', 'ROAD', '{"x":900,"y":900}', 2)`,
  ).run(k('place-b'), projectId, mapId);
  db.prepare(
    `INSERT INTO t_place (id, project_id, world_map_id, name, type, deleted_at) VALUES (?, ?, ?, 'Deleted place', 'ROAD', '2026-01-01T00:00:00Z')`,
  ).run(k('place-deleted'), projectId, mapId);

  const routes = new RouteService(db as any);
  const hand = routes.createHandDrawnRoute({
    projectId,
    worldMapId: mapId,
    name: 'Trade road',
    transportMode: 'HORSE',
    waypoints: [
      { position: { x: 10, y: 20 }, placeId: k('place-a'), name: 'Start' },
      { position: { x: 300, y: 400 } },
      { position: { x: 900, y: 900 }, placeId: k('place-b') },
    ],
  });
  const gone = routes.createHandDrawnRoute({
    projectId,
    worldMapId: mapId,
    name: 'Deleted road',
    waypoints: [{ position: { x: 1, y: 1 } }, { position: { x: 2, y: 2 } }],
  });
  routes.deleteRoute(gone.route.id, projectId);

  db.prepare(
    `INSERT INTO t_asset_reference (id, project_id, asset_id, domain_type, target_type, target_id, role, context) VALUES (?, ?, ?, 'WORLD_MAP', 'WORLD_MAP', ?, 'BACKGROUND', '{"w":100}')`,
  ).run(k('aref'), projectId, k('asset-1'), mapId);
  db.prepare(
    `INSERT INTO t_asset_reference (id, project_id, asset_id, domain_type, target_type, target_id, role) VALUES (?, ?, ?, 'WORLD_MAP', 'WORLD_MAP', 'some-other-map', 'BACKGROUND')`,
  ).run(k('aref-other'), projectId, k('asset-2'));

  new TransportSpeedProfileService(db as any).setSpeed({
    projectId,
    transportMode: 'HORSE',
    speedMetersPerSecond: 6.5,
    label: 'fast horses',
  });

  const ids = [
    mapId,
    k('reg'),
    k('area-1'),
    k('area-2'),
    k('rel'),
    k('terrain'),
    k('tsrc'),
    k('er-1'),
    k('er-2'),
    k('op-1'),
    k('op-2'),
    k('place-a'),
    k('place-b'),
    hand.route.id,
    ...hand.waypoints.map((w) => w.id),
    k('aref'),
  ];
  return {
    projectId,
    mapId,
    routeId: hand.route.id,
    deletedRouteId: gone.route.id,
    allSourceIds: ids,
  };
}

/** IDs → ordinal labels so two packages of the same data (different ids/row order) compare equal. */
function normalize(pkg: MapPackage, opts: { ignoreMapName?: boolean } = {}): unknown {
  const labels = new Map<string, string>();
  const refColsBySection = new Map(
    MAP_PACKAGE_SECTION_SPECS.map((s) => [s.section, new Set(s.refs.map((r) => r.column))]),
  );
  const sorted: Record<string, any[]> = {};
  for (const spec of MAP_PACKAGE_SECTION_SPECS) {
    const refCols = refColsBySection.get(spec.section)!;
    const signature = (row: any) =>
      canonicalStringify(
        Object.fromEntries(
          Object.entries(row).filter(([key]) => key !== 'id' && !refCols.has(key)),
        ),
      );
    const rows = [...pkg.content[spec.section]].sort((a: any, b: any) =>
      signature(a) < signature(b) ? -1 : signature(a) > signature(b) ? 1 : 0,
    );
    rows.forEach((r: any, i) => labels.set(`${spec.section}:${r.id}`, `${spec.section}#${i}`));
    sorted[spec.section] = rows;
  }
  const out: Record<string, unknown> = {};
  for (const spec of MAP_PACKAGE_SECTION_SPECS) {
    out[spec.section] = sorted[spec.section]!.map((row: any) => {
      const copy: Record<string, unknown> = { label: labels.get(`${spec.section}:${row.id}`) };
      for (const [key, value] of Object.entries(row)) {
        if (key === 'id') continue;
        const ref = spec.refs.find((r) => r.column === key);
        if (ref !== undefined && value !== null) {
          copy[key] = ref.to === 'map' ? 'MAP' : labels.get(`${ref.to}:${String(value)}`);
        } else if (spec.section === 'places' && key === 'location_provenance') {
          copy[key] = value === null ? null : 'LINKED';
        } else {
          copy[key] = value;
        }
      }
      return copy;
    });
  }
  const map: any = { ...pkg.content.map };
  delete map.id;
  if (opts.ignoreMapName) delete map.name;
  return { map, unit: pkg.content.unit, ...out };
}

/** Re-sign a modified package so integrity passes (used to test validation beyond hashing). */
function resign(pkg: any): any {
  const content = pkg.content;
  const sectionHashes: Record<string, string> = {
    map: sha.hashString(canonicalStringify(content.map)).hex,
    unit: sha.hashString(canonicalStringify(content.unit)).hex,
  };
  // every section present (the 13 legacy ones, plus the 1.1.0 sections of a 1.1.0 package)
  for (const s of Object.keys(content).filter((k) => k !== 'map' && k !== 'unit'))
    sectionHashes[s] = sha.hashString(canonicalStringify(content[s])).hex;
  return {
    ...pkg,
    integrity: {
      algorithm: 'SHA-256',
      contentHash: sha.hashString(canonicalStringify(content)).hex,
      sectionHashes,
    },
  };
}

/** Give a package a different map id/name, rewriting every row that references the map. */
function withMapIdentity(pkg: MapPackage, id: string, name: string): any {
  const copy: any = JSON.parse(JSON.stringify(pkg));
  const old = copy.content.map.id;
  copy.content.map.id = id;
  copy.content.map.name = name;
  copy.manifest.worldMapId = id;
  for (const spec of MAP_PACKAGE_SECTION_SPECS) {
    for (const row of copy.content[spec.section]) {
      for (const r of spec.refs) if (r.to === 'map' && row[r.column] === old) row[r.column] = id;
    }
  }
  return resign(copy);
}

function countRows(db: BetterSqlite3Database, table: string, where = '1=1'): number {
  return (db.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE ${where}`).get() as any).c;
}

const MAP_TABLES = [
  't_world_map',
  't_region',
  't_spatial_area',
  't_spatial_relation',
  't_terrain',
  't_terrain_source',
  't_terrain_edit_region',
  't_terrain_edit_operation',
  't_terrain_region_semantics',
  't_place',
  't_route',
  't_waypoint',
  't_asset_reference',
];

function snapshot(db: BetterSqlite3Database): string {
  return JSON.stringify(MAP_TABLES.map((t) => db.prepare(`SELECT * FROM ${t} ORDER BY id`).all()));
}

describe('M08-B14 World Map import / export', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  let db: BetterSqlite3Database;
  let exporter: WorldMapExportService;
  let importer: WorldMapImportService;
  let seed: Seed;

  beforeEach(() => {
    db = createMigratedProjectDb();
    insertProject(db, P);
    insertProject(db, P2);
    seed = seedMap(db);
    exporter = new WorldMapExportService(db as any, { now: () => FIXED });
    importer = new WorldMapImportService(db as any);
  });

  /**
   * CR-04 B14: this file pins the LEGACY 1.0.0 contract and its import path. The exporter writes
   * 1.1.0 now, so the legacy tests render the 1.0.0 shape of the same data (see toLegacyPackage);
   * the 1.1.0 behaviour is covered by map-package-v11-*.test.ts.
   */
  const exportPkg = () => toLegacyPackage(exporter.exportMap(MAP, P));
  const asJson = (pkg: unknown) => JSON.stringify(pkg);

  // ---- A -------------------------------------------------------------------

  describe('A. package spec matches the real schema (drift guard)', () => {
    it('every section spec lists exactly the real table columns (minus never-exported ones)', () => {
      for (const spec of MAP_PACKAGE_SECTION_SPECS) {
        const real = (db.prepare(`PRAGMA table_info(${spec.table})`).all() as any[]).map(
          (c) => c.name as string,
        );
        const expected = [
          'id',
          'project_id',
          'created_at',
          'updated_at',
          ...(spec.softDelete ? ['deleted_at'] : []),
          ...(PACKAGE_INTERNAL_ONLY_COLUMNS[spec.table] ?? []),
          ...spec.columns,
        ];
        expect([...real].sort(), `${spec.table}`).toEqual([...expected].sort());
      }
    });

    it('Pre-M14: internal placement_json stays persistent but never enters the package', () => {
      const terrainId = (
        db
          .prepare('SELECT id FROM t_terrain WHERE world_map_id = ? AND deleted_at IS NULL')
          .get(MAP) as any
      ).id as string;
      const before = asJson(exportPkg());
      const placement =
        '{"contractVersion":"1.0.0","origin":{"x":5,"y":6,"elevation":7},"rotationDegrees":45,"scale":2}';
      db.prepare('UPDATE t_terrain SET placement_json = ? WHERE id = ?').run(placement, terrainId);

      // the sealed package format is unchanged: byte-identical export, no placement anywhere
      const after = asJson(exportPkg());
      expect(after).toBe(before);
      expect(after).not.toContain('placement');
      for (const row of exportPkg().content.terrains) {
        expect(Object.keys(row).sort()).toEqual(
          ['id', ...getPackageSectionSpec('terrains').columns].sort(),
        );
      }
      // still persistent internally
      expect(
        db.prepare('SELECT placement_json FROM t_terrain WHERE id = ?').get(terrainId),
      ).toEqual({
        placement_json: placement,
      });

      // import keeps working; the imported terrain starts with the identity placement (NULL)
      const plan = importer.stage(P, after);
      const result = importer.commit({
        projectId: P,
        stagingId: plan.stagingId,
        decision: { action: 'RENAME' },
      });
      expect(
        db
          .prepare(
            'SELECT placement_json FROM t_terrain WHERE world_map_id = ? AND deleted_at IS NULL',
          )
          .get(result.worldMapId),
      ).toEqual({ placement_json: null });
      expect(
        db.prepare('SELECT placement_json FROM t_terrain WHERE id = ?').get(terrainId),
      ).toEqual({
        placement_json: placement,
      });
      expect(foreignKeyViolations(db)).toBe(0);
    });

    it('the WorldMap row columns match too', () => {
      const real = (db.prepare('PRAGMA table_info(t_world_map)').all() as any[]).map(
        (c) => c.name as string,
      );
      expect([...real].sort()).toEqual(
        [
          'id',
          'project_id',
          'created_at',
          'updated_at',
          'deleted_at',
          ...PACKAGE_WORLD_MAP_COLUMNS,
        ].sort(),
      );
    });
  });

  // ---- B -------------------------------------------------------------------

  describe('B. export', () => {
    it('an unexpected failure while exporting is reported as MAP_EXPORT_FAILED (with its scope) and changes nothing', () => {
      const before = JSON.stringify(db.prepare('SELECT * FROM t_world_map ORDER BY id').all());
      db.exec('ALTER TABLE t_waypoint RENAME TO t_waypoint_gone');
      let error: HairuiboError | null = null;
      try {
        exportPkg();
      } catch (e) {
        error = e as HairuiboError;
      } finally {
        db.exec('ALTER TABLE t_waypoint_gone RENAME TO t_waypoint');
      }
      expect(error).toBeInstanceOf(HairuiboError);
      expect(error!.code).toBe(WORLD_MAP_ERROR_CODES.MAP_EXPORT_FAILED);
      expect(error!.context).toMatchObject({ worldMapId: MAP, projectId: P });
      expect(JSON.stringify(db.prepare('SELECT * FROM t_world_map ORDER BY id').all())).toBe(
        before,
      );
      // the failure left nothing behind: exporting works again
      expect(exportPkg().content.map.id).toBe(MAP);
    });

    it('writes a complete, versioned manifest compatible with the B03 MapExportManifest', () => {
      // CR-04 B14: the exporter itself writes 1.1.0 (the legacy 1.0.0 rendering is pinned separately)
      const pkg = exporter.exportMap(MAP, P);
      expect(MAP_PACKAGE_SCHEMA_VERSION).toBe('1.1.0');
      expect(pkg.packageFormat).toBe(MAP_PACKAGE_FORMAT);
      expect(pkg.manifest).toMatchObject({
        schemaVersion: MAP_PACKAGE_SCHEMA_VERSION,
        worldMapId: MAP,
        exportedAt: FIXED.toISOString(),
        format: 'JSON',
      });
      const meta = JSON.parse(pkg.manifest.metadata!);
      expect(meta).toMatchObject({ sourceMapName: 'Realm', unit: 'METER' });
      expect(meta.counts.places).toBe(2);
    });

    it('covers terrain, features (places), places, routes, scale, unit and metadata', () => {
      const c = exportPkg().content;
      expect(c.map).toMatchObject({
        id: MAP,
        name: 'Realm',
        description: 'the realm',
        metadata: '{"k":1}',
        sortOrder: 3,
        extent: { minX: 0, minY: 0, maxX: 1000, maxY: 1000 },
        scale: { metersPerUnit: 0.5, unit: 'METER', label: 'half-meter' },
      });
      expect(c.unit).toBe('METER');
      expect(c.terrains).toHaveLength(1);
      expect(c.terrainSources).toHaveLength(1);
      expect(c.terrainEditRegions).toHaveLength(2);
      expect(c.terrainEditOperations).toHaveLength(2);
      expect(c.terrainRegionSemantics).toHaveLength(2);
      expect(c.regions).toHaveLength(1);
      expect(c.spatialAreas).toHaveLength(2);
      expect(c.spatialRelations).toHaveLength(1);
      expect(c.places).toHaveLength(2);
      expect(c.routes).toHaveLength(1);
      expect(c.waypoints).toHaveLength(3);
      expect(c.assetReferences).toHaveLength(1);
    });

    it('exports only active rows: soft-deleted places / routes / regions are absent', () => {
      const c = exportPkg().content;
      const names = c.places.map((p) => p['name']);
      expect(names).toEqual(expect.arrayContaining(['Harbor', 'Pass road']));
      expect(names).not.toContain('Deleted place');
      expect(c.routes.map((r) => r['name'])).toEqual(['Trade road']);
      expect(c.regions.map((r) => r['name'])).toEqual(['North']);
    });

    it('never exports project ids, timestamps or deleted_at', () => {
      const text = asJson(exportPkg());
      expect(text).not.toContain('project_id');
      expect(text).not.toContain('created_at');
      expect(text).not.toContain('updated_at');
      expect(text).not.toContain('deleted_at');
      expect(text).not.toContain(`"${P}"`);
    });

    it('never embeds absolute file paths or asset content; assets stay references', () => {
      const text = asJson(exportPkg());
      expect(text).not.toContain('/test/');
      expect(text).not.toContain('storage_path');
      expect(text).not.toMatch(/[A-Za-z]:\\\\/);
      const refs = exportPkg().content.assetReferences;
      expect(refs[0]).toMatchObject({
        asset_id: `asset-1-${MAP}`,
        role: 'BACKGROUND',
        target_id: MAP,
      });
      // an asset reference of another map is not exported
      expect(refs.map((r) => r.id)).toEqual([`aref-${MAP}`]);
    });

    it('does NOT carry the Project transport speed profile', () => {
      const text = asJson(exportPkg()).toLowerCase();
      expect(text).not.toContain('speed');
      expect(text).not.toContain('6.5');
      expect(text).not.toContain('fast horses');
      expect(MAP_PACKAGE_SECTIONS.some((s) => /speed|transport/i.test(s))).toBe(false);
    });

    it('is deterministic: exporting unchanged data twice gives identical hashes and content', () => {
      const a = exportPkg();
      const b = exportPkg();
      expect(b.integrity).toEqual(a.integrity);
      expect(canonicalStringify(b.content)).toBe(canonicalStringify(a.content));
    });

    it('the integrity block verifies against the content', () => {
      const pkg = exportPkg();
      expect(pkg.integrity.contentHash).toBe(sha.hashString(canonicalStringify(pkg.content)).hex);
      for (const s of MAP_PACKAGE_SECTIONS) {
        expect(pkg.integrity.sectionHashes[s]).toBe(
          sha.hashString(canonicalStringify(pkg.content[s])).hex,
        );
      }
    });

    it('route waypoints are exported in order with positions and place links', () => {
      const c = exportPkg().content;
      const ordered = [...c.waypoints].sort(
        (a, b) => Number(a['sequence']) - Number(b['sequence']),
      );
      expect(ordered.map((w) => JSON.parse(String(w['position_json'])))).toEqual([
        { x: 10, y: 20 },
        { x: 300, y: 400 },
        { x: 900, y: 900 },
      ]);
      expect(ordered[0]!['place_id']).toBe(`place-a-${MAP}`);
    });

    it('references to rows that are not exported are nulled (optional) — a package is always self-consistent', () => {
      db.prepare(`UPDATE t_region SET deleted_at = '2026-02-02T00:00:00Z' WHERE id = ?`).run(
        `reg-${MAP}`,
      );
      const c = exportPkg().content;
      expect(c.regions).toEqual([]);
      expect(c.spatialAreas).toEqual([]); // areas need their (now deleted) region: dropped
      expect(c.spatialRelations).toEqual([]); // relations need their areas: dropped
      const place = c.places.find((p) => p['name'] === 'Harbor')!;
      expect(place['region_id']).toBeNull();
      const reparsed = new WorldMapImportService(db as any).stage(
        P2,
        asJson(resign(exporter.exportMap(MAP, P))),
      );
      expect(reparsed.counts.regions).toBe(0);
    });

    it('rejects another project’s map and unknown maps; export is read-only', () => {
      expect(code(() => exporter.exportMap(MAP, P2))).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_PROJECT_MISMATCH,
      );
      expect(code(() => exporter.exportMap('ghost', P))).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND,
      );
      const before = snapshot(db);
      exporter.exportMap(MAP, P);
      exporter.exportMapToJson(MAP, P);
      expect(snapshot(db)).toBe(before);
    });

    it('exports an empty-but-valid map', () => {
      insertWorldMap(db, { id: 'wm-empty', projectId: P, name: 'Empty', extent: null });
      const pkg = exporter.exportMap('wm-empty', P);
      expect(pkg.content.unit).toBeNull();
      expect(MAP_PACKAGE_SECTIONS.every((s) => pkg.content[s].length === 0)).toBe(true);
      expect(() => importer.stage(P, asJson(pkg))).not.toThrow();
    });
  });

  // ---- C -------------------------------------------------------------------

  describe('C. staging: schema check, integrity, size, plan', () => {
    it('stage writes nothing to the formal tables', () => {
      const before = snapshot(db);
      const plan = importer.stage(P, asJson(exportPkg()));
      expect(snapshot(db)).toBe(before);
      expect(plan.stagingId).toBeTruthy();
      expect(importer.stagedCount).toBe(1);
    });

    it('accepts text or an already-parsed object', () => {
      expect(() => importer.stage(P, exportPkg())).not.toThrow();
      expect(() => importer.stage(P, asJson(exportPkg()))).not.toThrow();
    });

    it('the plan describes source, counts, conflicts and available actions', () => {
      const plan = importer.stage(P, asJson(exportPkg()));
      expect(plan.source).toMatchObject({
        worldMapId: MAP,
        mapName: 'Realm',
        schemaVersion: '1.0.0',
      });
      expect(plan.contentHash).toBe(exportPkg().integrity.contentHash);
      expect(plan.counts).toMatchObject({ places: 2, routes: 1, waypoints: 3, terrains: 1 });
      expect(plan.conflicts.map((c) => c.kind).sort()).toEqual(['ID', 'NAME']);
      expect(plan.availableActions).toEqual(['RENAME', 'OVERWRITE', 'CANCEL']);
      expect(plan.overwriteTarget).toEqual({ worldMapId: MAP, name: 'Realm' });
    });

    it('rejects invalid JSON, non-package JSON and malformed packages (MAP_IMPORT_INVALID)', () => {
      for (const bad of ['{not json', '[]', '{}', JSON.stringify({ packageFormat: 'x' }), 'null']) {
        expect(code(() => importer.stage(P, bad))).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID);
      }
      const broken: any = JSON.parse(asJson(exportPkg()));
      broken.content.places[0].type = 'PORTAL';
      expect(code(() => importer.stage(P, asJson(resign(broken))))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID,
      );
      expect(importer.stagedCount).toBe(0);
    });

    it('rejects an unsupported schema version (MAP_IMPORT_SCHEMA_UNSUPPORTED)', () => {
      for (const v of ['2.0.0', '1.7.0', '0.1.0']) {
        const pkg: any = JSON.parse(asJson(exportPkg()));
        pkg.manifest.schemaVersion = v;
        expect(code(() => importer.stage(P, asJson(pkg)))).toBe(
          WORLD_MAP_ERROR_CODES.MAP_IMPORT_SCHEMA_UNSUPPORTED,
        );
      }
    });

    it('an older compatible patch version is accepted', () => {
      const pkg: any = JSON.parse(asJson(exportPkg()));
      pkg.manifest.schemaVersion = '1.0.9';
      expect(() => importer.stage(P, asJson(pkg))).not.toThrow();
    });

    it('detects tampering with content (MAP_IMPORT_INTEGRITY_FAILED) and names the section', () => {
      const pkg: any = JSON.parse(asJson(exportPkg()));
      pkg.content.places[0].name = 'Tampered';
      let err: HairuiboError | null = null;
      try {
        importer.stage(P, asJson(pkg));
      } catch (e) {
        err = e as HairuiboError;
      }
      expect(err?.code).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_INTEGRITY_FAILED);
      expect((err!.context as any).sections).toContain('places');
      expect(importer.stagedCount).toBe(0);
    });

    it('detects a swapped content hash and tampering with the map block', () => {
      const a: any = JSON.parse(asJson(exportPkg()));
      a.integrity.contentHash = 'f'.repeat(64);
      expect(code(() => importer.stage(P, asJson(a)))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_INTEGRITY_FAILED,
      );
      const b: any = JSON.parse(asJson(exportPkg()));
      b.content.map.name = 'Hijacked';
      expect(code(() => importer.stage(P, asJson(b)))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_INTEGRITY_FAILED,
      );
    });

    it('detects a deleted or added row', () => {
      const a: any = JSON.parse(asJson(exportPkg()));
      a.content.waypoints.pop();
      expect(parseOrIntegrity(a)).toBeTruthy();
      const b: any = JSON.parse(asJson(exportPkg()));
      b.content.places.push({ ...b.content.places[0], id: 'extra' });
      expect(parseOrIntegrity(b)).toBeTruthy();
      function parseOrIntegrity(p: any) {
        const c = code(() => importer.stage(P, asJson(p)));
        return (
          c === WORLD_MAP_ERROR_CODES.MAP_IMPORT_INTEGRITY_FAILED ||
          c === WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID
        );
      }
    });

    it('enforces the package size guard (MAP_IMPORT_TOO_LARGE) before parsing', () => {
      const tiny = new WorldMapImportService(db as any, { maxPackageBytes: 100 });
      expect(code(() => tiny.stage(P, asJson(exportPkg())))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_TOO_LARGE,
      );
      expect(MAP_PACKAGE_MAX_BYTES).toBeGreaterThan(1024 * 1024);
    });

    it('requires an existing project', () => {
      expect(code(() => importer.stage('ghost', asJson(exportPkg())))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_FAILED,
      );
    });

    it('staging is bounded: the oldest staged package is evicted', () => {
      const small = new WorldMapImportService(db as any, { maxStaged: 2 });
      const first = small.stage(P, asJson(exportPkg()));
      small.stage(P, asJson(exportPkg()));
      small.stage(P, asJson(exportPkg()));
      expect(small.stagedCount).toBe(2);
      expect(code(() => small.getPlan(P, first.stagingId))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_STAGING_NOT_FOUND,
      );
    });

    it('unknown staging ids and another project’s staging are rejected', () => {
      const plan = importer.stage(P, asJson(exportPkg()));
      expect(code(() => importer.getPlan(P, 'ghost'))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_STAGING_NOT_FOUND,
      );
      expect(code(() => importer.getPlan(P2, plan.stagingId))).toBe(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_CROSS_PROJECT_REFERENCE,
      );
      expect(
        code(() =>
          importer.commit({
            projectId: P2,
            stagingId: plan.stagingId,
            decision: { action: 'CANCEL' },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.WORLD_MAP_CROSS_PROJECT_REFERENCE);
      expect(importer.stagedCount).toBe(1);
    });

    it('cancel / discardAll drop staged packages', () => {
      const a = importer.stage(P, asJson(exportPkg()));
      expect(importer.cancel(P, a.stagingId)).toBe(true);
      expect(importer.stagedCount).toBe(0);
      importer.stage(P, asJson(exportPkg()));
      importer.discardAll();
      expect(importer.stagedCount).toBe(0);
    });
  });

  // ---- D -------------------------------------------------------------------

  describe('D. round trip', () => {
    it('export → import (RENAME) → export yields a structurally identical map with all-new ids', () => {
      const original = exportPkg();
      const plan = importer.stage(P, asJson(original));
      const result = importer.commit({
        projectId: P,
        stagingId: plan.stagingId,
        decision: { action: 'RENAME', newName: 'Realm copy' },
      });
      expect(result.status).toBe('RENAMED');
      expect(result.mapName).toBe('Realm copy');
      expect(result.worldMapId).not.toBe(MAP);
      expect(result.warnings).toEqual([]);
      expect(result.counts).toMatchObject({
        places: 2,
        routes: 1,
        waypoints: 3,
        terrains: 1,
        assetReferences: 1,
      });

      const copy = toLegacyPackage(exporter.exportMap(result.worldMapId!, P));
      expect(normalize(copy, { ignoreMapName: true })).toEqual(
        normalize(original, { ignoreMapName: true }),
      );
      expect(copy.content.map.name).toBe('Realm copy');
      expect(copy.content.map.scale).toEqual(original.content.map.scale);
      expect(copy.content.unit).toBe('METER');
      expect(copy.content.map.metadata).toBe('{"k":1}');
      expect(foreignKeyViolations(db)).toBe(0);
    });

    it('imported places keep their location link, marked IMPORTED, when the location exists', () => {
      const plan = importer.stage(P, asJson(exportPkg()));
      const result = importer.commit({
        projectId: P,
        stagingId: plan.stagingId,
        decision: { action: 'RENAME' },
      });
      const harbor = db
        .prepare(
          `SELECT location_id, location_provenance FROM t_place WHERE world_map_id = ? AND name = 'Harbor'`,
        )
        .get(result.worldMapId) as any;
      expect(harbor).toEqual({ location_id: `loc-${MAP}`, location_provenance: 'IMPORTED' });
    });

    it('keeps asset references (assets exist in the same project)', () => {
      const plan = importer.stage(P, asJson(exportPkg()));
      const result = importer.commit({
        projectId: P,
        stagingId: plan.stagingId,
        decision: { action: 'RENAME' },
      });
      const refs = db
        .prepare(`SELECT asset_id, role, context FROM t_asset_reference WHERE target_id = ?`)
        .all(result.worldMapId) as any[];
      expect(refs).toEqual([
        { asset_id: `asset-1-${MAP}`, role: 'BACKGROUND', context: '{"w":100}' },
      ]);
      const src = db.prepare(`SELECT source_asset_id FROM t_terrain_source`).all() as any[];
      expect(src.map((r) => r.source_asset_id)).toEqual([`asset-1-${MAP}`, `asset-1-${MAP}`]);
    });

    it('route order, transport mode and place links survive; route distance matches the waypoints', () => {
      const plan = importer.stage(P, asJson(exportPkg()));
      const result = importer.commit({
        projectId: P,
        stagingId: plan.stagingId,
        decision: { action: 'RENAME' },
      });
      const route = new RouteService(db as any).listRoutes(result.worldMapId!, P)[0]!;
      const full = new RouteService(db as any).getRoute(route.id, P);
      expect(full.route).toMatchObject({
        name: 'Trade road',
        transportMode: 'HORSE',
        routeType: 'HAND_DRAWN',
      });
      expect(full.waypoints.map((w) => w.sequence)).toEqual([0, 1, 2]);
      expect(full.waypoints.map((w) => w.position)).toEqual([
        { x: 10, y: 20 },
        { x: 300, y: 400 },
        { x: 900, y: 900 },
      ]);
      const placeNames = full.waypoints.map((w) =>
        w.placeId
          ? (db.prepare('SELECT name FROM t_place WHERE id = ?').get(w.placeId) as any).name
          : null,
      );
      expect(placeNames).toEqual(['Harbor', null, 'Pass road']);
      expect(full.route.distanceMeters).toBeCloseTo(Math.hypot(290, 380) + Math.hypot(600, 500), 9);
    });

    it('a second import of the same package produces independent copies (no shared ids)', () => {
      const pkg = asJson(exportPkg());
      const r1 = importer.commit({
        projectId: P,
        stagingId: importer.stage(P, pkg).stagingId,
        decision: { action: 'RENAME', newName: 'Copy 1' },
      });
      const r2 = importer.commit({
        projectId: P,
        stagingId: importer.stage(P, pkg).stagingId,
        decision: { action: 'RENAME', newName: 'Copy 2' },
      });
      const idsOf = (mapId: string) =>
        [
          ...(db.prepare('SELECT id FROM t_place WHERE world_map_id = ?').all(mapId) as any[]),
          ...(db.prepare('SELECT id FROM t_route WHERE world_map_id = ?').all(mapId) as any[]),
          ...(db.prepare('SELECT id FROM t_waypoint WHERE world_map_id = ?').all(mapId) as any[]),
        ].map((r) => r.id as string);
      const a = new Set(idsOf(r1.worldMapId!));
      const b = idsOf(r2.worldMapId!);
      expect(b.some((id) => a.has(id))).toBe(false);
      expect(countRows(db, 't_world_map', 'deleted_at IS NULL')).toBe(3);
    });
  });

  // ---- E -------------------------------------------------------------------

  describe('E. cross-project import', () => {
    it('imports into another project without leaking ids; drops unresolved assets / locations with warnings', () => {
      const plan = importer.stage(P2, asJson(exportPkg()));
      expect(plan.conflicts).toEqual([]);
      expect(plan.availableActions).toEqual(['IMPORT', 'CANCEL']);
      const codes = plan.warnings.map((w) => w.code);
      expect(codes).toContain('ASSET_NOT_AVAILABLE');
      expect(codes).toContain('LOCATION_NOT_AVAILABLE');

      const result = importer.commit({
        projectId: P2,
        stagingId: plan.stagingId,
        decision: { action: 'IMPORT' },
      });
      expect(result.status).toBe('IMPORTED');
      expect(result.mapName).toBe('Realm');
      expect(result.warnings).toEqual(plan.warnings);

      // unresolved external references were dropped, never linked across projects
      expect(countRows(db, 't_terrain_source', `project_id = '${P2}'`)).toBe(0);
      expect(countRows(db, 't_asset_reference', `project_id = '${P2}'`)).toBe(0);
      expect(countRows(db, 't_place', `project_id = '${P2}' AND location_id IS NOT NULL`)).toBe(0);
      const harbor = db
        .prepare(`SELECT location_provenance FROM t_place WHERE project_id = ? AND name = 'Harbor'`)
        .get(P2) as any;
      expect(harbor.location_provenance).toBeNull();

      // every imported row belongs to P2 and no source id survives anywhere in P2
      for (const table of MAP_TABLES) {
        const row = db
          .prepare(
            `SELECT COUNT(*) AS c FROM ${table} WHERE project_id = ? AND id IN (${seed.allSourceIds.map(() => '?').join(',')})`,
          )
          .get(P2, ...seed.allSourceIds) as any;
        expect(row.c, table).toBe(0);
      }
      const p2Text = JSON.stringify(
        MAP_TABLES.map((t) => db.prepare(`SELECT * FROM ${t} WHERE project_id = ?`).all(P2)),
      );
      for (const id of seed.allSourceIds) expect(p2Text).not.toContain(id);
      expect(p2Text).not.toContain(`"${P}"`);
      expect(foreignKeyViolations(db)).toBe(0);

      // the source project is untouched
      expect(countRows(db, 't_place', `project_id = '${P}' AND deleted_at IS NULL`)).toBe(2);
    });

    it('links assets / locations that DO exist (active) in the target project database', () => {
      // A second project database (e.g. a cloned project) where the same asset/location ids exist.
      const db2 = createMigratedProjectDb();
      insertProject(db2, P2);
      insertAsset(db2, `asset-1-${MAP}`, P2);
      insertLocation(db2, `loc-${MAP}`, P2);
      const imp2 = new WorldMapImportService(db2 as any);
      const plan = imp2.stage(P2, asJson(exportPkg()));
      expect(plan.warnings).toEqual([]);
      const result = imp2.commit({
        projectId: P2,
        stagingId: plan.stagingId,
        decision: { action: 'IMPORT' },
      });
      expect(result.warnings).toEqual([]);
      expect(countRows(db2, 't_terrain_source')).toBe(1);
      expect(countRows(db2, 't_asset_reference', `target_id = '${result.worldMapId}'`)).toBe(1);
      const harbor = db2
        .prepare(`SELECT location_id, location_provenance FROM t_place WHERE name = 'Harbor'`)
        .get() as any;
      expect(harbor).toEqual({ location_id: `loc-${MAP}`, location_provenance: 'IMPORTED' });
      expect(foreignKeyViolations(db2)).toBe(0);
    });

    it('an asset that exists but is not ACTIVE (recycled) is not linked', () => {
      const db2 = createMigratedProjectDb();
      insertProject(db2, P2);
      insertAsset(db2, `asset-1-${MAP}`, P2, 'RECYCLED');
      const imp2 = new WorldMapImportService(db2 as any);
      const plan = imp2.stage(P2, asJson(exportPkg()));
      expect(plan.warnings.map((w) => w.code)).toContain('ASSET_NOT_AVAILABLE');
      imp2.commit({ projectId: P2, stagingId: plan.stagingId, decision: { action: 'IMPORT' } });
      expect(countRows(db2, 't_terrain_source')).toBe(0);
      expect(countRows(db2, 't_asset_reference')).toBe(0);
    });

    it('an asset or location that belongs to ANOTHER project of the same database is never linked', () => {
      // P2 imports; the ids exist, but in project P (not P2) — must be treated as unavailable.
      const plan = importer.stage(P2, asJson(exportPkg()));
      expect(plan.warnings.filter((w) => w.code === 'ASSET_NOT_AVAILABLE').length).toBeGreaterThan(
        0,
      );
      expect(plan.warnings.filter((w) => w.code === 'LOCATION_NOT_AVAILABLE')).toHaveLength(1);
    });
  });

  // ---- F -------------------------------------------------------------------

  describe('F. conflict decisions', () => {
    const decide = (decision: any, projectId = P, pkg: unknown = exportPkg()) => {
      const plan = importer.stage(projectId, asJson(pkg));
      return importer.commit({ projectId, stagingId: plan.stagingId, decision });
    };

    it('IMPORT is refused while a conflict exists (MAP_IMPORT_CONFLICT_UNRESOLVED)', () => {
      const before = snapshot(db);
      const plan = importer.stage(P, asJson(exportPkg()));
      expect(
        code(() =>
          importer.commit({
            projectId: P,
            stagingId: plan.stagingId,
            decision: { action: 'IMPORT' },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_CONFLICT_UNRESOLVED);
      expect(snapshot(db)).toBe(before);
      expect(importer.stagedCount).toBe(1); // still staged: the user can decide again
    });

    it('IMPORT works when there is no conflict', () => {
      const hacked = withMapIdentity(exportPkg(), 'brand-new', 'Fresh');
      const result = decide({ action: 'IMPORT' }, P, hacked);
      expect(result.status).toBe('IMPORTED');
      expect(result.mapName).toBe('Fresh');
    });

    it('RENAME with an explicit name', () => {
      const result = decide({ action: 'RENAME', newName: '  Realm v2  ' });
      expect(result).toMatchObject({ status: 'RENAMED', mapName: 'Realm v2' });
      expect(
        db.prepare('SELECT name FROM t_world_map WHERE id = ?').get(result.worldMapId),
      ).toEqual({ name: 'Realm v2' });
    });

    it('RENAME without a name picks a unique one, numbered when needed', () => {
      expect(decide({ action: 'RENAME' }).mapName).toBe('Realm (imported)');
      expect(decide({ action: 'RENAME' }).mapName).toBe('Realm (imported 2)');
      expect(decide({ action: 'RENAME' }).mapName).toBe('Realm (imported 3)');
    });

    it('RENAME rejects an empty or already used name and imports nothing', () => {
      const before = snapshot(db);
      for (const newName of ['', '   ', 'realm', 'REALM ']) {
        const plan = importer.stage(P, asJson(exportPkg()));
        expect(
          code(() =>
            importer.commit({
              projectId: P,
              stagingId: plan.stagingId,
              decision: { action: 'RENAME', newName },
            }),
          ),
        ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_DECISION_INVALID);
      }
      expect(snapshot(db)).toBe(before);
    });

    it('an id-only conflict lets the copy keep its name (RENAME)', () => {
      const pkg = exportPkg(); // exported while the map is still called "Realm"
      db.prepare('UPDATE t_world_map SET name = ? WHERE id = ?').run('Renamed locally', MAP);
      const plan = importer.stage(P, asJson(pkg));
      expect(plan.conflicts.map((c) => c.kind)).toEqual(['ID']);
      const result = importer.commit({
        projectId: P,
        stagingId: plan.stagingId,
        decision: { action: 'RENAME' },
      });
      expect(result.mapName).toBe('Realm');
    });

    it('CANCEL changes nothing and discards the staging', () => {
      const before = snapshot(db);
      const plan = importer.stage(P, asJson(exportPkg()));
      const result = importer.commit({
        projectId: P,
        stagingId: plan.stagingId,
        decision: { action: 'CANCEL' },
      });
      expect(result).toEqual({
        status: 'CANCELLED',
        worldMapId: null,
        mapName: null,
        counts: null,
        warnings: [],
        replacedBackup: null,
        // CR-04 B14 additions (nothing was imported, so nothing is reported)
        addedCounts: null,
        workLink: { outcome: 'NOT_APPLICABLE', workId: null },
        dependencies: { exactMatches: 0, importedFromPackage: 0 },
      });
      expect(snapshot(db)).toBe(before);
      expect(importer.stagedCount).toBe(0);
      expect(code(() => importer.getPlan(P, plan.stagingId))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_STAGING_NOT_FOUND,
      );
    });

    it('unknown actions are rejected', () => {
      const plan = importer.stage(P, asJson(exportPkg()));
      for (const action of ['MERGE', '', undefined, 5]) {
        expect(
          code(() =>
            importer.commit({
              projectId: P,
              stagingId: plan.stagingId,
              decision: { action } as any,
            }),
          ),
        ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_DECISION_INVALID);
      }
    });

    it('conflicts are re-evaluated at commit time (the project may have changed since staging)', () => {
      const fresh = withMapIdentity(exportPkg(), 'm-x', 'Unique');
      const plan = importer.stage(P, asJson(fresh));
      expect(plan.availableActions).toEqual(['IMPORT', 'CANCEL']);
      // someone creates a conflicting map after staging
      insertWorldMap(db, { id: 'late', projectId: P, name: 'unique' });
      expect(
        code(() =>
          importer.commit({
            projectId: P,
            stagingId: plan.stagingId,
            decision: { action: 'IMPORT' },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_CONFLICT_UNRESOLVED);
    });

    it('a soft-deleted map does not conflict', () => {
      const pkg = exportPkg();
      db.prepare(`UPDATE t_world_map SET deleted_at = '2026-02-01T00:00:00Z' WHERE id = ?`).run(
        MAP,
      );
      const plan = importer.stage(P, asJson(pkg));
      expect(plan.conflicts).toEqual([]);
      expect(plan.availableActions).toEqual(['IMPORT', 'CANCEL']);
    });
  });

  // ---- G -------------------------------------------------------------------

  describe('G. overwrite and its second confirmation', () => {
    function pkgWithChanges(): MapPackage {
      // Same map id & name, different content: one place only, no routes.
      const pkg: any = JSON.parse(asJson(exportPkg()));
      pkg.content.places = [pkg.content.places[0]];
      pkg.content.waypoints = [];
      pkg.content.routes = [];
      pkg.content.places[0].name = 'Harbor (new)';
      pkg.content.places[0].location_id = null;
      pkg.content.places[0].location_provenance = null;
      pkg.content.map.description = 'overwritten';
      return resign(pkg);
    }

    it('OVERWRITE without a prior confirmation is refused and changes nothing', () => {
      const before = snapshot(db);
      const plan = importer.stage(P, asJson(pkgWithChanges()));
      for (const decision of [
        { action: 'OVERWRITE' },
        { action: 'OVERWRITE', confirmToken: '' },
        { action: 'OVERWRITE', confirmToken: 'guess' },
      ]) {
        expect(
          code(() =>
            importer.commit({ projectId: P, stagingId: plan.stagingId, decision: decision as any }),
          ),
        ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_OVERWRITE_NOT_CONFIRMED);
      }
      expect(snapshot(db)).toBe(before);
    });

    it('the confirmation step reports exactly what would be replaced', () => {
      const plan = importer.stage(P, asJson(pkgWithChanges()));
      const confirmation = importer.requestOverwriteConfirmation(P, plan.stagingId);
      expect(confirmation).toMatchObject({
        stagingId: plan.stagingId,
        targetWorldMapId: MAP,
        targetName: 'Realm',
      });
      expect(confirmation.confirmToken).toBeTruthy();
      expect(confirmation.willReplace).toMatchObject({
        places: 2,
        routes: 1,
        waypoints: 3,
        terrains: 1,
      });
    });

    it('OVERWRITE with the issued token replaces the map content, keeps the map id, returns a backup', () => {
      const original = exportPkg();
      const plan = importer.stage(P, asJson(pkgWithChanges()));
      const { confirmToken } = importer.requestOverwriteConfirmation(P, plan.stagingId);
      const result = importer.commit({
        projectId: P,
        stagingId: plan.stagingId,
        decision: { action: 'OVERWRITE', confirmToken },
      });
      expect(result).toMatchObject({ status: 'OVERWRITTEN', worldMapId: MAP, mapName: 'Realm' });

      const after = toLegacyPackage(exporter.exportMap(MAP, P));
      expect(after.content.map.description).toBe('overwritten');
      expect(after.content.places.map((p) => p['name'])).toEqual(['Harbor (new)']);
      expect(after.content.routes).toEqual([]);
      expect(countRows(db, 't_world_map', `project_id = '${P}' AND deleted_at IS NULL`)).toBe(1);
      expect(foreignKeyViolations(db)).toBe(0);

      // the replaced content is preserved as a re-importable package
      expect(result.replacedBackup).not.toBeNull();
      // CR-04 B14: the backup is a complete 1.1.0 package (history, scene, dependencies included);
      // its legacy sections equal what was replaced
      expect(result.replacedBackup!.manifest.schemaVersion).toBe(MAP_PACKAGE_SCHEMA_VERSION);
      expect(canonicalStringify(toLegacyPackage(result.replacedBackup!).content)).toBe(
        canonicalStringify(original.content),
      );
    });

    it('the replaced map can be restored by importing its backup (overwrite is not a one-way door)', () => {
      const original = exportPkg();
      const plan = importer.stage(P, asJson(pkgWithChanges()));
      const { confirmToken } = importer.requestOverwriteConfirmation(P, plan.stagingId);
      const result = importer.commit({
        projectId: P,
        stagingId: plan.stagingId,
        decision: { action: 'OVERWRITE', confirmToken },
      });

      const restorePlan = importer.stage(P, asJson(result.replacedBackup));
      const token = importer.requestOverwriteConfirmation(P, restorePlan.stagingId).confirmToken;
      importer.commit({
        projectId: P,
        stagingId: restorePlan.stagingId,
        decision: { action: 'OVERWRITE', confirmToken: token },
      });
      expect(normalize(toLegacyPackage(exporter.exportMap(MAP, P)))).toEqual(normalize(original));
    });

    it('the token is single-use', () => {
      const plan = importer.stage(P, asJson(pkgWithChanges()));
      const { confirmToken } = importer.requestOverwriteConfirmation(P, plan.stagingId);
      importer.commit({
        projectId: P,
        stagingId: plan.stagingId,
        decision: { action: 'OVERWRITE', confirmToken },
      });
      const plan2 = importer.stage(P, asJson(pkgWithChanges()));
      expect(
        code(() =>
          importer.commit({
            projectId: P,
            stagingId: plan2.stagingId,
            decision: { action: 'OVERWRITE', confirmToken },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_OVERWRITE_NOT_CONFIRMED);
    });

    it('a wrong token burns the issued one: the user must confirm again', () => {
      const plan = importer.stage(P, asJson(pkgWithChanges()));
      const { confirmToken } = importer.requestOverwriteConfirmation(P, plan.stagingId);
      expect(
        code(() =>
          importer.commit({
            projectId: P,
            stagingId: plan.stagingId,
            decision: { action: 'OVERWRITE', confirmToken: 'wrong' },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_OVERWRITE_NOT_CONFIRMED);
      expect(
        code(() =>
          importer.commit({
            projectId: P,
            stagingId: plan.stagingId,
            decision: { action: 'OVERWRITE', confirmToken },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_OVERWRITE_NOT_CONFIRMED);
    });

    it('a token from one staging is useless for another', () => {
      const a = importer.stage(P, asJson(pkgWithChanges()));
      const b = importer.stage(P, asJson(pkgWithChanges()));
      const { confirmToken } = importer.requestOverwriteConfirmation(P, a.stagingId);
      expect(
        code(() =>
          importer.commit({
            projectId: P,
            stagingId: b.stagingId,
            decision: { action: 'OVERWRITE', confirmToken },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_OVERWRITE_NOT_CONFIRMED);
    });

    it('overwrite is unavailable when there is no conflict', () => {
      const plan = importer.stage(P2, asJson(exportPkg()));
      expect(plan.availableActions).not.toContain('OVERWRITE');
      expect(code(() => importer.requestOverwriteConfirmation(P2, plan.stagingId))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_DECISION_INVALID,
      );
      expect(
        code(() =>
          importer.commit({
            projectId: P2,
            stagingId: plan.stagingId,
            decision: { action: 'OVERWRITE', confirmToken: 'x' },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_DECISION_INVALID);
    });

    it('overwrite is unavailable when the package conflicts with two different maps (ambiguous)', () => {
      insertWorldMap(db, { id: 'other', projectId: P, name: 'Elsewhere' });
      db.prepare('UPDATE t_world_map SET name = ? WHERE id = ?').run('Renamed', MAP);
      const pkg: any = JSON.parse(asJson(exportPkg()));
      pkg.content.map.name = 'Elsewhere'; // name matches `other`, id matches MAP
      const plan = importer.stage(P, asJson(resign(pkg)));
      expect(plan.availableActions).toEqual(['RENAME', 'CANCEL']);
      expect(plan.overwriteTarget).toBeNull();
      expect(code(() => importer.requestOverwriteConfirmation(P, plan.stagingId))).toBe(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_DECISION_INVALID,
      );
    });

    it('overwrite never touches other maps, other projects, locations or assets', () => {
      const otherMap = seedMap(db, P2, 'wm-p2');
      const p2Before = JSON.stringify(
        MAP_TABLES.map((t) =>
          db.prepare(`SELECT * FROM ${t} WHERE project_id = ? ORDER BY id`).all(P2),
        ),
      );
      const plan = importer.stage(P, asJson(pkgWithChanges()));
      const { confirmToken } = importer.requestOverwriteConfirmation(P, plan.stagingId);
      importer.commit({
        projectId: P,
        stagingId: plan.stagingId,
        decision: { action: 'OVERWRITE', confirmToken },
      });
      const p2After = JSON.stringify(
        MAP_TABLES.map((t) =>
          db.prepare(`SELECT * FROM ${t} WHERE project_id = ? ORDER BY id`).all(P2),
        ),
      );
      expect(p2After).toBe(p2Before);
      expect(countRows(db, 't_location', `id = 'loc-${MAP}'`)).toBe(1);
      expect(countRows(db, 't_asset', `id = 'asset-1-${MAP}'`)).toBe(1);
      expect(otherMap.mapId).toBe('wm-p2');
    });
  });

  // ---- H -------------------------------------------------------------------

  describe('H. rollback and failure atomicity', () => {
    function failingImporter(failAtCall: number, projectDb = db): WorldMapImportService {
      let calls = 0;
      return new WorldMapImportService(projectDb as any, {
        newId: () => {
          calls += 1;
          if (calls === failAtCall) throw new Error('simulated crash');
          return randomUUID();
        },
      });
    }

    it('a failure in the middle of an import leaves no partial data (MAP_IMPORT_FAILED)', () => {
      const before = snapshot(db);
      // newId() is called once for the staging id, once for the map and once per imported row (21 calls).
      for (const at of [2, 3, 9, 16, 21]) {
        const imp = failingImporter(at);
        const plan = imp.stage(P, asJson(exportPkg()));
        expect(
          code(() =>
            imp.commit({
              projectId: P,
              stagingId: plan.stagingId,
              decision: { action: 'RENAME', newName: `X${at}` },
            }),
          ),
        ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_FAILED);
        expect(snapshot(db), `failure at call ${at}`).toBe(before);
      }
      expect(foreignKeyViolations(db)).toBe(0);
    });

    it('a failure during OVERWRITE restores the old map content', () => {
      const before = snapshot(db);
      const imp = failingImporter(12);
      const plan = imp.stage(P, asJson(exportPkg()));
      const { confirmToken } = imp.requestOverwriteConfirmation(P, plan.stagingId);
      expect(
        code(() =>
          imp.commit({
            projectId: P,
            stagingId: plan.stagingId,
            decision: { action: 'OVERWRITE', confirmToken },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_FAILED);
      expect(snapshot(db)).toBe(before);
    });

    it('after a failed commit the staging survives so the user can retry with a fresh decision', () => {
      const imp = failingImporter(6);
      const plan = imp.stage(P, asJson(exportPkg()));
      expect(() =>
        imp.commit({
          projectId: P,
          stagingId: plan.stagingId,
          decision: { action: 'RENAME', newName: 'A' },
        }),
      ).toThrow();
      expect(imp.stagedCount).toBe(1);
      const retry = imp.commit({
        projectId: P,
        stagingId: plan.stagingId,
        decision: { action: 'RENAME', newName: 'A' },
      });
      expect(retry.status).toBe('RENAMED');
    });

    it('a database constraint violation rolls the whole import back', () => {
      const before = snapshot(db);
      // A unique index the package cannot satisfy: a second terrain for the new map is impossible, so
      // pre-create a trigger that rejects waypoint inserts.
      db.exec(
        `CREATE TRIGGER trg_block_waypoints BEFORE INSERT ON t_waypoint BEGIN SELECT RAISE(ABORT, 'blocked'); END;`,
      );
      const plan = importer.stage(P, asJson(exportPkg()));
      expect(
        code(() =>
          importer.commit({
            projectId: P,
            stagingId: plan.stagingId,
            decision: { action: 'RENAME', newName: 'Z' },
          }),
        ),
      ).toBe(WORLD_MAP_ERROR_CODES.MAP_IMPORT_FAILED);
      db.exec('DROP TRIGGER trg_block_waypoints');
      expect(snapshot(db)).toBe(before);
    });
  });

  // ---- I -------------------------------------------------------------------

  describe('I. derived data, ids, Global DB, speed profile', () => {
    it('route distance is recomputed from waypoints, never trusted from the package', () => {
      const pkg: any = JSON.parse(asJson(exportPkg()));
      pkg.content.routes[0].distance_meters = 999999;
      const result = importer.commit({
        projectId: P,
        stagingId: importer.stage(P, asJson(resign(pkg))).stagingId,
        decision: { action: 'RENAME' },
      });
      const r = db
        .prepare('SELECT distance_meters FROM t_route WHERE world_map_id = ?')
        .get(result.worldMapId) as any;
      expect(r.distance_meters).toBeCloseTo(Math.hypot(290, 380) + Math.hypot(600, 500), 9);
    });

    it('waypoint sequences are renumbered contiguously, preserving order', () => {
      const pkg: any = JSON.parse(asJson(exportPkg()));
      const seqs = [5, 9, 12];
      const ordered = [...pkg.content.waypoints].sort((a: any, b: any) => a.sequence - b.sequence);
      ordered.forEach((w: any, i: number) => (w.sequence = seqs[i]));
      const result = importer.commit({
        projectId: P,
        stagingId: importer.stage(P, asJson(resign(pkg))).stagingId,
        decision: { action: 'RENAME' },
      });
      const rows = db
        .prepare(
          'SELECT sequence, position_json FROM t_waypoint WHERE world_map_id = ? ORDER BY sequence',
        )
        .all(result.worldMapId) as any[];
      expect(rows.map((r) => r.sequence)).toEqual([0, 1, 2]);
      expect(rows.map((r) => JSON.parse(r.position_json).x)).toEqual([10, 300, 900]);
    });

    it('imported rows are active and carry fresh timestamps; soft-deleted source rows stay out', () => {
      const result = importer.commit({
        projectId: P,
        stagingId: importer.stage(P, asJson(exportPkg())).stagingId,
        decision: { action: 'RENAME' },
      });
      expect(
        countRows(db, 't_place', `world_map_id = '${result.worldMapId}' AND deleted_at IS NULL`),
      ).toBe(2);
      expect(
        countRows(
          db,
          't_place',
          `world_map_id = '${result.worldMapId}' AND deleted_at IS NOT NULL`,
        ),
      ).toBe(0);
      expect(countRows(db, 't_route', `world_map_id = '${result.worldMapId}'`)).toBe(1);
      const row = db
        .prepare('SELECT created_at, updated_at FROM t_place WHERE world_map_id = ?')
        .get(result.worldMapId) as any;
      expect(row.created_at).toBeTruthy();
      expect(row.updated_at).toBeTruthy();
    });

    it('never touches the Global database (the service only receives the Project DB)', () => {
      const global = createTestDatabase();
      new MigrationRunner().run(global as any, getMigrationsForScope(DATABASE_SCOPES.GLOBAL));
      const tables = (
        global
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 't_%'")
          .all() as any[]
      ).map((t) => t.name);
      const counts = () =>
        tables.map((t) => (global.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get() as any).c);
      const before = counts();
      importer.commit({
        projectId: P,
        stagingId: importer.stage(P, asJson(exportPkg())).stagingId,
        decision: { action: 'RENAME' },
      });
      exporter.exportMap(MAP, P);
      expect(counts()).toEqual(before);
      expect(tables).not.toContain('t_world_map');
      expect(importer.constructor.length).toBeGreaterThanOrEqual(1);
    });

    it('does not create or modify a transport speed profile on import', () => {
      const before = db.prepare('SELECT * FROM t_transport_speed_profile ORDER BY id').all();
      importer.commit({
        projectId: P2,
        stagingId: importer.stage(P2, asJson(exportPkg())).stagingId,
        decision: { action: 'IMPORT' },
      });
      importer.commit({
        projectId: P,
        stagingId: importer.stage(P, asJson(exportPkg())).stagingId,
        decision: { action: 'RENAME' },
      });
      expect(db.prepare('SELECT * FROM t_transport_speed_profile ORDER BY id').all()).toEqual(
        before,
      );
      expect(countRows(db, 't_transport_speed_profile', `project_id = '${P2}'`)).toBe(0);
    });

    it('the package never identifies a map by a file path or file name', () => {
      const pkg = exportPkg();
      expect(pkg.content.map.id).toBe(MAP);
      expect(pkg.manifest.worldMapId).toBe(MAP);
      expect(Object.keys(pkg)).toEqual(['packageFormat', 'manifest', 'integrity', 'content']);
    });
  });
});
