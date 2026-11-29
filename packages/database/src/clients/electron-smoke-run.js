/**
 * Electron Main Runtime Smoke Test for better-sqlite3
 *
 * Standalone JS script — runs directly with Electron, no TS compilation needed.
 * Tests core better-sqlite3 operations + inline DatabaseClient/MigrationRunner logic.
 *
 * Usage (from project root):
 *   npx electron packages/database/src/clients/electron-smoke-run.js
 *
 * Exit codes:
 *   0 = ALL PASS
 *   1 = FAIL (details printed to stderr)
 */

const { app } = require('electron');
const {
  mkdtempSync,
  rmSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
} = require('node:fs');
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

// --- Inline DatabaseClient logic ---
// Replicates the key behavior of DatabaseClient:
// - Creates directory if not exists
// - Opens database with WAL + foreign_keys pragmas
// - Tracks connection state
function createSimpleClient(scope, directoryPath) {
  mkdirSync(directoryPath, { recursive: true });
  const dbPath = join(directoryPath, `${scope}.db`);
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  let connected = true;
  return {
    getDb: () => {
      if (!connected) throw new Error('Database not connected');
      return db;
    },
    isConnected: () => connected,
    dispose: () => {
      if (connected) {
        db.close();
        connected = false;
      }
    },
  };
}

