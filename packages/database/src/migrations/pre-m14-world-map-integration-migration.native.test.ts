/**
 * Pre-M14 World Map integration migration — real better-sqlite3 + production MigrationRunner
 *
 * A. Fresh project: every PROJECT migration applies; pre-M14 is last; new tables / columns / FKs
 * B. Upgrade from the M13 schema: existing World Map / terrain / asset rows are preserved verbatim,
 *    placement stays NULL, nothing is backfilled, integrity holds
 * C. Repeated initialization is a no-op
 * D. Rollback (down) restores the M13 schema without touching existing rows; re-apply works
 * E. A failing migration rolls back atomically (no half-applied column / table, no record)
 * F. Constraints: CHECKs, UNIQUEs, FKs, cascades
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { MigrationRunner } from './migration-runner';
import { getMigrationsForScope } from './builtin-migrations';
import { PRE_M14_WORLD_MAP_INTEGRATION_MIGRATION } from './pre-m14-world-map-integration-migration';
import { PRE_M14_TERRAIN_VERSION_SNAPSHOT_MIGRATION } from './pre-m14-terrain-version-snapshot-migration';
import { DATABASE_SCOPES } from '../contexts/database-scope';

const PROJECT_MIGRATIONS = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
// CR-02a: its child-table migration sorts after this one and depends on it, so it belongs to the
// "after M13" set as well.
const AFTER_M13_IDS = [
  PRE_M14_WORLD_MAP_INTEGRATION_MIGRATION.id,
  PRE_M14_TERRAIN_VERSION_SNAPSHOT_MIGRATION.id,
];
const M13_MIGRATIONS = PROJECT_MIGRATIONS.filter((m) => !AFTER_M13_IDS.includes(m.id));
const NEW_TABLES = ['t_terrain_version', 't_terrain_version_source', 't_world_map_work_link'];

function tableExists(db: Database.Database, name: string): boolean {
  return (
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !==
    undefined
  );
}

function columns(db: Database.Database, table: string): Array<{ name: string; notnull: number }> {
  return db.prepare(`PRAGMA table_info(${table})`).all() as Array<{
    name: string;
    notnull: number;
  }>;
}

/** Legacy World Map data as it exists in an M13 project. */
function seedM13Project(db: Database.Database): void {
  db.exec(`
    INSERT INTO t_project (id, name, type, storage_path) VALUES ('p1', 'P1', 'FILM', '/p1');
    INSERT INTO t_story (id, project_id, title) VALUES ('story-1', 'p1', '作品一');
    INSERT INTO t_world_map (id, project_id, name, extent_json, scale_json, created_at, updated_at)
      VALUES ('wm-1', 'p1', '世界', '{"minX":0,"minY":0,"maxX":1000,"maxY":1000}',
              '{"metersPerUnit":1,"unit":"METER","label":null}', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
    INSERT INTO t_place (id, project_id, world_map_id, name, type, position_json, created_at, updated_at)
      VALUES ('pl-1', 'p1', 'wm-1', '城堡', 'LANDMARK', '{"x":120.5,"y":340.25}', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
    INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256)
      VALUES ('asset-1', 'p1', 'OTHER', 'terrain.glb', 'model/gltf-binary', 'assets/terrain.glb', 10, '${'c'.repeat(64)}');
    INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version, canonical_bounds_json, created_at, updated_at)
      VALUES ('t-1', 'p1', 'wm-1', 'NORMALIZED', '1.0.0', '{"minX":0,"minY":0,"maxX":1,"maxY":1,"minZ":0,"maxZ":1}', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
    INSERT INTO t_terrain_source (id, project_id, terrain_id, source_asset_id, source_type, adapter_id, source_hash_sha256, normalization_version)
      VALUES ('ts-1', 'p1', 't-1', 'asset-1', 'MODEL', 'GLB', '${'c'.repeat(64)}', '1.0.0');
    INSERT INTO t_terrain_edit_region (id, project_id, terrain_id, name, type, extent_json, created_at, updated_at)
      VALUES ('er-1', 'p1', 't-1', '湖', 'ZONE', '{"minX":0,"minY":0,"maxX":5,"maxY":5}', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
  `);
}

function snapshot(db: Database.Database): Record<string, unknown[]> {
  const out: Record<string, unknown[]> = {};
  for (const table of [
    't_world_map',
    't_place',
    't_asset',
    't_asset_version',
    't_terrain',
    't_terrain_source',
    't_terrain_edit_region',
    't_story',
  ]) {
    out[table] = db.prepare(`SELECT * FROM ${table} ORDER BY id`).all();
  }
  return out;
}

