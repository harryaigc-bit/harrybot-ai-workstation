/**
 * Asset Service Tests
 *
 * M04 Asset Engine — Tests for AssetService business logic.
 * Covers: get, list, update, import (4 duplicate strategies), replace,
 * restoreVersion, relink, recycle (reference guard), restoreFromRecycle,
 * forceDelete, purge, fork.
 */

import { createHash } from 'node:crypto';
import { symlinkSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import { createAssetTables } from './test-helpers/asset-schema';
import { AssetService } from './asset-service';

describe('AssetService', () => {
  let db: BetterSqlite3Database;
  let service: AssetService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    createAssetTables(db);
    service = new AssetService(db as any);
  });

  afterEach(() => {
    db.close();
  });

  // Helper: create a test asset directly in DB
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
      overrides['name'] ?? 'test-asset.png',
      overrides['description'] ?? null,
      overrides['mime_type'] ?? 'image/png',
      overrides['storage_path'] ?? '/assets/test.png',
      overrides['size_bytes'] ?? 1024,
      overrides['hash_sha256'] ?? 'hash-abc123',
      overrides['width'] ?? null,
      overrides['height'] ?? null,
      overrides['duration_ms'] ?? null,
      overrides['metadata'] ?? null,
      overrides['lifecycle_state'] ?? 'ACTIVE',
      overrides['health_state'] ?? 'UNKNOWN',
      overrides['current_version_id'] ?? null,
      overrides['previous_version_id'] ?? null,
      overrides['recycled_at'] ?? null,
      overrides['purge_after'] ?? null,
      overrides['deleted_at'] ?? null,
      now,
      now,
    );
    return id;
  }

  // Helper: create a version record
  function createTestVersion(
    assetId: string,
    versionNumber: number,
    storagePath: string,
    hash: string,
  ): string {
    const id = `ver-${Math.random().toString(36).substring(2, 9)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO t_asset_version (
        id, asset_id, version_number, storage_path, hash_sha256, size_bytes,
        mime_type, width, height, duration_ms, created_by_operation,
        metadata_snapshot, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      assetId,
      versionNumber,
      storagePath,
      hash,
      2048,
      'image/png',
      null,
      null,
      null,
      'REPLACE',
      null,
      now,
    );
    return id;
  }

  // Helper: create a reference record
  function createTestReference(assetId: string, overrides: Record<string, unknown> = {}): string {
    const id = `ref-${Math.random().toString(36).substring(2, 9)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO t_asset_reference (
        id, project_id, asset_id, domain_type, target_type, target_id, role, context, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      overrides['project_id'] ?? 'proj-1',
      assetId,
      overrides['domain_type'] ?? 'scene',
      overrides['target_type'] ?? 'shot',
      overrides['target_id'] ?? 'shot-1',
      overrides['role'] ?? 'primary',
      overrides['context'] ?? null,
      now,
      now,
    );
    return id;
  }

  // ---- get() ----

  describe('get()', () => {
    it('should return asset details for valid project+asset', () => {
      const assetId = createTestAsset();
      const result = service.get('proj-1', assetId);

      expect(result.assetId).toBe(assetId);
      expect(result.projectId).toBe('proj-1');
      expect(result.name).toBe('test-asset.png');
      expect(result.mimeType).toBe('image/png');
      expect(result.storagePath).toBe('/assets/test.png');
      expect(result.hashSha256).toBe('hash-abc123');
    });

    it('should throw ASSET_NOT_FOUND for non-existent asset', () => {
      expect(() => service.get('proj-1', 'non-existent')).toThrow();
    });

    it('should throw ASSET_NOT_FOUND for wrong project', () => {
      const assetId = createTestAsset({ project_id: 'proj-1' });
      expect(() => service.get('proj-2', assetId)).toThrow();
    });
  });

  // ---- list() ----

  describe('list()', () => {
    it('should list assets for a project', () => {
      createTestAsset({ name: 'a1.png' });
      createTestAsset({ name: 'a2.png' });

      const result = service.list('proj-1');
      expect(result.assets).toHaveLength(2);
      expect(result.total).toBe(2);
    });

    it('should return empty for project with no assets', () => {
      const result = service.list('proj-empty');
      expect(result.assets).toHaveLength(0);
      expect(result.total).toBe(0);
    });

    it('should apply type filter', () => {
      createTestAsset({ type: 'image', name: 'img.png' });
      createTestAsset({ type: 'video', name: 'vid.mp4' });

      const result = service.list('proj-1', { type: 'image' });
      expect(result.assets).toHaveLength(1);
      expect(result.assets[0]!.type).toBe('image');
    });
  });

  // ---- update() ----

  describe('update()', () => {
    it('should update name and description', () => {
      const assetId = createTestAsset();
      const result = service.update('proj-1', assetId, 'new-name.png', 'new description');

      expect(result.name).toBe('new-name.png');
    });

    it('should throw for non-ACTIVE asset', () => {
      const assetId = createTestAsset({ lifecycle_state: 'RECYCLED' });
      expect(() => service.update('proj-1', assetId, 'new-name')).toThrow();
    });

    it('should throw for non-existent asset', () => {
      expect(() => service.update('proj-1', 'non-existent', 'name')).toThrow();
    });
  });

  // ---- import() ----

  describe('import()', () => {
    it('should create a new asset when no duplicate exists', () => {
      const result = service.import(
        'proj-1',
        '/import/photo.png',
        'photo.png',
        'image/png',
        5000,
        'unique-hash-001',
        'image',
        '/assets/photo.png',
      );

      expect(result.duplicateDetected).toBe(false);
      expect(result.duplicateInfo).toBeNull();
      expect(result.name).toBe('photo.png');
      expect(result.type).toBe('image');
    });

    it('should create asset with tags', () => {
      const result = service.import(
        'proj-1',
        '/import/tagged.png',
        'tagged.png',
        'image/png',
        3000,
        'tag-hash-001',
        'image',
        '/assets/tagged.png',
        undefined,
        ['style:anime', 'source:ai'],
      );

      expect(result.duplicateDetected).toBe(false);
      // Verify tags were created
      const tags = db.prepare('SELECT * FROM t_asset_tag WHERE asset_id = ?').all(result.assetId);
      expect(tags).toHaveLength(2);
    });

    it('should detect duplicate and report without creating (no decision)', () => {
      createTestAsset({ hash_sha256: 'dup-hash-001', name: 'existing.png' });

      const result = service.import(
        'proj-1',
        '/import/dup.png',
        'dup.png',
        'image/png',
        1000,
        'dup-hash-001',
        'image',
        '/assets/dup.png',
      );

      expect(result.duplicateDetected).toBe(true);
      expect(result.duplicateInfo).not.toBeNull();
      expect(result.duplicateInfo!.existingAssetName).toBe('existing.png');
    });

    it('should SKIP when duplicateDecision is SKIP', () => {
      createTestAsset({ hash_sha256: 'skip-hash-001', name: 'existing-skip.png' });

      const result = service.import(
        'proj-1',
        '/import/skip.png',
        'skip.png',
        'image/png',
        1000,
        'skip-hash-001',
        'image',
        '/assets/skip.png',
        undefined,
        undefined,
        'SKIP',
      );

      expect(result.duplicateDetected).toBe(true);
      // Should not create a new asset
      const count = db
        .prepare("SELECT COUNT(*) as c FROM t_asset WHERE hash_sha256 = 'skip-hash-001'")
        .get() as { c: number };
      expect(count.c).toBe(1);
    });

    it('should REPLACE when duplicateDecision is REPLACE', () => {
      const existingId = createTestAsset({
        hash_sha256: 'replace-hash-001',
        name: 'existing-replace.png',
      });

      const result = service.import(
        'proj-1',
        '/import/replace.png',
        'replace.png',
        'image/png',
        2000,
        'replace-hash-001',
        'image',
        '/assets/replace-new.png',
        undefined,
        undefined,
        'REPLACE',
      );

      expect(result.duplicateDetected).toBe(true);
      expect(result.assetId).toBe(existingId);
      // Version should have been created
      const versions = db
        .prepare('SELECT * FROM t_asset_version WHERE asset_id = ?')
        .all(existingId);
      expect(versions.length).toBeGreaterThan(0);
    });

    it('should KEEP_BOTH when duplicateDecision is KEEP_BOTH', () => {
      createTestAsset({ hash_sha256: 'keepboth-hash-001', name: 'existing-keepboth.png' });

      const result = service.import(
        'proj-1',
        '/import/keepboth.png',
        'keepboth.png',
        'image/png',
        1500,
        'keepboth-hash-001',
        'image',
        '/assets/keepboth-new.png',
        undefined,
        undefined,
        'KEEP_BOTH',
      );

      expect(result.duplicateDetected).toBe(false);
      // Should create a second asset with same hash
      const count = db
        .prepare("SELECT COUNT(*) as c FROM t_asset WHERE hash_sha256 = 'keepboth-hash-001'")
        .get() as { c: number };
      expect(count.c).toBe(2);
    });
  });

  // ---- replace() ----

  describe('replace()', () => {
    it('should create version and update asset pointers', () => {
      const assetId = createTestAsset({
        storage_path: '/assets/old.png',
        hash_sha256: 'old-hash',
        size_bytes: 1000,
      });

      const result = service.replace(
        'proj-1',
        assetId,
        '/assets/new.png',
        'new-hash',
        2000,
        'image/png',
      );

      const initial = db.prepare('SELECT storage_path FROM t_asset_version WHERE id = ?')
        .get(result.previousVersionId);
      expect(initial).toEqual({ storage_path: '/assets/old.png' });
      expect(result.name).toBe('test-asset.png');

      // Verify asset was updated
      const asset = db.prepare('SELECT * FROM t_asset WHERE id = ?').get(assetId) as Record<
        string,
        unknown
      >;
      expect(asset['storage_path']).toBe('/assets/new.png');
      expect(asset['hash_sha256']).toBe('new-hash');
      expect(asset['current_version_id']).not.toBeNull();
    });

    it('should maintain version chain on second replace', () => {
      const assetId = createTestAsset({
        storage_path: '/assets/v1.png',
        hash_sha256: 'v1-hash',
        size_bytes: 1000,
      });

      // First replace
      service.replace('proj-1', assetId, '/assets/v2.png', 'v2-hash', 2000, 'image/png');
      const afterFirst = db.prepare('SELECT * FROM t_asset WHERE id = ?').get(assetId) as Record<
        string,
        unknown
      >;
      const firstVersionId = afterFirst['current_version_id'] as string;

      // Second replace
      const result = service.replace(
        'proj-1',
        assetId,
        '/assets/v3.png',
        'v3-hash',
        3000,
        'image/png',
      );
      expect(result.previousVersionId).toBe(firstVersionId);
    });

    it('should throw for non-ACTIVE asset', () => {
      const assetId = createTestAsset({ lifecycle_state: 'RECYCLED' });
      expect(() =>
        service.replace('proj-1', assetId, '/new.png', 'hash', 100, 'image/png'),
      ).toThrow();
    });

    it('should throw for non-existent asset', () => {
      expect(() =>
        service.replace('proj-1', 'non-existent', '/new.png', 'hash', 100, 'image/png'),
      ).toThrow();
    });
  });

  // ---- restoreVersion() ----

  describe('restoreVersion()', () => {
    it('should swap current and previous version pointers', () => {
      const assetId = createTestAsset({
        storage_path: '/assets/v2.png',
        hash_sha256: 'v2-hash',
        size_bytes: 2000,
      });

      // Create version records
      const prevVersionId = createTestVersion(assetId, 1, '/assets/v1.png', 'v1-hash');
      const currVersionId = createTestVersion(assetId, 2, '/assets/v2.png', 'v2-hash');

      // Set version pointers
      db.prepare(
        'UPDATE t_asset SET current_version_id = ?, previous_version_id = ? WHERE id = ?',
      ).run(currVersionId, prevVersionId, assetId);

      const result = service.restoreVersion('proj-1', assetId);

      expect(result.currentVersionId).toBe(prevVersionId);
      expect(result.previousVersionId).toBe(currVersionId);

      // Verify asset file pointers were updated to v1
      const asset = db.prepare('SELECT * FROM t_asset WHERE id = ?').get(assetId) as Record<
        string,
        unknown
      >;
      expect(asset['storage_path']).toBe('/assets/v1.png');
      expect(asset['hash_sha256']).toBe('v1-hash');
    });

    it('should throw when no previous version exists', () => {
      const assetId = createTestAsset();
      expect(() => service.restoreVersion('proj-1', assetId)).toThrow();
    });

    it('should throw for non-existent asset', () => {
      expect(() => service.restoreVersion('proj-1', 'non-existent')).toThrow();
    });
  });

  // ---- relink() ----

  describe('relink()', () => {
    it('should update storage path and reset health to UNKNOWN', () => {
      const hash = createHash('sha256').update('fixture').digest('hex');
      const assetId = createTestAsset({
        storage_path: '/assets/old-location.png',
        health_state: 'HEALTHY',
        hash_sha256: hash,
      });
      const previous = createTestVersion(assetId, 1, 'assets/previous.png', 'previous-hash');
      const current = createTestVersion(assetId, 2, '/assets/old-location.png', hash);
      db.prepare('UPDATE t_asset SET current_version_id = ?, previous_version_id = ? WHERE id = ?')
        .run(current, previous, assetId);

      const root = mkdtempSync(join(tmpdir(), 'relink-test-'));
      try {
        const real = join(root, 'project');
        mkdirSync(join(real, 'assets'), {recursive: true});
        writeFileSync(join(real, 'assets/new-location.png'), 'wrong bytes');
        const alias = join(root, 'junction');
        symlinkSync(real, alias, process.platform === 'win32' ? 'junction' : 'dir');
        expect(() => service.relink('proj-1', assetId, 'assets/new-location.png', alias)).toThrow('内容不一致');
        writeFileSync(join(real, 'assets/new-location.png'), 'fixture');
        const result = service.relink('proj-1', assetId, 'assets/new-location.png', alias);
        expect(result.assetId).toBe(assetId);
      } finally {
        rmSync(root, {recursive: true, force: true});
      }
      const asset = db.prepare('SELECT * FROM t_asset WHERE id = ?').get(assetId) as Record<
        string,
        unknown
      >;
      expect(asset['storage_path']).toBe('assets/new-location.png');
      const versionPath = db.prepare('SELECT storage_path FROM t_asset_version WHERE id = ?');
      expect(versionPath.get(current)).toEqual({ storage_path: 'assets/new-location.png' });
      expect(versionPath.get(previous)).toEqual({ storage_path: 'assets/previous.png' });
      expect(asset['health_state']).toBe('UNKNOWN');
    });

    it('should throw for non-existent asset', () => {
      expect(() => service.relink('proj-1', 'non-existent', '/new.png')).toThrow();
    });
  });

  // ---- recycle() ----

  describe('recycle()', () => {
    it('should recycle asset with no references', () => {
      const assetId = createTestAsset();

      const result = service.recycle('proj-1', assetId);

      expect(result.recycled).toBe(true);
      expect(result.referenceCount).toBe(0);
      expect(result.allowedActions).toContain('RESTORE');
      expect(result.allowedActions).toContain('PURGE');

      const asset = db.prepare('SELECT * FROM t_asset WHERE id = ?').get(assetId) as Record<
        string,
        unknown
      >;
      expect(asset['lifecycle_state']).toBe('RECYCLED');
      expect(asset['recycled_at']).not.toBeNull();
      expect(asset['purge_after']).not.toBeNull();
    });

    it('should block recycling when asset has active references (reference guard)', () => {
      const assetId = createTestAsset();
      createTestReference(assetId);

      const result = service.recycle('proj-1', assetId);

      expect(result.recycled).toBe(false);
      expect(result.referenceCount).toBe(1);
      expect(result.references).toHaveLength(1);
      expect(result.allowedActions).toContain('FORCE_DELETE');
      expect(result.allowedActions).toContain('FORK');

      // Asset should still be ACTIVE
      const asset = db.prepare('SELECT * FROM t_asset WHERE id = ?').get(assetId) as Record<
        string,
        unknown
      >;
      expect(asset['lifecycle_state']).toBe('ACTIVE');
    });

    it('should throw for non-ACTIVE asset', () => {
      const assetId = createTestAsset({ lifecycle_state: 'RECYCLED' });
      expect(() => service.recycle('proj-1', assetId)).toThrow();
    });

    it('should throw for non-existent asset', () => {
      expect(() => service.recycle('proj-1', 'non-existent')).toThrow();
    });
  });

  // ---- restoreFromRecycle() ----

  describe('restoreFromRecycle()', () => {
    it('should restore a recycled asset to ACTIVE', () => {
      const assetId = createTestAsset({
        lifecycle_state: 'RECYCLED',
        recycled_at: new Date().toISOString(),
      });

      const result = service.restoreFromRecycle('proj-1', assetId);

      expect(result.lifecycleState).toBe('ACTIVE');

      const asset = db.prepare('SELECT * FROM t_asset WHERE id = ?').get(assetId) as Record<
        string,
        unknown
      >;
      expect(asset['lifecycle_state']).toBe('ACTIVE');
      expect(asset['recycled_at']).toBeNull();
      expect(asset['purge_after']).toBeNull();
    });

    it('should throw for non-RECYCLED asset', () => {
      const assetId = createTestAsset({ lifecycle_state: 'ACTIVE' });
      expect(() => service.restoreFromRecycle('proj-1', assetId)).toThrow();
    });
  });

  // ---- forceDelete() ----

  describe('forceDelete()', () => {
    it('should delete asset and its references/tags/versions', () => {
      const assetId = createTestAsset();
      createTestReference(assetId);
      createTestVersion(assetId, 1, '/assets/v1.png', 'v1-hash');

      // Add a tag
      db.prepare(
        'INSERT INTO t_asset_tag (id, asset_id, namespace, name, created_at) VALUES (?, ?, ?, ?, ?)',
      ).run('tag-1', assetId, 'style', 'anime', new Date().toISOString());

      const result = service.forceDelete('proj-1', assetId, 'cleanup');

      expect(result.forceDeleted).toBe(true);
      expect(result.tombstonedReferences).toBe(1);

      const asset = db.prepare('SELECT * FROM t_asset WHERE id = ?').get(assetId) as Record<
        string,
        unknown
      >;
      expect(asset['lifecycle_state']).toBe('PURGED');
      expect(asset['deleted_at']).not.toBeNull();
    });

    it('should work on asset with no references', () => {
      const assetId = createTestAsset();
      const result = service.forceDelete('proj-1', assetId, 'no-refs');
      expect(result.forceDeleted).toBe(true);
      expect(result.tombstonedReferences).toBe(0);
    });
  });

  // ---- purge() ----

  describe('purge()', () => {
    it('should purge a recycled asset', () => {
      const assetId = createTestAsset({
        lifecycle_state: 'RECYCLED',
        recycled_at: new Date().toISOString(),
      });

      const result = service.purge('proj-1', assetId);

      expect(result.purged).toBe(true);

      const asset = db.prepare('SELECT * FROM t_asset WHERE id = ?').get(assetId) as Record<
        string,
        unknown
      >;
      expect(asset['lifecycle_state']).toBe('PURGED');
      expect(asset['deleted_at']).not.toBeNull();
    });

    it('should delete references, tags, and versions when purging', () => {
      const assetId = createTestAsset({
        lifecycle_state: 'RECYCLED',
        recycled_at: new Date().toISOString(),
      });
      createTestReference(assetId);
      createTestVersion(assetId, 1, '/assets/v1.png', 'v1-hash');
      db.prepare(
        'INSERT INTO t_asset_tag (id, asset_id, namespace, name, created_at) VALUES (?, ?, ?, ?, ?)',
      ).run('tag-purge', assetId, 'style', 'realistic', new Date().toISOString());

      service.purge('proj-1', assetId);

      // All related records should be deleted
      const refs = db.prepare('SELECT * FROM t_asset_reference WHERE asset_id = ?').all(assetId);
      expect(refs).toHaveLength(0);
      const tags = db.prepare('SELECT * FROM t_asset_tag WHERE asset_id = ?').all(assetId);
      expect(tags).toHaveLength(0);
      const versions = db.prepare('SELECT * FROM t_asset_version WHERE asset_id = ?').all(assetId);
      expect(versions).toHaveLength(0);
    });

    it('should throw for non-RECYCLED asset', () => {
      const assetId = createTestAsset({ lifecycle_state: 'ACTIVE' });
      expect(() => service.purge('proj-1', assetId)).toThrow();
    });
  });

  // ---- fork() ----

  describe('fork()', () => {
    it('should create a copy of the source asset', () => {
      const assetId = createTestAsset({
        name: 'original.png',
        type: 'image',
        storage_path: '/assets/original.png',
        hash_sha256: 'fork-hash',
        size_bytes: 5000,
      });

      const result = service.fork('proj-1', assetId, []);

      expect(result.name).toBe('original.png (fork)');
      expect(result.type).toBe('image');
      expect(result.movedReferenceCount).toBe(0);
      expect(result.assetId).not.toBe(assetId);
    });

    it('should create fork with custom name', () => {
      const assetId = createTestAsset({ name: 'original.png' });

      const result = service.fork('proj-1', assetId, [], 'custom-name.png');

      expect(result.name).toBe('custom-name.png');
    });

    it('should move specified references to forked asset', () => {
      const assetId = createTestAsset();
      const ref1 = createTestReference(assetId, { target_id: 'shot-1' });
      createTestReference(assetId, { target_id: 'shot-2' });

      const result = service.fork('proj-1', assetId, [ref1]);

      expect(result.movedReferenceCount).toBe(1);

      // ref1 should now point to forked asset
      const movedRef = db.prepare('SELECT * FROM t_asset_reference WHERE id = ?').get(ref1);
      // Old ref was deleted, so it shouldn't exist; new ref was created for forked asset
      expect(movedRef).toBeUndefined();

      // ref2 should still point to original asset
      const keptRef = db
        .prepare('SELECT * FROM t_asset_reference WHERE target_id = ?')
        .get('shot-2') as Record<string, unknown>;
      expect(keptRef['asset_id']).toBe(assetId);

      // Forked asset should have 1 reference
      const forkedRefs = db
        .prepare('SELECT * FROM t_asset_reference WHERE asset_id = ?')
        .all(result.assetId);
      expect(forkedRefs).toHaveLength(1);
    });

    it('should throw for non-ACTIVE asset', () => {
      const assetId = createTestAsset({ lifecycle_state: 'RECYCLED' });
      expect(() => service.fork('proj-1', assetId, [])).toThrow();
    });

    it('should throw for non-existent asset', () => {
      expect(() => service.fork('proj-1', 'non-existent', [])).toThrow();
    });
  });
});
