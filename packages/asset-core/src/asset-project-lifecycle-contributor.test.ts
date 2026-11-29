/**
 * Asset Project Lifecycle Contributors Tests (M04-24~28)
 *
 * Tests for AssetCloneContributor, AssetBackupContributor,
 * AssetRestoreContributor, AssetExportContributor, AssetImportContributor,
 * and Relocate/Delete integration helpers.
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';

import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import { createAssetTables } from './test-helpers/asset-schema';

import {
  AssetCloneContributor,
  AssetBackupContributor,
  AssetRestoreContributor,
  AssetExportContributor,
  AssetImportContributor,
  verifyAssetHealthAfterRelocate,
  verifyAssetPreDelete,
  verifyForeignKeyIntegrity,
} from './asset-project-lifecycle-contributor';

// ---- Test Helpers ----

let db: BetterSqlite3Database;
let testDir: string;

function setupTestDb(): void {
  db = createTestDatabase();
  createAssetTables(db);
}

function cleanupTestDir(): void {
  if (testDir && existsSync(testDir)) {
    rmSync(testDir, { recursive: true, force: true });
  }
}

/** Insert a test asset with all related data */
function insertTestAsset(
  projectId: string,
  assetId: string,
  options?: {
    lifecycleState?: string;
    healthState?: string;
    storagePath?: string;
    currentVersionId?: string;
    previousVersionId?: string;
  },
): void {
  const state = options?.lifecycleState ?? 'ACTIVE';
  const health = options?.healthState ?? 'HEALTHY';
  const path = options?.storagePath ?? `assets/${assetId}.png`;

  db.prepare(
    `
    INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256, lifecycle_state, health_state, current_version_id, previous_version_id, created_at, updated_at)
    VALUES (?, ?, 'image', ?, 'image/png', ?, 1024, 'abc123', ?, ?, ?, ?, datetime('now'), datetime('now'))
  `,
  ).run(
    assetId,
    projectId,
    `Asset ${assetId.slice(0, 8)}`,
    path,
    state,
    health,
    options?.currentVersionId ?? null,
    options?.previousVersionId ?? null,
  );
}

function insertTestVersion(versionId: string, assetId: string, versionNumber: number): void {
  db.prepare(
    `
    INSERT INTO t_asset_version (id, asset_id, version_number, storage_path, hash_sha256, size_bytes, mime_type, created_by_operation, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'image/png', 'IMPORT', datetime('now'))
  `,
  ).run(versionId, assetId, versionNumber, `assets/v${versionId}.png`, `hash-${versionId}`, 1024);
}

function insertTestReference(
  refId: string,
  projectId: string,
  assetId: string,
  targetType: string,
  targetId: string,
): void {
  db.prepare(
    `
    INSERT INTO t_asset_reference (id, project_id, asset_id, domain_type, target_type, target_id, role, created_at, updated_at)
    VALUES (?, ?, ?, 'story', ?, ?, 'primary', datetime('now'), datetime('now'))
  `,
  ).run(refId, projectId, assetId, targetType, targetId);
}

function insertTestTag(tagId: string, assetId: string, namespace: string, name: string): void {
  db.prepare(
    `
    INSERT INTO t_asset_tag (id, asset_id, namespace, name, created_at)
    VALUES (?, ?, ?, ?, datetime('now'))
  `,
  ).run(tagId, assetId, namespace, name);
}

function insertTestProvenance(
  provId: string,
  assetId: string,
  projectId: string,
  sourceAssetIds?: string,
): void {
  db.prepare(
    `
    INSERT INTO t_generation_provenance (id, asset_id, project_id, generation_type, source_asset_ids, created_at)
    VALUES (?, ?, ?, 'text2img', ?, datetime('now'))
  `,
  ).run(provId, assetId, projectId, sourceAssetIds ?? null);
}

function insertTestLink(linkId: string, projectId: string, localAssetId: string): void {
  db.prepare(
    `
    INSERT INTO t_asset_link (id, project_id, local_asset_id, external_scope, external_entity_type, external_entity_id, relationship_type, link_state, created_at, updated_at)
    VALUES (?, ?, ?, 'minimax', 'model', 'ext-123', 'sync', 'LINKED', datetime('now'), datetime('now'))
  `,
  ).run(linkId, projectId, localAssetId);
}

function insertTestTempResult(tempId: string, projectId: string): void {
  db.prepare(
    `
    INSERT INTO t_temporary_asset_result (id, project_id, temp_path, type, status, expires_at, created_at, updated_at)
    VALUES (?, ?, 'temp/test.png', 'image', 'ACTIVE', datetime('now', '+1 hour'), datetime('now'), datetime('now'))
  `,
  ).run(tempId, projectId);
}

