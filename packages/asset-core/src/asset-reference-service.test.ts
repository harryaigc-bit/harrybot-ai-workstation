/**
 * Asset Reference Service Tests
 *
 * M04 Asset Engine — Tests for AssetReferenceService.
 * Covers: attach, detach, list (by asset, by target, by role).
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import { createAssetTables } from './test-helpers/asset-schema';
import { AssetReferenceService } from './asset-reference-service';

describe('AssetReferenceService', () => {
  let db: BetterSqlite3Database;
  let service: AssetReferenceService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    createAssetTables(db);
    service = new AssetReferenceService(db as any);
  });

  afterEach(() => {
    db.close();
  });

  function createTestAsset(overrides: Record<string, unknown> = {}): string {
    const id = `asset-${Math.random().toString(36).substring(2, 9)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO t_asset (
        id, project_id, type, name, description, mime_type, storage_path,
        size_bytes, hash_sha256, width, height, duration_ms, metadata,
        lifecycle_state, health_state, current_version_id, previous_version_id,
        recycled_at, purge_after, deleted_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      overrides['project_id'] ?? 'proj-1',
      overrides['type'] ?? 'image',
      overrides['name'] ?? 'test.png',
      null,
      'image/png',
      '/assets/test.png',
      1024,
      'hash-ref',
      null,
      null,
      null,
      null,
      'ACTIVE',
      'UNKNOWN',
      null,
      null,
      null,
      null,
      null,
      now,
      now,
    );
    return id;
  }

  // ---- attach() ----

  describe('attach()', () => {
    it('should attach a reference to an asset', () => {
      const assetId = createTestAsset();
      const result = service.attach('proj-1', assetId, 'scene', 'shot', 'shot-1', 'primary');

      expect(result.referenceId).toBeTruthy();
      expect(result.domainType).toBe('scene');
      expect(result.targetType).toBe('shot');
      expect(result.targetId).toBe('shot-1');
      expect(result.role).toBe('primary');
    });

    it('should attach with context', () => {
      const assetId = createTestAsset();
      const result = service.attach('proj-1', assetId, 'scene', 'shot', 'shot-1', 'background', {
        layer: 0,
      });

      expect(result.role).toBe('background');
    });

    it('should throw for non-existent asset', () => {
      expect(() =>
        service.attach('proj-1', 'non-existent', 'scene', 'shot', 'shot-1', 'primary'),
      ).toThrow();
    });
  });

  // ---- detach() ----

  describe('detach()', () => {
    it('should detach a reference by ID', () => {
      const assetId = createTestAsset();
      const ref = service.attach('proj-1', assetId, 'scene', 'shot', 'shot-1', 'primary');

      const result = service.detach('proj-1', ref.referenceId);
      expect(result).toBe(true);
    });

    it('should return false for non-existent reference', () => {
      const result = service.detach('proj-1', 'non-existent');
      expect(result).toBe(false);
    });
  });

  // ---- list() ----

  describe('list()', () => {
    it('should list references by assetId', () => {
      const assetId = createTestAsset();
      service.attach('proj-1', assetId, 'scene', 'shot', 'shot-1', 'primary');
      service.attach('proj-1', assetId, 'character', 'avatar', 'char-1', 'portrait');

      const result = service.list('proj-1', assetId);
      expect(result.references).toHaveLength(2);
      expect(result.total).toBe(2);
    });

    it('should filter by targetType when listing by assetId', () => {
      const assetId = createTestAsset();
      service.attach('proj-1', assetId, 'scene', 'shot', 'shot-1', 'primary');
      service.attach('proj-1', assetId, 'character', 'avatar', 'char-1', 'portrait');

      const result = service.list('proj-1', assetId, 'shot');
      expect(result.references).toHaveLength(1);
      expect(result.references[0]!.targetType).toBe('shot');
    });

    it('should list references by target', () => {
      const assetId1 = createTestAsset({ hash_sha256: 'hash-t1' });
      const assetId2 = createTestAsset({ hash_sha256: 'hash-t2' });
      service.attach('proj-1', assetId1, 'scene', 'shot', 'shot-1', 'primary');
      service.attach('proj-1', assetId2, 'scene', 'shot', 'shot-1', 'background');

      const result = service.list('proj-1', undefined, 'shot', 'shot-1');
      expect(result.references).toHaveLength(2);
    });

    it('should list references by role', () => {
      const assetId = createTestAsset();
      service.attach('proj-1', assetId, 'scene', 'shot', 'shot-1', 'primary');
      service.attach('proj-1', assetId, 'scene', 'shot', 'shot-2', 'background');

      const result = service.list('proj-1', undefined, undefined, undefined, 'primary');
      expect(result.references).toHaveLength(1);
      expect(result.references[0]!.role).toBe('primary');
    });

    it('should throw for non-existent asset when filtering by assetId', () => {
      expect(() => service.list('proj-1', 'non-existent')).toThrow();
    });

    it('should return empty when no filters provided', () => {
      const result = service.list('proj-1');
      expect(result.references).toHaveLength(0);
      expect(result.total).toBe(0);
    });
  });
});
