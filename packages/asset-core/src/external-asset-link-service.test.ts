/**
 * External Asset Link Service Tests
 *
 * M04 Asset Engine — Tests for ExternalAssetLinkService.
 * Covers: create, update, disconnect, list, state validation.
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import { createAssetTables } from './test-helpers/asset-schema';
import { ExternalAssetLinkService } from './external-asset-link-service';

describe('ExternalAssetLinkService', () => {
  let db: BetterSqlite3Database;
  let service: ExternalAssetLinkService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    createAssetTables(db);
    service = new ExternalAssetLinkService(db as any);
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
      'hash-link',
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

  // ---- create() ----

  describe('create()', () => {
    it('should create an external asset link', () => {
      const assetId = createTestAsset();
      const linkId = service.create('proj-1', assetId, 'cloud-storage', 'file', 'ext-123', 'sync');

      expect(linkId).toBeTruthy();

      const link = db.prepare('SELECT * FROM t_asset_link WHERE id = ?').get(linkId) as Record<
        string,
        unknown
      >;
      expect(link['external_scope']).toBe('cloud-storage');
      expect(link['external_entity_type']).toBe('file');
      expect(link['external_entity_id']).toBe('ext-123');
      expect(link['relationship_type']).toBe('sync');
      expect(link['link_state']).toBe('LINKED');
    });

    it('should throw for non-existent asset', () => {
      expect(() =>
        service.create('proj-1', 'non-existent', 'cloud-storage', 'file', 'ext-123', 'sync'),
      ).toThrow();
    });
  });

  // ---- update() ----

  describe('update()', () => {
    it('should update link state', () => {
      const assetId = createTestAsset();
      const linkId = service.create('proj-1', assetId, 'cloud-storage', 'file', 'ext-123', 'sync');

      const result = service.update('proj-1', linkId, 'SYNCED');

      expect(result.linkId).toBe(linkId);
      expect(result.linkState).toBe('SYNCED');
    });

    it('should update sync hashes', () => {
      const assetId = createTestAsset();
      const linkId = service.create('proj-1', assetId, 'cloud-storage', 'file', 'ext-123', 'sync');

      service.update('proj-1', linkId, 'SYNCED', 'local-hash-123', 'ext-hash-456');

      const link = db.prepare('SELECT * FROM t_asset_link WHERE id = ?').get(linkId) as Record<
        string,
        unknown
      >;
      expect(link['last_synced_local_hash']).toBe('local-hash-123');
      expect(link['last_synced_external_hash']).toBe('ext-hash-456');
      expect(link['last_synced_at']).not.toBeNull();
    });

    it('should throw for invalid link state', () => {
      const assetId = createTestAsset();
      const linkId = service.create('proj-1', assetId, 'cloud-storage', 'file', 'ext-123', 'sync');

      expect(() => service.update('proj-1', linkId, 'INVALID_STATE')).toThrow();
    });

    it('should throw when transitioning from DISCONNECTED', () => {
      const assetId = createTestAsset();
      const linkId = service.create('proj-1', assetId, 'cloud-storage', 'file', 'ext-123', 'sync');

      // First disconnect
      service.disconnect('proj-1', linkId);

      // Then try to update to LINKED - should fail
      expect(() => service.update('proj-1', linkId, 'LINKED')).toThrow();
    });

    it('should throw for non-existent link', () => {
      expect(() => service.update('proj-1', 'non-existent', 'SYNCED')).toThrow();
    });

    it('should throw for wrong project', () => {
      const assetId = createTestAsset({ project_id: 'proj-1' });
      const linkId = service.create('proj-1', assetId, 'cloud-storage', 'file', 'ext-123', 'sync');

      expect(() => service.update('proj-2', linkId, 'SYNCED')).toThrow();
    });
  });

  // ---- disconnect() ----

  describe('disconnect()', () => {
    it('should disconnect a linked asset', () => {
      const assetId = createTestAsset();
      const linkId = service.create('proj-1', assetId, 'cloud-storage', 'file', 'ext-123', 'sync');

      const result = service.disconnect('proj-1', linkId);
      expect(result).toBe(true);

      const link = db.prepare('SELECT * FROM t_asset_link WHERE id = ?').get(linkId) as Record<
        string,
        unknown
      >;
      expect(link['link_state']).toBe('DISCONNECTED');
    });

    it('should return true for already disconnected link', () => {
      const assetId = createTestAsset();
      const linkId = service.create('proj-1', assetId, 'cloud-storage', 'file', 'ext-123', 'sync');

      service.disconnect('proj-1', linkId);
      const result = service.disconnect('proj-1', linkId);
      expect(result).toBe(true);
    });

    it('should return false for non-existent link', () => {
      const result = service.disconnect('proj-1', 'non-existent');
      expect(result).toBe(false);
    });

    it('should throw for wrong project', () => {
      const assetId = createTestAsset({ project_id: 'proj-1' });
      const linkId = service.create('proj-1', assetId, 'cloud-storage', 'file', 'ext-123', 'sync');

      expect(() => service.disconnect('proj-2', linkId)).toThrow();
    });
  });

  // ---- list() ----

  describe('list()', () => {
    it('should list links by local asset ID', () => {
      const assetId = createTestAsset();
      service.create('proj-1', assetId, 'cloud-storage', 'file', 'ext-1', 'sync');
      service.create('proj-1', assetId, 'cloud-storage', 'file', 'ext-2', 'backup');

      const result = service.list('proj-1', assetId);
      expect(result.links).toHaveLength(2);
      expect(result.total).toBe(2);
    });

    it('should filter by external scope', () => {
      const assetId = createTestAsset();
      service.create('proj-1', assetId, 'cloud-storage', 'file', 'ext-1', 'sync');
      service.create('proj-1', assetId, 'other-scope', 'file', 'ext-2', 'sync');

      const result = service.list('proj-1', assetId, 'cloud-storage');
      expect(result.links).toHaveLength(1);
      expect(result.links[0]!.externalScope).toBe('cloud-storage');
    });

    it('should list links by external scope without asset filter', () => {
      const assetId1 = createTestAsset({ hash_sha256: 'link-h1' });
      const assetId2 = createTestAsset({ hash_sha256: 'link-h2' });
      service.create('proj-1', assetId1, 'cloud-storage', 'file', 'ext-1', 'sync');
      service.create('proj-1', assetId2, 'cloud-storage', 'file', 'ext-2', 'sync');

      const result = service.list('proj-1', undefined, 'cloud-storage');
      expect(result.links).toHaveLength(2);
    });

    it('should return empty when no filters provided', () => {
      const result = service.list('proj-1');
      expect(result.links).toHaveLength(0);
      expect(result.total).toBe(0);
    });

    it('should throw for non-existent asset', () => {
      expect(() => service.list('proj-1', 'non-existent')).toThrow();
    });
  });
});
