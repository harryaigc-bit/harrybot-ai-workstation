/**
 * World Map test fixtures (M08-B11+)
 *
 * Builds an in-memory Project database by running the REAL builtin PROJECT
 * migrations (not hand-copied schemas), then offers small insert helpers.
 * Using the production migrations means every B11-B18 test exercises the real
 * schema, FK constraints and indexes.
 *
 * NOTE: the sql.js test adapter does not support nested transactions, so the
 * services under test must never nest db.transaction() calls (they do not).
 */

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument */

import { initSqlJsOnce, createTestDatabase, type BetterSqlite3Database } from './sqlite-adapter';
import { MigrationRunner } from '../migrations/migration-runner';
import { getMigrationsForScope } from '../migrations/builtin-migrations';
import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from '../migrations/migration-types';

export { initSqlJsOnce, type BetterSqlite3Database };

/** Create a Project DB with every builtin PROJECT migration applied. */
export function createMigratedProjectDb(
  filter?: (m: MigrationDefinition) => boolean,
): BetterSqlite3Database {
  const db = createTestDatabase();
  const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
  const result = new MigrationRunner().run(
    db as any,
    filter ? migrations.filter(filter) : migrations,
  );
  if (result.errors.length > 0) {
    throw new Error(`Fixture migration failed: ${result.errors.map((e) => e.message).join('; ')}`);
  }
  return db;
}

export function insertProject(db: BetterSqlite3Database, id = 'proj-1'): string {
  db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, 'FILM', ?)`).run(
    id,
    `Project ${id}`,
    `/test/${id}`,
  );
  return id;
}

export interface WorldMapFixtureInput {
  readonly id?: string;
  readonly projectId?: string;
  readonly name?: string;
  readonly extent?: { minX: number; minY: number; maxX: number; maxY: number } | null;
  readonly scale?: { metersPerUnit: number; unit: string; label: string | null } | null;
}

export function insertWorldMap(
  db: BetterSqlite3Database,
  input: WorldMapFixtureInput = {},
): string {
  const id = input.id ?? 'wm-1';
  db.prepare(
    `INSERT INTO t_world_map (id, project_id, name, coord_system, status, extent_json, scale_json, created_at, updated_at)
     VALUES (?, ?, ?, 'LOGICAL_2D', 'ACTIVE', ?, ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
  ).run(
    id,
    input.projectId ?? 'proj-1',
    input.name ?? `Map ${id}`,
    input.extent === undefined
      ? JSON.stringify({ minX: 0, minY: 0, maxX: 100, maxY: 100 })
      : input.extent === null
        ? null
        : JSON.stringify(input.extent),
    input.scale ? JSON.stringify(input.scale) : null,
  );
  return id;
}

export interface PlaceFixtureInput {
  readonly id?: string;
  readonly projectId?: string;
  readonly worldMapId?: string;
  readonly name?: string;
  readonly type?: string;
  readonly position?: { x: number; y: number; z?: number } | null;
  readonly locationId?: string | null;
  readonly locationProvenance?: string | null;
  readonly deletedAt?: string | null;
}

export function insertPlace(db: BetterSqlite3Database, input: PlaceFixtureInput = {}): string {
  const id = input.id ?? 'place-1';
  db.prepare(
    `INSERT INTO t_place (id, project_id, world_map_id, name, type, position_json, location_id, location_provenance, created_at, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', ?)`,
  ).run(
    id,
    input.projectId ?? 'proj-1',
    input.worldMapId ?? 'wm-1',
    input.name ?? `Place ${id}`,
    input.type ?? 'CUSTOM',
    input.position === undefined
      ? JSON.stringify({ x: 10, y: 10 })
      : input.position === null
        ? null
        : JSON.stringify(input.position),
    input.locationId ?? null,
    input.locationProvenance ?? null,
    input.deletedAt ?? null,
  );
  return id;
}

export interface TerrainRegionFixture {
  readonly id: string;
  readonly name?: string;
  readonly extent: { minX: number; minY: number; maxX: number; maxY: number } | null;
  readonly passability: string | null;
  readonly deletedAt?: string | null;
}

/** Insert a NORMALIZED terrain with edit regions and passability semantics. */
export function insertTerrainWithRegions(
  db: BetterSqlite3Database,
  input: {
    readonly projectId?: string;
    readonly worldMapId?: string;
    readonly terrainId?: string;
    readonly status?: string;
    readonly regions: readonly TerrainRegionFixture[];
  },
): string {
  const projectId = input.projectId ?? 'proj-1';
  const worldMapId = input.worldMapId ?? 'wm-1';
  const terrainId = input.terrainId ?? 'terrain-1';
  db.prepare(
    `INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version, created_at, updated_at)
     VALUES (?, ?, ?, ?, '1.0.0', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
  ).run(terrainId, projectId, worldMapId, input.status ?? 'NORMALIZED');
  for (const r of input.regions) {
    db.prepare(
      `INSERT INTO t_terrain_edit_region (id, project_id, terrain_id, name, type, extent_json, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, 'ZONE', ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', ?)`,
    ).run(
      r.id,
      projectId,
      terrainId,
      r.name ?? r.id,
      r.extent === null ? null : JSON.stringify(r.extent),
      r.deletedAt ?? null,
    );
    if (r.passability !== null) {
      db.prepare(
        `INSERT INTO t_terrain_region_semantics (id, project_id, terrain_id, region_id, passability, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
      ).run(`sem-${r.id}`, projectId, terrainId, r.id, r.passability);
    }
  }
  return terrainId;
}

/** `PRAGMA foreign_key_check` row count (0 = consistent). */
export function foreignKeyViolations(db: BetterSqlite3Database): number {
  return db.prepare('PRAGMA foreign_key_check').all().length;
}