/** Create a minimal t_project table for tests that need it */
function createProjectTable(db: BetterSqlite3Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS t_project (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'film',
      storage_path TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

// ============================================================
// M04-24: AssetCloneContributor
// ============================================================

describe('AssetCloneContributor', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    setupTestDb();
    testDir = mkdtempSync(join(tmpdir(), 'asset-clone-'));
  });

  afterEach(() => {
    try {
      (db as unknown as { close: () => void }).close();
    } catch {
      /* best-effort */
    }
    cleanupTestDir();
  });

  it('should have name "asset-clone"', () => {
    const contributor = new AssetCloneContributor();
    expect(contributor.name).toBe('asset-clone');
  });

  it('should delete RECYCLED assets during contributeClone', async () => {
    const projectId = randomUUID();
    const activeId = randomUUID();
    const recycledId = randomUUID();

    insertTestAsset(projectId, activeId, { lifecycleState: 'ACTIVE' });
    insertTestAsset(projectId, recycledId, { lifecycleState: 'RECYCLED' });

    const contributor = new AssetCloneContributor();
    await contributor.contributeClone(
      projectId,
      testDir,
      randomUUID(),
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );

    const remaining = db
      .prepare(`SELECT id, lifecycle_state FROM t_asset WHERE project_id = ?`)
      .all(projectId) as Array<{ id: string; lifecycle_state: string }>;
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!['id']).toBe(activeId);
  });

  it('should delete PURGED assets during contributeClone', async () => {
    const projectId = randomUUID();
    const activeId = randomUUID();
    const purgedId = randomUUID();

    insertTestAsset(projectId, activeId, { lifecycleState: 'ACTIVE' });
    insertTestAsset(projectId, purgedId, { lifecycleState: 'PURGED' });

    const contributor = new AssetCloneContributor();
    await contributor.contributeClone(
      projectId,
      testDir,
      randomUUID(),
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );

    const remaining = db
      .prepare(`SELECT id FROM t_asset WHERE project_id = ?`)
      .all(projectId) as Array<{ id: string }>;
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!['id']).toBe(activeId);
  });

  it('should delete temporary asset results during contributeClone', async () => {
    const projectId = randomUUID();
    const tempId = randomUUID();

    insertTestTempResult(tempId, projectId);

    const contributor = new AssetCloneContributor();
    await contributor.contributeClone(
      projectId,
      testDir,
      randomUUID(),
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );

    const remaining = db
      .prepare(`SELECT id FROM t_temporary_asset_result WHERE project_id = ?`)
      .all(projectId);
    expect(remaining).toHaveLength(0);
  });

  it('should remap projectId during remapProjectReferences', async () => {
    const sourceProjectId = randomUUID();
    const targetProjectId = randomUUID();
    const assetId = randomUUID();

    insertTestAsset(sourceProjectId, assetId);

    const contributor = new AssetCloneContributor();
    await contributor.remapProjectReferences(
      sourceProjectId,
      targetProjectId,
      db as unknown as import('better-sqlite3').Database,
    );

    // After remapProjectReferences, all entity IDs are remapped too
    // So query by targetProjectId instead of original assetId
    const assets = db
      .prepare(`SELECT project_id FROM t_asset WHERE project_id = ?`)
      .all(targetProjectId) as Array<{ project_id: string }>;
    expect(assets.length).toBe(1);
    expect(assets[0]!['project_id']).toBe(targetProjectId);
  });

  it('should generate new UUIDs for all asset entities during remapProjectReferences', async () => {
    const projectId = randomUUID();
    const assetId = randomUUID();
    const versionId = randomUUID();
    const tagId = randomUUID();
    const refId = randomUUID();
    const provId = randomUUID();
    const linkId = randomUUID();

    insertTestAsset(projectId, assetId, { currentVersionId: versionId });
    insertTestVersion(versionId, assetId, 1);
    insertTestTag(tagId, assetId, 'default', 'important');
    insertTestReference(refId, projectId, assetId, 'shot', randomUUID());
    insertTestProvenance(provId, assetId, projectId);
    insertTestLink(linkId, projectId, assetId);

    const contributor = new AssetCloneContributor();
    await contributor.remapProjectReferences(
      projectId,
      randomUUID(),
      db as unknown as import('better-sqlite3').Database,
    );

    // All entities should have new IDs (different from original)
    const assets = db.prepare(`SELECT id FROM t_asset`).all() as Array<{ id: string }>;
    expect(assets.length).toBe(1);
    expect(assets[0]!['id']).not.toBe(assetId);

    const versions = db.prepare(`SELECT id, asset_id FROM t_asset_version`).all() as Array<{
      id: string;
      asset_id: string;
    }>;
    expect(versions.length).toBe(1);
    expect(versions[0]!['id']).not.toBe(versionId);
    expect(versions[0]!['asset_id']).toBe(assets[0]!['id']);

    const tags = db.prepare(`SELECT id, asset_id FROM t_asset_tag`).all() as Array<{
      id: string;
      asset_id: string;
    }>;
    expect(tags.length).toBe(1);
    expect(tags[0]!['id']).not.toBe(tagId);
    expect(tags[0]!['asset_id']).toBe(assets[0]!['id']);

    const refs = db.prepare(`SELECT id, asset_id FROM t_asset_reference`).all() as Array<{
      id: string;
      asset_id: string;
    }>;
    expect(refs.length).toBe(1);
    expect(refs[0]!['id']).not.toBe(refId);
    expect(refs[0]!['asset_id']).toBe(assets[0]!['id']);

    const provs = db.prepare(`SELECT id, asset_id FROM t_generation_provenance`).all() as Array<{
      id: string;
      asset_id: string;
    }>;
    expect(provs.length).toBe(1);
    expect(provs[0]!['id']).not.toBe(provId);
    expect(provs[0]!['asset_id']).toBe(assets[0]!['id']);

    const links = db.prepare(`SELECT id, local_asset_id FROM t_asset_link`).all() as Array<{
      id: string;
      local_asset_id: string;
    }>;
    expect(links.length).toBe(1);
    expect(links[0]!['id']).not.toBe(linkId);
    expect(links[0]!['local_asset_id']).toBe(assets[0]!['id']);
  });

  it('should remap source_asset_ids in provenance', async () => {
    const projectId = randomUUID();
    const assetId1 = randomUUID();
    const assetId2 = randomUUID();
    const provId = randomUUID();

    insertTestAsset(projectId, assetId1);
    insertTestAsset(projectId, assetId2);
    insertTestProvenance(provId, assetId2, projectId, assetId1);

    const contributor = new AssetCloneContributor();
    await contributor.remapProjectReferences(
      projectId,
      randomUUID(),
      db as unknown as import('better-sqlite3').Database,
    );

    // The provenance's source_asset_ids should be remapped
    const provs = db
      .prepare(`SELECT source_asset_ids FROM t_generation_provenance`)
      .all() as Array<{ source_asset_ids: string | null }>;
    expect(provs.length).toBe(1);
    // source_asset_ids should no longer be the original assetId1
    expect(provs[0]!['source_asset_ids']).not.toBe(assetId1);
    // It should be the new asset ID
    const newAssets = db.prepare(`SELECT id FROM t_asset`).all() as Array<{ id: string }>;
    const newAssetIds = newAssets.map((a) => a['id']);
    expect(newAssetIds).toContain(provs[0]!['source_asset_ids']);
  });

  it('should update current_version_id and previous_version_id on asset', async () => {
    const projectId = randomUUID();
    const assetId = randomUUID();
    const versionId1 = randomUUID();
    const versionId2 = randomUUID();

    insertTestAsset(projectId, assetId, {
      currentVersionId: versionId2,
      previousVersionId: versionId1,
    });
    insertTestVersion(versionId1, assetId, 1);
    insertTestVersion(versionId2, assetId, 2);

    const contributor = new AssetCloneContributor();
    await contributor.remapProjectReferences(
      projectId,
      randomUUID(),
      db as unknown as import('better-sqlite3').Database,
    );

    const asset = db
      .prepare(`SELECT current_version_id, previous_version_id FROM t_asset`)
      .get() as
      { current_version_id: string | null; previous_version_id: string | null } | undefined;
    expect(asset).toBeDefined();
    // Version IDs should have been remapped
    expect(asset!['current_version_id']).not.toBe(versionId2);
    expect(asset!['previous_version_id']).not.toBe(versionId1);

    // The new version IDs should exist in the version table
    const versions = db.prepare(`SELECT id FROM t_asset_version`).all() as Array<{ id: string }>;
    const versionIds = versions.map((v) => v['id']);
    expect(versionIds).toContain(asset!['current_version_id']);
    expect(versionIds).toContain(asset!['previous_version_id']);
  });

  it('should validate cloned project successfully', async () => {
    const projectId = randomUUID();
    const assetId = randomUUID();

    insertTestAsset(projectId, assetId);

    mkdirSync(join(testDir, 'assets'), { recursive: true });
    writeFileSync(join(testDir, 'assets', `${assetId}.png`), 'payload');
    const contributor = new AssetCloneContributor();
    const result = await contributor.validateClone(
      projectId,
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );
    expect(result).toBe(true);
  });
});

// ============================================================
// M04-25: AssetBackupContributor
// ============================================================

