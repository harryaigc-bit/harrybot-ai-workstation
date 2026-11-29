/**
 * Location Project Lifecycle Contributor Tests
 *
 * M08-A34 — Tests for Clone, Backup, Restore, Export, Import contributors.
 * All contributors implement Project-core Contributor interfaces.
 *
 * Clone flow: contributeClone → remapProjectReferences → validateClone
 * Backup flow: contributeBackup (writes manifest to stagingDir) → validateBackup
 * Restore flow: contributeRestore → validateRestore
 * Export flow: contributeExport (writes manifest to stagingDir) → validateExport
 * Import flow: contributeImport (remaps IDs) → validateImport
 *
 * Cross-domain: t_story_scene.location_id remap tested in Clone and Import
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import {
  createLocationTables,
  createProjectTable,
  insertTestProject,
  insertTestLocation,
  insertTestEnvState,
  insertTestAnchor,
  insertTestPreset,
  insertTestScene,
  insertTestStoryStructure,
} from '../test-helpers/location-schema';
import {
  LocationCloneContributor,
  LocationBackupContributor,
  LocationRestoreContributor,
  LocationImportContributor,
  verifyLocationForeignKeyIntegrity,
  registerLocationContributors,
} from '../location-project-lifecycle-contributor';
import type { LocationInventoryManifest } from '../location-project-lifecycle-contributor';
import type {
  ProjectCloneContributor,
  ProjectBackupContributor,
  ProjectRestoreContributor,
  ProjectExportContributor,
  ProjectImportContributor,
} from '@hairuibo/project-core';

// Helper: create a target database with location tables
function createTargetDatabase(targetProjectId: string): BetterSqlite3Database {
  const targetDb = createTestDatabase();
  createProjectTable(targetDb);
  createLocationTables(targetDb);
  insertTestProject(targetDb, targetProjectId);
  // Disable FK constraints for unit tests
  targetDb.exec('PRAGMA foreign_keys = OFF');
  return targetDb;
}

// Helper: create a temp staging directory (auto-cleaned in afterEach if tracked)
let stagingDirs: string[] = [];
function createStagingDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'loc-lifecycle-test-'));
  stagingDirs.push(dir);
  return dir;
}

describe('Location Lifecycle Contributors', () => {
  let db: BetterSqlite3Database;
  const projectId = 'proj-test-1';

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    createProjectTable(db);
    createLocationTables(db);
    insertTestProject(db, projectId);
    // Disable FK constraints for unit tests — FK constraints are tested
    // by verifyLocationForeignKeyIntegrity using PRAGMA foreign_key_check
    db.exec('PRAGMA foreign_keys = OFF');
    stagingDirs = [];
  });

  afterEach(() => {
    db.close();
    // Clean up staging directories
    for (const dir of stagingDirs) {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // ignore cleanup errors
      }
    }
    stagingDirs = [];
  });

  // ============================================================
  // LocationCloneContributor
  // ============================================================

  describe('LocationCloneContributor', () => {
    it('should have name "location-clone"', () => {
      const contributor = new LocationCloneContributor();
      expect(contributor.name).toBe('location-clone');
    });

    it('contributeClone should be a no-op (locations have no soft-delete)', async () => {
      const contributor = new LocationCloneContributor();
      // Should not throw
      await contributor.contributeClone(projectId, '/src', 'proj-new', '/tgt', db as any);
    });

    it('remapProjectReferences should remap project_id in all location tables', async () => {
      const targetProjectId = 'proj-new-clone';
      // Create target DB with new project
      const targetDb = createTargetDatabase(targetProjectId);
      try {
        // Copy source data to target DB (simulating verbatim copy)
        insertTestLocation(targetDb, projectId, 'loc-1', 'Living Room');
        insertTestEnvState(targetDb, projectId, 'env-1', 'loc-1', 'Sunny');
        insertTestAnchor(targetDb, projectId, 'anchor-1', 'loc-1', 'Door');
        insertTestPreset(targetDb, projectId, 'preset-1', 'loc-1', 'Default');

        const contributor = new LocationCloneContributor();
        await contributor.remapProjectReferences(projectId, targetProjectId, targetDb as any);

        // After remap, entity IDs are regenerated so old IDs no longer exist.
        // Verify project_id was remapped by counting records with target project_id.
        // All 4 tables should have exactly 1 record each with the new project_id.
        const locCount = (
          targetDb
            .prepare(`SELECT COUNT(*) as count FROM t_location WHERE project_id = ?`)
            .get(targetProjectId) as { count: number }
        ).count;
        expect(locCount).toBe(1);

        const envCount = (
          targetDb
            .prepare(`SELECT COUNT(*) as count FROM t_scene_environment_state WHERE project_id = ?`)
            .get(targetProjectId) as { count: number }
        ).count;
        expect(envCount).toBe(1);

        const anchorCount = (
          targetDb
            .prepare(`SELECT COUNT(*) as count FROM t_spatial_anchor WHERE project_id = ?`)
            .get(targetProjectId) as { count: number }
        ).count;
        expect(anchorCount).toBe(1);

        const presetCount = (
          targetDb
            .prepare(`SELECT COUNT(*) as count FROM t_blocking_preset WHERE project_id = ?`)
            .get(targetProjectId) as { count: number }
        ).count;
        expect(presetCount).toBe(1);

        // Verify no records remain with the old source project_id
        const oldLocCount = (
          targetDb
            .prepare(`SELECT COUNT(*) as count FROM t_location WHERE project_id = ?`)
            .get(projectId) as { count: number }
        ).count;
        expect(oldLocCount).toBe(0);
      } finally {
        targetDb.close();
      }
    });

    it('remapProjectReferences should generate new UUIDs for all location entities', async () => {
      const targetProjectId = 'proj-new-clone';
      const targetDb = createTargetDatabase(targetProjectId);
      try {
        insertTestLocation(targetDb, projectId, 'loc-1', 'Living Room');
        insertTestEnvState(targetDb, projectId, 'env-1', 'loc-1', 'Sunny');
        insertTestAnchor(targetDb, projectId, 'anchor-1', 'loc-1', 'Door');
        insertTestPreset(targetDb, projectId, 'preset-1', 'loc-1', 'Default');

        const contributor = new LocationCloneContributor();
        await contributor.remapProjectReferences(projectId, targetProjectId, targetDb as any);

        // Old IDs should no longer exist
        const oldLoc = targetDb.prepare(`SELECT id FROM t_location WHERE id = ?`).get('loc-1');
        expect(oldLoc).toBeUndefined();

        const oldEnv = targetDb
          .prepare(`SELECT id FROM t_scene_environment_state WHERE id = ?`)
          .get('env-1');
        expect(oldEnv).toBeUndefined();

        const oldAnchor = targetDb
          .prepare(`SELECT id FROM t_spatial_anchor WHERE id = ?`)
          .get('anchor-1');
        expect(oldAnchor).toBeUndefined();

        const oldPreset = targetDb
          .prepare(`SELECT id FROM t_blocking_preset WHERE id = ?`)
          .get('preset-1');
        expect(oldPreset).toBeUndefined();

        // New IDs should exist (count = 1 for each)
        const locCount = (
          targetDb
            .prepare(`SELECT COUNT(*) as count FROM t_location WHERE project_id = ?`)
            .get(targetProjectId) as { count: number }
        ).count;
        expect(locCount).toBe(1);

        const envCount = (
          targetDb
            .prepare(`SELECT COUNT(*) as count FROM t_scene_environment_state WHERE project_id = ?`)
            .get(targetProjectId) as { count: number }
        ).count;
        expect(envCount).toBe(1);

        const anchorCount = (
          targetDb
            .prepare(`SELECT COUNT(*) as count FROM t_spatial_anchor WHERE project_id = ?`)
            .get(targetProjectId) as { count: number }
        ).count;
        expect(anchorCount).toBe(1);

        const presetCount = (
          targetDb
            .prepare(`SELECT COUNT(*) as count FROM t_blocking_preset WHERE project_id = ?`)
            .get(targetProjectId) as { count: number }
        ).count;
        expect(presetCount).toBe(1);
      } finally {
        targetDb.close();
      }
    });

    it('remapProjectReferences should remap t_story_scene.location_id cross-reference', async () => {
      const targetProjectId = 'proj-new-clone';
      const targetDb = createTargetDatabase(targetProjectId);
      try {
        insertTestLocation(targetDb, projectId, 'loc-1', 'Living Room');
        insertTestStoryStructure(targetDb, projectId, 'story-1', 'act-1', 'seq-1');
        insertTestScene(targetDb, projectId, 'scene-1', 'seq-1', 'loc-1', 'Scene in Living Room');

        const contributor = new LocationCloneContributor();
        await contributor.remapProjectReferences(projectId, targetProjectId, targetDb as any);

        // The scene should now reference the NEW location ID
        const scene = targetDb
          .prepare(`SELECT location_id FROM t_story_scene WHERE id = ?`)
          .get('scene-1') as { location_id: string | null } | undefined;

        // location_id should NOT be the old 'loc-1' anymore
        expect(scene?.location_id).not.toBe('loc-1');
        // location_id should reference an existing location in the target project
        expect(scene?.location_id).not.toBeNull();

        const newLoc = targetDb
          .prepare(`SELECT id FROM t_location WHERE id = ?`)
          .get(scene!.location_id) as { id: string } | undefined;
        expect(newLoc).toBeDefined();
      } finally {
        targetDb.close();
      }
    });

    it('validateClone should return true for valid cloned data', async () => {
      const targetProjectId = 'proj-new-clone';
      const targetDb = createTargetDatabase(targetProjectId);
      try {
        insertTestLocation(targetDb, targetProjectId, 'loc-new-1', 'Living Room');
        insertTestEnvState(targetDb, targetProjectId, 'env-new-1', 'loc-new-1', 'Sunny');
        insertTestAnchor(targetDb, targetProjectId, 'anchor-new-1', 'loc-new-1', 'Door');
        insertTestPreset(targetDb, targetProjectId, 'preset-new-1', 'loc-new-1', 'Default');

        const contributor = new LocationCloneContributor();
        const result = await contributor.validateClone(targetProjectId, '/tgt', targetDb as any);
        expect(result).toBe(true);
      } finally {
        targetDb.close();
      }
    });
  });

  // ============================================================
  // LocationBackupContributor
  // ============================================================

  describe('LocationBackupContributor', () => {
    it('should have name "location-backup"', () => {
      const contributor = new LocationBackupContributor();
      expect(contributor.name).toBe('location-backup');
    });

    it('contributeBackup should write location-inventory.json manifest', async () => {
      insertTestLocation(db, projectId, 'loc-1', 'Living Room');
      insertTestEnvState(db, projectId, 'env-1', 'loc-1', 'Sunny');
      insertTestAnchor(db, projectId, 'anchor-1', 'loc-1', 'Door');
      insertTestPreset(db, projectId, 'preset-1', 'loc-1', 'Default');

      const stagingDir = createStagingDir();
      const contributor = new LocationBackupContributor();
      await contributor.contributeBackup(projectId, '/root', stagingDir, db as any);

      const manifestPath = join(stagingDir, 'location-inventory.json');
      expect(existsSync(manifestPath)).toBe(true);

      const manifest: LocationInventoryManifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
      expect(manifest.version).toBe('1.0.0');
      expect(manifest.projectId).toBe(projectId);
      expect(manifest.purpose).toBe('BACKUP');
      expect(manifest.locationCount).toBe(1);
      expect(manifest.environmentStateCount).toBe(1);
      expect(manifest.spatialAnchorCount).toBe(1);
      expect(manifest.blockingPresetCount).toBe(1);
    });

    it('validateBackup should return true for valid manifest', async () => {
      const stagingDir = createStagingDir();
      const manifest = {
        version: '1.0.0',
        projectId,
        exportedAt: new Date().toISOString(),
        purpose: 'BACKUP',
        locationCount: 1,
        environmentStateCount: 1,
        spatialAnchorCount: 1,
        blockingPresetCount: 1,
        sceneLocationRefCount: 0,
      };
      const { writeFileSync: wf } = await import('node:fs');
      wf(join(stagingDir, 'location-inventory.json'), JSON.stringify(manifest));

      const contributor = new LocationBackupContributor();
      const result = await contributor.validateBackup(projectId, stagingDir);
      expect(result).toBe(true);
    });

    it('validateBackup should return false when manifest is missing', async () => {
      const stagingDir = createStagingDir();
      const contributor = new LocationBackupContributor();
      const result = await contributor.validateBackup(projectId, stagingDir);
      expect(result).toBe(false);
    });
  });

  // ============================================================
  // LocationRestoreContributor
  // ============================================================

  describe('LocationRestoreContributor', () => {
    it('should have name "location-restore"', () => {
      const contributor = new LocationRestoreContributor();
      expect(contributor.name).toBe('location-restore');
    });

    it('contributeRestore should verify location data exists', async () => {
      insertTestLocation(db, projectId, 'loc-1', 'Living Room');
      const contributor = new LocationRestoreContributor();
      // Should not throw
      await contributor.contributeRestore(projectId, '/root', '/staging', db as any);
    });

    it('validateRestore should return true for valid data', async () => {
      insertTestLocation(db, projectId, 'loc-1', 'Living Room');
      insertTestEnvState(db, projectId, 'env-1', 'loc-1', 'Sunny');
      const contributor = new LocationRestoreContributor();
      const result = await contributor.validateRestore(projectId, '/root', db as any);
      expect(result).toBe(true);
    });
  });

  // ============================================================
  // LocationImportContributor
  // ============================================================

  describe('LocationImportContributor', () => {
    it('should have name "location-import"', () => {
      const contributor = new LocationImportContributor();
      expect(contributor.name).toBe('location-import');
    });

    it('contributeImport should remap project_id in all location tables', async () => {
      const newProjectId = 'proj-new-import';
      // Insert new project (simulating what import service does)
      insertTestProject(db, newProjectId);
      // Insert location data with original project ID
      insertTestLocation(db, projectId, 'loc-1', 'Living Room');
      insertTestEnvState(db, projectId, 'env-1', 'loc-1', 'Sunny');
      insertTestAnchor(db, projectId, 'anchor-1', 'loc-1', 'Door');
      insertTestPreset(db, projectId, 'preset-1', 'loc-1', 'Default');

      const contributor = new LocationImportContributor();
      await contributor.contributeImport(projectId, newProjectId, '/root', db as any);

      // After import, IDs are remapped so old IDs no longer exist
      // But project_id should be remapped for all records
      const locCount = (
        db
          .prepare(`SELECT COUNT(*) as count FROM t_location WHERE project_id = ?`)
          .get(newProjectId) as { count: number }
      ).count;
      expect(locCount).toBe(1);
    });

    it('contributeImport should generate new UUIDs for all location entities', async () => {
      const newProjectId = 'proj-new-import';
      // Insert new project (simulating what import service does)
      insertTestProject(db, newProjectId);
      insertTestLocation(db, projectId, 'loc-1', 'Living Room');
      insertTestEnvState(db, projectId, 'env-1', 'loc-1', 'Sunny');

      const contributor = new LocationImportContributor();
      await contributor.contributeImport(projectId, newProjectId, '/root', db as any);

      // Old IDs should no longer exist
      const oldLoc = db.prepare(`SELECT id FROM t_location WHERE id = ?`).get('loc-1');
      expect(oldLoc).toBeUndefined();

      // New data should exist under new project ID
      const newLocCount = (
        db
          .prepare(`SELECT COUNT(*) as count FROM t_location WHERE project_id = ?`)
          .get(newProjectId) as { count: number }
      ).count;
      expect(newLocCount).toBe(1);
    });

    it('contributeImport should remap t_story_scene.location_id cross-reference', async () => {
      const newProjectId = 'proj-new-import';
      // Insert new project (simulating what import service does)
      insertTestProject(db, newProjectId);
      insertTestLocation(db, projectId, 'loc-1', 'Living Room');
      insertTestStoryStructure(db, projectId, 'story-1', 'act-1', 'seq-1');
      insertTestScene(db, projectId, 'scene-1', 'seq-1', 'loc-1', 'Scene in Living Room');

      const contributor = new LocationImportContributor();
      await contributor.contributeImport(projectId, newProjectId, '/root', db as any);

      // Scene should reference new location ID
      const scene = db
        .prepare(`SELECT location_id FROM t_story_scene WHERE id = ?`)
        .get('scene-1') as { location_id: string | null } | undefined;

      // location_id should NOT be the old 'loc-1'
      expect(scene?.location_id).not.toBe('loc-1');
      // location_id should reference a valid location
      expect(scene?.location_id).not.toBeNull();
    });

    it('validateImport should return true for valid imported data', async () => {
      const newProjectId = 'proj-new-import';
      // Simulate already-imported data with new project
      insertTestProject(db, newProjectId);
      insertTestLocation(db, newProjectId, 'loc-new-1', 'Living Room');
      insertTestEnvState(db, newProjectId, 'env-new-1', 'loc-new-1', 'Sunny');

      const contributor = new LocationImportContributor();
      const result = await contributor.validateImport(newProjectId, '/root', db as any);
      expect(result).toBe(true);
    });
  });

  // ============================================================
  // verifyLocationForeignKeyIntegrity
  // ============================================================

  describe('verifyLocationForeignKeyIntegrity', () => {
    it('should not throw when FK integrity is valid', () => {
      insertTestLocation(db, projectId, 'loc-1', 'Living Room');
      insertTestEnvState(db, projectId, 'env-1', 'loc-1', 'Sunny');

      expect(() => verifyLocationForeignKeyIntegrity(db as any, 'test')).not.toThrow();
    });

    it('should throw when FK integrity is violated', () => {
      // Insert env state with non-existent location_id (FK violation)
      // FK is already OFF in beforeEach, so we can insert the orphan data
      db.prepare(
        `INSERT INTO t_scene_environment_state (id, project_id, location_id, name) VALUES (?, ?, ?, ?)`,
      ).run('env-orphan', projectId, 'loc-nonexistent', 'Orphan Env');
      // Re-enable FK for the integrity check
      db.exec('PRAGMA foreign_keys = ON');

      expect(() => verifyLocationForeignKeyIntegrity(db as any, 'test')).toThrow(
        /FK integrity check failed/,
      );
    });
  });

  // ============================================================
  // registerLocationContributors
  // ============================================================

  describe('registerLocationContributors()', () => {
    it('should register all 5 contributors', () => {
      const registered: { type: string; name: string }[] = [];

      const mockDuplicate = {
        registerCloneContributor: (c: ProjectCloneContributor) =>
          registered.push({ type: 'clone', name: c.name }),
      };
      const mockBackup = {
        registerBackupContributor: (c: ProjectBackupContributor) =>
          registered.push({ type: 'backup', name: c.name }),
      };
      const mockRestore = {
        registerRestoreContributor: (c: ProjectRestoreContributor) =>
          registered.push({ type: 'restore', name: c.name }),
      };
      const mockExport = {
        registerExportContributor: (c: ProjectExportContributor) =>
          registered.push({ type: 'export', name: c.name }),
      };
      const mockImport = {
        registerImportContributor: (c: ProjectImportContributor) =>
          registered.push({ type: 'import', name: c.name }),
      };

      registerLocationContributors(mockDuplicate, mockBackup, mockRestore, mockExport, mockImport);

      expect(registered).toHaveLength(5);
      expect(registered.map((r) => r.type)).toEqual([
        'clone',
        'backup',
        'restore',
        'export',
        'import',
      ]);
      expect(registered.map((r) => r.name)).toEqual([
        'location-clone',
        'location-backup',
        'location-restore',
        'location-export',
        'location-import',
      ]);
    });
  });

  // ============================================================
  // Cross-domain: t_story_scene.location_id with NULL
  // ============================================================

  describe('Cross-domain: t_story_scene.location_id NULL handling', () => {
    it('should not fail when scenes have NULL location_id', async () => {
      const targetProjectId = 'proj-new-clone';
      const targetDb = createTargetDatabase(targetProjectId);
      try {
        insertTestLocation(targetDb, projectId, 'loc-1', 'Living Room');
        insertTestStoryStructure(targetDb, projectId, 'story-1', 'act-1', 'seq-1');
        insertTestScene(targetDb, projectId, 'scene-1', 'seq-1', null, 'Scene without location');
        insertTestScene(targetDb, projectId, 'scene-2', 'seq-1', 'loc-1', 'Scene with location');

        const contributor = new LocationCloneContributor();
        await contributor.remapProjectReferences(projectId, targetProjectId, targetDb as any);

        // Scene without location should still have NULL location_id
        const sceneWithout = targetDb
          .prepare(`SELECT location_id FROM t_story_scene WHERE id = ?`)
          .get('scene-1') as { location_id: string | null } | undefined;
        expect(sceneWithout?.location_id).toBeNull();

        // Scene with location should have remapped location_id
        const sceneWith = targetDb
          .prepare(`SELECT location_id FROM t_story_scene WHERE id = ?`)
          .get('scene-2') as { location_id: string | null } | undefined;
        expect(sceneWith?.location_id).not.toBe('loc-1');
        expect(sceneWith?.location_id).not.toBeNull();
      } finally {
        targetDb.close();
      }
    });
  });

  // ============================================================
  // Multiple locations with children
  // ============================================================

  describe('Multiple locations with children', () => {
    it('should correctly remap all location entities and their children', async () => {
      const targetProjectId = 'proj-new-clone';
      const targetDb = createTargetDatabase(targetProjectId);
      try {
        // Location 1 with children
        insertTestLocation(targetDb, projectId, 'loc-1', 'Living Room');
        insertTestEnvState(targetDb, projectId, 'env-1', 'loc-1', 'Sunny');
        insertTestAnchor(targetDb, projectId, 'anchor-1', 'loc-1', 'Door');
        insertTestPreset(targetDb, projectId, 'preset-1', 'loc-1', 'Default');
        // Location 2 with children
        insertTestLocation(targetDb, projectId, 'loc-2', 'Kitchen');
        insertTestEnvState(targetDb, projectId, 'env-2', 'loc-2', 'Night');
        insertTestAnchor(targetDb, projectId, 'anchor-2', 'loc-2', 'Window');
        insertTestPreset(targetDb, projectId, 'preset-2', 'loc-2', 'Kitchen Blocking');
        // Scene referencing location 1
        insertTestStoryStructure(targetDb, projectId, 'story-1', 'act-1', 'seq-1');
        insertTestScene(targetDb, projectId, 'scene-1', 'seq-1', 'loc-1', 'Living Room Scene');

        const contributor = new LocationCloneContributor();
        await contributor.remapProjectReferences(projectId, targetProjectId, targetDb as any);

        // Verify counts
        const locCount = (
          targetDb
            .prepare(`SELECT COUNT(*) as count FROM t_location WHERE project_id = ?`)
            .get(targetProjectId) as { count: number }
        ).count;
        expect(locCount).toBe(2);

        const envCount = (
          targetDb
            .prepare(`SELECT COUNT(*) as count FROM t_scene_environment_state WHERE project_id = ?`)
            .get(targetProjectId) as { count: number }
        ).count;
        expect(envCount).toBe(2);

        const anchorCount = (
          targetDb
            .prepare(`SELECT COUNT(*) as count FROM t_spatial_anchor WHERE project_id = ?`)
            .get(targetProjectId) as { count: number }
        ).count;
        expect(anchorCount).toBe(2);

        const presetCount = (
          targetDb
            .prepare(`SELECT COUNT(*) as count FROM t_blocking_preset WHERE project_id = ?`)
            .get(targetProjectId) as { count: number }
        ).count;
        expect(presetCount).toBe(2);

        // Verify all children reference valid locations
        const orphanEnv = (
          targetDb
            .prepare(
              `SELECT COUNT(*) as count FROM t_scene_environment_state WHERE project_id = ? AND location_id NOT IN (SELECT id FROM t_location)`,
            )
            .get(targetProjectId) as { count: number }
        ).count;
        expect(orphanEnv).toBe(0);

        const orphanAnchor = (
          targetDb
            .prepare(
              `SELECT COUNT(*) as count FROM t_spatial_anchor WHERE project_id = ? AND location_id NOT IN (SELECT id FROM t_location)`,
            )
            .get(targetProjectId) as { count: number }
        ).count;
        expect(orphanAnchor).toBe(0);

        const orphanPreset = (
          targetDb
            .prepare(
              `SELECT COUNT(*) as count FROM t_blocking_preset WHERE project_id = ? AND location_id NOT IN (SELECT id FROM t_location)`,
            )
            .get(targetProjectId) as { count: number }
        ).count;
        expect(orphanPreset).toBe(0);

        // Verify scene location reference was remapped
        const scene = targetDb
          .prepare(`SELECT location_id FROM t_story_scene WHERE id = ?`)
          .get('scene-1') as { location_id: string | null } | undefined;
        expect(scene?.location_id).not.toBe('loc-1');
        expect(scene?.location_id).not.toBeNull();
        // The remapped location_id should exist in t_location
        const refLoc = targetDb
          .prepare(`SELECT id FROM t_location WHERE id = ?`)
          .get(scene!.location_id) as { id: string } | undefined;
        expect(refLoc).toBeDefined();
      } finally {
        targetDb.close();
      }
    });
  });

  // ============================================================
  // Cross-domain: t_place.location_id (B09 Place/Landmark)
  // ============================================================

  describe('Cross-domain: t_place.location_id remap (B09)', () => {
    // Helper: create t_place table (B09 cross-domain table, owned by asset-core)
    function createPlaceTable(target: BetterSqlite3Database): void {
      target.exec(`
        CREATE TABLE IF NOT EXISTS t_place (
          id TEXT PRIMARY KEY NOT NULL,
          project_id TEXT NOT NULL,
          world_map_id TEXT NOT NULL,
          region_id TEXT,
          name TEXT NOT NULL,
          type TEXT NOT NULL DEFAULT 'CUSTOM',
          description TEXT,
          position_json TEXT,
          location_id TEXT,
          location_provenance TEXT,
          terrain_id TEXT,
          terrain_region_id TEXT,
          metadata TEXT,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          deleted_at TEXT
        );
      `);
    }

    it('Clone: should remap t_place.location_id cross-reference', async () => {
      const targetProjectId = 'proj-new-clone';
      const targetDb = createTargetDatabase(targetProjectId);
      try {
        createPlaceTable(targetDb);
        insertTestLocation(targetDb, projectId, 'loc-1', 'Castle');
        // Insert a place referencing the location
        targetDb
          .prepare(
            `INSERT INTO t_place (id, project_id, world_map_id, name, type, location_id, sort_order)
             VALUES (?, ?, 'wm-1', 'Throne Room', 'ROOM', ?, 1)`,
          )
          .run('place-1', projectId, 'loc-1');

        const contributor = new LocationCloneContributor();
        await contributor.remapProjectReferences(projectId, targetProjectId, targetDb as any);

        // The place should now reference the NEW location ID
        const place = targetDb
          .prepare(`SELECT location_id FROM t_place WHERE id = ?`)
          .get('place-1') as { location_id: string | null } | undefined;

        // location_id should NOT be the old 'loc-1' anymore
        expect(place?.location_id).not.toBe('loc-1');
        // location_id should reference an existing location in the target project
        expect(place?.location_id).not.toBeNull();

        const newLoc = targetDb
          .prepare(`SELECT id FROM t_location WHERE id = ?`)
          .get(place!.location_id) as { id: string } | undefined;
        expect(newLoc).toBeDefined();
      } finally {
        targetDb.close();
      }
    });

    it('Clone: should handle places with NULL location_id', async () => {
      const targetProjectId = 'proj-new-clone';
      const targetDb = createTargetDatabase(targetProjectId);
      try {
        createPlaceTable(targetDb);
        insertTestLocation(targetDb, projectId, 'loc-1', 'Castle');
        // Place without location reference
        targetDb
          .prepare(
            `INSERT INTO t_place (id, project_id, world_map_id, name, type, sort_order)
             VALUES (?, ?, 'wm-1', 'Forest Path', 'ROAD', 2)`,
          )
          .run('place-2', projectId);

        const contributor = new LocationCloneContributor();
        await contributor.remapProjectReferences(projectId, targetProjectId, targetDb as any);

        // Place without location should still have NULL location_id
        const place = targetDb
          .prepare(`SELECT location_id FROM t_place WHERE id = ?`)
          .get('place-2') as { location_id: string | null } | undefined;
        expect(place?.location_id).toBeNull();
      } finally {
        targetDb.close();
      }
    });

    it('Import: should remap t_place.location_id cross-reference', async () => {
      const newProjectId = 'proj-new-import';
      insertTestProject(db, newProjectId);
      createPlaceTable(db);
      insertTestLocation(db, projectId, 'loc-1', 'Castle');
      // Insert a place referencing the location
      db.prepare(
        `INSERT INTO t_place (id, project_id, world_map_id, name, type, location_id, sort_order)
           VALUES (?, ?, 'wm-1', 'Throne Room', 'ROOM', ?, 1)`,
      ).run('place-1', projectId, 'loc-1');

      const contributor = new LocationImportContributor();
      await contributor.contributeImport(projectId, newProjectId, '/root', db as any);

      // The place should now reference the NEW location ID
      const place = db.prepare(`SELECT location_id FROM t_place WHERE id = ?`).get('place-1') as
        { location_id: string | null } | undefined;

      // location_id should NOT be the old 'loc-1'
      expect(place?.location_id).not.toBe('loc-1');
      // location_id should reference a valid location
      expect(place?.location_id).not.toBeNull();
    });

    it('Import: should handle places with NULL location_id', async () => {
      const newProjectId = 'proj-new-import';
      insertTestProject(db, newProjectId);
      createPlaceTable(db);
      insertTestLocation(db, projectId, 'loc-1', 'Castle');
      // Place without location reference
      db.prepare(
        `INSERT INTO t_place (id, project_id, world_map_id, name, type, sort_order)
           VALUES (?, ?, 'wm-1', 'Forest Path', 'ROAD', 2)`,
      ).run('place-2', projectId);

      const contributor = new LocationImportContributor();
      await contributor.contributeImport(projectId, newProjectId, '/root', db as any);

      // Place without location should still have NULL location_id
      const place = db.prepare(`SELECT location_id FROM t_place WHERE id = ?`).get('place-2') as
        { location_id: string | null } | undefined;
      expect(place?.location_id).toBeNull();
    });

    it('Clone: should not fail when t_place table does not exist', async () => {
      const targetProjectId = 'proj-new-clone';
      const targetDb = createTargetDatabase(targetProjectId);
      try {
        // No t_place table — simulates pre-B09 migration
        insertTestLocation(targetDb, projectId, 'loc-1', 'Castle');

        const contributor = new LocationCloneContributor();
        // Should not throw
        await contributor.remapProjectReferences(projectId, targetProjectId, targetDb as any);
      } finally {
        targetDb.close();
      }
    });
  });
});
