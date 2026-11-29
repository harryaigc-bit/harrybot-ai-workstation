/**
 * Pre-M14 CR-02a migration — real better-sqlite3 + production MigrationRunner
 *
 * A. Fresh project: the migration applies after pre_m14_world_map_integration; tables / FKs / triggers
 * B. Upgrade from the previous schema: existing projects, terrains and MANY versions are preserved
 *    verbatim; the new tables start empty (no backfill, no guessed history); a project with no
 *    TerrainVersion at all migrates too
 * C. Repeated initialization is a no-op
 * D. Rollback (down) removes only the new objects; re-apply works
 * E. A failing migration rolls back atomically (no table, no trigger, no record)
 * F. Constraints: UNIQUE per version, FKs, CHECKs, ownership triggers, immutability triggers, cascades
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { MigrationRunner } from './migration-runner';
import { getMigrationsForScope } from './builtin-migrations';
import { PRE_M14_TERRAIN_VERSION_SNAPSHOT_MIGRATION as MIGRATION } from './pre-m14-terrain-version-snapshot-migration';
import { PRE_M14_WORLD_MAP_INTEGRATION_MIGRATION } from './pre-m14-world-map-integration-migration';
import { DATABASE_SCOPES } from '../contexts/database-scope';

const ALL = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
const PREVIOUS = ALL.filter((m) => m.id !== MIGRATION.id);
const NEW_TABLES = ['t_terrain_version_sampling_recipe', 't_terrain_version_placement_snapshot'];
const NEW_TRIGGERS = [
  'trg_terrain_version_recipe_owner',
  'trg_terrain_version_placement_owner',
  'trg_terrain_version_recipe_immutable',
  'trg_terrain_version_placement_immutable',
];
const SHA = 'c'.repeat(64);

const has = (db: Database.Database, type: 'table' | 'trigger', name: string): boolean =>
  db.prepare('SELECT 1 FROM sqlite_master WHERE type = ? AND name = ?').get(type, name) !==
  undefined;

function snapshot(db: Database.Database): Record<string, unknown[]> {
  const out: Record<string, unknown[]> = {};
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '_migrations' ORDER BY name",
    )
    .all() as Array<{ name: string }>;
  for (const { name } of tables) out[name] = db.prepare(`SELECT * FROM ${name}`).all();
  return out;
}

/** An existing project with a terrain that already has `versions` TerrainVersions, plus a bare project. */
function seed(db: Database.Database, versions: number): void {
  db.exec(`
    INSERT INTO t_project (id, name, type, storage_path) VALUES ('p1', 'P1', 'FILM', '/p1'), ('p-empty', 'Empty', 'FILM', '/pe');
    INSERT INTO t_world_map (id, project_id, name) VALUES ('wm-1', 'p1', '世界');
    INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256)
      VALUES ('asset-1', 'p1', 'IMAGE', 'height.png', 'image/png', 'assets/height.png', 100, '${SHA}');
    INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version, created_at, updated_at)
      VALUES ('t-1', 'p1', 'wm-1', 'NORMALIZED', '1.0.0', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
    UPDATE t_terrain SET placement_json = '{"contractVersion":"1.0.0","origin":{"x":1,"y":2,"elevation":3},"rotationDegrees":10,"scale":2}' WHERE id = 't-1';
  `);
  const insertAssetVersion = db.prepare(
    `INSERT INTO t_asset_version (id, asset_id, version_number, storage_path, hash_sha256, size_bytes, mime_type, created_by_operation) VALUES (?, 'asset-1', ?, ?, ?, 100, 'image/png', 'IMPORT')`,
  );
  const insertVersion = db.prepare(
    `INSERT INTO t_terrain_version (id, project_id, terrain_id, version_number, normalization_version, source_fingerprint, created_at) VALUES (?, 'p1', 't-1', ?, '1.0.0', ?, 'now')`,
  );
  const insertSource = db.prepare(
    `INSERT INTO t_terrain_version_source (id, project_id, terrain_version_id, terrain_id, source_asset_id, asset_version_id, source_version, source_type, source_format, source_hash_sha256, file_size_bytes, normalization_version, created_at) VALUES (?, 'p1', ?, 't-1', 'asset-1', ?, ?, 'HEIGHTMAP', 'HEIGHTMAP', ?, 100, '1.0.0', 'now')`,
  );
  for (let n = 1; n <= versions; n++) {
    insertAssetVersion.run(`av-${n}`, n, `assets/height-${n}.png`, SHA);
    insertVersion.run(`tv-${n}`, n, `fp-${n}`);
    insertSource.run(`tvs-${n}`, `tv-${n}`, `av-${n}`, n, SHA);
  }
}

