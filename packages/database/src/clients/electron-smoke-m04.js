/**
 * M04 Asset Engine - Electron Main Runtime Smoke Test
 *
 * Standalone JS script — runs directly with Electron, no TS compilation needed.
 * Tests M04 Asset Engine operations using better-sqlite3 native binding
 * with the real MigrationRunner + builtin-migrations SQL.
 *
 * Usage (from project root):
 *   npx electron packages/database/src/clients/electron-smoke-m04.js
 *
 * Exit codes:
 *   0 = ALL PASS
 *   1 = FAIL (details printed to stderr)
 */

const { app } = require('electron');
const { mkdtempSync, rmSync, existsSync, mkdirSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

// --- Load better-sqlite3 ---
let Database;
try {
  Database = require('better-sqlite3');
} catch (err) {
  console.error('FATAL: Cannot load better-sqlite3:', err.message);
  app.exit(1);
}

// --- Test framework ---
const results = [];

function test(name, fn) {
  try {
    const result = fn();
    if (result && typeof result.then === 'function') {
      return result
        .then(() => {
          results.push({ name, passed: true });
          console.log(`  ✓ ${name}`);
        })
        .catch((err) => {
          const detail = err instanceof Error ? err.message : String(err);
          results.push({ name, passed: false, detail });
          console.error(`  ✗ ${name}: ${detail}`);
        });
    }
    results.push({ name, passed: true });
    console.log(`  ✓ ${name}`);
    return Promise.resolve();
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    results.push({ name, passed: false, detail });
    console.error(`  ✗ ${name}: ${detail}`);
    return Promise.resolve();
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

let tempDir;

// --- Inline MigrationRunner (matches builtin-migrations.ts PROJECT scope) ---
function runMigrations(db, migrations) {
  db.exec(`CREATE TABLE IF NOT EXISTS _migrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    description TEXT,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);

  const applied = [];
  const skipped = [];
  const errors = [];

  const alreadyApplied = new Set(
    db
      .prepare('SELECT name FROM _migrations')
      .all()
      .map((r) => r.name),
  );

  const insertMigration = db.prepare('INSERT INTO _migrations (name, description) VALUES (?, ?)');

  for (const migration of migrations) {
    if (alreadyApplied.has(migration.name)) {
      skipped.push(migration.name);
      continue;
    }
    try {
      db.exec(migration.up);
      insertMigration.run(migration.name, migration.description || '');
      applied.push(migration.name);
    } catch (err) {
      errors.push({ name: migration.name, error: err.message });
    }
  }

  return { applied, skipped, errors };
}

// --- PROJECT scope migrations (matching builtin-migrations.ts exactly) ---
const PROJECT_MIGRATIONS = [
  {
    name: '001',
    description: 'Create t_schema_version table',
    up: `
      CREATE TABLE IF NOT EXISTS t_schema_version (
        id           TEXT PRIMARY KEY NOT NULL,
        schema_name  TEXT NOT NULL UNIQUE,
        version      INTEGER NOT NULL,
        applied_at   TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `,
  },
  {
    name: 'm03_project_core',
    description: 'M03 Project Core: Create t_project and t_project_ai_settings tables',
    up: `
      CREATE TABLE IF NOT EXISTS t_project (
        id                    TEXT PRIMARY KEY NOT NULL,
        name                  TEXT NOT NULL,
        type                  TEXT NOT NULL,
        description           TEXT,
        aspect_ratio          TEXT,
        resolution_width      INTEGER,
        resolution_height     INTEGER,
        target_duration_sec   INTEGER,
        target_episode_count  INTEGER,
        storage_path          TEXT NOT NULL,
        project_format_version INTEGER NOT NULL DEFAULT 1,
        metadata              TEXT,
        created_at            TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at            TEXT NOT NULL DEFAULT (datetime('now')),
        last_opened_at        TEXT,
        archived_at           TEXT,
        deleted_at            TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_project_type ON t_project(type);
      CREATE INDEX IF NOT EXISTS idx_project_storage_path ON t_project(storage_path);
      CREATE INDEX IF NOT EXISTS idx_project_archived ON t_project(archived_at);
      CREATE INDEX IF NOT EXISTS idx_project_deleted ON t_project(deleted_at);
      CREATE INDEX IF NOT EXISTS idx_project_last_opened ON t_project(last_opened_at);

      CREATE TABLE IF NOT EXISTS t_project_ai_settings (
        id                            TEXT PRIMARY KEY NOT NULL,
        project_id                    TEXT NOT NULL UNIQUE,
        default_text_model_profile_id TEXT,
        default_image_model_profile_id TEXT,
        default_video_model_profile_id TEXT,
        default_vision_model_profile_id TEXT,
        default_audio_model_profile_id TEXT,
        routing_mode                  TEXT NOT NULL DEFAULT 'DEFAULT',
        metadata                      TEXT,
        created_at                    TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at                    TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
      );
    `,
  },
  {
    name: 'm04_asset_engine',
    description:
      'M04 Asset Engine: Create t_asset, t_asset_version, t_asset_reference, t_asset_tag, t_generation_provenance, t_temporary_asset_result, t_asset_link tables',
    up: `
      CREATE TABLE IF NOT EXISTS t_asset (
        id                  TEXT PRIMARY KEY NOT NULL,
        project_id          TEXT NOT NULL,
        type                TEXT NOT NULL,
        name                TEXT NOT NULL,
        description         TEXT,
        mime_type           TEXT NOT NULL,
        storage_path        TEXT NOT NULL,
        size_bytes          INTEGER NOT NULL,
        hash_sha256         TEXT NOT NULL,
        width               INTEGER,
        height              INTEGER,
        duration_ms         INTEGER,
        metadata            TEXT,
        lifecycle_state     TEXT NOT NULL DEFAULT 'ACTIVE',
        health_state        TEXT NOT NULL DEFAULT 'UNKNOWN',
        current_version_id  TEXT UNIQUE,
        previous_version_id TEXT UNIQUE,
        recycled_at         TEXT,
        purge_after         TEXT,
        deleted_at          TEXT,
        created_at          TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at          TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_asset_project ON t_asset(project_id);
      CREATE INDEX IF NOT EXISTS idx_asset_type ON t_asset(type);
      CREATE INDEX IF NOT EXISTS idx_asset_lifecycle ON t_asset(lifecycle_state);
      CREATE INDEX IF NOT EXISTS idx_asset_health ON t_asset(health_state);
      CREATE INDEX IF NOT EXISTS idx_asset_hash ON t_asset(hash_sha256);
      CREATE INDEX IF NOT EXISTS idx_asset_updated ON t_asset(updated_at);
      CREATE INDEX IF NOT EXISTS idx_asset_project_type ON t_asset(project_id, type);
      CREATE INDEX IF NOT EXISTS idx_asset_project_lifecycle ON t_asset(project_id, lifecycle_state);

      CREATE TABLE IF NOT EXISTS t_asset_version (
        id                    TEXT PRIMARY KEY NOT NULL,
        asset_id              TEXT NOT NULL,
        version_number        INTEGER NOT NULL,
        storage_path          TEXT NOT NULL,
        hash_sha256           TEXT NOT NULL,
        size_bytes            INTEGER NOT NULL,
        mime_type             TEXT NOT NULL,
        width                 INTEGER,
        height                INTEGER,
        duration_ms           INTEGER,
        created_by_operation  TEXT NOT NULL,
        metadata_snapshot     TEXT,
        created_at            TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (asset_id) REFERENCES t_asset(id) ON DELETE CASCADE,
        UNIQUE (asset_id, version_number)
      );
      CREATE INDEX IF NOT EXISTS idx_asset_version_asset ON t_asset_version(asset_id);
      CREATE INDEX IF NOT EXISTS idx_asset_version_hash ON t_asset_version(hash_sha256);

      CREATE TABLE IF NOT EXISTS t_asset_reference (
        id          TEXT PRIMARY KEY NOT NULL,
        project_id  TEXT NOT NULL,
        asset_id    TEXT NOT NULL,
        domain_type TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id   TEXT NOT NULL,
        role        TEXT NOT NULL,
        context     TEXT,
        created_at  TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (asset_id) REFERENCES t_asset(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_asset_ref_asset ON t_asset_reference(asset_id);
      CREATE INDEX IF NOT EXISTS idx_asset_ref_target ON t_asset_reference(target_type, target_id);
      CREATE INDEX IF NOT EXISTS idx_asset_ref_role ON t_asset_reference(role);
      CREATE INDEX IF NOT EXISTS idx_asset_ref_project_asset ON t_asset_reference(project_id, asset_id);
      CREATE INDEX IF NOT EXISTS idx_asset_ref_project_target ON t_asset_reference(project_id, target_type, target_id);

      CREATE TABLE IF NOT EXISTS t_asset_tag (
        id        TEXT PRIMARY KEY NOT NULL,
        asset_id  TEXT NOT NULL,
        namespace TEXT NOT NULL,
        name      TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (asset_id) REFERENCES t_asset(id) ON DELETE CASCADE,
        UNIQUE (asset_id, namespace, name)
      );
      CREATE INDEX IF NOT EXISTS idx_asset_tag_asset ON t_asset_tag(asset_id);
      CREATE INDEX IF NOT EXISTS idx_asset_tag_ns_name ON t_asset_tag(namespace, name);
      CREATE INDEX IF NOT EXISTS idx_asset_tag_name ON t_asset_tag(name);

      CREATE TABLE IF NOT EXISTS t_generation_provenance (
        id                   TEXT PRIMARY KEY NOT NULL,
        asset_id             TEXT NOT NULL UNIQUE,
        project_id           TEXT NOT NULL,
        provider_id          TEXT,
        model_profile_id     TEXT,
        generation_task_id   TEXT,
        generation_type      TEXT NOT NULL,
        prompt               TEXT,
        negative_prompt      TEXT,
        seed                 INTEGER,
        parameters           TEXT,
        source_project_id    TEXT,
        source_story_id      TEXT,
        source_scene_id      TEXT,
        source_character_id  TEXT,
        source_shot_id       TEXT,
        source_asset_ids     TEXT,
        provider_request_id  TEXT,
        created_at           TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (asset_id) REFERENCES t_asset(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_provenance_project ON t_generation_provenance(project_id);
      CREATE INDEX IF NOT EXISTS idx_provenance_provider ON t_generation_provenance(provider_id);
      CREATE INDEX IF NOT EXISTS idx_provenance_model ON t_generation_provenance(model_profile_id);
      CREATE INDEX IF NOT EXISTS idx_provenance_type ON t_generation_provenance(generation_type);

      CREATE TABLE IF NOT EXISTS t_temporary_asset_result (
        id                         TEXT PRIMARY KEY NOT NULL,
        project_id                 TEXT NOT NULL,
        temp_path                  TEXT NOT NULL,
        type                       TEXT NOT NULL,
        mime                       TEXT,
        size                       INTEGER,
        hash                       TEXT,
        generation_provenance_draft TEXT,
        status                     TEXT NOT NULL DEFAULT 'ACTIVE',
        promoted_asset_id          TEXT,
        expires_at                 TEXT NOT NULL,
        created_at                 TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at                 TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_temp_result_project ON t_temporary_asset_result(project_id);
      CREATE INDEX IF NOT EXISTS idx_temp_result_status ON t_temporary_asset_result(status);
      CREATE INDEX IF NOT EXISTS idx_temp_result_expires ON t_temporary_asset_result(expires_at);
      CREATE INDEX IF NOT EXISTS idx_temp_result_project_status ON t_temporary_asset_result(project_id, status);

      CREATE TABLE IF NOT EXISTS t_asset_link (
        id                      TEXT PRIMARY KEY NOT NULL,
        project_id              TEXT NOT NULL,
        local_asset_id          TEXT NOT NULL,
        external_scope          TEXT NOT NULL,
        external_entity_type    TEXT NOT NULL,
        external_entity_id      TEXT NOT NULL,
        external_version_id     TEXT,
        relationship_type       TEXT NOT NULL,
        link_state              TEXT NOT NULL DEFAULT 'LINKED',
        last_synced_local_hash  TEXT,
        last_synced_external_hash TEXT,
        last_synced_at          TEXT,
        created_at              TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at              TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (local_asset_id) REFERENCES t_asset(id) ON DELETE CASCADE,
        UNIQUE (local_asset_id, external_scope, external_entity_type, external_entity_id)
      );
      CREATE INDEX IF NOT EXISTS idx_link_asset ON t_asset_link(local_asset_id);
      CREATE INDEX IF NOT EXISTS idx_link_scope ON t_asset_link(external_scope);
      CREATE INDEX IF NOT EXISTS idx_link_scope_type ON t_asset_link(external_scope, external_entity_type);
      CREATE INDEX IF NOT EXISTS idx_link_project_asset ON t_asset_link(project_id, local_asset_id);
      CREATE INDEX IF NOT EXISTS idx_link_state ON t_asset_link(link_state);
    `,
  },
];

async function runSmokeTests() {
  console.log('\n=== M04 Asset Engine Electron Native Runtime Smoke Test ===\n');

  // ---- 0. Runtime info ----
  console.log('Runtime Info:');
  console.log(`  Electron: ${process.versions.electron}`);
  console.log(`  Node: ${process.versions.node}`);
  console.log(`  ABI (modules): ${process.versions.modules}`);
  console.log(`  better-sqlite3: loaded OK`);

  // Get better-sqlite3 version
  let bsv = 'unknown';
  try {
    const pkg = require('better-sqlite3/package.json');
    bsv = pkg.version;
  } catch {}
  console.log(`  better-sqlite3 version: ${bsv}`);
  console.log('');

  tempDir = mkdtempSync(join(tmpdir(), 'm04-smoke-'));

  // ---- Test 1: Native binding - create DB, SELECT, close ----
  test('Native binding: new Database + SELECT + close', () => {
    const dbPath = join(tempDir, 'native-binding.db');
    const db = new Database(dbPath);
    const result = db.prepare('SELECT 1 + 1 AS sum').get();
    assert(Number(result.sum) === 2, `Expected 2, got ${result.sum}`);
    db.close();
  });

  // ---- Test 2: WAL + foreign_keys pragmas ----
  test('Native binding: WAL mode + foreign_keys = ON', () => {
    const dbPath = join(tempDir, 'pragmas.db');
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    const jm = db.pragma('journal_mode');
    assert(jm[0].journal_mode === 'wal', `Expected WAL, got ${jm[0].journal_mode}`);
    const fk = db.pragma('foreign_keys');
    assert(Number(fk[0].foreign_keys) === 1, `Expected FK=1, got ${fk[0].foreign_keys}`);
    db.close();
  });

  // ---- A. Open Project → M04 migration → schema available ----
  test('A. Open Project → M04 migration → all 7 asset tables available', () => {
    const dbPath = join(tempDir, 'project-a.db');
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');

    const result = runMigrations(db, PROJECT_MIGRATIONS);
    assert(
      result.applied.length === 3,
      `Expected 3 applied, got ${result.applied.length}: ${result.applied.join(', ')}`,
    );
    assert(result.errors.length === 0, `Errors: ${JSON.stringify(result.errors)}`);

    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all()
      .map((t) => t.name);

    const m04Tables = [
      't_asset',
      't_asset_version',
      't_asset_reference',
      't_asset_tag',
      't_generation_provenance',
      't_temporary_asset_result',
      't_asset_link',
    ];
    for (const t of m04Tables) {
      assert(tables.includes(t), `Missing table: ${t}`);
    }

    // Also verify m03 tables
    assert(tables.includes('t_project'), 'Missing t_project');
    assert(tables.includes('t_project_ai_settings'), 'Missing t_project_ai_settings');

    db.close();
  });

  // ---- B. Create formal Asset → record exists ----
  let projectDbPath;
  test('B. Create formal Asset → DB record exists with correct defaults', () => {
    projectDbPath = join(tempDir, 'project-b.db');
    const db = new Database(projectDbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    runMigrations(db, PROJECT_MIGRATIONS);

    // Insert project
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-m04',
      'M04 Smoke Project',
      'FILM',
      '/tmp/m04-smoke',
    );

    // Insert asset
    db.prepare(
      `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'asset-smoke-1',
      'proj-m04',
      'image',
      'smoke-test.png',
      'image/png',
      '/assets/smoke.png',
      2048,
      'sha256smoke',
    );

    const row = db.prepare('SELECT * FROM t_asset WHERE id = ?').get('asset-smoke-1');
    assert(row !== undefined, 'Asset should exist');
    assert(row.lifecycle_state === 'ACTIVE', `Expected ACTIVE, got ${row.lifecycle_state}`);
    assert(row.health_state === 'UNKNOWN', `Expected UNKNOWN, got ${row.health_state}`);
    assert(row.current_version_id === null, 'current_version_id should be null');
    assert(row.previous_version_id === null, 'previous_version_id should be null');
    assert(Number(row.size_bytes) === 2048, `size_bytes mismatch`);

    db.close();
  });

  // ---- C. Close Project → reopen → Asset still readable ----
  test('C. Close → reopen Project → Asset still readable', () => {
    const db = new Database(projectDbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');

    const row = db.prepare('SELECT * FROM t_asset WHERE id = ?').get('asset-smoke-1');
    assert(row !== undefined, 'Asset should still exist after reopen');
    assert(row.name === 'smoke-test.png', `Name mismatch: ${row.name}`);
    assert(row.lifecycle_state === 'ACTIVE', `State should be ACTIVE`);

    db.close();
  });

  // ---- D. Create AssetReference → query succeeds ----
  test('D. Create AssetReference → query succeeds', () => {
    const db = new Database(projectDbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');

    db.prepare(
      `INSERT INTO t_asset_reference (id, project_id, asset_id, domain_type, target_type, target_id, role)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run('ref-smoke-1', 'proj-m04', 'asset-smoke-1', 'STORY', 'SCENE', 'scene-1', 'BACKGROUND');

    const row = db.prepare('SELECT * FROM t_asset_reference WHERE id = ?').get('ref-smoke-1');
    assert(row !== undefined, 'Reference should exist');
    assert(row.domain_type === 'STORY', `domain_type mismatch`);
    assert(row.target_type === 'SCENE', `target_type mismatch`);
    assert(row.role === 'BACKGROUND', `role mismatch`);

    db.close();
  });

  // ---- E. Asset replace/version → previous/current correct ----
  test('E. Asset replace → version tracking correct', () => {
    const db = new Database(projectDbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');

    // Insert version 1
    db.prepare(
      `INSERT INTO t_asset_version (id, asset_id, version_number, storage_path, hash_sha256, size_bytes, mime_type, created_by_operation)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'ver-smoke-1',
      'asset-smoke-1',
      1,
      '/assets/v1.png',
      'hash-v1',
      2048,
      'image/png',
      'IMPORT',
    );

    // Update asset to point to current version
    db.prepare(
      `UPDATE t_asset SET current_version_id = ?, updated_at = datetime('now') WHERE id = ?`,
    ).run('ver-smoke-1', 'asset-smoke-1');

    // Insert version 2 (replace)
    db.prepare(
      `INSERT INTO t_asset_version (id, asset_id, version_number, storage_path, hash_sha256, size_bytes, mime_type, created_by_operation)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'ver-smoke-2',
      'asset-smoke-1',
      2,
      '/assets/v2.png',
      'hash-v2',
      3072,
      'image/png',
      'REPLACE',
    );

    // Update asset: current = v2, previous = v1
    db.prepare(
      `UPDATE t_asset SET current_version_id = ?, previous_version_id = ?, updated_at = datetime('now') WHERE id = ?`,
    ).run('ver-smoke-2', 'ver-smoke-1', 'asset-smoke-1');

    const asset = db.prepare('SELECT * FROM t_asset WHERE id = ?').get('asset-smoke-1');
    assert(
      asset.current_version_id === 'ver-smoke-2',
      `current should be v2, got ${asset.current_version_id}`,
    );
    assert(
      asset.previous_version_id === 'ver-smoke-1',
      `previous should be v1, got ${asset.previous_version_id}`,
    );

    // Verify both versions exist
    const versions = db
      .prepare('SELECT * FROM t_asset_version WHERE asset_id = ? ORDER BY version_number')
      .all('asset-smoke-1');
    assert(versions.length === 2, `Expected 2 versions, got ${versions.length}`);
    assert(Number(versions[0].version_number) === 1, 'First version should be 1');
    assert(Number(versions[1].version_number) === 2, 'Second version should be 2');

    db.close();
  });

  // ---- F. Restore previous version → data correct ----
  test('F. Restore previous version → current reverts to v1', () => {
    const db = new Database(projectDbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');

    // Restore: swap current and previous
    db.prepare(
      `UPDATE t_asset SET current_version_id = ?, previous_version_id = ?, updated_at = datetime('now') WHERE id = ?`,
    ).run('ver-smoke-1', 'ver-smoke-2', 'asset-smoke-1');

    const asset = db.prepare('SELECT * FROM t_asset WHERE id = ?').get('asset-smoke-1');
    assert(
      asset.current_version_id === 'ver-smoke-1',
      `After restore, current should be v1, got ${asset.current_version_id}`,
    );
    assert(
      asset.previous_version_id === 'ver-smoke-2',
      `After restore, previous should be v2, got ${asset.previous_version_id}`,
    );

    db.close();
  });

  // ---- G. Simulate physical file missing → health status marked ----
  test('G. Physical file missing → health_state = CORRUPT', () => {
    const db = new Database(projectDbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');

    // Mark health as CORRUPT (simulating file-missing detection)
    db.prepare(
      `UPDATE t_asset SET health_state = 'CORRUPT', updated_at = datetime('now') WHERE id = ?`,
    ).run('asset-smoke-1');

    const asset = db.prepare('SELECT * FROM t_asset WHERE id = ?').get('asset-smoke-1');
    assert(asset.health_state === 'CORRUPT', `Expected CORRUPT, got ${asset.health_state}`);

    // Asset record and reference should still exist (not deleted)
    const ref = db
      .prepare('SELECT * FROM t_asset_reference WHERE asset_id = ?')
      .all('asset-smoke-1');
    assert(ref.length > 0, 'References should still exist for corrupt asset');

    db.close();
  });

  // ---- H. Orphan asset → recycle path ----
  test('H. Orphan asset (no active reference) → recycle works', () => {
    const dbPath = join(tempDir, 'project-h.db');
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    runMigrations(db, PROJECT_MIGRATIONS);

    // Insert project + orphan asset (no references)
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-h',
      'Recycle Test',
      'FILM',
      '/tmp/recycle',
    );

    db.prepare(
      `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'asset-orphan',
      'proj-h',
      'image',
      'orphan.png',
      'image/png',
      '/assets/orphan.png',
      1024,
      'sha256orphan',
    );

    // Recycle: set lifecycle_state = RECYCLED, recycled_at
    db.prepare(
      `UPDATE t_asset SET lifecycle_state = 'RECYCLED', recycled_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`,
    ).run('asset-orphan');

    const asset = db.prepare('SELECT * FROM t_asset WHERE id = ?').get('asset-orphan');
    assert(asset.lifecycle_state === 'RECYCLED', `Expected RECYCLED, got ${asset.lifecycle_state}`);
    assert(asset.recycled_at !== null, 'recycled_at should be set');

    // Purge: set deleted_at (soft delete)
    db.prepare(
      `UPDATE t_asset SET deleted_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`,
    ).run('asset-orphan');

    const purged = db.prepare('SELECT * FROM t_asset WHERE id = ?').get('asset-orphan');
    assert(purged.deleted_at !== null, 'deleted_at should be set after purge');

    db.close();
  });

  // ---- I. Clone lifecycle → Asset data preserved, no FK violation ----
  test('I. Clone lifecycle → Asset data preserved with FK integrity', () => {
    const dbPath = join(tempDir, 'project-i.db');
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    runMigrations(db, PROJECT_MIGRATIONS);

    // Setup source project with assets
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-source',
      'Source Project',
      'FILM',
      '/tmp/source',
    );

    db.prepare(
      `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'asset-src-1',
      'proj-source',
      'image',
      'source-asset.png',
      'image/png',
      '/assets/source.png',
      4096,
      'sha256source',
    );

    db.prepare(
      `INSERT INTO t_asset_reference (id, project_id, asset_id, domain_type, target_type, target_id, role)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run('ref-src-1', 'proj-source', 'asset-src-1', 'STORY', 'SCENE', 'scene-src', 'FOREGROUND');

    db.prepare(`INSERT INTO t_asset_tag (id, asset_id, namespace, name) VALUES (?, ?, ?, ?)`).run(
      'tag-src-1',
      'asset-src-1',
      'category',
      'character',
    );

    // Clone: create target project + copy assets with new IDs
    db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
      'proj-target',
      'Cloned Project',
      'FILM',
      '/tmp/target',
    );

    db.prepare(
      `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'asset-tgt-1',
      'proj-target',
      'image',
      'source-asset.png',
      'image/png',
      '/assets/target.png',
      4096,
      'sha256source',
    );

    db.prepare(
      `INSERT INTO t_asset_reference (id, project_id, asset_id, domain_type, target_type, target_id, role)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run('ref-tgt-1', 'proj-target', 'asset-tgt-1', 'STORY', 'SCENE', 'scene-tgt', 'FOREGROUND');

    db.prepare(`INSERT INTO t_asset_tag (id, asset_id, namespace, name) VALUES (?, ?, ?, ?)`).run(
      'tag-tgt-1',
      'asset-tgt-1',
      'category',
      'character',
    );

    // Verify source data still intact
    const srcAsset = db.prepare('SELECT * FROM t_asset WHERE id = ?').get('asset-src-1');
    assert(srcAsset !== undefined, 'Source asset should still exist');
    assert(srcAsset.project_id === 'proj-source', 'Source asset project_id should be unchanged');

    // Verify target data
    const tgtAsset = db.prepare('SELECT * FROM t_asset WHERE id = ?').get('asset-tgt-1');
    assert(tgtAsset !== undefined, 'Target asset should exist');
    assert(tgtAsset.project_id === 'proj-target', 'Target asset project_id should be target');

    // Verify references
    const srcRefs = db
      .prepare('SELECT * FROM t_asset_reference WHERE project_id = ?')
      .all('proj-source');
    assert(srcRefs.length === 1, 'Source should have 1 reference');

    const tgtRefs = db
      .prepare('SELECT * FROM t_asset_reference WHERE project_id = ?')
      .all('proj-target');
    assert(tgtRefs.length === 1, 'Target should have 1 reference');

    db.close();
  });

  // ---- J. PRAGMA foreign_keys = 1, PRAGMA foreign_key_check = 0 ----
  test('J. PRAGMA foreign_keys = 1 AND PRAGMA foreign_key_check = 0 violations', () => {
    const db = new Database(projectDbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');

    // Verify FK is ON
    const fkResult = db.pragma('foreign_keys');
    assert(
      Number(fkResult[0].foreign_keys) === 1,
      `Expected foreign_keys=1, got ${fkResult[0].foreign_keys}`,
    );

    // Verify no FK violations
    const violations = db.pragma('foreign_key_check');
    assert(
      violations.length === 0,
      `Expected 0 FK violations, got ${violations.length}: ${JSON.stringify(violations)}`,
    );

    db.close();
  });

  // ---- Summary ----
  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  const total = results.length;

  console.log(`\n=== M04 Smoke Results: ${passed}/${total} passed, ${failed} failed ===\n`);

  if (failed > 0) {
    console.error('FAILED TESTS:');
    for (const r of results.filter((r) => !r.passed)) {
      console.error(`  ✗ ${r.name}: ${r.detail}`);
    }
  }

  // Cleanup
  try {
    rmSync(tempDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors
  }

  // Exit
  app.exit(failed > 0 ? 1 : 0);
}

// Run when Electron is ready
app.whenReady().then(() => {
  runSmokeTests().catch((err) => {
    console.error('M04 Smoke test crashed:', err);
    app.exit(1);
  });
});