describe('AssetBackupContributor', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    setupTestDb();
    testDir = mkdtempSync(join(tmpdir(), 'asset-backup-'));
  });

  afterEach(() => {
    try {
      (db as unknown as { close: () => void }).close();
    } catch {
      /* best-effort */
    }
    cleanupTestDir();
  });

  it('should have name "asset-backup"', () => {
    const contributor = new AssetBackupContributor();
    expect(contributor.name).toBe('asset-backup');
  });

  it('should create asset-inventory.json manifest during contributeBackup', async () => {
    const projectId = randomUUID();
    const assetId = randomUUID();

    insertTestAsset(projectId, assetId);

    const contributor = new AssetBackupContributor();
    await contributor.contributeBackup(
      projectId,
      testDir,
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );

    const manifestPath = join(testDir, 'asset-inventory.json');
    expect(existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
    expect(manifest.version).toBe('1.0.0');
    expect(manifest.purpose).toBe('BACKUP');
    expect(manifest.projectId).toBe(projectId);
    expect(manifest.assetCount).toBe(1);
    expect(manifest.assets).toHaveLength(1);
    // Assets are mapped from DB rows, check by projectId property
    expect(manifest.assets[0].projectId).toBe(projectId);
  });

  it('should only include ACTIVE assets in manifest', async () => {
    const projectId = randomUUID();
    const activeId = randomUUID();
    const recycledId = randomUUID();

    insertTestAsset(projectId, activeId, { lifecycleState: 'ACTIVE' });
    insertTestAsset(projectId, recycledId, { lifecycleState: 'RECYCLED' });

    const contributor = new AssetBackupContributor();
    await contributor.contributeBackup(
      projectId,
      testDir,
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );

    const manifestPath = join(testDir, 'asset-inventory.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
    expect(manifest.assetCount).toBe(1);
    // The active asset should be in the manifest (mapped as camelCase id)
    expect(manifest.assets[0].id).toBe(activeId);
  });

  it('should include versions, references, tags, provenance, and links in manifest', async () => {
    const projectId = randomUUID();
    const assetId = randomUUID();
    const versionId = randomUUID();
    const tagId = randomUUID();
    const refId = randomUUID();
    const provId = randomUUID();
    const linkId = randomUUID();

    insertTestAsset(projectId, assetId);
    insertTestVersion(versionId, assetId, 1);
    insertTestTag(tagId, assetId, 'default', 'test');
    insertTestReference(refId, projectId, assetId, 'shot', randomUUID());
    insertTestProvenance(provId, assetId, projectId);
    insertTestLink(linkId, projectId, assetId);

    const contributor = new AssetBackupContributor();
    await contributor.contributeBackup(
      projectId,
      testDir,
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );

    const manifestPath = join(testDir, 'asset-inventory.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
    expect(manifest.versions).toHaveLength(1);
    expect(manifest.tags).toHaveLength(1);
    expect(manifest.references).toHaveLength(1);
    expect(manifest.provenance).toHaveLength(1);
    expect(manifest.links).toHaveLength(1);
  });

  it('should validate backup manifest successfully', async () => {
    const projectId = randomUUID();
    const assetId = randomUUID();
    insertTestAsset(projectId, assetId);
    mkdirSync(join(testDir, 'assets'), { recursive: true });
    writeFileSync(join(testDir, 'assets', `${assetId}.png`), 'asset payload');

    const contributor = new AssetBackupContributor();
    await contributor.contributeBackup(
      projectId,
      testDir,
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );

    const result = await contributor.validateBackup(projectId, testDir);
    expect(result).toBe(true);
  });

  it('should fail validation when manifest is missing', async () => {
    const contributor = new AssetBackupContributor();
    const result = await contributor.validateBackup(randomUUID(), testDir);
    expect(result).toBe(false);
  });
});

// ============================================================
// M04-26: AssetRestoreContributor
// ============================================================

describe('AssetRestoreContributor', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    setupTestDb();
    testDir = mkdtempSync(join(tmpdir(), 'asset-restore-'));
  });

  afterEach(() => {
    try {
      (db as unknown as { close: () => void }).close();
    } catch {
      /* best-effort */
    }
    cleanupTestDir();
  });

  it('should have name "asset-restore"', () => {
    const contributor = new AssetRestoreContributor();
    expect(contributor.name).toBe('asset-restore');
  });

  it('should mark assets with missing files as HEALTH_ISSUE during contributeRestore', async () => {
    const projectId = randomUUID();
    const assetId = randomUUID();

    insertTestAsset(projectId, assetId, { storagePath: 'assets/nonexistent.png' });

    const contributor = new AssetRestoreContributor();
    await contributor.contributeRestore(
      projectId,
      testDir,
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );

    const asset = db.prepare(`SELECT health_state FROM t_asset WHERE id = ?`).get(assetId) as
      { health_state: string } | undefined;
    expect(asset).toBeDefined();
    expect(asset!['health_state']).toBe('HEALTH_ISSUE');
  });

  it('should not mark assets with existing files as HEALTH_ISSUE', async () => {
    const projectId = randomUUID();
    const assetId = randomUUID();

    // Create the asset file
    const assetsDir = join(testDir, 'assets');
    mkdirSync(assetsDir, { recursive: true });
    writeFileSync(join(assetsDir, `${assetId}.png`), 'test');

    insertTestAsset(projectId, assetId, { storagePath: `assets/${assetId}.png` });

    const contributor = new AssetRestoreContributor();
    await contributor.contributeRestore(
      projectId,
      testDir,
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );

    const asset = db.prepare(`SELECT health_state FROM t_asset WHERE id = ?`).get(assetId) as
      { health_state: string } | undefined;
    expect(asset).toBeDefined();
    expect(asset!['health_state']).not.toBe('HEALTH_ISSUE');
  });

  it('should validate restore successfully even with health issues', async () => {
    const projectId = randomUUID();
    const assetId = randomUUID();
    insertTestAsset(projectId, assetId, { healthState: 'HEALTH_ISSUE' });
    mkdirSync(join(testDir, 'assets'), { recursive: true });
    writeFileSync(join(testDir, 'assets', `${assetId}.png`), 'payload');

    const contributor = new AssetRestoreContributor();
    const result = await contributor.validateRestore(
      projectId,
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );
    expect(result).toBe(true);
  });
});

// ============================================================
// M04-27: AssetExportContributor
// ============================================================

describe('AssetExportContributor', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    setupTestDb();
    testDir = mkdtempSync(join(tmpdir(), 'asset-export-'));
  });

  afterEach(() => {
    try {
      (db as unknown as { close: () => void }).close();
    } catch {
      /* best-effort */
    }
    cleanupTestDir();
  });

  it('should have name "asset-export"', () => {
    const contributor = new AssetExportContributor();
    expect(contributor.name).toBe('asset-export');
  });

  it('should create file manifest when assets directory exists', async () => {
    // Create assets directory with a test file
    const assetsDir = join(testDir, 'assets');
    mkdirSync(assetsDir, { recursive: true });
    writeFileSync(join(assetsDir, 'test-image.png'), 'test content');

    const contributor = new AssetExportContributor();
    await contributor.contributeExport(randomUUID(), testDir, testDir);

    const manifestPath = join(testDir, 'asset-files-manifest.json');
    expect(existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
    expect(manifest.version).toBe('1.0.0');
    expect(manifest.purpose).toBe('EXPORT');
    expect(manifest.fileCount).toBeGreaterThan(0);
  });

  it('should skip manifest when no assets directory', async () => {
    const contributor = new AssetExportContributor();
    await contributor.contributeExport(randomUUID(), testDir, testDir);

    // No assets dir = no manifest created
    const manifestPath = join(testDir, 'asset-files-manifest.json');
    expect(existsSync(manifestPath)).toBe(false);
  });

  it('should reject export when project.db exists but is corrupt', async () => {
    // Create project.db in staging
    writeFileSync(join(testDir, 'project.db'), 'test');

    const contributor = new AssetExportContributor();
    const result = await contributor.validateExport(randomUUID(), testDir);
    expect(result).toBe(false);
  });

  it('should fail validation when project.db is missing', async () => {
    const contributor = new AssetExportContributor();
    const result = await contributor.validateExport(randomUUID(), testDir);
    expect(result).toBe(false);
  });
});