describe('Pre-M14 World Map integration migration (native, production runner)', () => {
  let db: Database.Database;
  const runner = new MigrationRunner();

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
  });
  afterEach(() => {
    db.close();
  });

  it('A. fresh project: all PROJECT migrations apply and pre-M14 runs last', () => {
    const result = runner.run(db, PROJECT_MIGRATIONS);
    expect(result.errors).toEqual([]);
    expect(result.applied.slice(-2).map((m) => m.id)).toEqual(AFTER_M13_IDS);
    for (const table of NEW_TABLES) expect(tableExists(db, table)).toBe(true);
    const placement = columns(db, 't_terrain').find((c) => c.name === 'placement_json');
    expect(placement).toEqual(expect.objectContaining({ notnull: 0 }));

    const fks = (table: string): string[] =>
      (
        db.prepare(`PRAGMA foreign_key_list(${table})`).all() as Array<{
          from: string;
          table: string;
          on_delete: string;
        }>
      )
        .map((k) => `${k.from}->${k.table}:${k.on_delete}`)
        .sort();
    expect(fks('t_terrain_version')).toEqual([
      'project_id->t_project:CASCADE',
      'terrain_id->t_terrain:CASCADE',
    ]);
    expect(fks('t_terrain_version_source')).toEqual([
      'project_id->t_project:CASCADE',
      'terrain_id->t_terrain:CASCADE',
      'terrain_version_id->t_terrain_version:CASCADE',
    ]);
    expect(fks('t_world_map_work_link')).toEqual([
      'project_id->t_project:CASCADE',
      'work_id->t_story:CASCADE',
      'world_map_id->t_world_map:CASCADE',
    ]);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('B. upgrade from the M13 schema preserves existing World Map data verbatim', () => {
    expect(runner.run(db, M13_MIGRATIONS).errors).toEqual([]);
    expect(tableExists(db, 't_terrain_version')).toBe(false);
    seedM13Project(db);
    const before = snapshot(db);

    const result = runner.run(db, PROJECT_MIGRATIONS);
    expect(result.errors).toEqual([]);
    expect(result.applied.map((m) => m.id)).toEqual(AFTER_M13_IDS);

    const after = snapshot(db);
    // Only t_terrain gains a column, and it is NULL (legacy = identity placement).
    expect(after['t_terrain']).toEqual(
      (before['t_terrain'] as Array<Record<string, unknown>>).map((r) => ({
        ...r,
        placement_json: null,
      })),
    );
    for (const table of Object.keys(before).filter((t) => t !== 't_terrain')) {
      expect(after[table]).toEqual(before[table]);
    }
    // Nothing is backfilled with guessed provenance.
    for (const table of NEW_TABLES) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
    }
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(db.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
  });

  it('C. repeated initialization is a no-op', () => {
    runner.run(db, PROJECT_MIGRATIONS);
    seedM13Project(db);
    const before = snapshot(db);
    const second = runner.run(db, PROJECT_MIGRATIONS);
    expect(second.errors).toEqual([]);
    expect(second.applied).toEqual([]);
    expect(second.skipped).toHaveLength(PROJECT_MIGRATIONS.length);
    expect(snapshot(db)).toEqual(before);
  });

  it('D. rollback restores the M13 schema, keeps existing rows; re-apply works', () => {
    runner.run(db, M13_MIGRATIONS);
    seedM13Project(db);
    const m13 = snapshot(db);
    runner.run(db, PROJECT_MIGRATIONS);
    db.prepare(
      `INSERT INTO t_world_map_work_link (id, project_id, world_map_id, work_id, created_at) VALUES ('l1', 'p1', 'wm-1', 'story-1', 'now')`,
    ).run();

    // the CR-02a child migration is the last one applied; the pre-M14 migration is the one before it
    expect(runner.rollback(db, PROJECT_MIGRATIONS)).toBe(true);
    expect(runner.rollback(db, PROJECT_MIGRATIONS)).toBe(true);
    for (const table of NEW_TABLES) expect(tableExists(db, table)).toBe(false);
    expect(columns(db, 't_terrain').some((c) => c.name === 'placement_json')).toBe(false);
    expect(snapshot(db)).toEqual(m13);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    const again = runner.run(db, PROJECT_MIGRATIONS);
    expect(again.errors).toEqual([]);
    expect(again.applied.map((m) => m.id)).toEqual(AFTER_M13_IDS);
  });

  it('E. a failing migration rolls back atomically (no column, no table, no record)', () => {
    runner.run(db, M13_MIGRATIONS);
    seedM13Project(db);
    // A conflicting object makes the LAST statement of the migration fail.
    db.exec('CREATE TABLE t_world_map_work_link (id TEXT PRIMARY KEY)');
    const before = snapshot(db);

    const result = runner.run(db, PROJECT_MIGRATIONS);
    expect(result.errors.map((e) => e.migrationId)).toEqual(['pre_m14_world_map_integration']);
    expect(columns(db, 't_terrain').some((c) => c.name === 'placement_json')).toBe(false);
    expect(tableExists(db, 't_terrain_version')).toBe(false);
    expect(tableExists(db, 't_terrain_version_source')).toBe(false);
    expect(
      db.prepare("SELECT 1 FROM _migrations WHERE id = 'pre_m14_world_map_integration'").get(),
    ).toBeUndefined();
    expect(snapshot(db)).toEqual(before);
  });

  describe('F. constraints', () => {
    beforeEach(() => {
      runner.run(db, PROJECT_MIGRATIONS);
      seedM13Project(db);
      db.exec(`
        INSERT INTO t_asset_version (id, asset_id, version_number, storage_path, hash_sha256, size_bytes, mime_type, created_by_operation)
          VALUES ('av-1', 'asset-1', 1, 'assets/terrain.glb', '${'c'.repeat(64)}', 10, 'model/gltf-binary', 'TERRAIN_SOURCE_PIN');
        INSERT INTO t_terrain_version (id, project_id, terrain_id, version_number, normalization_version, source_fingerprint, created_at)
          VALUES ('tv-1', 'p1', 't-1', 1, '1.0.0', 'fp', 'now');
        INSERT INTO t_terrain_version_source (id, project_id, terrain_version_id, terrain_id, source_asset_id, asset_version_id, source_version, source_type, source_format, source_hash_sha256, file_size_bytes, normalization_version, created_at)
          VALUES ('tvs-1', 'p1', 'tv-1', 't-1', 'asset-1', 'av-1', 1, 'MODEL', 'GLB', '${'c'.repeat(64)}', 10, '1.0.0', 'now');
      `);
    });

    const insertVersion = (id: string, n: number): void => {
      db.prepare(
        `INSERT INTO t_terrain_version (id, project_id, terrain_id, version_number, normalization_version, source_fingerprint, created_at) VALUES (?, 'p1', 't-1', ?, '1.0.0', 'fp', 'now')`,
      ).run(id, n);
    };

    it('version numbers are >= 1 and unique per terrain', () => {
      expect(() => insertVersion('tv-0', 0)).toThrow(/CHECK/);
      expect(() => insertVersion('tv-dup', 1)).toThrow(/UNIQUE/);
      insertVersion('tv-2', 2);
    });

    it('version sources require a valid type, a version row and are unique per asset', () => {
      const insert = (id: string, version: string, type: string): void => {
        db.prepare(
          `INSERT INTO t_terrain_version_source (id, project_id, terrain_version_id, terrain_id, source_asset_id, asset_version_id, source_version, source_type, source_format, source_hash_sha256, file_size_bytes, normalization_version, created_at) VALUES (?, 'p1', ?, 't-1', 'asset-1', 'av-1', 1, ?, 'GLB', 'h', 10, '1.0.0', 'now')`,
        ).run(id, version, type);
      };
      expect(() => insert('x1', 'tv-1', 'MESH')).toThrow(/CHECK/);
      expect(() => insert('x2', 'tv-1', 'MODEL')).toThrow(/UNIQUE/);
      expect(() => insert('x3', 'missing-version', 'MODEL')).toThrow(/FOREIGN KEY/);
    });

    it('a map links to at most one existing work; the work must be a t_story row', () => {
      const link = (id: string, map: string, work: string): void => {
        db.prepare(
          `INSERT INTO t_world_map_work_link (id, project_id, world_map_id, work_id, created_at) VALUES (?, 'p1', ?, ?, 'now')`,
        ).run(id, map, work);
      };
      link('l1', 'wm-1', 'story-1');
      db.exec(`INSERT INTO t_story (id, project_id, title) VALUES ('story-2', 'p1', '作品二')`);
      expect(() => link('l2', 'wm-1', 'story-2')).toThrow(/UNIQUE/);
      expect(() => link('l3', 'wm-1', 'no-such-story')).toThrow(/FOREIGN KEY|UNIQUE/);
      db.exec(`INSERT INTO t_world_map (id, project_id, name) VALUES ('wm-2', 'p1', '二')`);
      expect(() => link('l4', 'wm-2', 'no-such-story')).toThrow(/FOREIGN KEY/);
    });

    it('hard deletes cascade: terrain → versions + sources; story / map → link', () => {
      db.exec(
        `INSERT INTO t_world_map_work_link (id, project_id, world_map_id, work_id, created_at) VALUES ('l1', 'p1', 'wm-1', 'story-1', 'now')`,
      );
      db.exec(`DELETE FROM t_terrain WHERE id = 't-1'`);
      expect(db.prepare('SELECT COUNT(*) AS n FROM t_terrain_version').get()).toEqual({ n: 0 });
      expect(db.prepare('SELECT COUNT(*) AS n FROM t_terrain_version_source').get()).toEqual({
        n: 0,
      });
      // the pinned asset version is NOT deleted with the terrain (soft reference)
      expect(
        db.prepare("SELECT COUNT(*) AS n FROM t_asset_version WHERE id = 'av-1'").get(),
      ).toEqual({ n: 1 });
      db.exec(`DELETE FROM t_story WHERE id = 'story-1'`);
      expect(db.prepare('SELECT COUNT(*) AS n FROM t_world_map_work_link').get()).toEqual({ n: 0 });
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    });

    it('purging the pinned asset leaves the provenance row (detectable, soft reference)', () => {
      db.exec(`DELETE FROM t_terrain_source; DELETE FROM t_asset WHERE id = 'asset-1'`);
      expect(
        db.prepare('SELECT source_asset_id, asset_version_id FROM t_terrain_version_source').get(),
      ).toEqual({
        source_asset_id: 'asset-1',
        asset_version_id: 'av-1',
      });
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    });
  });
});
