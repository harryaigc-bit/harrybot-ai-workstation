/**
 * Asset Tag Service Tests
 *
 * M04 Asset Engine — Tests for AssetTagService.
 * Covers: list, add (with validation), remove, duplicate handling.
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import { createAssetTables } from './test-helpers/asset-schema';
import { AssetTagService } from './asset-tag-service';

describe('AssetTagService', () => {
  let db: BetterSqlite3Database;
  let service: AssetTagService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    createAssetTables(db);
    service = new AssetTagService(db as any);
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
      'hash-tag',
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

  // ---- add() ----

  describe('add()', () => {
    it('should add a tag to an asset', () => {
      const assetId = createTestAsset();
      const tagId = service.add('proj-1', assetId, 'style', 'anime');

      expect(tagId).toBeTruthy();

      const tags = service.list('proj-1', assetId);
      expect(tags).toHaveLength(1);
      expect(tags[0]!.namespace).toBe('style');
      expect(tags[0]!.name).toBe('anime');
    });

    it('should return existing tag ID for duplicate tag', () => {
      const assetId = createTestAsset();
      const tagId1 = service.add('proj-1', assetId, 'style', 'anime');
      const tagId2 = service.add('proj-1', assetId, 'style', 'anime');

      expect(tagId1).toBe(tagId2);

      const tags = service.list('proj-1', assetId);
      expect(tags).toHaveLength(1);
    });

    it('should throw for invalid namespace', () => {
      const assetId = createTestAsset();
      expect(() => service.add('proj-1', assetId, '123invalid', 'name')).toThrow();
    });

    it('should throw for invalid name', () => {
      const assetId = createTestAsset();
      expect(() => service.add('proj-1', assetId, 'style', '')).toThrow();
    });

    it('should throw for non-existent asset', () => {
      expect(() => service.add('proj-1', 'non-existent', 'style', 'anime')).toThrow();
    });
  });

  // ---- list() ----

  describe('list()', () => {
    it('should list all tags for an asset', () => {
      const assetId = createTestAsset();
      service.add('proj-1', assetId, 'style', 'anime');
      service.add('proj-1', assetId, 'source', 'ai');

      const tags = service.list('proj-1', assetId);
      expect(tags).toHaveLength(2);
    });

    it('should return empty array for asset with no tags', () => {
      const assetId = createTestAsset();
      const tags = service.list('proj-1', assetId);
      expect(tags).toHaveLength(0);
    });

    it('should throw for non-existent asset', () => {
      expect(() => service.list('proj-1', 'non-existent')).toThrow();
    });
  });

  // ---- remove() ----

  describe('remove()', () => {
    it('should remove a tag by ID', () => {
      const assetId = createTestAsset();
      const tagId = service.add('proj-1', assetId, 'style', 'anime');

      const result = service.remove('proj-1', tagId);
      expect(result).toBe(true);

      const tags = service.list('proj-1', assetId);
      expect(tags).toHaveLength(0);
    });

    it('should return false for non-existent tag', () => {
      const result = service.remove('proj-1', 'non-existent');
      expect(result).toBe(false);
    });

    it('should throw when tag belongs to different project', () => {
      const assetId = createTestAsset({ project_id: 'proj-1' });
      const tagId = service.add('proj-1', assetId, 'style', 'anime');

      expect(() => service.remove('proj-2', tagId)).toThrow();
    });
  });
});