// ============================================================
// M04-28: AssetImportContributor
// ============================================================

describe('AssetImportContributor', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    setupTestDb();
    testDir = mkdtempSync(join(tmpdir(), 'asset-import-'));
  });

  afterEach(() => {
    try {
      (db as unknown as { close: () => void }).close();
    } catch {
      /* best-effort */
    }
    cleanupTestDir();
  });

  it('should have name "asset-import"', () => {
    const contributor = new AssetImportContributor();
    expect(contributor.name).toBe('asset-import');
  });

  it('should remap projectId during contributeImport', async () => {
    const originalProjectId = randomUUID();
    const newProjectId = randomUUID();
    const assetId = randomUUID();

    insertTestAsset(originalProjectId, assetId);

    const contributor = new AssetImportContributor();
    await contributor.contributeImport(
      originalProjectId,
      newProjectId,
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );

    // After contributeImport, all entity IDs are remapped, so query by newProjectId instead of original assetId
    const assets = db
      .prepare(`SELECT project_id FROM t_asset WHERE project_id = ?`)
      .all(newProjectId) as Array<{ project_id: string }>;
    expect(assets.length).toBe(1);
    expect(assets[0]!['project_id']).toBe(newProjectId);
  });

  it('should delete RECYCLED and PURGED assets during contributeImport', async () => {
    const projectId = randomUUID();
    const activeId = randomUUID();
    const recycledId = randomUUID();
    const purgedId = randomUUID();

    insertTestAsset(projectId, activeId, { lifecycleState: 'ACTIVE' });
    insertTestAsset(projectId, recycledId, { lifecycleState: 'RECYCLED' });
    insertTestAsset(projectId, purgedId, { lifecycleState: 'PURGED' });

    const newProjectId = randomUUID();
    const contributor = new AssetImportContributor();
    await contributor.contributeImport(
      projectId,
      newProjectId,
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );

    // After import, only ACTIVE assets remain, but their IDs are remapped
    const remaining = db
      .prepare(`SELECT id FROM t_asset WHERE project_id = ?`)
      .all(newProjectId) as Array<{ id: string }>;
    expect(remaining).toHaveLength(1);
    // The remaining asset ID will be different from activeId due to remap
    expect(remaining[0]!['id']).not.toBe(recycledId);
    expect(remaining[0]!['id']).not.toBe(purgedId);
  });

  it('should delete temporary results during contributeImport', async () => {
    const projectId = randomUUID();
    const tempId = randomUUID();

    insertTestTempResult(tempId, projectId);

    const contributor = new AssetImportContributor();
    await contributor.contributeImport(
      projectId,
      randomUUID(),
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );

    const remaining = db.prepare(`SELECT id FROM t_temporary_asset_result`).all();
    expect(remaining).toHaveLength(0);
  });

  it('should generate new UUIDs for all asset entities during contributeImport', async () => {
    const projectId = randomUUID();
    const assetId = randomUUID();
    const versionId = randomUUID();
    const tagId = randomUUID();
    const refId = randomUUID();

    insertTestAsset(projectId, assetId);
    insertTestVersion(versionId, assetId, 1);
    insertTestTag(tagId, assetId, 'default', 'test');
    insertTestReference(refId, projectId, assetId, 'shot', randomUUID());

    const newProjectId = randomUUID();
    const contributor = new AssetImportContributor();
    await contributor.contributeImport(
      projectId,
      newProjectId,
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );

    // All IDs should be different from original
    const assets = db
      .prepare(`SELECT id FROM t_asset WHERE project_id = ?`)
      .all(newProjectId) as Array<{ id: string }>;
    expect(assets.length).toBe(1);
    expect(assets[0]!['id']).not.toBe(assetId);

    const versions = db.prepare(`SELECT id FROM t_asset_version`).all() as Array<{ id: string }>;
    expect(versions.length).toBe(1);
    expect(versions[0]!['id']).not.toBe(versionId);
  });

  it('should mark assets with missing files as HEALTH_ISSUE', async () => {
    const projectId = randomUUID();
    const newProjectId = randomUUID();
    const assetId = randomUUID();

    insertTestAsset(projectId, assetId, { storagePath: 'assets/nonexistent.png' });

    const contributor = new AssetImportContributor();
    await contributor.contributeImport(
      projectId,
      newProjectId,
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );

    // After import, the asset ID is remapped, so query by project_id
    const asset = db
      .prepare(`SELECT health_state FROM t_asset WHERE project_id = ?`)
      .get(newProjectId) as { health_state: string } | undefined;
    expect(asset).toBeDefined();
    expect(asset!['health_state']).toBe('HEALTH_ISSUE');
  });

  it('should validate import successfully', async () => {
    const projectId = randomUUID();
    const assetId = randomUUID();
    insertTestAsset(projectId, assetId);

    mkdirSync(join(testDir, 'assets'), { recursive: true });
    writeFileSync(join(testDir, 'assets', `${assetId}.png`), 'payload');
    const contributor = new AssetImportContributor();
    const result = await contributor.validateImport(
      projectId,
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );
    expect(result).toBe(true);
  });

  it('should validate import with no assets (valid)', async () => {
    const contributor = new AssetImportContributor();
    const result = await contributor.validateImport(
      randomUUID(),
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );
    expect(result).toBe(true);
  });
});

// ============================================================
// M04-28: Relocate & Delete Helpers
// ============================================================

describe('verifyAssetHealthAfterRelocate', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    setupTestDb();
    // Also create t_project table since verifyAssetHealthAfterRelocate queries it
    createProjectTable(db);
    testDir = mkdtempSync(join(tmpdir(), 'asset-relocate-'));
  });

  afterEach(() => {
    try {
      (db as unknown as { close: () => void }).close();
    } catch {
      /* best-effort */
    }
    cleanupTestDir();
  });

  it('should report healthy assets when files exist', () => {
    const projectId = randomUUID();
    const assetId = randomUUID();

    // Create project record
    db.prepare(
      `INSERT INTO t_project (id, name, type, storage_path, created_at, updated_at) VALUES (?, 'Test', 'film', ?, datetime('now'), datetime('now'))`,
    ).run(projectId, testDir);

    // Create asset file
    const assetsDir = join(testDir, 'assets');
    mkdirSync(assetsDir, { recursive: true });
    writeFileSync(join(assetsDir, `${assetId}.png`), 'test');

    insertTestAsset(projectId, assetId, { storagePath: `assets/${assetId}.png` });

    const result = verifyAssetHealthAfterRelocate(
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );
    expect(result.healthy).toBe(1);
    expect(result.unhealthy).toBe(0);
    expect(result.total).toBe(1);
  });

  it('should report unhealthy assets when files are missing', () => {
    const projectId = randomUUID();
    const assetId = randomUUID();

    // Create project record
    db.prepare(
      `INSERT INTO t_project (id, name, type, storage_path, created_at, updated_at) VALUES (?, 'Test', 'film', ?, datetime('now'), datetime('now'))`,
    ).run(projectId, testDir);

    insertTestAsset(projectId, assetId, { storagePath: 'assets/nonexistent.png' });

    const result = verifyAssetHealthAfterRelocate(
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );
    expect(result.healthy).toBe(0);
    expect(result.unhealthy).toBe(1);
    expect(result.total).toBe(1);
  });
});

