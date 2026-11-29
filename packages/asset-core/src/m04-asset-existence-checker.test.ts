/**
 * M04AssetExistenceChecker Production Adapter Test
 *
 * A22 ABSOLUTE FINAL: Proves the production adapter calls M04's real
 * AssetRepository.findByIdAndProject() — the single Asset truth.
 * No mock, no fake lookup, no second truth.
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import { AssetRepository } from './asset-repository';
import { M04AssetExistenceChecker } from './m04-asset-existence-checker';

/** Create an in-memory database with M04 Asset schema */
function setupAssetDatabase(): BetterSqlite3Database {
  const db = createTestDatabase();
  db.exec(`
    CREATE TABLE IF NOT EXISTS t_project (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS t_asset (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      type TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      mime_type TEXT NOT NULL,
      storage_path TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      hash_sha256 TEXT NOT NULL,
      width INTEGER,
      height INTEGER,
      duration_ms INTEGER,
      metadata TEXT,
      lifecycle_state TEXT NOT NULL DEFAULT 'ACTIVE',
      health_state TEXT NOT NULL DEFAULT 'HEALTHY',
      current_version_id TEXT,
      previous_version_id TEXT,
      recycled_at TEXT,
      purge_after TEXT,
      deleted_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_asset_project ON t_asset(project_id);
    CREATE INDEX IF NOT EXISTS idx_asset_lifecycle ON t_asset(lifecycle_state);
    CREATE INDEX IF NOT EXISTS idx_asset_deleted ON t_asset(deleted_at);
  `);
  return db;
}

/** Helper: insert a test project */
function insertProject(db: BetterSqlite3Database, id: string, name: string): void {
  db.prepare('INSERT INTO t_project (id, name) VALUES (?, ?)').run(id, name);
}

/** Helper: insert a test asset */
function insertAsset(
  db: BetterSqlite3Database,
  id: string,
  projectId: string,
  name: string,
  lifecycleState: string = 'ACTIVE',
  deletedAt: string | null = null,
): void {
  db.prepare(
    `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256, lifecycle_state, deleted_at)
     VALUES (?, ?, 'IMAGE', ?, 'image/png', '/assets/test.png', 1024, 'abc123', ?, ?)`,
  ).run(id, projectId, name, lifecycleState, deletedAt);
}

describe('M04AssetExistenceChecker — Production Adapter', () => {
  let db: BetterSqlite3Database;
  let assetRepo: AssetRepository;
  let checker: M04AssetExistenceChecker;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupAssetDatabase();
    assetRepo = new AssetRepository(db as any);
    checker = new M04AssetExistenceChecker(assetRepo);
    insertProject(db, 'proj-1', 'Test Project 1');
    insertProject(db, 'proj-2', 'Test Project 2');
  });

  afterEach(() => {
    db.close();
  });

  // PRODUCTION ADAPTER TEST: Uses REAL AssetRepository.findByIdAndProject()
  // This proves the adapter calls M04's existing truth, not a second lookup.

  it('A22-ASSET-01-PROD: existing ACTIVE Asset → returns null (valid)', () => {
    insertAsset(db, 'asset-active', 'proj-1', 'Active Asset', 'ACTIVE', null);

    const result = checker.verifyAssetRef('asset-active', 'proj-1');
    expect(result).toBeNull(); // Valid: exists, ACTIVE, not deleted
  });

  it('A22-ASSET-02-PROD: nonexistent Asset → returns NOT_FOUND', () => {
    const result = checker.verifyAssetRef('nonexistent-asset', 'proj-1');
    expect(result).toBe('NOT_FOUND');
  });

  it('A22-ASSET-03-PROD: deleted Asset → returns DELETED', () => {
    insertAsset(db, 'asset-deleted', 'proj-1', 'Deleted Asset', 'ACTIVE', '2025-01-01T00:00:00Z');

    const result = checker.verifyAssetRef('asset-deleted', 'proj-1');
    expect(result).toBe('DELETED');
  });

  it('A22-ASSET-04-PROD: RECYCLED Asset → returns UNRESOLVABLE', () => {
    insertAsset(db, 'asset-recycled', 'proj-1', 'Recycled Asset', 'RECYCLED', null);

    const result = checker.verifyAssetRef('asset-recycled', 'proj-1');
    expect(result).toBe('UNRESOLVABLE');
  });

  it('A22-ASSET-04-PROD: IMPORTING Asset → returns UNRESOLVABLE', () => {
    insertAsset(db, 'asset-importing', 'proj-1', 'Importing Asset', 'IMPORTING', null);

    const result = checker.verifyAssetRef('asset-importing', 'proj-1');
    expect(result).toBe('UNRESOLVABLE');
  });

  it('should reject cross-project asset lookup (asset in different project)', () => {
    insertAsset(db, 'asset-p2', 'proj-2', 'P2 Asset', 'ACTIVE', null);

    // Looking up proj-2 asset in proj-1 context → NOT_FOUND
    const result = checker.verifyAssetRef('asset-p2', 'proj-1');
    expect(result).toBe('NOT_FOUND');
  });

  it('should find asset in correct project', () => {
    insertAsset(db, 'asset-p1', 'proj-1', 'P1 Asset', 'ACTIVE', null);
    insertAsset(db, 'asset-p2', 'proj-2', 'P2 Asset', 'ACTIVE', null);

    expect(checker.verifyAssetRef('asset-p1', 'proj-1')).toBeNull();
    expect(checker.verifyAssetRef('asset-p2', 'proj-2')).toBeNull();
    expect(checker.verifyAssetRef('asset-p1', 'proj-2')).toBe('NOT_FOUND');
    expect(checker.verifyAssetRef('asset-p2', 'proj-1')).toBe('NOT_FOUND');
  });
});