describe('pre_m14_world_map_terrain_snapshots migration (native)', () => {
  let db: Database.Database;
  const runner = new MigrationRunner();

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
  });
  afterEach(() => db.close());

  it('A. fresh project: applies last, after the migration that creates t_terrain_version', () => {
    const result = runner.run(db, ALL);
    expect(result.errors).toEqual([]);
    expect(MIGRATION.id > PRE_M14_WORLD_MAP_INTEGRATION_MIGRATION.id).toBe(true);
    expect(result.applied.map((m) => m.id)).toContain(MIGRATION.id);
    for (const table of NEW_TABLES) expect(has(db, 'table', table)).toBe(true);
    for (const trigger of NEW_TRIGGERS) expect(has(db, 'trigger', trigger)).toBe(true);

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
    for (const table of NEW_TABLES) {
      expect(fks(table)).toEqual([
        'project_id->t_project:CASCADE',
        'terrain_id->t_terrain:CASCADE',
        'terrain_version_id->t_terrain_version:CASCADE',
      ]);
    }
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('B. upgrade preserves existing data verbatim and backfills nothing (many versions, empty project)', () => {
    expect(runner.run(db, PREVIOUS).errors).toEqual([]);
    expect(has(db, 'table', NEW_TABLES[0]!)).toBe(false);
    seed(db, 40);
    const before = snapshot(db);

    const result = runner.run(db, ALL);
    expect(result.errors).toEqual([]);
    expect(result.applied.map((m) => m.id)).toEqual([MIGRATION.id]);

    const after = snapshot(db);
    for (const table of Object.keys(before)) expect(after[table]).toEqual(before[table]);
    // 40 legacy versions and their pins stay; none of them gained a guessed snapshot or recipe
    expect((after['t_terrain_version'] as unknown[]).length).toBe(40);
    for (const table of NEW_TABLES) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
    }
    // the live (mutable) placement of the terrain is untouched
    expect(db.prepare("SELECT placement_json FROM t_terrain WHERE id = 't-1'").get()).toEqual({
      placement_json:
        '{"contractVersion":"1.0.0","origin":{"x":1,"y":2,"elevation":3},"rotationDegrees":10,"scale":2}',
    });
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(db.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
  });

  it('B2. a project that never had a TerrainVersion migrates without touching anything', () => {
    runner.run(db, PREVIOUS);
    db.exec(
      `INSERT INTO t_project (id, name, type, storage_path) VALUES ('p0', 'P0', 'FILM', '/p0')`,
    );
    const before = snapshot(db);
    expect(runner.run(db, ALL).errors).toEqual([]);
    const after = snapshot(db);
    for (const table of Object.keys(before)) expect(after[table]).toEqual(before[table]);
  });

  it('C. repeated initialization is a no-op', () => {
    runner.run(db, ALL);
    seed(db, 3);
    const before = snapshot(db);
    const second = runner.run(db, ALL);
    expect(second.errors).toEqual([]);
    expect(second.applied).toEqual([]);
    expect(second.skipped).toHaveLength(ALL.length);
    expect(snapshot(db)).toEqual(before);
  });

  it('D. rollback removes only the new tables and triggers; existing rows stay; re-apply works', () => {
    runner.run(db, PREVIOUS);
    seed(db, 5);
    const previous = snapshot(db);
    runner.run(db, ALL);

    expect(runner.rollback(db, ALL)).toBe(true);
    for (const table of NEW_TABLES) expect(has(db, 'table', table)).toBe(false);
    for (const trigger of NEW_TRIGGERS) expect(has(db, 'trigger', trigger)).toBe(false);
    expect(snapshot(db)).toEqual(previous);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    const again = runner.run(db, ALL);
    expect(again.errors).toEqual([]);
    expect(again.applied.map((m) => m.id)).toEqual([MIGRATION.id]);
  });

  it('E. a failing migration rolls back atomically (no table, no trigger, no record)', () => {
    runner.run(db, PREVIOUS);
    seed(db, 2);
    // a conflicting object makes the LAST statement of the migration fail
    db.exec(
      `CREATE TRIGGER trg_terrain_version_placement_immutable BEFORE UPDATE ON t_project BEGIN SELECT 1; END`,
    );
    const before = snapshot(db);
    const result = runner.run(db, ALL);
    expect(result.errors.map((e) => e.migrationId)).toEqual([MIGRATION.id]);
    for (const table of NEW_TABLES) expect(has(db, 'table', table)).toBe(false);
    for (const trigger of NEW_TRIGGERS.filter(
      (t) => t !== 'trg_terrain_version_placement_immutable',
    )) {
      expect(has(db, 'trigger', trigger)).toBe(false);
    }
    expect(db.prepare('SELECT 1 FROM _migrations WHERE id = ?').get(MIGRATION.id)).toBeUndefined();
    expect(snapshot(db)).toEqual(before);
  });

  describe('F. constraints and immutability', () => {
    beforeEach(() => {
      runner.run(db, ALL);
      seed(db, 2);
    });

    const snapshotRow = (id: string, version: string, overrides: Record<string, unknown> = {}) => {
      const v = {
        id,
        project_id: 'p1',
        terrain_id: 't-1',
        terrain_version_id: version,
        snapshot_schema_version: '1.0.0',
        contract_version: '1.0.0',
        origin_east: 100,
        origin_north: 200,
        origin_elevation: 50,
        rotation_degrees: 90,
        scale: 2,
        captured_as_default_identity: 0,
        snapshot_hash: 'a'.repeat(64),
        created_at: 'now',
        ...overrides,
      };
      db.prepare(
        `INSERT INTO t_terrain_version_placement_snapshot (${Object.keys(v).join(', ')}) VALUES (${Object.keys(
          v,
        )
          .map(() => '?')
          .join(', ')})`,
      ).run(...Object.values(v));
    };
    const recipeRow = (id: string, version: string, overrides: Record<string, unknown> = {}) => {
      const v = {
        id,
        project_id: 'p1',
        terrain_id: 't-1',
        terrain_version_id: version,
        recipe_schema_version: '1.0.0',
        recipe_id: 'b'.repeat(64),
        parameters_id: 'd'.repeat(64),
        recipe_json: '{"a":1}',
        created_at: 'now',
        ...overrides,
      };
      db.prepare(
        `INSERT INTO t_terrain_version_sampling_recipe (${Object.keys(v).join(', ')}) VALUES (${Object.keys(
          v,
        )
          .map(() => '?')
          .join(', ')})`,
      ).run(...Object.values(v));
    };

    it('one record per TerrainVersion; an unknown version cannot hold records', () => {
      snapshotRow('s1', 'tv-1');
      recipeRow('r1', 'tv-1');
      expect(() => snapshotRow('s2', 'tv-1')).toThrow(/UNIQUE/);
      expect(() => recipeRow('r2', 'tv-1')).toThrow(/UNIQUE/);
      expect(() => snapshotRow('s3', 'no-such-version')).toThrow(/ownership|FOREIGN KEY|belong/i);
      expect(() => recipeRow('r3', 'no-such-version')).toThrow(/ownership|FOREIGN KEY|belong/i);
      // the other version is independent
      snapshotRow('s4', 'tv-2', { origin_east: -15, rotation_degrees: -37.5, scale: 0.5 });
      expect(
        db
          .prepare(
            "SELECT origin_east, rotation_degrees, scale FROM t_terrain_version_placement_snapshot WHERE id = 's4'",
          )
          .get(),
      ).toEqual({ origin_east: -15, rotation_degrees: -37.5, scale: 0.5 });
    });

    it('CHECK constraints: positive scale, 0/1 identity flag, 64-char hashes', () => {
      expect(() => snapshotRow('x1', 'tv-1', { scale: 0 })).toThrow(/CHECK/);
      expect(() => snapshotRow('x2', 'tv-1', { scale: -1 })).toThrow(/CHECK/);
      expect(() => snapshotRow('x3', 'tv-1', { captured_as_default_identity: 2 })).toThrow(/CHECK/);
      expect(() => snapshotRow('x4', 'tv-1', { snapshot_hash: 'short' })).toThrow(/CHECK/);
      expect(() => recipeRow('x5', 'tv-1', { recipe_id: 'short' })).toThrow(/CHECK/);
      expect(() => recipeRow('x6', 'tv-1', { parameters_id: 'short' })).toThrow(/CHECK/);
    });

    it('ownership: project and terrain must match the version row', () => {
      db.exec(
        `INSERT INTO t_project (id, name, type, storage_path) VALUES ('p2', 'P2', 'FILM', '/p2')`,
      );
      expect(() => snapshotRow('o1', 'tv-1', { project_id: 'p2' })).toThrow(
        /same terrain and project/,
      );
      expect(() => recipeRow('o2', 'tv-1', { project_id: 'p2' })).toThrow(
        /same terrain and project/,
      );
      expect(() => snapshotRow('o3', 'tv-1', { terrain_id: 'other-terrain' })).toThrow();
    });

    it('placement snapshots: every VALUE column is immutable, identifier columns may be remapped', () => {
      snapshotRow('s1', 'tv-1');
      for (const [column, value] of [
        ['origin_east', 1],
        ['origin_north', 1],
        ['origin_elevation', 1],
        ['rotation_degrees', 1],
        ['scale', 3],
        ['captured_as_default_identity', 1],
        ['snapshot_hash', 'f'.repeat(64)],
        ['snapshot_schema_version', '2.0.0'],
        ['contract_version', '2.0.0'],
        ['created_at', 'later'],
      ] as const) {
        expect(
          () =>
            db
              .prepare(
                `UPDATE t_terrain_version_placement_snapshot SET ${column} = ? WHERE id = 's1'`,
              )
              .run(value),
          column,
        ).toThrow(/immutable/);
      }
      // a clone/import remaps ids with UPDATE (foreign keys off): allowed
      db.pragma('foreign_keys = OFF');
      db.prepare(
        "UPDATE t_terrain_version_placement_snapshot SET id = 's1-new', project_id = 'pX', terrain_id = 'tX', terrain_version_id = 'tvX' WHERE id = 's1'",
      ).run();
      db.pragma('foreign_keys = ON');
      expect(
        db
          .prepare(
            "SELECT origin_east, scale FROM t_terrain_version_placement_snapshot WHERE id = 's1-new'",
          )
          .get(),
      ).toEqual({ origin_east: 100, scale: 2 });
    });

    it('sampling recipes: JSON and id may change only TOGETHER; everything else is immutable', () => {
      recipeRow('r1', 'tv-1');
      const update = (set: string, ...params: unknown[]) =>
        db
          .prepare(`UPDATE t_terrain_version_sampling_recipe SET ${set} WHERE id = 'r1'`)
          .run(...params);
      expect(() => update('recipe_json = ?', '{"a":2}')).toThrow(/immutable/);
      expect(() => update('recipe_id = ?', 'e'.repeat(64))).toThrow(/immutable/);
      expect(() => update('parameters_id = ?', 'e'.repeat(64))).toThrow(/immutable/);
      expect(() => update('recipe_schema_version = ?', '9.0.0')).toThrow(/immutable/);
      expect(() => update('created_at = ?', 'later')).toThrow(/immutable/);
      // the project-clone rewrite (new source ids ⇒ new JSON and new id together) is allowed
      update('recipe_json = ?, recipe_id = ?', '{"a":2}', 'e'.repeat(64));
      expect(
        db
          .prepare(
            "SELECT recipe_json, recipe_id FROM t_terrain_version_sampling_recipe WHERE id = 'r1'",
          )
          .get(),
      ).toEqual({ recipe_json: '{"a":2}', recipe_id: 'e'.repeat(64) });
    });

    it('hard deletes cascade: version → children; terrain → versions + children; project → everything', () => {
      snapshotRow('s1', 'tv-1');
      recipeRow('r1', 'tv-1');
      snapshotRow('s2', 'tv-2');
      recipeRow('r2', 'tv-2');
      const count = (table: string): number =>
        (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

      db.exec("DELETE FROM t_terrain_version WHERE id = 'tv-1'");
      expect([count(NEW_TABLES[0]!), count(NEW_TABLES[1]!)]).toEqual([1, 1]);
      db.exec("DELETE FROM t_terrain WHERE id = 't-1'");
      expect([count(NEW_TABLES[0]!), count(NEW_TABLES[1]!)]).toEqual([0, 0]);

      // project delete
      db.pragma('foreign_keys = ON');
      db.exec(`
        INSERT INTO t_world_map (id, project_id, name) VALUES ('wm-9', 'p1', '九');
        INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version) VALUES ('t-9', 'p1', 'wm-9', 'NORMALIZED', '1.0.0');
        INSERT INTO t_terrain_version (id, project_id, terrain_id, version_number, normalization_version, source_fingerprint, created_at) VALUES ('tv-9', 'p1', 't-9', 1, '1.0.0', 'fp', 'now');
      `);
      db.prepare(
        `INSERT INTO t_terrain_version_placement_snapshot VALUES ('s9', 'p1', 't-9', 'tv-9', '1.0.0', '1.0.0', 0, 0, 0, 0, 1, 1, '${'a'.repeat(64)}', 'now')`,
      ).run();
      expect(count(NEW_TABLES[1]!)).toBe(1);
      db.exec("DELETE FROM t_project WHERE id = 'p1'");
      expect([count(NEW_TABLES[0]!), count(NEW_TABLES[1]!)]).toEqual([0, 0]);
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    });
  });
});
