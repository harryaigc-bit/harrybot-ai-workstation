/**
 * M04 Asset Engine Migration Tests
 *
 * Tests verify the m04_asset_engine migration creates
 * all required tables, indexes, FK constraints, and unique constraints correctly.
 *
 * Gate B verification:
 * 1. Incremental: m04 runs after m03 without conflict
 * 2. Fresh: all migrations run on empty DB
 * 3. Idempotent: re-running migrations is safe
 * 4. Data preserved: existing m03 data survives m04
 * 5. Schema version: _migrations table records m04
 * 6. Failure handling: partial failure does not corrupt schema
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import { MigrationRunner } from './migration-runner';
import { getMigrationsForScope } from './builtin-migrations';
import { DATABASE_SCOPES } from '../contexts/database-scope';

const M04_TABLES = [
  't_asset',
  't_asset_version',
  't_asset_reference',
  't_asset_tag',
  't_generation_provenance',
  't_temporary_asset_result',
  't_asset_link',
];

const M04_INDEXES = [
  'idx_asset_project',
  'idx_asset_type',
  'idx_asset_lifecycle',
  'idx_asset_health',
  'idx_asset_hash',
  'idx_asset_updated',
  'idx_asset_project_type',
  'idx_asset_project_lifecycle',
  'idx_asset_version_asset',
  'idx_asset_version_hash',
  'idx_asset_ref_asset',
  'idx_asset_ref_target',
  'idx_asset_ref_role',
  'idx_asset_ref_project_asset',
  'idx_asset_ref_project_target',
  'idx_asset_tag_asset',
  'idx_asset_tag_ns_name',
  'idx_asset_tag_name',
  'idx_provenance_project',
  'idx_provenance_provider',
  'idx_provenance_model',
  'idx_provenance_type',
  'idx_temp_result_project',
  'idx_temp_result_status',
  'idx_temp_result_expires',
  'idx_temp_result_project_status',
  'idx_link_asset',
  'idx_link_scope',
  'idx_link_scope_type',
  'idx_link_project_asset',
  'idx_link_state',
];

describe('M04 Asset Engine Migration', () => {
  let db: BetterSqlite3Database;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
  });

  afterEach(() => {
    db.close();
  });

  // ---- Gate B.1: Migration registration ----
  it('should have m04_asset_engine migration in PROJECT scope', () => {
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const m04 = migrations.find((m) => m.id === 'm04_asset_engine');
    expect(m04).toBeDefined();
    expect(m04!.description).toContain('Asset');
    expect(m04!.scope).toBe(DATABASE_SCOPES.PROJECT);
  });

  // ---- Gate B.2: Fresh database - all tables created ----
  it('should apply migration and create all 7 asset tables on fresh DB', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    const result = runner.run(db as any, migrations);

    // All project migrations should be applied (001 + m03 + m04 + m05 + m06 + m07 + m08a)
    expect(result.applied.length).toBeGreaterThanOrEqual(13);
    expect(result.errors).toHaveLength(0);

    // Verify required migration IDs exist (stable across migration additions)
    const appliedIds = result.applied.map((m: { id: string }) => m.id);
    for (const requiredId of [
      'm04_asset_engine',
      'm05_character_engine',
      'm08a_a23_blocking_preset_upgrade',
    ] as const) {
      expect(appliedIds).toContain(requiredId);
    }

    // Verify all M04 tables exist
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as { name: string }[];
    const tableNames = tables.map((t) => t.name);

    for (const table of M04_TABLES) {
      expect(tableNames).toContain(table);
    }

    // Also verify m03 tables still exist
    expect(tableNames).toContain('t_project');
    expect(tableNames).toContain('t_project_ai_settings');
    expect(tableNames).toContain('t_schema_version');
    expect(tableNames).toContain('_migrations');
  });

  // ---- Gate B.2: All indexes created ----
  it('should create all M04 indexes', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    const indexes = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%' ORDER BY name",
      )
      .all() as { name: string }[];
    const indexNames = indexes.map((i) => i.name);

    for (const idx of M04_INDEXES) {
      expect(indexNames).toContain(idx);
    }
  });

  // ---- Gate B.2: t_asset schema with FK ----
  it('should create t_asset with correct schema and FK to t_project', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Insert a project first (required by FK)
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test Project',
      'FILM',
      '/tmp/test',
    );

    // Insert an asset
    db.prepare(
      `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'asset-1',
      'proj-1',
      'image',
      'test.png',
      'image/png',
      '/assets/test.png',
      1024,
      'sha256abc',
    );

    const row = db.prepare('SELECT * FROM t_asset WHERE id = ?').get('asset-1') as Record<
      string,
      unknown
    >;
    expect(row['type']).toBe('image');
    expect(row['name']).toBe('test.png');
    expect(row['lifecycle_state']).toBe('ACTIVE');
    expect(row['health_state']).toBe('UNKNOWN');
    expect(row['current_version_id']).toBeNull();
    expect(row['previous_version_id']).toBeNull();
    expect(row['recycled_at']).toBeNull();
    expect(row['purge_after']).toBeNull();
    expect(row['deleted_at']).toBeNull();
  });

  // ---- Gate B.2: t_asset FK cascade delete ----
  it('should cascade delete assets when project is deleted', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );

    db.prepare(
      `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'asset-1',
      'proj-1',
      'image',
      'test.png',
      'image/png',
      '/assets/test.png',
      1024,
      'sha256abc',
    );

    // Delete project
    db.prepare('DELETE FROM t_project WHERE id = ?').run('proj-1');

    // Asset should be cascade deleted
    const assets = db.prepare('SELECT * FROM t_asset WHERE id = ?').all('asset-1');
    expect(assets).toHaveLength(0);
  });

  // ---- Gate B.2: t_asset_version with unique constraint ----
  it('should create t_asset_version with unique constraint on (asset_id, version_number)', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    // Setup project + asset
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );

    db.prepare(
      `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'asset-1',
      'proj-1',
      'image',
      'test.png',
      'image/png',
      '/assets/test.png',
      1024,
      'sha256abc',
    );

    // Insert version
    db.prepare(
      `INSERT INTO t_asset_version (id, asset_id, version_number, storage_path, hash_sha256, size_bytes, mime_type, created_by_operation)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run('ver-1', 'asset-1', 1, '/assets/v1.png', 'hash-v1', 1024, 'image/png', 'IMPORT');

    // Duplicate (asset_id, version_number) should fail
    expect(() => {
      db.prepare(
        `INSERT INTO t_asset_version (id, asset_id, version_number, storage_path, hash_sha256, size_bytes, mime_type, created_by_operation)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run('ver-2', 'asset-1', 1, '/assets/v1-dup.png', 'hash-dup', 1024, 'image/png', 'IMPORT');
    }).toThrow();
  });

  // ---- Gate B.2: t_asset_reference ----
  it('should create t_asset_reference with FK to t_asset', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );

    db.prepare(
      `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'asset-1',
      'proj-1',
      'image',
      'test.png',
      'image/png',
      '/assets/test.png',
      1024,
      'sha256abc',
    );

    // Insert reference
    db.prepare(
      `INSERT INTO t_asset_reference (id, project_id, asset_id, domain_type, target_type, target_id, role)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run('ref-1', 'proj-1', 'asset-1', 'STORY', 'SCENE', 'scene-1', 'BACKGROUND');

    const row = db.prepare('SELECT * FROM t_asset_reference WHERE id = ?').get('ref-1') as Record<
      string,
      unknown
    >;
    expect(row['domain_type']).toBe('STORY');
    expect(row['target_type']).toBe('SCENE');
    expect(row['role']).toBe('BACKGROUND');
    expect(row['context']).toBeNull();
  });

  // ---- Gate B.2: t_asset_tag with unique constraint ----
  it('should create t_asset_tag with unique constraint on (asset_id, namespace, name)', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );

    db.prepare(
      `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'asset-1',
      'proj-1',
      'image',
      'test.png',
      'image/png',
      '/assets/test.png',
      1024,
      'sha256abc',
    );

    db.prepare(`INSERT INTO t_asset_tag (id, asset_id, namespace, name) VALUES (?, ?, ?, ?)`).run(
      'tag-1',
      'asset-1',
      'category',
      'character',
    );

    // Duplicate (asset_id, namespace, name) should fail
    expect(() => {
      db.prepare(`INSERT INTO t_asset_tag (id, asset_id, namespace, name) VALUES (?, ?, ?, ?)`).run(
        'tag-2',
        'asset-1',
        'category',
        'character',
      );
    }).toThrow();
  });

  // ---- Gate B.2: t_generation_provenance with unique asset_id ----
  it('should create t_generation_provenance with unique constraint on asset_id', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );

    db.prepare(
      `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'asset-1',
      'proj-1',
      'image',
      'test.png',
      'image/png',
      '/assets/test.png',
      1024,
      'sha256abc',
    );

    db.prepare(
      `INSERT INTO t_generation_provenance (id, asset_id, project_id, generation_type)
       VALUES (?, ?, ?, ?)`,
    ).run('prov-1', 'asset-1', 'proj-1', 'AI_IMAGE');

    // Duplicate asset_id should fail
    expect(() => {
      db.prepare(
        `INSERT INTO t_generation_provenance (id, asset_id, project_id, generation_type)
         VALUES (?, ?, ?, ?)`,
      ).run('prov-2', 'asset-1', 'proj-1', 'AI_VIDEO');
    }).toThrow();
  });

  // ---- Gate B.2: t_temporary_asset_result ----
  it('should create t_temporary_asset_result with correct defaults', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );

    db.prepare(
      `INSERT INTO t_temporary_asset_result (id, project_id, temp_path, type, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run('temp-1', 'proj-1', '/tmp/result.png', 'image', '2025-12-31T00:00:00Z');

    const row = db
      .prepare('SELECT * FROM t_temporary_asset_result WHERE id = ?')
      .get('temp-1') as Record<string, unknown>;
    expect(row['status']).toBe('ACTIVE');
    expect(row['promoted_asset_id']).toBeNull();
    expect(row['mime']).toBeNull();
    expect(row['hash']).toBeNull();
  });

  // ---- Gate B.2: t_asset_link with unique constraint ----
  it('should create t_asset_link with unique constraint', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );

    db.prepare(
      `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'asset-1',
      'proj-1',
      'image',
      'test.png',
      'image/png',
      '/assets/test.png',
      1024,
      'sha256abc',
    );

    db.prepare(
      `INSERT INTO t_asset_link (id, project_id, local_asset_id, external_scope, external_entity_type, external_entity_id, relationship_type)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run('link-1', 'proj-1', 'asset-1', 'GLOBAL', 'ASSET', 'ext-1', 'SYNC');

    // Duplicate unique constraint should fail
    expect(() => {
      db.prepare(
        `INSERT INTO t_asset_link (id, project_id, local_asset_id, external_scope, external_entity_type, external_entity_id, relationship_type)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run('link-2', 'proj-1', 'asset-1', 'GLOBAL', 'ASSET', 'ext-1', 'SYNC');
    }).toThrow();
  });

  // ---- Gate B.1: Incremental - m04 runs after m03 without conflict ----
  it('should apply m04 incrementally after m03 without conflict', () => {
    const runner = new MigrationRunner();
    const allMigrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);

    // First run only pre-m04 migrations (001 + m03 + m06 + m07; m05 is also excluded since it runs after m04)
    const m03Migrations = allMigrations.filter(
      (m) =>
        m.id < 'm09' &&
        ![
          'm04_asset_engine',
          'm05_character_engine',
          'm08a_db_entry_binding',
          'm08a_db_entry_binding_snapshot',
          'm08a_a27_asset_link_unique_index_upgrade',
          'm08b_b01_world_spatial_foundation',
          'm08b_b02_location_spatial_integration',
          'm08b_b04_coordinate_scale',
          'm08b_b07_terrain_normalization',
          'm08b_b08_terrain_editing',
          'm08b_b09_place_landmark',
          'm08b_b11_route_waypoint',
          'm08b_b12_transport_speed_profile',
        ].includes(m.id),
    );
    const result1 = runner.run(db as any, m03Migrations);
    expect(result1.applied).toHaveLength(11);
    expect(result1.errors).toHaveLength(0);

    // Verify m03 tables exist
    const tablesAfterM03 = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as { name: string }[];
    const tableNamesAfterM03 = tablesAfterM03.map((t) => t.name);
    expect(tableNamesAfterM03).toContain('t_project');
    expect(tableNamesAfterM03).toContain('t_project_ai_settings');

    // Now run m04 incrementally
    const m04Only = allMigrations.filter((m) => m.id === 'm04_asset_engine');
    const result2 = runner.run(db as any, m04Only);
    expect(result2.applied).toHaveLength(1);
    expect(result2.errors).toHaveLength(0);

    // Verify all M04 tables now exist
    const tablesAfterM04 = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as { name: string }[];
    const tableNamesAfterM04 = tablesAfterM04.map((t) => t.name);
    for (const table of M04_TABLES) {
      expect(tableNamesAfterM04).toContain(table);
    }
  });

  // ---- Gate B.4: Data preserved - m03 data survives m04 ----
  it('should preserve m03 data when m04 is applied', () => {
    const runner = new MigrationRunner();
    const allMigrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);

    // Run m03-era migrations (exclude m04 and m05)
    const m03Migrations = allMigrations.filter(
      (m) =>
        m.id < 'm09' &&
        ![
          'm04_asset_engine',
          'm05_character_engine',
          'm08a_db_entry_binding',
          'm08a_db_entry_binding_snapshot',
          'm08a_a27_asset_link_unique_index_upgrade',
        ].includes(m.id),
    );
    runner.run(db as any, m03Migrations);

    // Insert m03 data
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-preserve',
      'Preserved Project',
      'FILM',
      '/tmp/preserve',
    );

    db.prepare(`INSERT INTO t_project_ai_settings (id, project_id) VALUES (?, ?)`).run(
      'ai-1',
      'proj-preserve',
    );

    // Run m04
    const m04Only = allMigrations.filter((m) => m.id === 'm04_asset_engine');
    runner.run(db as any, m04Only);

    // Verify m03 data is preserved
    const project = db
      .prepare('SELECT * FROM t_project WHERE id = ?')
      .get('proj-preserve') as Record<string, unknown>;
    expect(project['name']).toBe('Preserved Project');

    const aiSettings = db
      .prepare('SELECT * FROM t_project_ai_settings WHERE project_id = ?')
      .get('proj-preserve') as Record<string, unknown>;
    expect(aiSettings['routing_mode']).toBe('DEFAULT');
  });

  // ---- Gate B.3: Idempotent - re-running migrations is safe ----
  it('should be idempotent (skip already-applied migrations)', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);

    // Run once
    const result1 = runner.run(db as any, migrations);
    expect(result1.applied.length).toBeGreaterThanOrEqual(13);

    // Run again
    const result2 = runner.run(db as any, migrations);
    expect(result2.applied).toHaveLength(0);
    expect(result2.skipped).toHaveLength(result1.applied.length);
  });

  // ---- Gate B.5: Schema version - _migrations records m04 ----
  it('should record m04 in _migrations table', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    const records = db.prepare('SELECT * FROM _migrations ORDER BY applied_at').all();

    const m04Record = records.find((r) => r['id'] === 'm04_asset_engine');
    expect(m04Record).toBeDefined();
    expect(m04Record!['description']).toContain('Asset');
  });

  // ---- Gate B.6: Failure handling - invalid SQL does not corrupt schema ----
  it('should not corrupt schema when a migration fails', () => {
    const runner = new MigrationRunner();
    const allMigrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);

    // Run valid migrations first
    runner.run(db as any, allMigrations);

    // Create a bad migration
    const badMigration = {
      id: 'm99_bad_migration',
      description: 'Test bad migration',
      scope: DATABASE_SCOPES.PROJECT,
      up: 'CREATE TABLE bad_table (id TEXT PRIMARY KEY); INVALID SQL THAT WILL FAIL;',
      down: 'DROP TABLE IF EXISTS bad_table;',
    };

    // Run with bad migration appended
    const result = runner.run(db as any, [...allMigrations, badMigration]);

    // The bad migration should produce an error
    expect(result.errors.length).toBeGreaterThan(0);

    // Existing tables should still be intact
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as { name: string }[];
    const tableNames = tables.map((t) => t.name);

    // M04 tables should still exist (they were applied before the bad one)
    for (const table of M04_TABLES) {
      expect(tableNames).toContain(table);
    }
  });

  // ---- FK integrity: cascade delete through asset �?versions/references/tags/provenance ----
  it('should cascade delete asset versions, references, tags, provenance when asset is deleted', () => {
    const runner = new MigrationRunner();
    const migrations = getMigrationsForScope(DATABASE_SCOPES.PROJECT);
    runner.run(db as any, migrations);

    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-1',
      'Test',
      'FILM',
      '/tmp/test',
    );

    db.prepare(
      `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'asset-1',
      'proj-1',
      'image',
      'test.png',
      'image/png',
      '/assets/test.png',
      1024,
      'sha256abc',
    );

    db.prepare(
      `INSERT INTO t_asset_version (id, asset_id, version_number, storage_path, hash_sha256, size_bytes, mime_type, created_by_operation)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run('ver-1', 'asset-1', 1, '/assets/v1.png', 'hash-v1', 1024, 'image/png', 'IMPORT');

    db.prepare(
      `INSERT INTO t_asset_reference (id, project_id, asset_id, domain_type, target_type, target_id, role)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run('ref-1', 'proj-1', 'asset-1', 'STORY', 'SCENE', 'scene-1', 'BACKGROUND');

    db.prepare(`INSERT INTO t_asset_tag (id, asset_id, namespace, name) VALUES (?, ?, ?, ?)`).run(
      'tag-1',
      'asset-1',
      'category',
      'character',
    );

    db.prepare(
      `INSERT INTO t_generation_provenance (id, asset_id, project_id, generation_type)
       VALUES (?, ?, ?, ?)`,
    ).run('prov-1', 'asset-1', 'proj-1', 'AI_IMAGE');

    db.prepare(
      `INSERT INTO t_asset_link (id, project_id, local_asset_id, external_scope, external_entity_type, external_entity_id, relationship_type)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run('link-1', 'proj-1', 'asset-1', 'GLOBAL', 'ASSET', 'ext-1', 'SYNC');

    // Delete the asset
    db.prepare('DELETE FROM t_asset WHERE id = ?').run('asset-1');

    // All dependent records should be cascade deleted
    expect(
      db.prepare('SELECT * FROM t_asset_version WHERE asset_id = ?').all('asset-1'),
    ).toHaveLength(0);
    expect(
      db.prepare('SELECT * FROM t_asset_reference WHERE asset_id = ?').all('asset-1'),
    ).toHaveLength(0);
    expect(db.prepare('SELECT * FROM t_asset_tag WHERE asset_id = ?').all('asset-1')).toHaveLength(
      0,
    );
    expect(
      db.prepare('SELECT * FROM t_generation_provenance WHERE asset_id = ?').all('asset-1'),
    ).toHaveLength(0);
    expect(
      db.prepare('SELECT * FROM t_asset_link WHERE local_asset_id = ?').all('asset-1'),
    ).toHaveLength(0);
  });
});