// --- Inline MigrationRunner logic ---
// Replicates the key behavior of MigrationRunner:
// - Creates _migrations table
// - Runs migrations in order, skipping already-applied ones
// - Returns { applied, skipped, errors }
function runMigrations(db, migrations) {
  db.exec(`CREATE TABLE IF NOT EXISTS _migrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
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

  const insertMigration = db.prepare('INSERT INTO _migrations (name) VALUES (?)');

  for (const migration of migrations) {
    if (alreadyApplied.has(migration.name)) {
      skipped.push(migration.name);
      continue;
    }
    try {
      db.exec(migration.up);
      insertMigration.run(migration.name);
      applied.push(migration.name);
    } catch (err) {
      errors.push({ name: migration.name, error: err.message });
    }
  }

  return { applied, skipped, errors };
}

// --- Inline AppRegistry migrations ---
// Minimal migrations matching the real project schema
const APP_REGISTRY_MIGRATIONS = [
  {
    name: '001_create_t_registered_project',
    up: `CREATE TABLE IF NOT EXISTS t_registered_project (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_path TEXT NOT NULL UNIQUE,
      project_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
  },
  {
    name: '002_create_t_ai_provider_profile',
    up: `CREATE TABLE IF NOT EXISTS t_ai_provider_profile (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider_name TEXT NOT NULL UNIQUE,
      provider_type TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
  },
  {
    name: '003_create_t_ai_model_profile',
    up: `CREATE TABLE IF NOT EXISTS t_ai_model_profile (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      model_name TEXT NOT NULL,
      provider_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (provider_id) REFERENCES t_ai_provider_profile(id)
    )`,
  },
  {
    name: '004_create_t_credential_reference',
    up: `CREATE TABLE IF NOT EXISTS t_credential_reference (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      credential_type TEXT NOT NULL,
      credential_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
  },
];

async function runSmokeTests() {
  console.log('\n=== Electron Main Runtime Smoke Test ===\n');
  console.log(`Node: ${process.version}`);
  console.log(`Electron: ${process.versions.electron}`);
  console.log(`better-sqlite3: loaded OK\n`);

  tempDir = mkdtempSync(join(tmpdir(), 'electron-smoke-'));

  // ---- Test 1: Direct better-sqlite3 WAL mode ----
  test('better-sqlite3: create database in WAL mode', () => {
    const dbPath = join(tempDir, 'direct-wal.db');
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    const result = db.pragma('journal_mode');
    assert(
      result[0] && result[0].journal_mode === 'wal',
      `Expected WAL, got ${JSON.stringify(result[0])}`,
    );
    db.close();
  });

  // ---- Test 2: Write, close, reopen, read ----
  test('better-sqlite3: write → close → reopen → read', () => {
    const dbPath = join(tempDir, 'write-reopen.db');
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.exec('CREATE TABLE smoke_test (id INTEGER PRIMARY KEY, value TEXT NOT NULL)');
    const insert = db.prepare('INSERT INTO smoke_test VALUES (?, ?)');
    insert.run(1, 'hello-electron');
    insert.run(2, 'wal-persistence');
    db.close();

    // Reopen
    const db2 = new Database(dbPath);
    const rows = db2.prepare('SELECT * FROM smoke_test ORDER BY id').all();
    assert(rows.length === 2, `Expected 2 rows, got ${rows.length}`);
    assert(rows[0].value === 'hello-electron', `Row 0 value mismatch`);
    assert(rows[1].value === 'wal-persistence', `Row 1 value mismatch`);
    db2.close();
  });

  // ---- Test 3: WAL data persistence ----
  test('better-sqlite3: WAL data survives without explicit checkpoint', () => {
    const dbPath = join(tempDir, 'wal-data.db');
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.exec('CREATE TABLE wal_test (id INTEGER PRIMARY KEY, data TEXT)');
    const insert = db.prepare('INSERT INTO wal_test VALUES (?, ?)');
    const tx = db.transaction(() => {
      for (let i = 0; i < 500; i++) {
        insert.run(i, `data-${i}`);
      }
    });
    tx();
    db.close(); // Don't checkpoint — close directly

    // Reopen and verify all data
    const db2 = new Database(dbPath);
    const count = db2.prepare('SELECT COUNT(*) as cnt FROM wal_test').get();
    assert(Number(count.cnt) === 500, `Expected 500 rows, got ${count.cnt}`);
    db2.close();
  });

  // ---- Test 4: DatabaseClient-like connect + pragmas ----
  test('DatabaseClient: connect + WAL + foreign_keys pragmas', () => {
    const client = createSimpleClient('app-registry', join(tempDir, 'client-test'));
    assert(client.isConnected(), 'Client should be connected');

    const db = client.getDb();
    const journalMode = db.pragma('journal_mode');
    assert(
      journalMode[0] && journalMode[0].journal_mode === 'wal',
      `Expected WAL, got ${JSON.stringify(journalMode[0])}`,
    );

    const fkResult = db.pragma('foreign_keys');
    assert(
      Number(fkResult[0].foreign_keys) === 1,
      `Expected FK=1, got ${JSON.stringify(fkResult[0])}`,
    );

    client.dispose();
  });

  // ---- Test 5: MigrationRunner with real SQLite ----
  test('MigrationRunner: run AppRegistry migrations', () => {
    const dbPath = join(tempDir, 'migration-test.db');
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');

    const result = runMigrations(db, APP_REGISTRY_MIGRATIONS);

    assert(
      result.applied.length === 4,
      `Expected 4 applied migrations, got ${result.applied.length}`,
    );
    assert(result.errors.length === 0, `Expected no errors, got ${result.errors.length}`);

    // Verify tables exist
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all();
    const tableNames = tables.map((t) => t.name);
    assert(
      tableNames.includes('t_registered_project'),
      `Missing t_registered_project, got: ${tableNames.join(', ')}`,
    );
    assert(tableNames.includes('t_ai_provider_profile'), 'Missing t_ai_provider_profile');
    assert(tableNames.includes('t_ai_model_profile'), 'Missing t_ai_model_profile');
    assert(tableNames.includes('t_credential_reference'), 'Missing t_credential_reference');

    db.close();
  });

  // ---- Test 6: Migration idempotency ----
  test('MigrationRunner: idempotent re-run (all skipped)', () => {
    const dbPath = join(tempDir, 'idempotent-test.db');
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');

    // First run
    const result1 = runMigrations(db, APP_REGISTRY_MIGRATIONS);
    assert(
      result1.applied.length === 4,
      `First run should apply 4 migrations, got ${result1.applied.length}`,
    );

    // Second run
    const result2 = runMigrations(db, APP_REGISTRY_MIGRATIONS);
    assert(
      result2.applied.length === 0,
      `Second run should have 0 applied, got ${result2.applied.length}`,
    );
    assert(
      result2.skipped.length === 4,
      `Second run should have 4 skipped, got ${result2.skipped.length}`,
    );

    db.close();
  });

  // ---- Test 7: DatabaseClient dispose ----
  test('DatabaseClient: dispose prevents further operations', () => {
    const client = createSimpleClient('global', join(tempDir, 'dispose-test'));
    assert(client.isConnected(), 'Should be connected');
    client.dispose();
    assert(!client.isConnected(), 'Should not be connected after dispose');

    let threw = false;
    try {
      client.getDb();
    } catch {
      threw = true;
    }
    assert(threw, 'getDb() should throw after dispose');
  });

  // ---- Test 8: db.backup() produces valid standalone database ----
  // NOTE: better-sqlite3 v12+ db.backup() is ASYNC (returns Promise)
  await test('db.backup(): online backup is a valid standalone database', async () => {
    const dbPath = join(tempDir, 'backup-source.db');
    const backupPath = join(tempDir, 'backup-output.db');
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.exec('CREATE TABLE backup_test (id INTEGER PRIMARY KEY, value TEXT)');
    const insert = db.prepare('INSERT INTO backup_test VALUES (?, ?)');
    for (let i = 0; i < 50; i++) {
      insert.run(i, `val-${i}`);
    }

    // Online backup while DB is open — ASYNC in v12+
    await db.backup(backupPath);

    // Close source BEFORE opening backup to verify independence
    db.close();

    // Verify backup is standalone — open without the original
    const backupDb = new Database(backupPath);
    const count = backupDb.prepare('SELECT COUNT(*) as cnt FROM backup_test').get();
    assert(Number(count.cnt) === 50, `Expected 50 rows in backup, got ${count.cnt}`);

    // Verify data integrity — spot-check a few rows
    const row0 = backupDb.prepare('SELECT value FROM backup_test WHERE id = 0').get();
    assert(row0.value === 'val-0', `Row 0 value mismatch: ${row0.value}`);
    const row49 = backupDb.prepare('SELECT value FROM backup_test WHERE id = 49').get();
    assert(row49.value === 'val-49', `Row 49 value mismatch: ${row49.value}`);

    // Verify the backup is a complete SQLite database (has sqlite_master)
    const tables = backupDb
      .prepare("SELECT count(*) as cnt FROM sqlite_master WHERE type='table'")
      .get();
    assert(Number(tables.cnt) >= 1, 'Backup should have at least 1 table in sqlite_master');

    backupDb.close();
  });

  // ---- M03: RegisteredProject CRUD with UUID ----
  test('M03: RegisteredProject CRUD with UUID primary key', () => {
    const dbPath = join(tempDir, 'm03-registry.db');
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');

    // Create table matching Prisma schema (UUID TEXT id)
    db.exec(`CREATE TABLE IF NOT EXISTS t_registered_project (
      id              TEXT PRIMARY KEY NOT NULL,
      project_id      TEXT NOT NULL UNIQUE,
      project_path    TEXT NOT NULL,
      last_seen_at    TEXT NOT NULL,
      last_known_status TEXT NOT NULL DEFAULT 'active',
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at      TEXT
    )`);

    // Insert with UUID
    const uuid = '550e8400-e29b-41d4-a716-446655440000';
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO t_registered_project (id, project_id, project_path, last_seen_at, last_known_status, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(uuid, 'proj-m03-1', '/path/to/m03-project', now, 'active', now, now, null);

    // Read back
    const row = db
      .prepare('SELECT * FROM t_registered_project WHERE project_id = ?')
      .get('proj-m03-1');
    assert(row !== undefined, 'Should find registered project');
    assert(row.project_id === 'proj-m03-1', 'project_id mismatch');
    assert(row.project_path === '/path/to/m03-project', 'project_path mismatch');
    assert(row.last_known_status === 'active', 'status mismatch');
    assert(row.deleted_at === null, 'deleted_at should be null');

    // touchLastSeen
    const now2 = new Date().toISOString();
    db.prepare(
      'UPDATE t_registered_project SET last_seen_at = ?, updated_at = ? WHERE project_id = ? AND deleted_at IS NULL',
    ).run(now2, now2, 'proj-m03-1');
    const updated = db
      .prepare('SELECT last_seen_at FROM t_registered_project WHERE project_id = ?')
      .get('proj-m03-1');
    assert(updated.last_seen_at === now2, 'last_seen_at should be updated');

    // Soft delete
    const delNow = new Date().toISOString();
    db.prepare(
      'UPDATE t_registered_project SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
    ).run(delNow, delNow, uuid);
    const softDeleted = db
      .prepare('SELECT deleted_at FROM t_registered_project WHERE id = ?')
      .get(uuid);
    assert(softDeleted.deleted_at !== null, 'deleted_at should be set after soft delete');

    // Query active (exclude soft-deleted)
    const active = db.prepare('SELECT * FROM t_registered_project WHERE deleted_at IS NULL').all();
    assert(active.length === 0, 'Should have 0 active projects after soft delete');

    db.close();
  });

  // ---- M03: AIProviderProfile with enabled/providerMode ----
  test('M03: AIProviderProfile with enabled boolean and providerMode enum', () => {
    const dbPath = join(tempDir, 'm03-provider.db');
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');

    db.exec(`CREATE TABLE IF NOT EXISTS t_ai_provider_profile (
      id              TEXT PRIMARY KEY NOT NULL,
      provider_type   TEXT NOT NULL,
      name            TEXT NOT NULL UNIQUE,
      display_name    TEXT NOT NULL,
      base_url        TEXT,
      provider_mode   TEXT NOT NULL DEFAULT 'CLOUD',
      enabled         INTEGER NOT NULL DEFAULT 1,
      metadata        TEXT,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at      TEXT
    )`);

    const uuid = '660e8400-e29b-41d4-a716-446655440001';
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO t_ai_provider_profile (id, provider_type, name, display_name, base_url, provider_mode, enabled, metadata, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      uuid,
      'OPENAI',
      'openai-gpt4',
      'OpenAI GPT-4',
      'https://api.openai.com',
      'CLOUD',
      1,
      null,
      now,
      now,
      null,
    );

    // Read and verify enabled is boolean-like (INTEGER 1)
    const row = db.prepare('SELECT * FROM t_ai_provider_profile WHERE name = ?').get('openai-gpt4');
    assert(row !== undefined, 'Should find provider');
    assert(Boolean(row.enabled) === true, 'Provider should be enabled');
    assert(row.provider_mode === 'CLOUD', 'provider_mode should be CLOUD');
    assert(row.display_name === 'OpenAI GPT-4', 'display_name mismatch');

    // Toggle enabled
    db.prepare('UPDATE t_ai_provider_profile SET enabled = 0, updated_at = ? WHERE id = ?').run(
      new Date().toISOString(),
      uuid,
    );
    const disabled = db.prepare('SELECT enabled FROM t_ai_provider_profile WHERE id = ?').get(uuid);
    assert(Boolean(disabled.enabled) === false, 'Provider should be disabled after toggle');

    // LOCAL provider (no credential needed)
    const localUuid = '660e8400-e29b-41d4-a716-446655440002';
    db.prepare(
      'INSERT INTO t_ai_provider_profile (id, provider_type, name, display_name, provider_mode, enabled, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(localUuid, 'OLLAMA', 'ollama-local', 'Ollama Local', 'LOCAL', 1, now, now, null);
    const local = db
      .prepare('SELECT * FROM t_ai_provider_profile WHERE name = ?')
      .get('ollama-local');
    assert(local.provider_mode === 'LOCAL', 'LOCAL provider_mode mismatch');

    db.close();
  });

  // ---- M03: AIModelProfile with provider FK ----
  test('M03: AIModelProfile with provider FK and enabled', () => {
    const dbPath = join(tempDir, 'm03-model.db');
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');

    // Create provider table first
    db.exec(`CREATE TABLE IF NOT EXISTS t_ai_provider_profile (
      id              TEXT PRIMARY KEY NOT NULL,
      provider_type   TEXT NOT NULL,
      name            TEXT NOT NULL UNIQUE,
      display_name    TEXT NOT NULL,
      provider_mode   TEXT NOT NULL DEFAULT 'CLOUD',
      enabled         INTEGER NOT NULL DEFAULT 1,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at      TEXT
    )`);

    db.exec(`CREATE TABLE IF NOT EXISTS t_ai_model_profile (
      id              TEXT PRIMARY KEY NOT NULL,
      provider_id     TEXT NOT NULL,
      model_id        TEXT NOT NULL,
      display_name    TEXT NOT NULL,
      model_family    TEXT,
      enabled         INTEGER NOT NULL DEFAULT 1,
      capabilities    TEXT,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at      TEXT,
      FOREIGN KEY (provider_id) REFERENCES t_ai_provider_profile(id)
    )`);

    const providerUuid = '770e8400-e29b-41d4-a716-446655440001';
    const modelUuid = '770e8400-e29b-41d4-a716-446655440002';
    const now = new Date().toISOString();

    db.prepare(
      'INSERT INTO t_ai_provider_profile (id, provider_type, name, display_name, provider_mode, enabled, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(providerUuid, 'OPENAI', 'openai-gpt4', 'OpenAI GPT-4', 'CLOUD', 1, now, now, null);

    db.prepare(
      'INSERT INTO t_ai_model_profile (id, provider_id, model_id, display_name, model_family, enabled, capabilities, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      modelUuid,
      providerUuid,
      'gpt-4o',
      'GPT-4o',
      'GPT',
      1,
      '["chat","vision"]',
      now,
      now,
      null,
    );

    // Read model with provider join
    const row = db
      .prepare(
        'SELECT m.*, p.name as provider_name, p.enabled as provider_enabled FROM t_ai_model_profile m JOIN t_ai_provider_profile p ON m.provider_id = p.id WHERE m.model_id = ?',
      )
      .get('gpt-4o');
    assert(row !== undefined, 'Should find model with provider join');
    assert(row.provider_name === 'openai-gpt4', 'Provider name mismatch');
    assert(Boolean(row.provider_enabled) === true, 'Provider should be enabled');
    assert(Boolean(row.enabled) === true, 'Model should be enabled');

    // Disable provider → model becomes unavailable (logical, not FK cascade)
    db.prepare('UPDATE t_ai_provider_profile SET enabled = 0 WHERE id = ?').run(providerUuid);
    const disabledProvider = db
      .prepare(
        'SELECT m.*, p.enabled as provider_enabled FROM t_ai_model_profile m JOIN t_ai_provider_profile p ON m.provider_id = p.id WHERE m.model_id = ?',
      )
      .get('gpt-4o');
    assert(Boolean(disabledProvider.provider_enabled) === false, 'Provider should be disabled');

    db.close();
  });

  // ---- M03: CredentialReference with status verification ----
  test('M03: CredentialReference hasVerifiedCredential check', () => {
    const dbPath = join(tempDir, 'm03-credential.db');
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');

    db.exec(`CREATE TABLE IF NOT EXISTS t_credential_reference (
      id              TEXT PRIMARY KEY NOT NULL,
      provider_id     TEXT NOT NULL,
      credential_type TEXT NOT NULL,
      credential_ref  TEXT NOT NULL,
      status          TEXT NOT NULL DEFAULT 'PENDING',
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at      TEXT
    )`);

    const providerId = '880e8400-e29b-41d4-a716-446655440001';
    const now = new Date().toISOString();

    // No credentials → hasVerifiedCredential = false
    const count0 = db
      .prepare(
        'SELECT COUNT(*) as cnt FROM t_credential_reference WHERE provider_id = ? AND status = ? AND deleted_at IS NULL',
      )
      .get(providerId, 'VERIFIED');
    assert(Number(count0.cnt) === 0, 'Should have 0 verified credentials initially');

    // Add PENDING credential
    db.prepare(
      'INSERT INTO t_credential_reference (id, provider_id, credential_type, credential_ref, status, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run('cred-1', providerId, 'API_KEY', 'sk-xxx', 'PENDING', now, now, null);
    const countPending = db
      .prepare(
        'SELECT COUNT(*) as cnt FROM t_credential_reference WHERE provider_id = ? AND status = ? AND deleted_at IS NULL',
      )
      .get(providerId, 'VERIFIED');
    assert(Number(countPending.cnt) === 0, 'PENDING credential should not count as verified');

    // Update to VERIFIED
    db.prepare('UPDATE t_credential_reference SET status = ?, updated_at = ? WHERE id = ?').run(
      'VERIFIED',
      new Date().toISOString(),
      'cred-1',
    );
    const countVerified = db
      .prepare(
        'SELECT COUNT(*) as cnt FROM t_credential_reference WHERE provider_id = ? AND status = ? AND deleted_at IS NULL',
      )
      .get(providerId, 'VERIFIED');
    assert(Number(countVerified.cnt) === 1, 'Should have 1 verified credential');

    // Soft-delete credential → should not count
    db.prepare('UPDATE t_credential_reference SET deleted_at = ?, updated_at = ? WHERE id = ?').run(
      new Date().toISOString(),
      new Date().toISOString(),
      'cred-1',
    );
    const countAfterDelete = db
      .prepare(
        'SELECT COUNT(*) as cnt FROM t_credential_reference WHERE provider_id = ? AND status = ? AND deleted_at IS NULL',
      )
      .get(providerId, 'VERIFIED');
    assert(Number(countAfterDelete.cnt) === 0, 'Soft-deleted credential should not count');

    db.close();
  });

  // ---- M03: Transaction atomicity (quarantine rename pattern) ----
  test('M03: Transaction atomicity for delete quarantine pattern', () => {
    const dbPath = join(tempDir, 'm03-transaction.db');
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');

    db.exec(`CREATE TABLE IF NOT EXISTS t_registered_project (
      id              TEXT PRIMARY KEY NOT NULL,
      project_id      TEXT NOT NULL UNIQUE,
      project_path    TEXT NOT NULL,
      last_seen_at    TEXT NOT NULL,
      last_known_status TEXT NOT NULL DEFAULT 'active',
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at      TEXT
    )`);

    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO t_registered_project (id, project_id, project_path, last_seen_at, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run('reg-1', 'proj-tx-1', '/path/to/quarantine-test', now, now, now, null);

    // Simulate quarantine-then-delete in a transaction
    const quarantineAndDelete = db.transaction(() => {
      // Step 1: Mark as quarantined (soft delete with status change)
      db.prepare(
        'UPDATE t_registered_project SET last_known_status = ?, updated_at = ? WHERE project_id = ? AND deleted_at IS NULL',
      ).run('QUARANTINED', new Date().toISOString(), 'proj-tx-1');

      // Step 2: Soft delete (the actual "delete" step)
      db.prepare(
        'UPDATE t_registered_project SET deleted_at = ?, updated_at = ? WHERE project_id = ? AND deleted_at IS NULL',
      ).run(new Date().toISOString(), new Date().toISOString(), 'proj-tx-1');
    });

    quarantineAndDelete();

    // Verify: project is soft-deleted and quarantined
    const row = db
      .prepare('SELECT * FROM t_registered_project WHERE project_id = ?')
      .get('proj-tx-1');
    assert(row !== undefined, 'Row should still exist (soft delete)');
    assert(row.deleted_at !== null, 'deleted_at should be set');
    assert(row.last_known_status === 'QUARANTINED', 'Status should be QUARANTINED');

    // Simulate rollback: if step 2 fails, step 1 should also roll back
    db.prepare(
      'INSERT INTO t_registered_project (id, project_id, project_path, last_seen_at, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run('reg-2', 'proj-tx-2', '/path/to/rollback-test', now, now, now, null);

    const failingTransaction = db.transaction(() => {
      db.prepare('UPDATE t_registered_project SET last_known_status = ? WHERE project_id = ?').run(
        'QUARANTINED',
        'proj-tx-2',
      );
      // Simulate failure
      throw new Error('Simulated failure after quarantine');
    });

    let caught = false;
    try {
      failingTransaction();
    } catch (e) {
      caught = true;
    }
    assert(caught, 'Transaction should have thrown');

    // Verify: status should be rolled back (not QUARANTINED)
    const row2 = db
      .prepare('SELECT last_known_status FROM t_registered_project WHERE project_id = ?')
      .get('proj-tx-2');
    assert(row2.last_known_status === 'active', 'Status should be rolled back to active');

    db.close();
  });

  // ---- Summary ----
  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  const total = results.length;

  console.log(`\n=== Results: ${passed}/${total} passed, ${failed} failed ===\n`);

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
    console.error('Smoke test crashed:', err);
    app.exit(1);
  });
});