describe('verifyAssetPreDelete', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    setupTestDb();
  });

  afterEach(() => {
    try {
      (db as unknown as { close: () => void }).close();
    } catch {
      /* best-effort */
    }
  });

  it('should report no external links when none exist', () => {
    const projectId = randomUUID();
    const assetId = randomUUID();

    insertTestAsset(projectId, assetId);

    const result = verifyAssetPreDelete(
      db as unknown as import('better-sqlite3').Database,
      projectId,
    );
    expect(result.hasExternalLinks).toBe(false);
    expect(result.externalLinkCount).toBe(0);
  });

  it('should report external links when they exist', () => {
    const projectId = randomUUID();
    const assetId = randomUUID();

    insertTestAsset(projectId, assetId);
    insertTestLink(randomUUID(), projectId, assetId);

    const result = verifyAssetPreDelete(
      db as unknown as import('better-sqlite3').Database,
      projectId,
    );
    expect(result.hasExternalLinks).toBe(true);
    expect(result.externalLinkCount).toBe(1);
  });
});

// ============================================================
// FK Integrity Verification (M04 Final)
// ============================================================

describe('verifyForeignKeyIntegrity', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    setupTestDb();
  });

  it('should pass when all FK references are valid after remap', () => {
    const projectId = randomUUID();
    const assetId = randomUUID();
    const versionId = randomUUID();

    insertTestAsset(projectId, assetId, { currentVersionId: versionId });
    insertTestVersion(versionId, assetId, 1);

    // FK references are valid — should not throw
    expect(() =>
      verifyForeignKeyIntegrity(db as unknown as import('better-sqlite3').Database, 'test-valid'),
    ).not.toThrow();
  });

  it('should throw when FK violation exists (orphan version pointing to non-existent asset)', () => {
    // Insert a version with asset_id pointing to a non-existent asset
    // Must temporarily disable FK to insert the orphan row
    db.prepare('PRAGMA foreign_keys = OFF').run();
    const orphanAssetId = randomUUID();
    const versionId = randomUUID();

    db.prepare(
      `
      INSERT INTO t_asset_version (id, asset_id, version_number, storage_path, hash_sha256, size_bytes, mime_type, created_by_operation, created_at)
      VALUES (?, ?, 1, 'assets/orphan.png', 'hash', 1024, 'image/png', 'IMPORT', datetime('now'))
    `,
    ).run(versionId, orphanAssetId);

    // Re-enable FK constraints
    db.prepare('PRAGMA foreign_keys = ON').run();

    // FK violation: asset_id references non-existent t_asset row
    expect(() =>
      verifyForeignKeyIntegrity(db as unknown as import('better-sqlite3').Database, 'test-orphan'),
    ).toThrow(/FK integrity check failed/);
  });

  it('should throw when FK violation exists (orphan reference pointing to non-existent asset)', () => {
    // Must temporarily disable FK to insert the orphan row
    db.prepare('PRAGMA foreign_keys = OFF').run();
    const projectId = randomUUID();
    const orphanAssetId = randomUUID();
    const refId = randomUUID();

    db.prepare(
      `
      INSERT INTO t_asset_reference (id, project_id, asset_id, domain_type, target_type, target_id, role, created_at, updated_at)
      VALUES (?, ?, ?, 'story', 'scene', 'scene-1', 'primary', datetime('now'), datetime('now'))
    `,
    ).run(refId, projectId, orphanAssetId);

    // Re-enable FK constraints
    db.prepare('PRAGMA foreign_keys = ON').run();

    expect(() =>
      verifyForeignKeyIntegrity(
        db as unknown as import('better-sqlite3').Database,
        'test-orphan-ref',
      ),
    ).toThrow(/FK integrity check failed/);
  });

  it('should pass with no data (empty tables)', () => {
    expect(() =>
      verifyForeignKeyIntegrity(db as unknown as import('better-sqlite3').Database, 'test-empty'),
    ).not.toThrow();
  });
});

// ============================================================
// B05: World Map ID Remap Tests (Clone + Import)
// ============================================================

/** Insert a test world map row */
function insertTestWorldMap(worldMapId: string, projectId: string, name: string): void {
  db.prepare(
    `INSERT INTO t_world_map (id, project_id, name, coord_system, status) VALUES (?, ?, ?, 'LOGICAL_2D', 'DRAFT')`,
  ).run(worldMapId, projectId, name);
}

/** Insert a test region row */
function insertTestRegion(
  regionId: string,
  projectId: string,
  worldMapId: string,
  name: string,
): void {
  db.prepare(
    `INSERT INTO t_region (id, project_id, world_map_id, name, type) VALUES (?, ?, ?, ?, 'CUSTOM')`,
  ).run(regionId, projectId, worldMapId, name);
}

/** Insert a test spatial area row */
function insertTestSpatialArea(
  areaId: string,
  projectId: string,
  worldMapId: string,
  regionId: string | null,
  name: string,
): void {
  db.prepare(
    `INSERT INTO t_spatial_area (id, project_id, world_map_id, region_id, name, type) VALUES (?, ?, ?, ?, ?, 'ZONE')`,
  ).run(areaId, projectId, worldMapId, regionId, name);
}

/** Insert a test spatial relation row */
function insertTestSpatialRelation(
  relationId: string,
  projectId: string,
  worldMapId: string,
  sourceAreaId: string,
  targetAreaId: string,
): void {
  db.prepare(
    `INSERT INTO t_spatial_relation (id, project_id, world_map_id, source_area_id, target_area_id, direction) VALUES (?, ?, ?, ?, ?, 'BIDIRECTIONAL')`,
  ).run(relationId, projectId, worldMapId, sourceAreaId, targetAreaId);
}

/** Insert a WORLD_MAP asset reference */
function insertWorldMapReference(
  refId: string,
  projectId: string,
  assetId: string,
  worldMapId: string,
  role: string = 'BACKGROUND',
): void {
  db.prepare(
    `INSERT INTO t_asset_reference (id, project_id, asset_id, domain_type, target_type, target_id, role, created_at, updated_at) VALUES (?, ?, ?, 'WORLD_MAP', 'WORLD_MAP', ?, ?, datetime('now'), datetime('now'))`,
  ).run(refId, projectId, assetId, worldMapId, role);
}

