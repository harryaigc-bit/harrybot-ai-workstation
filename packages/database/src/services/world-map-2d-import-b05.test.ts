/**
 * M08-B05: 2D Map Import — Service Tests
 *
 * Test categories:
 * A. Schema/Contract validation (pure schema)
 * B. bindExistingAssetAsBackground (happy path + validation)
 * C. addReferenceAsset (happy path + validation)
 * D. removeReferenceAsset (happy path + validation)
 * E. unbindBackground (happy path + validation)
 * F. Query operations (getBackgroundAsset, listReferenceAssets, listAllAssets)
 * G. Cross-project guards
 * H. Delete/Lifecycle integrity (no orphan)
 */

import { describe, it, expect, beforeEach, beforeAll, afterEach } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import { WorldMap2DImportService } from './world-map-2d-import-service';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import {
  SUPPORTED_2D_IMAGE_MIME_TYPES,
  SUPPORTED_2D_IMAGE_EXTENSIONS,
  SUPPORTED_FILE_2D_FORMATS,
  WORLD_MAP_ASSET_ROLES,
  WORLD_MAP_DOMAIN_TYPE,
  WORLD_MAP_TARGET_TYPE,
  IMAGE_COORDINATE_SYSTEM,
  isSupported2DImageMimeType,
  isWorldMapAssetRole,
  isSupportedFile2DFormat,
  mimeTypeToExtension,
  mimeTypeToFile2DFormat,
  file2DFormatToMimeType,
} from '@hairuibo/world-map-core';

// ---- Test Database Setup ----

/** Create an in-memory database with B01+M04+B05 schema tables */
function setupTestDatabase(): BetterSqlite3Database {
  const db = createTestDatabase();
  db.exec(`
    CREATE TABLE IF NOT EXISTS t_project (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS t_world_map (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      coord_system TEXT NOT NULL DEFAULT 'LOGICAL_2D',
      status TEXT NOT NULL DEFAULT 'DRAFT',
      extent_json TEXT,
      scale_json TEXT,
      description TEXT,
      metadata TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (project_id) REFERENCES t_project(id) ON DELETE CASCADE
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
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS t_asset_reference (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      asset_id TEXT NOT NULL,
      domain_type TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      role TEXT NOT NULL,
      context TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  return db;
}

/** Insert a test project */
function insertProject(db: BetterSqlite3Database, id: string, name = 'Test Project'): void {
  db.prepare(`INSERT INTO t_project (id, name) VALUES (?, ?)`).run(id, name);
}

/** Insert a test WorldMap */
function insertWorldMap(
  db: BetterSqlite3Database,
  id: string,
  projectId: string,
  name = 'Test Map',
): void {
  db.prepare(`INSERT INTO t_world_map (id, project_id, name) VALUES (?, ?, ?)`).run(
    id,
    projectId,
    name,
  );
}

/** Insert a test Asset */
function insertAsset(
  db: BetterSqlite3Database,
  options: {
    id: string;
    projectId: string;
    mimeType?: string;
    type?: string;
    name?: string;
    width?: number;
    height?: number;
    deletedAt?: string;
  },
): void {
  const {
    id,
    projectId,
    mimeType = 'image/png',
    type = 'image',
    name = 'Test Asset',
    width = 1920,
    height = 1080,
    deletedAt,
  } = options;
  db.prepare(
    `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256, width, height, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    projectId,
    type,
    name,
    mimeType,
    `/assets/${id}.png`,
    1024,
    `hash-${id}`,
    width,
    height,
    deletedAt ?? null,
  );
}

// ---- Tests ----

