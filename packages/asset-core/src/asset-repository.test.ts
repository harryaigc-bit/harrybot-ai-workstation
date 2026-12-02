/**
 * Asset Repository Tests
 *
 * M04 Asset Engine — Tests for AssetRepository CRUD, filtering, and lifecycle.
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import { createAssetTables } from './test-helpers/asset-schema';
import { AssetRepository } from './asset-repository';

describe('AssetRepository', () => {
  let db: BetterSqlite3Database;
  let repo: AssetRepository;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    createAssetTables(db);
    repo = new AssetRepository(db as any);
  });

  afterEach(() => {
    db.close();
  });

  // ---- Create ----

  describe('create()', () => {
    it('should create an asset with required fields', () => {
      const asset = repo.create({
        projectId: 'proj-1',
        type: 'image',
        name: 'test-image.png',
        mimeType: 'image/png',
        storagePath: '/assets/test-image.png',
        sizeBytes: 1024,
        hashSha256: 'abc123',
      });

      expect(asset.id).toBeTruthy();
      expect(asset.projectId).toBe('proj-1');
      expect(asset.type).toBe('image');
      expect(asset.name).toBe('test-image.png');
      expect(asset.mimeType).toBe('image/png');
      expect(asset.storagePath).toBe('/assets/test-image.png');
      expect(asset.sizeBytes).toBe(1024);
      expect(asset.hashSha256).toBe('abc123');
      expect(asset.lifecycleState).toBe('ACTIVE');
      expect(asset.healthState).toBe('UNKNOWN');
      expect(asset.createdAt).toBeTruthy();
      expect(asset.updatedAt).toBeTruthy();
    });

    it('should create an asset with all optional fields', () => {
      const asset = repo.create({
        projectId: 'proj-1',
        type: 'video',
        name: 'test-video.mp4',
        description: 'A test video',
        mimeType: 'video/mp4',
        storagePath: '/assets/test-video.mp4',
        sizeBytes: 2048,
        hashSha256: 'def456',
        width: 1920,
        height: 1080,
        durationMs: 60000,
        metadata: '{"fps": 30}',
        lifecycleState: 'ACTIVE',
        healthState: 'HEALTHY',
      });

      expect(asset.description).toBe('A test video');
      expect(asset.width).toBe(1920);
      expect(asset.height).toBe(1080);
      expect(asset.durationMs).toBe(60000);
      expect(asset.metadata).toBe('{"fps": 30}');
      expect(asset.healthState).toBe('HEALTHY');
    });
  });

  // ---- Find ----

  describe('findById()', () => {
    it('should find an asset by id', () => {
      const created = repo.create({
        projectId: 'proj-1',
        type: 'image',
        name: 'find-test.png',
        mimeType: 'image/png',
        storagePath: '/assets/find-test.png',
        sizeBytes: 512,
        hashSha256: 'find123',
      });

      const found = repo.findById(created.id);
      expect(found).not.toBeNull();
      expect(found!.id).toBe(created.id);
      expect(found!.name).toBe('find-test.png');
    });

    it('should return null for non-existent id', () => {
      const found = repo.findById('non-existent-id');
      expect(found).toBeNull();
    });
  });

  describe('findByIdAndProject()', () => {
    it('should find an asset by id and project', () => {
      const created = repo.create({
        projectId: 'proj-1',
        type: 'image',
        name: 'project-test.png',
        mimeType: 'image/png',
        storagePath: '/assets/project-test.png',
        sizeBytes: 256,
        hashSha256: 'proj123',
      });

      const found = repo.findByIdAndProject(created.id, 'proj-1');
      expect(found).not.toBeNull();
      expect(found!.id).toBe(created.id);
    });

    it('should return null for wrong project', () => {
      const created = repo.create({
        projectId: 'proj-1',
        type: 'image',
        name: 'wrong-project.png',
        mimeType: 'image/png',
        storagePath: '/assets/wrong-project.png',
        sizeBytes: 128,
        hashSha256: 'wrong123',
      });

      const found = repo.findByIdAndProject(created.id, 'proj-2');
      expect(found).toBeNull();
    });
  });

  describe('findByHash()', () => {
    it('should find an active asset by hash', () => {
      const created = repo.create({
        projectId: 'proj-1',
        type: 'image',
        name: 'hash-test.png',
        mimeType: 'image/png',
        storagePath: '/assets/hash-test.png',
        sizeBytes: 64,
        hashSha256: 'unique-hash-123',
      });

      const found = repo.findByHash('unique-hash-123', 'proj-1');
      expect(found).not.toBeNull();
      expect(found!.id).toBe(created.id);
    });

    it('should not find a recycled asset by hash', () => {
      repo.create({
        projectId: 'proj-1',
        type: 'image',
        name: 'recycled-hash.png',
        mimeType: 'image/png',
        storagePath: '/assets/recycled-hash.png',
        sizeBytes: 32,
        hashSha256: 'recycled-hash-456',
        lifecycleState: 'RECYCLED',
      });

      const found = repo.findByHash('recycled-hash-456', 'proj-1');
      expect(found).toBeNull();
    });
  });

  // ---- List ----

  describe('list()', () => {
    beforeEach(() => {
      for (let i = 1; i <= 5; i++) {
        repo.create({
          projectId: 'proj-1',
          type: i <= 3 ? 'image' : 'video',
          name: `asset-${i}`,
          mimeType: i <= 3 ? 'image/png' : 'video/mp4',
          storagePath: `/assets/asset-${i}`,
          sizeBytes: i * 100,
          hashSha256: `hash-${i}`,
          lifecycleState: i === 5 ? 'RECYCLED' : 'ACTIVE',
        });
      }
    });

    it('should list all assets for a project', () => {
      const result = repo.list('proj-1');
      expect(result.records).toHaveLength(5);
      expect(result.total).toBe(5);
    });

    it('should filter by type', () => {
      const result = repo.list('proj-1', { type: 'image' });
      expect(result.records).toHaveLength(3);
      expect(result.records.every((a) => a.type === 'image')).toBe(true);
    });

    it('should filter by lifecycle state', () => {
      const result = repo.list('proj-1', { lifecycleState: 'RECYCLED' });
      expect(result.records).toHaveLength(1);
      expect(result.records[0]!.name).toBe('asset-5');
    });

    it('should filter by name contains', () => {
      const result = repo.list('proj-1', { nameContains: 'asset-1' });
      expect(result.records).toHaveLength(1);
      expect(result.records[0]!.name).toBe('asset-1');
    });

    it('should paginate with limit and offset', () => {
      const page1 = repo.list('proj-1', undefined, 2, 0);
      expect(page1.records).toHaveLength(2);

      const page2 = repo.list('proj-1', undefined, 2, 2);
      expect(page2.records).toHaveLength(2);

      const page3 = repo.list('proj-1', undefined, 2, 4);
      expect(page3.records).toHaveLength(1);
    });

    it('should return empty for non-matching project', () => {
      const result = repo.list('proj-999');
      expect(result.records).toHaveLength(0);
      expect(result.total).toBe(0);
    });
  });

  // ---- List Recycled ----

  describe('listRecycled()', () => {
    it('should list only recycled assets', () => {
      repo.create({
        projectId: 'proj-1',
        type: 'image',
        name: 'active-1.png',
        mimeType: 'image/png',
        storagePath: '/assets/active-1.png',
        sizeBytes: 10,
        hashSha256: 'active-1',
      });

      repo.create({
        projectId: 'proj-1',
        type: 'image',
        name: 'recycled-1.png',
        mimeType: 'image/png',
        storagePath: '/assets/recycled-1.png',
        sizeBytes: 20,
        hashSha256: 'recycled-1',
        lifecycleState: 'RECYCLED',
      });

      const result = repo.listRecycled('proj-1');
      expect(result.records).toHaveLength(1);
      expect(result.records[0]!.name).toBe('recycled-1.png');
    });
  });

  // ---- List By Health ----

  describe('listByHealth()', () => {
    it('should list assets by health state', () => {
      repo.create({
        projectId: 'proj-1',
        type: 'image',
        name: 'healthy-1.png',
        mimeType: 'image/png',
        storagePath: '/assets/healthy-1.png',
        sizeBytes: 10,
        hashSha256: 'healthy-1',
        healthState: 'HEALTHY',
      });

      const missingAsset = repo.create({
        projectId: 'proj-1',
        type: 'image',
        name: 'missing-1.png',
        mimeType: 'image/png',
        storagePath: '/assets/missing-1.png',
        sizeBytes: 20,
        hashSha256: 'missing-1',
        healthState: 'MISSING',
      });

      const healthy = repo.listByHealth('proj-1', 'HEALTHY');
      expect(healthy.records).toHaveLength(1);
      expect(healthy.records[0]!.name).toBe('healthy-1.png');

      const missing = repo.listByHealth('proj-1', 'MISSING');
      expect(missing.records).toHaveLength(1);
      expect(missing.records[0]!.name).toBe('missing-1.png');

      repo.update(missingAsset.id, { deletedAt: new Date().toISOString() });
      expect(repo.listByHealth('proj-1', 'MISSING')).toEqual({ total: 0, records: [] });
    });
  });

  // ---- Count References ----

  describe('countActiveReferences()', () => {
    it('should count references for an asset', () => {
      const asset = repo.create({
        projectId: 'proj-1',
        type: 'image',
        name: 'ref-test.png',
        mimeType: 'image/png',
        storagePath: '/assets/ref-test.png',
        sizeBytes: 10,
        hashSha256: 'ref-test',
      });

      expect(repo.countActiveReferences(asset.id)).toBe(0);

      // Manually insert a reference
      db.prepare(
        `INSERT INTO t_asset_reference (id, project_id, asset_id, domain_type, target_type, target_id, role) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run('ref-1', 'proj-1', asset.id, 'scene', 'shot', 'shot-1', 'primary');

      expect(repo.countActiveReferences(asset.id)).toBe(1);
    });
  });

  // ---- Update ----

  describe('update()', () => {
    it('should update name and description', () => {
      const created = repo.create({
        projectId: 'proj-1',
        type: 'image',
        name: 'original.png',
        mimeType: 'image/png',
        storagePath: '/assets/original.png',
        sizeBytes: 100,
        hashSha256: 'update-hash',
      });

      const updated = repo.update(created.id, {
        name: 'renamed.png',
        description: 'Updated description',
      });

      expect(updated.name).toBe('renamed.png');
      expect(updated.description).toBe('Updated description');
    });

    it('should update storage path and hash (for replace)', () => {
      const created = repo.create({
        projectId: 'proj-1',
        type: 'image',
        name: 'replace-test.png',
        mimeType: 'image/png',
        storagePath: '/assets/old.png',
        sizeBytes: 100,
        hashSha256: 'old-hash',
      });

      const updated = repo.update(created.id, {
        storagePath: '/assets/new.png',
        hashSha256: 'new-hash',
        sizeBytes: 200,
        mimeType: 'image/jpeg',
      });

      expect(updated.storagePath).toBe('/assets/new.png');
      expect(updated.hashSha256).toBe('new-hash');
      expect(updated.sizeBytes).toBe(200);
      expect(updated.mimeType).toBe('image/jpeg');
    });

    it('should update lifecycle state', () => {
      const created = repo.create({
        projectId: 'proj-1',
        type: 'image',
        name: 'lifecycle-test.png',
        mimeType: 'image/png',
        storagePath: '/assets/lifecycle.png',
        sizeBytes: 50,
        hashSha256: 'lifecycle-hash',
      });

      const recycled = repo.update(created.id, {
        lifecycleState: 'RECYCLED',
        recycledAt: new Date().toISOString(),
      });

      expect(recycled.lifecycleState).toBe('RECYCLED');
      expect(recycled.recycledAt).toBeTruthy();
    });

    it('should update version pointers', () => {
      const created = repo.create({
        projectId: 'proj-1',
        type: 'image',
        name: 'version-test.png',
        mimeType: 'image/png',
        storagePath: '/assets/version.png',
        sizeBytes: 75,
        hashSha256: 'version-hash',
      });

      const updated = repo.update(created.id, {
        currentVersionId: 'ver-new-123',
        previousVersionId: created.currentVersionId,
      });

      expect(updated.currentVersionId).toBe('ver-new-123');
      expect(updated.previousVersionId).toBe(created.currentVersionId);
    });

    it('should throw for non-existent asset', () => {
      expect(() => repo.update('non-existent', { name: 'test' })).toThrow();
    });
  });

  // ---- Transaction ----

  describe('transaction()', () => {
    it('should commit transaction on success', () => {
      const asset = repo.create({
        projectId: 'proj-1',
        type: 'image',
        name: 'txn-test.png',
        mimeType: 'image/png',
        storagePath: '/assets/txn-test.png',
        sizeBytes: 10,
        hashSha256: 'txn-hash',
      });

      const result = repo.transaction(() => {
        repo.update(asset.id, { name: 'txn-updated.png' });
        return repo.findById(asset.id);
      });

      expect(result!.name).toBe('txn-updated.png');
    });

    it('should rollback transaction on error', () => {
      const asset = repo.create({
        projectId: 'proj-1',
        type: 'image',
        name: 'rollback-test.png',
        mimeType: 'image/png',
        storagePath: '/assets/rollback-test.png',
        sizeBytes: 10,
        hashSha256: 'rollback-hash',
      });

      try {
        repo.transaction(() => {
          repo.update(asset.id, { name: 'rollback-updated.png' });
          throw new Error('Simulated failure');
        });
      } catch {
        // Expected
      }

      // Name should NOT have been updated
      const found = repo.findById(asset.id);
      expect(found!.name).toBe('rollback-test.png');
    });
  });
});