describe('B05: AssetCloneContributor — WorldMap ID Remap', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    setupTestDb();
    testDir = mkdtempSync(join(tmpdir(), 'asset-clone-wm-'));
  });

  afterEach(() => {
    try {
      (db as unknown as { close: () => void }).close();
    } catch {
      /* best-effort */
    }
    cleanupTestDir();
  });

  it('should remap t_world_map.project_id during remapProjectReferences', async () => {
    const sourceProjectId = randomUUID();
    const targetProjectId = randomUUID();
    const worldMapId = randomUUID();

    insertTestWorldMap(worldMapId, sourceProjectId, 'Test Map');

    const contributor = new AssetCloneContributor();
    await contributor.remapProjectReferences(
      sourceProjectId,
      targetProjectId,
      db as unknown as import('better-sqlite3').Database,
    );

    const maps = db.prepare(`SELECT project_id FROM t_world_map`).all() as Array<{
      project_id: string;
    }>;
    expect(maps.length).toBe(1);
    expect(maps[0]!['project_id']).toBe(targetProjectId);
  });

  it('should remap t_world_map.id to new UUID during remapProjectReferences', async () => {
    const sourceProjectId = randomUUID();
    const targetProjectId = randomUUID();
    const worldMapId = randomUUID();

    insertTestWorldMap(worldMapId, sourceProjectId, 'Test Map');

    const contributor = new AssetCloneContributor();
    await contributor.remapProjectReferences(
      sourceProjectId,
      targetProjectId,
      db as unknown as import('better-sqlite3').Database,
    );

    const maps = db.prepare(`SELECT id FROM t_world_map`).all() as Array<{ id: string }>;
    expect(maps.length).toBe(1);
    expect(maps[0]!['id']).not.toBe(worldMapId);
  });

  it('should remap t_region.id and t_region.world_map_id during remapProjectReferences', async () => {
    const sourceProjectId = randomUUID();
    const targetProjectId = randomUUID();
    const worldMapId = randomUUID();
    const regionId = randomUUID();

    insertTestWorldMap(worldMapId, sourceProjectId, 'Test Map');
    insertTestRegion(regionId, sourceProjectId, worldMapId, 'Test Region');

    const contributor = new AssetCloneContributor();
    await contributor.remapProjectReferences(
      sourceProjectId,
      targetProjectId,
      db as unknown as import('better-sqlite3').Database,
    );

    // Region ID should be remapped
    const regions = db.prepare(`SELECT id, world_map_id, project_id FROM t_region`).all() as Array<{
      id: string;
      world_map_id: string;
      project_id: string;
    }>;
    expect(regions.length).toBe(1);
    expect(regions[0]!['id']).not.toBe(regionId);
    expect(regions[0]!['project_id']).toBe(targetProjectId);

    // Region's world_map_id should point to the new world map ID
    const newWorldMaps = db.prepare(`SELECT id FROM t_world_map`).all() as Array<{ id: string }>;
    expect(regions[0]!['world_map_id']).toBe(newWorldMaps[0]!['id']);
  });

  it('should remap t_spatial_area.id, world_map_id, region_id during remapProjectReferences', async () => {
    const sourceProjectId = randomUUID();
    const targetProjectId = randomUUID();
    const worldMapId = randomUUID();
    const regionId = randomUUID();
    const areaId = randomUUID();

    insertTestWorldMap(worldMapId, sourceProjectId, 'Test Map');
    insertTestRegion(regionId, sourceProjectId, worldMapId, 'Test Region');
    insertTestSpatialArea(areaId, sourceProjectId, worldMapId, regionId, 'Test Area');

    const contributor = new AssetCloneContributor();
    await contributor.remapProjectReferences(
      sourceProjectId,
      targetProjectId,
      db as unknown as import('better-sqlite3').Database,
    );

    const areas = db
      .prepare(`SELECT id, world_map_id, region_id, project_id FROM t_spatial_area`)
      .all() as Array<{
      id: string;
      world_map_id: string;
      region_id: string | null;
      project_id: string;
    }>;
    expect(areas.length).toBe(1);
    expect(areas[0]!['id']).not.toBe(areaId);
    expect(areas[0]!['project_id']).toBe(targetProjectId);

    // FK references should point to new IDs
    const newWorldMaps = db.prepare(`SELECT id FROM t_world_map`).all() as Array<{ id: string }>;
    const newRegions = db.prepare(`SELECT id FROM t_region`).all() as Array<{ id: string }>;
    expect(areas[0]!['world_map_id']).toBe(newWorldMaps[0]!['id']);
    expect(areas[0]!['region_id']).toBe(newRegions[0]!['id']);
  });

  it('should remap t_spatial_relation with source_area_id and target_area_id', async () => {
    const sourceProjectId = randomUUID();
    const targetProjectId = randomUUID();
    const worldMapId = randomUUID();
    const regionId = randomUUID();
    const areaId1 = randomUUID();
    const areaId2 = randomUUID();
    const relationId = randomUUID();

    insertTestWorldMap(worldMapId, sourceProjectId, 'Test Map');
    insertTestRegion(regionId, sourceProjectId, worldMapId, 'Test Region');
    insertTestSpatialArea(areaId1, sourceProjectId, worldMapId, regionId, 'Area 1');
    insertTestSpatialArea(areaId2, sourceProjectId, worldMapId, regionId, 'Area 2');
    insertTestSpatialRelation(relationId, sourceProjectId, worldMapId, areaId1, areaId2);

    const contributor = new AssetCloneContributor();
    await contributor.remapProjectReferences(
      sourceProjectId,
      targetProjectId,
      db as unknown as import('better-sqlite3').Database,
    );

    const relations = db
      .prepare(
        `SELECT id, world_map_id, source_area_id, target_area_id, project_id FROM t_spatial_relation`,
      )
      .all() as Array<{
      id: string;
      world_map_id: string;
      source_area_id: string;
      target_area_id: string;
      project_id: string;
    }>;
    expect(relations.length).toBe(1);
    expect(relations[0]!['id']).not.toBe(relationId);
    expect(relations[0]!['project_id']).toBe(targetProjectId);

    // FK references should point to new IDs
    const newWorldMaps = db.prepare(`SELECT id FROM t_world_map`).all() as Array<{ id: string }>;
    const newAreas = db.prepare(`SELECT id FROM t_spatial_area`).all() as Array<{ id: string }>;
    const newAreaIds = newAreas.map((a) => a['id']);
    expect(relations[0]!['world_map_id']).toBe(newWorldMaps[0]!['id']);
    expect(newAreaIds).toContain(relations[0]!['source_area_id']);
    expect(newAreaIds).toContain(relations[0]!['target_area_id']);
  });

  it('should remap t_asset_reference.target_id for WORLD_MAP domain', async () => {
    const sourceProjectId = randomUUID();
    const targetProjectId = randomUUID();
    const assetId = randomUUID();
    const worldMapId = randomUUID();
    const refId = randomUUID();

    insertTestAsset(sourceProjectId, assetId);
    insertTestWorldMap(worldMapId, sourceProjectId, 'Test Map');
    insertWorldMapReference(refId, sourceProjectId, assetId, worldMapId);

    const contributor = new AssetCloneContributor();
    await contributor.remapProjectReferences(
      sourceProjectId,
      targetProjectId,
      db as unknown as import('better-sqlite3').Database,
    );

    const refs = db
      .prepare(
        `SELECT id, asset_id, domain_type, target_type, target_id, project_id FROM t_asset_reference`,
      )
      .all() as Array<{
      id: string;
      asset_id: string;
      domain_type: string;
      target_type: string;
      target_id: string;
      project_id: string;
    }>;
    expect(refs.length).toBe(1);
    expect(refs[0]!['domain_type']).toBe('WORLD_MAP');
    expect(refs[0]!['target_type']).toBe('WORLD_MAP');

    // target_id should be remapped to the new world map ID
    const newWorldMaps = db.prepare(`SELECT id FROM t_world_map`).all() as Array<{ id: string }>;
    expect(refs[0]!['target_id']).toBe(newWorldMaps[0]!['id']);

    // target_id should NOT be the old world map ID
    expect(refs[0]!['target_id']).not.toBe(worldMapId);

    // ref id and asset_id should also be remapped
    expect(refs[0]!['id']).not.toBe(refId);
    const newAssets = db.prepare(`SELECT id FROM t_asset`).all() as Array<{ id: string }>;
    expect(refs[0]!['asset_id']).toBe(newAssets[0]!['id']);
  });

  it('should NOT remap target_id for non-WORLD_MAP domain references', async () => {
    const sourceProjectId = randomUUID();
    const targetProjectId = randomUUID();
    const assetId = randomUUID();
    const storyTargetId = randomUUID(); // some story entity ID
    const refId = randomUUID();

    insertTestAsset(sourceProjectId, assetId);
    // Insert a non-WORLD_MAP reference (domain_type='story')
    insertTestReference(refId, sourceProjectId, assetId, 'shot', storyTargetId);

    const contributor = new AssetCloneContributor();
    await contributor.remapProjectReferences(
      sourceProjectId,
      targetProjectId,
      db as unknown as import('better-sqlite3').Database,
    );

    const refs = db.prepare(`SELECT target_id, domain_type FROM t_asset_reference`).all() as Array<{
      target_id: string;
      domain_type: string;
    }>;
    expect(refs.length).toBe(1);
    // Non-WORLD_MAP target_id should remain unchanged (not remapped by Asset contributor)
    expect(refs[0]!['target_id']).toBe(storyTargetId);
  });

  it('should leave no orphan world_map_id references after remap', async () => {
    const sourceProjectId = randomUUID();
    const targetProjectId = randomUUID();
    const worldMapId = randomUUID();
    const regionId = randomUUID();
    const areaId = randomUUID();

    insertTestWorldMap(worldMapId, sourceProjectId, 'Test Map');
    insertTestRegion(regionId, sourceProjectId, worldMapId, 'Test Region');
    insertTestSpatialArea(areaId, sourceProjectId, worldMapId, regionId, 'Test Area');

    const contributor = new AssetCloneContributor();
    await contributor.remapProjectReferences(
      sourceProjectId,
      targetProjectId,
      db as unknown as import('better-sqlite3').Database,
    );

    // No region should reference a non-existent world_map_id
    const orphanRegions = db
      .prepare(
        `SELECT COUNT(*) as count FROM t_region WHERE world_map_id NOT IN (SELECT id FROM t_world_map)`,
      )
      .get() as { count: number };
    expect(orphanRegions.count).toBe(0);

    // No spatial area should reference a non-existent world_map_id
    const orphanAreas = db
      .prepare(
        `SELECT COUNT(*) as count FROM t_spatial_area WHERE world_map_id NOT IN (SELECT id FROM t_world_map)`,
      )
      .get() as { count: number };
    expect(orphanAreas.count).toBe(0);

    // No spatial relation should reference a non-existent world_map_id
    const orphanRelations = db
      .prepare(
        `SELECT COUNT(*) as count FROM t_spatial_relation WHERE world_map_id NOT IN (SELECT id FROM t_world_map)`,
      )
      .get() as { count: number };
    expect(orphanRelations.count).toBe(0);
  });

  it('should pass FK integrity check after WorldMap remap', async () => {
    const sourceProjectId = randomUUID();
    const targetProjectId = randomUUID();
    const assetId = randomUUID();
    const worldMapId = randomUUID();
    const regionId = randomUUID();
    const areaId = randomUUID();
    const refId = randomUUID();

    insertTestAsset(sourceProjectId, assetId);
    insertTestWorldMap(worldMapId, sourceProjectId, 'Test Map');
    insertTestRegion(regionId, sourceProjectId, worldMapId, 'Test Region');
    insertTestSpatialArea(areaId, sourceProjectId, worldMapId, regionId, 'Test Area');
    insertWorldMapReference(refId, sourceProjectId, assetId, worldMapId);

    const contributor = new AssetCloneContributor();
    await contributor.remapProjectReferences(
      sourceProjectId,
      targetProjectId,
      db as unknown as import('better-sqlite3').Database,
    );

    // FK integrity check should pass
    expect(() =>
      verifyForeignKeyIntegrity(
        db as unknown as import('better-sqlite3').Database,
        'worldMapCloneRemap',
      ),
    ).not.toThrow();
  });
});