describe('M08-B05: 2D Map Import', () => {
  let db: BetterSqlite3Database;
  let service: WorldMap2DImportService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    service = new WorldMap2DImportService(db as any);
    insertProject(db, 'proj-1', 'Project 1');
    insertProject(db, 'proj-2', 'Project 2');
    insertWorldMap(db, 'wm-1', 'proj-1', 'Map 1');
    insertWorldMap(db, 'wm-2', 'proj-2', 'Map 2');
  });

  afterEach(() => {
    db.close();
  });

  // ---- A. Schema/Contract Validation (Pure) ----

  describe('A. Schema/Contract Validation', () => {
    it('should support PNG, JPEG, WEBP MIME types', () => {
      expect(SUPPORTED_2D_IMAGE_MIME_TYPES).toEqual(['image/png', 'image/jpeg', 'image/webp']);
    });

    it('should support correct file extensions', () => {
      expect(SUPPORTED_2D_IMAGE_EXTENSIONS).toEqual(['.png', '.jpg', '.jpeg', '.webp']);
    });

    it('should support FILE_2D formats', () => {
      expect(SUPPORTED_FILE_2D_FORMATS).toEqual(['png', 'jpeg', 'webp']);
    });

    it('should define BACKGROUND and REFERENCE roles', () => {
      expect(WORLD_MAP_ASSET_ROLES).toEqual(['BACKGROUND', 'REFERENCE']);
    });

    it('should define WORLD_MAP domain and target types', () => {
      expect(WORLD_MAP_DOMAIN_TYPE).toBe('WORLD_MAP');
      expect(WORLD_MAP_TARGET_TYPE).toBe('WORLD_MAP');
    });

    it('should define IMAGE_PIXEL coordinate system', () => {
      expect(IMAGE_COORDINATE_SYSTEM).toBe('IMAGE_PIXEL');
    });

    it('isSupported2DImageMimeType should validate correctly', () => {
      expect(isSupported2DImageMimeType('image/png')).toBe(true);
      expect(isSupported2DImageMimeType('image/jpeg')).toBe(true);
      expect(isSupported2DImageMimeType('image/webp')).toBe(true);
      expect(isSupported2DImageMimeType('image/svg+xml')).toBe(false);
      expect(isSupported2DImageMimeType('application/pdf')).toBe(false);
      expect(isSupported2DImageMimeType('video/mp4')).toBe(false);
    });

    it('isWorldMapAssetRole should validate correctly', () => {
      expect(isWorldMapAssetRole('BACKGROUND')).toBe(true);
      expect(isWorldMapAssetRole('REFERENCE')).toBe(true);
      expect(isWorldMapAssetRole('THUMBNAIL')).toBe(false);
      expect(isWorldMapAssetRole('')).toBe(false);
    });

    it('isSupportedFile2DFormat should validate correctly', () => {
      expect(isSupportedFile2DFormat('png')).toBe(true);
      expect(isSupportedFile2DFormat('jpeg')).toBe(true);
      expect(isSupportedFile2DFormat('webp')).toBe(true);
      expect(isSupportedFile2DFormat('svg')).toBe(false);
      expect(isSupportedFile2DFormat('pdf')).toBe(false);
    });

    it('mimeTypeToExtension should map correctly', () => {
      expect(mimeTypeToExtension('image/png')).toBe('.png');
      expect(mimeTypeToExtension('image/jpeg')).toBe('.jpg');
      expect(mimeTypeToExtension('image/webp')).toBe('.webp');
      expect(mimeTypeToExtension('image/svg+xml')).toBeNull();
    });

    it('mimeTypeToFile2DFormat should map correctly', () => {
      expect(mimeTypeToFile2DFormat('image/png')).toBe('png');
      expect(mimeTypeToFile2DFormat('image/jpeg')).toBe('jpeg');
      expect(mimeTypeToFile2DFormat('image/webp')).toBe('webp');
      expect(mimeTypeToFile2DFormat('image/svg+xml')).toBeNull();
    });

    it('file2DFormatToMimeType should map correctly', () => {
      expect(file2DFormatToMimeType('png')).toBe('image/png');
      expect(file2DFormatToMimeType('jpeg')).toBe('image/jpeg');
      expect(file2DFormatToMimeType('jpg')).toBe('image/jpeg');
      expect(file2DFormatToMimeType('webp')).toBe('image/webp');
      expect(file2DFormatToMimeType('svg')).toBeNull();
    });
  });

  // ---- B. bindExistingAssetAsBackground ----

  describe('B. bindExistingAssetAsBackground', () => {
    it('should bind a PNG asset as background', () => {
      insertAsset(db, { id: 'asset-1', projectId: 'proj-1', mimeType: 'image/png' });

      const binding = service.bindExistingAssetAsBackground({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-1',
      });

      expect(binding.assetId).toBe('asset-1');
      expect(binding.worldMapId).toBe('wm-1');
      expect(binding.role).toBe('BACKGROUND');
      expect(binding.referenceId).toBeTruthy();
    });

    it('should bind a JPEG asset as background', () => {
      insertAsset(db, { id: 'asset-jpeg', projectId: 'proj-1', mimeType: 'image/jpeg' });

      const binding = service.bindExistingAssetAsBackground({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-jpeg',
      });

      expect(binding.role).toBe('BACKGROUND');
    });

    it('should bind a WEBP asset as background', () => {
      insertAsset(db, { id: 'asset-webp', projectId: 'proj-1', mimeType: 'image/webp' });

      const binding = service.bindExistingAssetAsBackground({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-webp',
      });

      expect(binding.role).toBe('BACKGROUND');
    });

    it('should store importSource in context', () => {
      insertAsset(db, { id: 'asset-1', projectId: 'proj-1', mimeType: 'image/png' });

      const binding = service.bindExistingAssetAsBackground({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-1',
        importSource: { sourceType: 'FILE_2D', format: 'png', label: 'Floor plan' },
      });

      expect(binding.context).not.toBeNull();
      expect((binding.context as Record<string, unknown>)['importSource']).toEqual({
        sourceType: 'FILE_2D',
        format: 'png',
        label: 'Floor plan',
      });
    });

    it('should store imageDimensions in context', () => {
      insertAsset(db, {
        id: 'asset-1',
        projectId: 'proj-1',
        mimeType: 'image/png',
        width: 1920,
        height: 1080,
      });

      const binding = service.bindExistingAssetAsBackground({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-1',
      });

      expect(binding.context).not.toBeNull();
      expect((binding.context as Record<string, unknown>)['imageDimensions']).toEqual({
        width: 1920,
        height: 1080,
      });
    });

    it('should reject binding when background already exists', () => {
      insertAsset(db, { id: 'asset-1', projectId: 'proj-1', mimeType: 'image/png' });
      insertAsset(db, { id: 'asset-2', projectId: 'proj-1', mimeType: 'image/png' });

      service.bindExistingAssetAsBackground({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-1',
      });

      expect(() =>
        service.bindExistingAssetAsBackground({
          projectId: 'proj-1',
          worldMapId: 'wm-1',
          assetId: 'asset-2',
        }),
      ).toThrow(HairuiboError);

      try {
        service.bindExistingAssetAsBackground({
          projectId: 'proj-1',
          worldMapId: 'wm-1',
          assetId: 'asset-2',
        });
      } catch (e) {
        expect((e as HairuiboError).code).toBe(
          WORLD_MAP_ERROR_CODES.WORLD_MAP_2D_IMPORT_BACKGROUND_EXISTS,
        );
      }
    });

    it('should reject non-existent WorldMap', () => {
      insertAsset(db, { id: 'asset-1', projectId: 'proj-1', mimeType: 'image/png' });

      expect(() =>
        service.bindExistingAssetAsBackground({
          projectId: 'proj-1',
          worldMapId: 'nonexistent',
          assetId: 'asset-1',
        }),
      ).toThrow(HairuiboError);
    });

    it('should reject non-existent Asset', () => {
      expect(() =>
        service.bindExistingAssetAsBackground({
          projectId: 'proj-1',
          worldMapId: 'wm-1',
          assetId: 'nonexistent',
        }),
      ).toThrow(HairuiboError);

      try {
        service.bindExistingAssetAsBackground({
          projectId: 'proj-1',
          worldMapId: 'wm-1',
          assetId: 'nonexistent',
        });
      } catch (e) {
        expect((e as HairuiboError).code).toBe(
          WORLD_MAP_ERROR_CODES.WORLD_MAP_2D_IMPORT_ASSET_NOT_FOUND,
        );
      }
    });

    it('should reject unsupported MIME type', () => {
      insertAsset(db, { id: 'asset-svg', projectId: 'proj-1', mimeType: 'image/svg+xml' });

      expect(() =>
        service.bindExistingAssetAsBackground({
          projectId: 'proj-1',
          worldMapId: 'wm-1',
          assetId: 'asset-svg',
        }),
      ).toThrow(HairuiboError);

      try {
        service.bindExistingAssetAsBackground({
          projectId: 'proj-1',
          worldMapId: 'wm-1',
          assetId: 'asset-svg',
        });
      } catch (e) {
        expect((e as HairuiboError).code).toBe(
          WORLD_MAP_ERROR_CODES.WORLD_MAP_2D_IMPORT_MIME_UNSUPPORTED,
        );
      }
    });

    it('should reject PDF MIME type', () => {
      insertAsset(db, { id: 'asset-pdf', projectId: 'proj-1', mimeType: 'application/pdf' });

      expect(() =>
        service.bindExistingAssetAsBackground({
          projectId: 'proj-1',
          worldMapId: 'wm-1',
          assetId: 'asset-pdf',
        }),
      ).toThrow(HairuiboError);
    });

    it('should reject video MIME type', () => {
      insertAsset(db, { id: 'asset-video', projectId: 'proj-1', mimeType: 'video/mp4' });

      expect(() =>
        service.bindExistingAssetAsBackground({
          projectId: 'proj-1',
          worldMapId: 'wm-1',
          assetId: 'asset-video',
        }),
      ).toThrow(HairuiboError);
    });
  });

  // ---- C. addReferenceAsset ----

  describe('C. addReferenceAsset', () => {
    it('should add a reference asset', () => {
      insertAsset(db, { id: 'asset-ref1', projectId: 'proj-1', mimeType: 'image/png' });

      const binding = service.addReferenceAsset({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-ref1',
      });

      expect(binding.assetId).toBe('asset-ref1');
      expect(binding.role).toBe('REFERENCE');
    });

    it('should allow multiple reference assets', () => {
      insertAsset(db, { id: 'asset-ref1', projectId: 'proj-1', mimeType: 'image/png' });
      insertAsset(db, { id: 'asset-ref2', projectId: 'proj-1', mimeType: 'image/jpeg' });

      const ref1 = service.addReferenceAsset({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-ref1',
      });

      const ref2 = service.addReferenceAsset({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-ref2',
      });

      expect(ref1.role).toBe('REFERENCE');
      expect(ref2.role).toBe('REFERENCE');
      expect(ref1.referenceId).not.toBe(ref2.referenceId);
    });

    it('should allow background + references together', () => {
      insertAsset(db, { id: 'asset-bg', projectId: 'proj-1', mimeType: 'image/png' });
      insertAsset(db, { id: 'asset-ref1', projectId: 'proj-1', mimeType: 'image/jpeg' });

      const bg = service.bindExistingAssetAsBackground({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-bg',
      });

      const ref = service.addReferenceAsset({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-ref1',
      });

      expect(bg.role).toBe('BACKGROUND');
      expect(ref.role).toBe('REFERENCE');
    });

    it('should reject non-existent Asset', () => {
      expect(() =>
        service.addReferenceAsset({
          projectId: 'proj-1',
          worldMapId: 'wm-1',
          assetId: 'nonexistent',
        }),
      ).toThrow(HairuiboError);
    });

    it('should reject unsupported MIME type', () => {
      insertAsset(db, { id: 'asset-tiff', projectId: 'proj-1', mimeType: 'image/tiff' });

      expect(() =>
        service.addReferenceAsset({
          projectId: 'proj-1',
          worldMapId: 'wm-1',
          assetId: 'asset-tiff',
        }),
      ).toThrow(HairuiboError);
    });
  });

  // ---- D. removeReferenceAsset ----

  describe('D. removeReferenceAsset', () => {
    it('should remove a reference asset', () => {
      insertAsset(db, { id: 'asset-ref1', projectId: 'proj-1', mimeType: 'image/png' });

      const binding = service.addReferenceAsset({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-ref1',
      });

      service.removeReferenceAsset(binding.referenceId, 'proj-1');

      const refs = service.listReferenceAssets('wm-1', 'proj-1');
      expect(refs).toHaveLength(0);
    });

    it('should not delete the Asset when removing reference', () => {
      insertAsset(db, { id: 'asset-ref1', projectId: 'proj-1', mimeType: 'image/png' });

      const binding = service.addReferenceAsset({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-ref1',
      });

      service.removeReferenceAsset(binding.referenceId, 'proj-1');

      // Asset should still exist
      const assetRow = db.prepare(`SELECT id FROM t_asset WHERE id = ?`).get('asset-ref1');
      expect(assetRow).toBeDefined();
    });

    it('should reject removing a non-existent reference', () => {
      expect(() => service.removeReferenceAsset('nonexistent', 'proj-1')).toThrow(HairuiboError);

      try {
        service.removeReferenceAsset('nonexistent', 'proj-1');
      } catch (e) {
        expect((e as HairuiboError).code).toBe(
          WORLD_MAP_ERROR_CODES.WORLD_MAP_2D_IMPORT_REFERENCE_NOT_FOUND,
        );
      }
    });

    it('should reject removing a BACKGROUND reference via removeReferenceAsset', () => {
      insertAsset(db, { id: 'asset-bg', projectId: 'proj-1', mimeType: 'image/png' });

      const binding = service.bindExistingAssetAsBackground({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-bg',
      });

      expect(() => service.removeReferenceAsset(binding.referenceId, 'proj-1')).toThrow(
        HairuiboError,
      );

      try {
        service.removeReferenceAsset(binding.referenceId, 'proj-1');
      } catch (e) {
        expect((e as HairuiboError).code).toBe(
          WORLD_MAP_ERROR_CODES.WORLD_MAP_2D_IMPORT_ROLE_INVALID,
        );
      }
    });
  });

  // ---- E. unbindBackground ----

  describe('E. unbindBackground', () => {
    it('should unbind the background from a WorldMap', () => {
      insertAsset(db, { id: 'asset-bg', projectId: 'proj-1', mimeType: 'image/png' });

      service.bindExistingAssetAsBackground({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-bg',
      });

      service.unbindBackground('wm-1', 'proj-1');

      const bg = service.getBackgroundAsset('wm-1', 'proj-1');
      expect(bg).toBeNull();
    });

    it('should not delete the Asset when unbinding background', () => {
      insertAsset(db, { id: 'asset-bg', projectId: 'proj-1', mimeType: 'image/png' });

      service.bindExistingAssetAsBackground({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-bg',
      });

      service.unbindBackground('wm-1', 'proj-1');

      // Asset should still exist
      const assetRow = db.prepare(`SELECT id FROM t_asset WHERE id = ?`).get('asset-bg');
      expect(assetRow).toBeDefined();
    });

    it('should reject unbinding when no background exists', () => {
      expect(() => service.unbindBackground('wm-1', 'proj-1')).toThrow(HairuiboError);

      try {
        service.unbindBackground('wm-1', 'proj-1');
      } catch (e) {
        expect((e as HairuiboError).code).toBe(
          WORLD_MAP_ERROR_CODES.WORLD_MAP_2D_IMPORT_BACKGROUND_REQUIRED,
        );
      }
    });

    it('should allow re-binding a new background after unbinding', () => {
      insertAsset(db, { id: 'asset-bg1', projectId: 'proj-1', mimeType: 'image/png' });
      insertAsset(db, { id: 'asset-bg2', projectId: 'proj-1', mimeType: 'image/jpeg' });

      service.bindExistingAssetAsBackground({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-bg1',
      });

      service.unbindBackground('wm-1', 'proj-1');

      // Should be able to bind a new background
      const newBinding = service.bindExistingAssetAsBackground({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-bg2',
      });

      expect(newBinding.assetId).toBe('asset-bg2');
      expect(newBinding.role).toBe('BACKGROUND');
    });
  });

  // ---- F. Query Operations ----

  describe('F. Query Operations', () => {
    it('getBackgroundAsset should return null when no background', () => {
      const bg = service.getBackgroundAsset('wm-1', 'proj-1');
      expect(bg).toBeNull();
    });

    it('getBackgroundAsset should return the background binding', () => {
      insertAsset(db, { id: 'asset-bg', projectId: 'proj-1', mimeType: 'image/png' });

      service.bindExistingAssetAsBackground({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-bg',
      });

      const bg = service.getBackgroundAsset('wm-1', 'proj-1');
      expect(bg).not.toBeNull();
      expect(bg!.assetId).toBe('asset-bg');
      expect(bg!.role).toBe('BACKGROUND');
    });

    it('listReferenceAssets should return empty when no references', () => {
      const refs = service.listReferenceAssets('wm-1', 'proj-1');
      expect(refs).toHaveLength(0);
    });

    it('listReferenceAssets should return only REFERENCE bindings', () => {
      insertAsset(db, { id: 'asset-bg', projectId: 'proj-1', mimeType: 'image/png' });
      insertAsset(db, { id: 'asset-ref1', projectId: 'proj-1', mimeType: 'image/jpeg' });
      insertAsset(db, { id: 'asset-ref2', projectId: 'proj-1', mimeType: 'image/webp' });

      service.bindExistingAssetAsBackground({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-bg',
      });

      service.addReferenceAsset({ projectId: 'proj-1', worldMapId: 'wm-1', assetId: 'asset-ref1' });
      service.addReferenceAsset({ projectId: 'proj-1', worldMapId: 'wm-1', assetId: 'asset-ref2' });

      const refs = service.listReferenceAssets('wm-1', 'proj-1');
      expect(refs).toHaveLength(2);
      expect(refs.every((r) => r.role === 'REFERENCE')).toBe(true);
    });

    it('listAllAssets should return background + references', () => {
      insertAsset(db, { id: 'asset-bg', projectId: 'proj-1', mimeType: 'image/png' });
      insertAsset(db, { id: 'asset-ref1', projectId: 'proj-1', mimeType: 'image/jpeg' });

      service.bindExistingAssetAsBackground({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-bg',
      });

      service.addReferenceAsset({ projectId: 'proj-1', worldMapId: 'wm-1', assetId: 'asset-ref1' });

      const all = service.listAllAssets('wm-1', 'proj-1');
      expect(all).toHaveLength(2);

      const bgBinding = all.find((b) => b.role === 'BACKGROUND');
      const refBinding = all.find((b) => b.role === 'REFERENCE');
      expect(bgBinding).toBeDefined();
      expect(refBinding).toBeDefined();
    });

    it('listAllAssets should return empty when no bindings', () => {
      const all = service.listAllAssets('wm-1', 'proj-1');
      expect(all).toHaveLength(0);
    });
  });

  // ---- G. Cross-Project Guards ----

  describe('G. Cross-Project Guards', () => {
    it('should reject binding an Asset from a different project', () => {
      insertAsset(db, { id: 'asset-2', projectId: 'proj-2', mimeType: 'image/png' });

      expect(() =>
        service.bindExistingAssetAsBackground({
          projectId: 'proj-1',
          worldMapId: 'wm-1',
          assetId: 'asset-2',
        }),
      ).toThrow(HairuiboError);

      try {
        service.bindExistingAssetAsBackground({
          projectId: 'proj-1',
          worldMapId: 'wm-1',
          assetId: 'asset-2',
        });
      } catch (e) {
        expect((e as HairuiboError).code).toBe(
          WORLD_MAP_ERROR_CODES.WORLD_MAP_2D_IMPORT_ASSET_CROSS_PROJECT,
        );
      }
    });

    it('should reject adding a reference Asset from a different project', () => {
      insertAsset(db, { id: 'asset-2', projectId: 'proj-2', mimeType: 'image/png' });

      expect(() =>
        service.addReferenceAsset({
          projectId: 'proj-1',
          worldMapId: 'wm-1',
          assetId: 'asset-2',
        }),
      ).toThrow(HairuiboError);
    });

    it('should reject binding to a WorldMap from a different project', () => {
      insertAsset(db, { id: 'asset-1', projectId: 'proj-1', mimeType: 'image/png' });

      expect(() =>
        service.bindExistingAssetAsBackground({
          projectId: 'proj-1',
          worldMapId: 'wm-2', // belongs to proj-2
          assetId: 'asset-1',
        }),
      ).toThrow(HairuiboError);
    });

    it('should reject deleted Asset', () => {
      insertAsset(db, {
        id: 'asset-deleted',
        projectId: 'proj-1',
        mimeType: 'image/png',
        deletedAt: '2026-01-01T00:00:00Z',
      });

      expect(() =>
        service.bindExistingAssetAsBackground({
          projectId: 'proj-1',
          worldMapId: 'wm-1',
          assetId: 'asset-deleted',
        }),
      ).toThrow(HairuiboError);
    });
  });

  // ---- H. Delete/Lifecycle Integrity ----

  describe('H. Delete/Lifecycle Integrity', () => {
    it('should not create orphan references — Asset deletion is independent', () => {
      insertAsset(db, { id: 'asset-bg', projectId: 'proj-1', mimeType: 'image/png' });

      service.bindExistingAssetAsBackground({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-bg',
      });

      // Simulate Asset deletion (soft-delete)
      db.prepare(`UPDATE t_asset SET deleted_at = ? WHERE id = ?`).run(
        '2026-01-01T00:00:00Z',
        'asset-bg',
      );

      // The reference still exists (no cascade delete at DB level)
      const bg = service.getBackgroundAsset('wm-1', 'proj-1');
      expect(bg).not.toBeNull();
      expect(bg!.assetId).toBe('asset-bg');
    });

    it('unbinding background should not affect reference assets', () => {
      insertAsset(db, { id: 'asset-bg', projectId: 'proj-1', mimeType: 'image/png' });
      insertAsset(db, { id: 'asset-ref1', projectId: 'proj-1', mimeType: 'image/jpeg' });

      service.bindExistingAssetAsBackground({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-bg',
      });

      service.addReferenceAsset({ projectId: 'proj-1', worldMapId: 'wm-1', assetId: 'asset-ref1' });

      service.unbindBackground('wm-1', 'proj-1');

      // Reference should still exist
      const refs = service.listReferenceAssets('wm-1', 'proj-1');
      expect(refs).toHaveLength(1);
      expect(refs[0]!.assetId).toBe('asset-ref1');
    });

    it('removing a reference should not affect background', () => {
      insertAsset(db, { id: 'asset-bg', projectId: 'proj-1', mimeType: 'image/png' });
      insertAsset(db, { id: 'asset-ref1', projectId: 'proj-1', mimeType: 'image/jpeg' });

      service.bindExistingAssetAsBackground({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-bg',
      });

      const ref = service.addReferenceAsset({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-ref1',
      });

      service.removeReferenceAsset(ref.referenceId, 'proj-1');

      // Background should still exist
      const bg = service.getBackgroundAsset('wm-1', 'proj-1');
      expect(bg).not.toBeNull();
      expect(bg!.assetId).toBe('asset-bg');
    });

    it('should store context with importSource and imageDimensions', () => {
      insertAsset(db, {
        id: 'asset-1',
        projectId: 'proj-1',
        mimeType: 'image/png',
        width: 3840,
        height: 2160,
      });

      const binding = service.bindExistingAssetAsBackground({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-1',
        importSource: { sourceType: 'FILE_2D', format: 'png', label: 'Floor plan v2' },
      });

      expect(binding.context).not.toBeNull();
      const ctx = binding.context as Record<string, unknown>;
      expect(ctx['importSource']).toEqual({
        sourceType: 'FILE_2D',
        format: 'png',
        label: 'Floor plan v2',
      });
      expect(ctx['imageDimensions']).toEqual({ width: 3840, height: 2160 });
    });

    it('should return null context when no importSource and no dimensions', () => {
      // Insert asset directly with NULL dimensions (insertAsset helper has defaults)
      db.prepare(
        `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256, width, height)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`,
      ).run(
        'asset-nodim',
        'proj-1',
        'image',
        'No Dim Asset',
        'image/png',
        '/assets/nodim.png',
        512,
        'hash-nodim',
      );

      const binding = service.addReferenceAsset({
        projectId: 'proj-1',
        worldMapId: 'wm-1',
        assetId: 'asset-nodim',
      });

      expect(binding.context).toBeNull();
    });
  });
});
