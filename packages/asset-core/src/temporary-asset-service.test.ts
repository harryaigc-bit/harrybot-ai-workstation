/**
 * Temporary Asset Service Tests
 *
 * M04 Asset Engine — Tests for TemporaryAssetService.
 * Covers: create, promote, cleanupExpired.
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import { createAssetTables } from './test-helpers/asset-schema';
import { TemporaryAssetService } from './temporary-asset-service';

describe('TemporaryAssetService', () => {
  let db: BetterSqlite3Database;
  let service: TemporaryAssetService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    createAssetTables(db);
    service = new TemporaryAssetService(db as any);
  });

  afterEach(() => {
    db.close();
  });

  // ---- create() ----

  describe('create()', () => {
    it('should create a temporary asset result', () => {
      const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      const result = service.create('proj-1', '/tmp/gen-001.png', 'image', 'image/png', futureDate);

      expect(result.tempResultId).toBeTruthy();
      expect(result.projectId).toBe('proj-1');
      expect(result.status).toBe('ACTIVE');
      expect(result.expiresAt).toBe(futureDate);
    });

    it('should use default expiry when not provided', () => {
      const result = service.create('proj-1', '/tmp/gen-002.png', 'image');

      expect(result.expiresAt).toBeTruthy();
      // Default expiry should be ~24 hours from now
      const expiryDate = new Date(result.expiresAt);
      const now = new Date();
      const diffHours = (expiryDate.getTime() - now.getTime()) / (1000 * 60 * 60);
      expect(diffHours).toBeGreaterThan(23);
      expect(diffHours).toBeLessThan(25);
    });

    it('should create with provenance draft', () => {
      const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      const result = service.create(
        'proj-1',
        '/tmp/gen-003.png',
        'image',
        'image/png',
        futureDate,
        { provider: 'test-provider', prompt: 'a cat' },
      );

      expect(result.tempResultId).toBeTruthy();

      // Verify provenance draft was stored
      const row = db
        .prepare('SELECT * FROM t_temporary_asset_result WHERE id = ?')
        .get(result.tempResultId) as Record<string, unknown>;
      expect(row['generation_provenance_draft']).toBeTruthy();
    });
  });

  // ---- promote() ----

  describe('promote()', () => {
    it('should promote a temporary asset to a formal asset', () => {
      const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      const temp = service.create(
        'proj-1',
        '/tmp/promote-001.png',
        'image',
        'image/png',
        futureDate,
      );

      const result = service.promote(
        'proj-1',
        temp.tempResultId,
        'promoted-asset.png',
        '/assets/promoted-001.png',
        5000,
        'promote-hash-001',
        'image/png',
      );

      expect(result.assetId).toBeTruthy();
      expect(result.name).toBe('promoted-asset.png');
      expect(result.lifecycleState).toBe('ACTIVE');
      expect(result.tempResultId).toBe(temp.tempResultId);

      // Temporary result should be marked as PROMOTED
      const tempRow = db
        .prepare('SELECT * FROM t_temporary_asset_result WHERE id = ?')
        .get(temp.tempResultId) as Record<string, unknown>;
      expect(tempRow['status']).toBe('PROMOTED');
      expect(tempRow['promoted_asset_id']).toBe(result.assetId);
    });

    it('should create provenance when provided during promotion', () => {
      const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      const temp = service.create('proj-1', '/tmp/prov-001.png', 'image', 'image/png', futureDate);

      const result = service.promote(
        'proj-1',
        temp.tempResultId,
        'provenance-asset.png',
        '/assets/prov-001.png',
        3000,
        'prov-hash-001',
        'image/png',
        undefined,
        undefined,
        undefined,
        undefined,
        {
          generationType: 'text2img',
          prompt: 'a beautiful sunset',
          seed: 42,
        },
      );

      // Verify provenance was created
      const prov = db
        .prepare('SELECT * FROM t_generation_provenance WHERE asset_id = ?')
        .get(result.assetId) as Record<string, unknown>;
      expect(prov).toBeTruthy();
      expect(prov['generation_type']).toBe('text2img');
    });

    it('should throw for non-existent temporary result', () => {
      expect(() =>
        service.promote(
          'proj-1',
          'non-existent',
          'name.png',
          '/assets/test.png',
          100,
          'hash',
          'image/png',
        ),
      ).toThrow();
    });

    it('should throw for already-promoted temporary result', () => {
      const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      const temp = service.create(
        'proj-1',
        '/tmp/dup-promote.png',
        'image',
        'image/png',
        futureDate,
      );

      // First promotion
      service.promote(
        'proj-1',
        temp.tempResultId,
        'first.png',
        '/assets/first.png',
        100,
        'hash1',
        'image/png',
      );

      // Second promotion should fail
      expect(() =>
        service.promote(
          'proj-1',
          temp.tempResultId,
          'second.png',
          '/assets/second.png',
          200,
          'hash2',
          'image/png',
        ),
      ).toThrow();
    });

    it('should throw for non-ACTIVE temporary result', () => {
      // Create and then manually expire a temp result
      const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      const temp = service.create('proj-1', '/tmp/expired.png', 'image', 'image/png', futureDate);

      // Manually set status to EXPIRED
      db.prepare('UPDATE t_temporary_asset_result SET status = ? WHERE id = ?').run(
        'EXPIRED',
        temp.tempResultId,
      );

      expect(() =>
        service.promote(
          'proj-1',
          temp.tempResultId,
          'expired.png',
          '/assets/expired.png',
          100,
          'hash',
          'image/png',
        ),
      ).toThrow();
    });
  });

  // ---- cleanupExpired() ----

  describe('cleanupExpired()', () => {
    it('should clean up expired temporary results', () => {
      // Create an already-expired temp result
      const pastDate = new Date(Date.now() - 1000).toISOString(); // 1 second ago
      db.prepare(
        `INSERT INTO t_temporary_asset_result (
          id, project_id, temp_path, type, mime, size, hash,
          generation_provenance_draft, status, promoted_asset_id, expires_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        'temp-expired-1',
        'proj-1',
        '/tmp/expired.png',
        'image',
        'image/png',
        100,
        'expired-hash',
        null,
        'ACTIVE',
        null,
        pastDate,
        new Date().toISOString(),
        new Date().toISOString(),
      );

      const result = service.cleanupExpired('proj-1');

      expect(result.cleanedCount).toBe(1);
      expect(result.purgedCount).toBe(1);

      // Verify the record was deleted
      const row = db
        .prepare('SELECT * FROM t_temporary_asset_result WHERE id = ?')
        .get('temp-expired-1');
      expect(row).toBeUndefined();
    });

    it('should not clean up non-expired results', () => {
      const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      service.create('proj-1', '/tmp/active.png', 'image', 'image/png', futureDate);

      const result = service.cleanupExpired('proj-1');
      expect(result.cleanedCount).toBe(0);
      expect(result.purgedCount).toBe(0);
    });
  });
});