describe('B05: AssetImportContributor — WorldMap ID Remap', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    setupTestDb();
    testDir = mkdtempSync(join(tmpdir(), 'asset-import-wm-'));
  });

  afterEach(() => {
    try {
      (db as unknown as { close: () => void }).close();
    } catch {
      /* best-effort */
    }
    cleanupTestDir();
  });

  it('should remap t_world_map.project_id during contributeImport', async () => {
    const originalProjectId = randomUUID();
    const newProjectId = randomUUID();
    const worldMapId = randomUUID();

    insertTestWorldMap(worldMapId, originalProjectId, 'Test Map');

    const contributor = new AssetImportContributor();
    await contributor.contributeImport(
      originalProjectId,
      newProjectId,
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );

    const maps = db.prepare(`SELECT project_id FROM t_world_map`).all() as Array<{
      project_id: string;
    }>;
    expect(maps.length).toBe(1);
    expect(maps[0]!['project_id']).toBe(newProjectId);
  });

  it('should remap t_world_map.id to new UUID during contributeImport', async () => {
    const originalProjectId = randomUUID();
    const newProjectId = randomUUID();
    const worldMapId = randomUUID();

    insertTestWorldMap(worldMapId, originalProjectId, 'Test Map');

    const contributor = new AssetImportContributor();
    await contributor.contributeImport(
      originalProjectId,
      newProjectId,
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );

    const maps = db.prepare(`SELECT id FROM t_world_map`).all() as Array<{ id: string }>;
    expect(maps.length).toBe(1);
    expect(maps[0]!['id']).not.toBe(worldMapId);
  });

  it('should remap t_asset_reference.target_id for WORLD_MAP domain during import', async () => {
    const originalProjectId = randomUUID();
    const newProjectId = randomUUID();
    const assetId = randomUUID();
    const worldMapId = randomUUID();
    const refId = randomUUID();

    insertTestAsset(originalProjectId, assetId);
    insertTestWorldMap(worldMapId, originalProjectId, 'Test Map');
    insertWorldMapReference(refId, originalProjectId, assetId, worldMapId);

    // Create assets directory for import
    const assetsDir = join(testDir, 'assets');
    mkdirSync(assetsDir, { recursive: true });
    writeFileSync(join(assetsDir, `${assetId}.png`), 'test');

    const contributor = new AssetImportContributor();
    await contributor.contributeImport(
      originalProjectId,
      newProjectId,
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );

    const refs = db
      .prepare(`SELECT target_id, domain_type, target_type FROM t_asset_reference`)
      .all() as Array<{ target_id: string; domain_type: string; target_type: string }>;
    expect(refs.length).toBe(1);
    expect(refs[0]!['domain_type']).toBe('WORLD_MAP');

    // target_id should be remapped to the new world map ID
    const newWorldMaps = db.prepare(`SELECT id FROM t_world_map`).all() as Array<{ id: string }>;
    expect(refs[0]!['target_id']).toBe(newWorldMaps[0]!['id']);
    expect(refs[0]!['target_id']).not.toBe(worldMapId);
  });

  it('should remap all WorldMap child entity IDs during import', async () => {
    const originalProjectId = randomUUID();
    const newProjectId = randomUUID();
    const worldMapId = randomUUID();
    const regionId = randomUUID();
    const areaId = randomUUID();
    const relationId = randomUUID();
    const areaId2 = randomUUID();

    insertTestWorldMap(worldMapId, originalProjectId, 'Test Map');
    insertTestRegion(regionId, originalProjectId, worldMapId, 'Test Region');
    insertTestSpatialArea(areaId, originalProjectId, worldMapId, regionId, 'Area 1');
    insertTestSpatialArea(areaId2, originalProjectId, worldMapId, regionId, 'Area 2');
    insertTestSpatialRelation(relationId, originalProjectId, worldMapId, areaId, areaId2);

    const contributor = new AssetImportContributor();
    await contributor.contributeImport(
      originalProjectId,
      newProjectId,
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );

    // All IDs should be remapped
    const maps = db.prepare(`SELECT id FROM t_world_map`).all() as Array<{ id: string }>;
    expect(maps[0]!['id']).not.toBe(worldMapId);

    const regions = db.prepare(`SELECT id, world_map_id FROM t_region`).all() as Array<{
      id: string;
      world_map_id: string;
    }>;
    expect(regions[0]!['id']).not.toBe(regionId);
    expect(regions[0]!['world_map_id']).toBe(maps[0]!['id']);

    const areas = db
      .prepare(`SELECT id, world_map_id, region_id FROM t_spatial_area`)
      .all() as Array<{
      id: string;
      world_map_id: string;
      region_id: string | null;
    }>;
    const areaIds = areas.map((a) => a['id']);
    expect(areaIds).not.toContain(areaId);
    expect(areaIds).not.toContain(areaId2);
    for (const area of areas) {
      expect(area['world_map_id']).toBe(maps[0]!['id']);
      expect(area['region_id']).toBe(regions[0]!['id']);
    }

    const relations = db
      .prepare(`SELECT id, world_map_id, source_area_id, target_area_id FROM t_spatial_relation`)
      .all() as Array<{
      id: string;
      world_map_id: string;
      source_area_id: string;
      target_area_id: string;
    }>;
    expect(relations[0]!['id']).not.toBe(relationId);
    expect(relations[0]!['world_map_id']).toBe(maps[0]!['id']);
    expect(areaIds).toContain(relations[0]!['source_area_id']);
    expect(areaIds).toContain(relations[0]!['target_area_id']);
  });

  it('should pass FK integrity check after WorldMap import remap', async () => {
    const originalProjectId = randomUUID();
    const newProjectId = randomUUID();
    const assetId = randomUUID();
    const worldMapId = randomUUID();
    const regionId = randomUUID();
    const areaId = randomUUID();
    const refId = randomUUID();

    insertTestAsset(originalProjectId, assetId);
    insertTestWorldMap(worldMapId, originalProjectId, 'Test Map');
    insertTestRegion(regionId, originalProjectId, worldMapId, 'Test Region');
    insertTestSpatialArea(areaId, originalProjectId, worldMapId, regionId, 'Test Area');
    insertWorldMapReference(refId, originalProjectId, assetId, worldMapId);

    const assetsDir = join(testDir, 'assets');
    mkdirSync(assetsDir, { recursive: true });
    writeFileSync(join(assetsDir, `${assetId}.png`), 'test');

    const contributor = new AssetImportContributor();
    await contributor.contributeImport(
      originalProjectId,
      newProjectId,
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );

    expect(() =>
      verifyForeignKeyIntegrity(
        db as unknown as import('better-sqlite3').Database,
        'worldMapImportRemap',
      ),
    ).not.toThrow();
  });
});

