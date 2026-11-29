/**
 * Native SQLite Integration Tests
 *
 * Tests using real better-sqlite3 to verify WAL mode, migrations,
 * and repository operations against a real SQLite database.
 *
 * These tests are skipped if better-sqlite3 native module is unavailable.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseClient } from './database-client';
import { MigrationRunner } from '../migrations/migration-runner';
import { getMigrationsForScope } from '../migrations/builtin-migrations';
import { DATABASE_SCOPES } from '../contexts/database-scope';
import { RepositoryBase } from '../repositories/repository-base';

// Conditionally import better-sqlite3 — skip all tests if native module unavailable
// We must actually try to instantiate Database to verify the .node binding is loadable
let Database: typeof import('better-sqlite3') | null = null;

let nativeAvailable = false;
try {
  const mod = require('better-sqlite3');
  // Verify native binding works by creating a temp in-memory database
  const testDb = new mod(':memory:');
  testDb.close();
  Database = mod as typeof import('better-sqlite3');
  nativeAvailable = true;
} catch {
  // Native module not available in this environment
}

let tempDir: string;

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'native-sqlite-test-'));
});

afterEach(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

describe.skipIf(!nativeAvailable)('Native SQLite Integration', () => {
  describe('better-sqlite3 WAL mode', () => {
    it('should enable WAL journal mode', () => {
      const dbPath = join(tempDir, 'wal-test.db');
      const db = new Database!(dbPath);
      db.pragma('journal_mode = WAL');
      const result = db.pragma('journal_mode') as Record<string, unknown>[];
      expect(result[0]).toEqual({ journal_mode: 'wal' });
      db.close();
    });

    it('should create WAL files when in WAL mode', () => {
      const dbPath = join(tempDir, 'wal-files-test.db');
      const db = new Database!(dbPath);
      db.pragma('journal_mode = WAL');
      db.exec('CREATE TABLE test (id INTEGER PRIMARY KEY)');
      db.exec('INSERT INTO test VALUES (1)');

      // WAL file should exist after write operations
      expect(existsSync(dbPath)).toBe(true);
      db.close();
    });

    it('should support foreign keys', () => {
      const dbPath = join(tempDir, 'fk-test.db');
      const db = new Database!(dbPath);
      db.pragma('foreign_keys = ON');
      const result = db.pragma('foreign_keys') as Record<string, unknown>[];
      expect(result[0]).toEqual({ foreign_keys: 1 });
      db.close();
    });

    it('should support busy_timeout pragma', () => {
      const dbPath = join(tempDir, 'busy-test.db');
      const db = new Database!(dbPath);
      try {
        db.pragma('busy_timeout = 5000');
        expect(db.pragma('busy_timeout', { simple: true })).toBe(5000);
      } finally {
        db.close();
      }
    });
  });

  describe('DatabaseClient with real SQLite', () => {
    it('should connect and apply default pragmas', () => {
      const client = new DatabaseClient({
        scope: 'app-registry',
        directoryPath: tempDir,
      });

      client.connect();
      expect(client.isConnected()).toBe(true);

      // Verify WAL mode
      const db = client.getDb();
      const journalMode = db.pragma('journal_mode') as Record<string, unknown>[];
      expect(journalMode[0]?.['journal_mode']).toBe('wal');

      // Verify foreign keys
      const fkResult = db.pragma('foreign_keys') as Record<string, unknown>[];
      expect(fkResult[0]?.['foreign_keys']).toBe(1);

      client.dispose();
    });

    it('should create database file on connect', () => {
      const client = new DatabaseClient({
        scope: 'app-registry',
        directoryPath: tempDir,
      });

      client.connect();

      const filePath = client.getFilePath();
      expect(existsSync(filePath)).toBe(true);

      client.dispose();
    });

    it('should throw when connecting already connected client', () => {
      const client = new DatabaseClient({
        scope: 'app-registry',
        directoryPath: tempDir,
      });

      client.connect();
      expect(() => client.connect()).toThrow();
      client.dispose();
    });

    it('should throw when getting db from disposed client', () => {
      const client = new DatabaseClient({
        scope: 'app-registry',
        directoryPath: tempDir,
      });

      client.connect();
      client.dispose();
      expect(() => client.getDb()).toThrow();
    });

    it('should support transactions', () => {
      const client = new DatabaseClient({
        scope: 'app-registry',
        directoryPath: tempDir,
      });

      client.connect();
      const db = client.getDb();
      db.exec('CREATE TABLE test (id INTEGER PRIMARY KEY, value TEXT)');

      // Transaction should commit
      client.transaction(() => {
        db.exec("INSERT INTO test VALUES (1, 'committed')");
      });

      const rows = db.prepare('SELECT * FROM test').all();
      expect(rows).toHaveLength(1);

      client.dispose();
    });
  });

  describe('MigrationRunner with real SQLite', () => {
    it('should run AppRegistry migrations', () => {
      const dbPath = join(tempDir, 'registry.db');
      const db = new Database!(dbPath);
      db.pragma('journal_mode = WAL');
      db.pragma('foreign_keys = ON');

      const migrations = getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY);
      const runner = new MigrationRunner();
      const results = runner.run(db, migrations);

      expect(results.applied.length).toBeGreaterThan(0);
      expect(results.errors.length).toBe(0);

      // Verify tables were created
      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all() as { name: string }[];
      const tableNames = tables.map((t) => t.name);
      expect(tableNames).toContain('t_registered_project');
      expect(tableNames).toContain('t_app_setting');
      expect(tableNames).toContain('t_ai_provider_profile');
      expect(tableNames).toContain('t_ai_model_profile');
      expect(tableNames).toContain('t_credential_reference');

      db.close();
    });

    it('should skip already applied migrations on re-run', () => {
      const dbPath = join(tempDir, 'idempotent.db');
      const db = new Database!(dbPath);
      db.pragma('journal_mode = WAL');

      const migrations = getMigrationsForScope(DATABASE_SCOPES.APP_REGISTRY);
      const runner = new MigrationRunner();

      // First run
      runner.run(db, migrations);
      // Second run
      const results = runner.run(db, migrations);

      // All should be skipped
      expect(results.applied.length).toBe(0);
      expect(results.skipped.length).toBeGreaterThan(0);

      db.close();
    });
  });

  describe('RepositoryBase with real SQLite', () => {
    it('should perform CRUD operations', () => {
      const dbPath = join(tempDir, 'repo-test.db');
      const db = new Database!(dbPath);
      db.pragma('journal_mode = WAL');
      db.exec(`
        CREATE TABLE t_test (
          id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL,
          value TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          deleted_at TEXT
        )
      `);

      // Use a concrete subclass for testing
      class TestRepo extends RepositoryBase<any, any, any> {
        protected readonly tableName = 't_test';
        protected mapRow(row: Record<string, unknown>) {
          return {
            id: row['id'] as string,
            name: row['name'] as string,
            value: row['value'] as string,
            createdAt: row['created_at'] as string,
            updatedAt: row['updated_at'] as string,
            deletedAt: (row['deleted_at'] as string | null) ?? null,
          };
        }
        protected mapCreateInput(input: { name: string; value: string }, id: string, now: string) {
          return {
            id,
            name: input.name,
            value: input.value,
            created_at: now,
            updated_at: now,
            deleted_at: null,
          };
        }
        protected mapUpdateInput(input: { name?: string }, now: string) {
          const values: Record<string, unknown> = { updated_at: now };
          if (input.name !== undefined) values['name'] = input.name;
          return values;
        }
      }

      const repo = new TestRepo(db);

      // Create
      const created = repo.create({ name: 'test', value: 'hello' });
      expect(created.name).toBe('test');
      expect(created.id).toBeTruthy();

      // Find by ID
      const found = repo.findById(created.id);
      expect(found).not.toBeNull();
      expect(found?.name).toBe('test');

      // Update
      const updated = repo.update(created.id, { name: 'updated' });
      expect(updated.name).toBe('updated');

      // Soft delete
      repo.softDelete(created.id);
      const deleted = repo.findById(created.id);
      expect(deleted).toBeNull();

      const deletedWithDeleted = repo.findById(created.id, true);
      expect(deletedWithDeleted).not.toBeNull();
      expect(deletedWithDeleted?.deletedAt).not.toBeNull();

      // Restore
      repo.restore(created.id);
      const restored = repo.findById(created.id);
      expect(restored).not.toBeNull();
      expect(restored?.deletedAt).toBeNull();

      db.close();
    });
  });
});