describe('FK restoration after remapAllEntityIds', () => {
  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    setupTestDb();
    testDir = mkdtempSync(join(tmpdir(), 'asset-fk-'));
  });

  afterEach(() => {
    cleanupTestDir();
  });

  it('should restore foreign_keys = ON after successful Clone remap', async () => {
    const sourceProjectId = randomUUID();
    const targetProjectId = randomUUID();
    const assetId = randomUUID();
    const versionId = randomUUID();

    insertTestAsset(sourceProjectId, assetId, { currentVersionId: versionId });
    insertTestVersion(versionId, assetId, 1);

    const contributor = new AssetCloneContributor();
    await contributor.remapProjectReferences(
      sourceProjectId,
      targetProjectId,
      db as unknown as import('better-sqlite3').Database,
    );

    // After remap, FK should be ON — inserting a row with invalid FK should fail
    const invalidAssetId = 'nonexistent-asset-id';
    expect(() => {
      db.prepare(
        `
        INSERT INTO t_asset_version (id, asset_id, version_number, storage_path, hash_sha256, size_bytes, mime_type, created_by_operation, created_at)
        VALUES (?, ?, 99, 'test.png', 'hash', 100, 'image/png', 'IMPORT', datetime('now'))
      `,
      ).run(randomUUID(), invalidAssetId);
    }).toThrow(); // FK constraint should reject this
  });

  it('should restore foreign_keys = ON after successful Import remap', async () => {
    const originalProjectId = randomUUID();
    const newProjectId = randomUUID();
    const assetId = randomUUID();
    const versionId = randomUUID();

    insertTestAsset(originalProjectId, assetId, { currentVersionId: versionId });
    insertTestVersion(versionId, assetId, 1);

    // Create assets directory for import
    const assetsDir = join(testDir, 'assets');
    mkdirSync(assetsDir, { recursive: true });
    writeFileSync(join(assetsDir, `${assetId}.png`), 'test');

    const contributor = new AssetImportContributor();
    await contributor.contributeImport(
      originalProjectId,
      newProjectId,
      testDir,
      db as unknown as import('better-sqlite3').Database,
    );

    // After import remap, FK should be ON — inserting a row with invalid FK should fail
    const invalidAssetId = 'nonexistent-asset-id';
    expect(() => {
      db.prepare(
        `
        INSERT INTO t_asset_version (id, asset_id, version_number, storage_path, hash_sha256, size_bytes, mime_type, created_by_operation, created_at)
        VALUES (?, ?, 99, 'test.png', 'hash', 100, 'image/png', 'IMPORT', datetime('now'))
      `,
      ).run(randomUUID(), invalidAssetId);
    }).toThrow(); // FK constraint should reject this
  });

  it('Clone FK check should detect deliberately broken FK after remap', async () => {
    const sourceProjectId = randomUUID();
    const targetProjectId = randomUUID();
    const assetId = randomUUID();
    const versionId = randomUUID();

    insertTestAsset(sourceProjectId, assetId, { currentVersionId: versionId });
    insertTestVersion(versionId, assetId, 1);

    const contributor = new AssetCloneContributor();
    await contributor.remapProjectReferences(
      sourceProjectId,
      targetProjectId,
      db as unknown as import('better-sqlite3').Database,
    );

    // Deliberately break an FK: update a version's asset_id to point to non-existent asset
    // Must temporarily disable FK to make the breaking change
    db.prepare('PRAGMA foreign_keys = OFF').run();
    const versions = db.prepare(`SELECT id FROM t_asset_version`).all();
    if (versions.length > 0) {
      const vid = String(versions[0]!['id']);
      db.prepare(`UPDATE t_asset_version SET asset_id = 'deliberately-broken-fk' WHERE id = ?`).run(
        vid,
      );
    }
    db.prepare('PRAGMA foreign_keys = ON').run();

    // FK check should now detect the violation
    expect(() =>
      verifyForeignKeyIntegrity(
        db as unknown as import('better-sqlite3').Database,
        'deliberate-break',
      ),
    ).toThrow(/FK integrity check failed/);
  });
});
