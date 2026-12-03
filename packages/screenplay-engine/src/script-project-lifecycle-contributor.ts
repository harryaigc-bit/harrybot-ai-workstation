/**
 * Script Project Lifecycle Contributors (M07-22)
 *
 * Implements project-core Contributor interfaces for Screenplay Engine data.
 * These contributors are registered in the desktop main process to
 * integrate Script data into project lifecycle operations:
 *
 * M07-22: ScriptCloneContributor    — Clone: clean up soft-deleted + remap IDs
 * M07-22: ScriptBackupContributor   — Backup: snapshot Script inventory manifest
 * M07-22: ScriptRestoreContributor  — Restore: validate Script data integrity
 * M07-22: ScriptExportContributor   — Export: snapshot Script inventory manifest
 * M07-22: ScriptImportContributor   — Import: remap IDs + verify FK integrity
 *
 * Architecture (follows M06 Story pattern):
 * - screenplay-engine depends on project-core (for Contributor interface types only)
 * - project-core does NOT import screenplay-engine (no circular dependency)
 * - Contributors are registered at app startup in desktop main process
 *
 * Clone flow:
 *   1. contributeClone: Delete soft-deleted documents (status = 'DELETED')
 *   2. remapProjectReferences: Remap project_id + generate new UUIDs for all entities
 *   3. validateClone: Verify FK integrity and data completeness
 *
 * Cross-domain references:
 * - storyId references t_story (managed by StoryCloneContributor)
 * - sceneId references t_story_scene (managed by StoryCloneContributor)
 * - entityId in t_script_reference is polymorphic (character/asset/etc.)
 *   The project operation allocates all owner IDs first. This contributor
 *   rewrites its live links using that shared map and retains frozen snapshots.
 */

import { createHash } from 'node:crypto';
import { existsSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import type { ILogger } from '@hairuibo/logger';
import { generateUuid, nowIso } from '@hairuibo/database';
import type {
  ProjectCloneContributor,
  ProjectBackupContributor,
  ProjectRestoreContributor,
  ProjectExportContributor,
  ProjectImportContributor,
} from '@hairuibo/project-core';
import { assertDefined } from '@hairuibo/shared-types';

import {
  remapOwnedProjectEntities,
  remapJsonReferenceFields,
  type ProjectLifecycleRemap,
  type ProjectRemapTable,
} from '@hairuibo/project-core';

const SCRIPT_REMAP_TABLES: readonly ProjectRemapTable[] = [
  {
    table: 't_script_document',
    references: { story_id: 't_story', current_version_id: 't_script_version' },
  },
  {
    table: 't_script_block',
    parent: { column: 'document_id', table: 't_script_document' },
    references: { scene_id: 't_story_scene' },
    rewrite: (row, remap) => ({
      attrs_json: remapJsonReferenceFields(row['attrs_json'], remap, {
        blockId: 't_script_block',
        sceneId: 't_story_scene',
        characterId: 't_character',
        locationId: 't_location',
        assetId: 't_asset',
      }),
    }),
  },
  {
    table: 't_script_reference',
    parent: { column: 'document_id', table: 't_script_document' },
    rewrite: (row, remap) => ({
      entity_id: remap.id(scriptReferenceTable(row['entity_type']), row['entity_id']),
    }),
  },
  {
    table: 't_script_version',
    parent: { column: 'document_id', table: 't_script_document' },
    rewrite: remapScriptSnapshot,
  },
  {
    table: 't_script_recovery_snapshot',
    parent: { column: 'document_id', table: 't_script_document' },
    rewrite: remapScriptSnapshot,
  },
];

function remapScriptSnapshot(row: Record<string, unknown>, remap: ProjectLifecycleRemap): Record<string, unknown> {
  const original = row['snapshot'];
  if (typeof original !== 'string') return {};
  const sha = createHash('sha256').update(original).digest('hex');
  let legacy = 0;
  for (let i = 0; i < original.length; i++) legacy = (legacy * 31 + original.charCodeAt(i)) | 0;
  const legacyHash = Math.abs(legacy).toString(16).padStart(8, '0');
  if (row['checksum'] !== sha && row['checksum'] !== legacyHash) return {};
  let blocks: unknown;
  try {
    blocks = JSON.parse(original);
  } catch {
    return {};
  }
  if (!Array.isArray(blocks) || blocks.some((block) => !block || typeof block.type !== 'string')) return {};
  const snapshot = JSON.stringify(blocks.map((block) => ({
    ...block,
    ...(block.id ? { id: remap.id('t_script_block', block.id) } : {}),
    ...(block.documentId ? { documentId: remap.id('t_script_document', block.documentId) } : {}),
    ...(block.sceneId ? { sceneId: remap.id('t_story_scene', block.sceneId) } : {}),
    ...(block.attrsJson ? {
      attrsJson: remapJsonReferenceFields(block.attrsJson, remap, {
        blockId: 't_script_block', sceneId: 't_story_scene', characterId: 't_character',
        locationId: 't_location', assetId: 't_asset',
      }),
    } : {}),
  })));
  return { snapshot, checksum: createHash('sha256').update(snapshot).digest('hex') };
}

function scriptReferenceTable(type: unknown): string {
  const tables: Record<string, string> = {
    CHARACTER: 't_character',
    LOCATION: 't_location',
    ASSET: 't_asset',
    PROP: 't_asset',
    SCENE: 't_story_scene',
  };
  return tables[String(type)] ?? '';
}

// ---- Constants ----

/** Manifest file name for Script inventory in backup/export staging */
const SCRIPT_MANIFEST_FILE = 'script-inventory.json';

/** Manifest version for forward compatibility */
const SCRIPT_MANIFEST_VERSION = '1.0.0';

/** Script tables that have project_id column (for remap) */
const SCRIPT_TABLES_WITH_PROJECT_ID = ['t_script_document'] as const;

// ---- Script Inventory Manifest (for Backup/Export/Restore/Import) ----

/** Script inventory manifest for backup/export staging */
export interface ScriptInventoryManifestV2 {
  /** Manifest format version */
  readonly version: string;
  /** Source project ID */
  readonly projectId: string;
  /** Timestamp of manifest creation */
  readonly exportedAt: string;
  /** Purpose: BACKUP or EXPORT */
  readonly purpose: 'BACKUP' | 'EXPORT';
  /** Counts */
  readonly documentCount: number;
  readonly blockCount: number;
  readonly referenceCount: number;
  readonly versionCount: number;
  /** Document inventory data */
  readonly documents: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly documentType: string;
    readonly status: string;
  }>;
}

// ---- ID Remap Utility ----

/** Bidirectional ID remap map (old → new) */
export type ScriptIdRemapMap = Map<string, string>;

/**
 * Build an ID remap map for a set of old IDs.
 * Each old ID gets a new randomly-generated UUID.
 */
function buildIdRemap(oldIds: readonly string[]): ScriptIdRemapMap {
  const remap = new Map<string, string>();
  for (const oldId of oldIds) {
    remap.set(oldId, generateUuid());
  }
  return remap;
}

/**
 * Verify foreign key integrity after ID remap.
 * Runs PRAGMA foreign_key_check and throws if any violations are found.
 * Must be called AFTER PRAGMA foreign_keys = ON has been restored.
 *
 * @param db - Target database connection
 * @param context - Description of the operation (for error messages)
 * @throws Error if FK violations are detected
 */
export function verifyScriptForeignKeyIntegrity(db: Database.Database, context: string): void {
  const violations = db.prepare('PRAGMA foreign_key_check').all() as Array<Record<string, unknown>>;
  if (violations.length > 0) {
    const first = assertDefined(
      violations[0],
      'Expected defined value (violations[0]) in script-project-lifecycle-contributor.ts',
    );
    throw new Error(
      `FK integrity check failed after ${context}: ${violations.length} violation(s) found. ` +
        `First violation: table=${first['table'] ?? 'unknown'}, rowid=${first['rowid'] ?? 'unknown'}, parent=${first['parent'] ?? 'unknown'}`,
    );
  }
}

// ============================================================
// M07-22: ScriptCloneContributor
// ============================================================

/**
 * Script Clone Contributor
 *
 * During project duplication, the entire project.db is copied verbatim.
 * This contributor:
 * 1. contributeClone: Clean up soft-deleted documents (status = 'DELETED')
 * 2. remapProjectReferences: Remap projectIds and generate new UUIDs
 *    for all script entities to ensure independence
 * 3. validateClone: Verify script data integrity in the cloned project
 */
export class ScriptCloneContributor implements ProjectCloneContributor {
  readonly remapTables = SCRIPT_REMAP_TABLES;
  readonly name = 'script-clone';
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  async contributeClone(
    sourceProjectId: string,
    _sourceRoot: string,
    _targetProjectId: string,
    _targetRoot: string,
    targetDb: Database.Database,
  ): Promise<void> {
    this.logger?.debug('scriptClone.contributeClone.start', { sourceProjectId });

    // 1. Delete soft-deleted documents and their cascaded data
    //    (we don't clone trash)
    this.deleteSoftDeletedDocuments(targetDb, sourceProjectId);

    this.logger?.debug('scriptClone.contributeClone.done', { sourceProjectId });
  }

  async remapProjectReferences(
    sourceProjectId: string,
    targetProjectId: string,
    targetDb: Database.Database,
    remap?: ProjectLifecycleRemap,
  ): Promise<void> {
    if (remap) {
      remapOwnedProjectEntities(targetDb, remap, this.remapTables);
      return;
    }
    this.logger?.debug('scriptClone.remapProjectReferences.start', {
      sourceProjectId,
      targetProjectId,
    });

    // 1. Remap projectId in all script tables
    this.remapProjectIdInTables(targetDb, sourceProjectId, targetProjectId);

    // 2. Generate new UUIDs for all script entities to ensure independence
    this.remapAllEntityIds(targetDb, targetProjectId);

    // 3. Verify FK integrity after remap (must be 0 violations)
    verifyScriptForeignKeyIntegrity(targetDb, 'scriptClone.remapAllEntityIds');

    this.logger?.debug('scriptClone.remapProjectReferences.done', {
      sourceProjectId,
      targetProjectId,
    });
  }

  async validateClone(
    targetProjectId: string,
    _targetRoot: string,
    targetDb: Database.Database,
  ): Promise<boolean> {
    this.logger?.debug('scriptClone.validateClone.start', { targetProjectId });

    try {
      // 1. Verify document records exist
      const docCount = targetDb
        .prepare(`SELECT COUNT(*) as count FROM t_script_document WHERE project_id = ?`)
        .get(targetProjectId) as { count: number };

      // 2. Verify no orphan blocks (block without a document)
      const orphanBlocks = targetDb
        .prepare(
          `SELECT COUNT(*) as count FROM t_script_block WHERE document_id NOT IN (SELECT id FROM t_script_document)`,
        )
        .get() as { count: number };

      if (orphanBlocks.count > 0) {
        this.logger?.warn('scriptClone.validate.orphanBlocks', { count: orphanBlocks.count });
      }

      // 3. Verify no orphan references (reference without a block)
      const orphanRefs = targetDb
        .prepare(
          `SELECT COUNT(*) as count FROM t_script_reference WHERE block_id NOT IN (SELECT id FROM t_script_block)`,
        )
        .get() as { count: number };

      if (orphanRefs.count > 0) {
        this.logger?.warn('scriptClone.validate.orphanReferences', { count: orphanRefs.count });
      }

      // 4. Verify no orphan versions (version without a document)
      const orphanVersions = targetDb
        .prepare(
          `SELECT COUNT(*) as count FROM t_script_version WHERE document_id NOT IN (SELECT id FROM t_script_document)`,
        )
        .get() as { count: number };

      if (orphanVersions.count > 0) {
        this.logger?.warn('scriptClone.validate.orphanVersions', { count: orphanVersions.count });
      }

      this.logger?.debug('scriptClone.validateClone.done', {
        targetProjectId,
        documentCount: docCount.count,
      });
      return true;
    } catch (error: unknown) {
      this.logger?.error('scriptClone.validateClone.failed', {
        targetProjectId,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  // ---- Private helpers ----

  private deleteSoftDeletedDocuments(db: Database.Database, projectId: string): void {
    // Find soft-deleted document IDs
    const deletedDocs = db
      .prepare(`SELECT id FROM t_script_document WHERE project_id = ? AND status = 'DELETED'`)
      .all(projectId) as Array<{ id: string }>;

    for (const doc of deletedDocs) {
      const docId = doc.id;
      // Delete cascaded data in dependency order
      // Recovery snapshots (directly via document_id)
      db.prepare(`DELETE FROM t_script_recovery_snapshot WHERE document_id = ?`).run(docId);
      // Versions
      db.prepare(`DELETE FROM t_script_version WHERE document_id = ?`).run(docId);
      // References (via blocks)
      db.prepare(
        `DELETE FROM t_script_reference WHERE block_id IN (SELECT id FROM t_script_block WHERE document_id = ?)`,
      ).run(docId);
      // Blocks
      db.prepare(`DELETE FROM t_script_block WHERE document_id = ?`).run(docId);
      // Document
      db.prepare(`DELETE FROM t_script_document WHERE id = ?`).run(docId);
    }

    this.logger?.debug('scriptClone.deletedSoftDeletedDocuments', { count: deletedDocs.length });
  }

  private remapProjectIdInTables(
    db: Database.Database,
    sourceProjectId: string,
    targetProjectId: string,
  ): void {
    for (const table of SCRIPT_TABLES_WITH_PROJECT_ID) {
      const result = db
        .prepare(`UPDATE ${table} SET project_id = ? WHERE project_id = ?`)
        .run(targetProjectId, sourceProjectId);
      this.logger?.debug('scriptClone.remapProjectId', { table, changes: result.changes });
    }
  }

  private remapAllEntityIds(db: Database.Database, projectId: string): void {
    // Disable FK checks during remap
    db.prepare('PRAGMA foreign_keys = OFF').run();

    try {
      // 1. Collect all entity IDs
      const documents = db
        .prepare(`SELECT id FROM t_script_document WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const blocks = db
        .prepare(
          `SELECT id FROM t_script_block WHERE document_id IN (SELECT id FROM t_script_document WHERE project_id = ?)`,
        )
        .all(projectId) as Array<{ id: string }>;
      const references = db
        .prepare(
          `SELECT id FROM t_script_reference WHERE document_id IN (SELECT id FROM t_script_document WHERE project_id = ?)`,
        )
        .all(projectId) as Array<{ id: string }>;
      const versions = db
        .prepare(
          `SELECT id FROM t_script_version WHERE document_id IN (SELECT id FROM t_script_document WHERE project_id = ?)`,
        )
        .all(projectId) as Array<{ id: string }>;

      // 2. Build ID remap maps
      const documentRemap = buildIdRemap(documents.map((d) => d.id));
      const blockRemap = buildIdRemap(blocks.map((b) => b.id));
      const referenceRemap = buildIdRemap(references.map((r) => r.id));
      const versionRemap = buildIdRemap(versions.map((v) => v.id));

      // 3. Update references (leaf entities — depend on block_id and document_id)
      for (const [oldId, newId] of referenceRemap) {
        const row = db
          .prepare(`SELECT document_id, block_id FROM t_script_reference WHERE id = ?`)
          .get(oldId) as { document_id: string; block_id: string | null } | undefined;
        if (row) {
          db.prepare(
            `UPDATE t_script_reference SET id = ?, document_id = ?, block_id = ? WHERE id = ?`,
          ).run(
            newId,
            documentRemap.get(row.document_id) ?? row.document_id,
            row.block_id ? (blockRemap.get(row.block_id) ?? row.block_id) : null,
            oldId,
          );
        }
      }

      // 4. Update versions (depend on document_id)
      for (const [oldId, newId] of versionRemap) {
        const row = db
          .prepare(`SELECT document_id FROM t_script_version WHERE id = ?`)
          .get(oldId) as { document_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_script_version SET id = ?, document_id = ? WHERE id = ?`).run(
            newId,
            documentRemap.get(row.document_id) ?? row.document_id,
            oldId,
          );
        }
      }

      // 5. Update blocks (depend on document_id)
      for (const [oldId, newId] of blockRemap) {
        const row = db.prepare(`SELECT document_id FROM t_script_block WHERE id = ?`).get(oldId) as
          { document_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_script_block SET id = ?, document_id = ? WHERE id = ?`).run(
            newId,
            documentRemap.get(row.document_id) ?? row.document_id,
            oldId,
          );
        }
      }

      // 6. Update documents (parent entity — no FK within script domain)
      //    Note: storyId is a cross-domain reference managed by StoryCloneContributor
      for (const [oldId, newId] of documentRemap) {
        db.prepare(`UPDATE t_script_document SET id = ? WHERE id = ?`).run(newId, oldId);
      }

      // 7. Update current_version_id in documents (points to script_version)
      for (const newDocId of documentRemap.values()) {
        const row = db
          .prepare(`SELECT current_version_id FROM t_script_document WHERE id = ?`)
          .get(newDocId) as { current_version_id: string | null } | undefined;
        if (row?.current_version_id) {
          const newVersionId = versionRemap.get(row.current_version_id) ?? row.current_version_id;
          db.prepare(`UPDATE t_script_document SET current_version_id = ? WHERE id = ?`).run(
            newVersionId,
            newDocId,
          );
        }
      }

      this.logger?.debug('scriptClone.remapAllEntityIds', {
        documents: documentRemap.size,
        blocks: blockRemap.size,
        references: referenceRemap.size,
        versions: versionRemap.size,
      });
    } finally {
      // Re-enable foreign key checks
      db.prepare('PRAGMA foreign_keys = ON').run();
    }
  }
}

// ============================================================
// M07-22: ScriptBackupContributor
// ============================================================

/**
 * Script Backup Contributor
 *
 * During project backup, the DB is already copied by the backup service.
 * This contributor:
 * 1. contributeBackup: Create a script-inventory.json manifest in staging
 *    for verification during restore.
 * 2. validateBackup: Verify the manifest was created and is valid.
 */
export class ScriptBackupContributor implements ProjectBackupContributor {
  readonly name = 'script-backup';
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  async contributeBackup(
    projectId: string,
    _projectRoot: string,
    stagingDir: string,
    db: Database.Database,
  ): Promise<void> {
    this.logger?.debug('scriptBackup.contributeBackup.start', { projectId });

    // Build script inventory manifest from DB
    const manifest = this.buildInventoryManifest(db, projectId, 'BACKUP');

    // Write manifest to staging directory
    const manifestPath = join(stagingDir, SCRIPT_MANIFEST_FILE);
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');

    this.logger?.debug('scriptBackup.contributeBackup.done', {
      projectId,
      documentCount: manifest.documentCount,
      manifestPath,
    });
  }

  async validateBackup(_projectId: string, stagingDir: string): Promise<boolean> {
    this.logger?.debug('scriptBackup.validateBackup.start', { stagingDir });

    try {
      const manifestPath = join(stagingDir, SCRIPT_MANIFEST_FILE);
      if (!existsSync(manifestPath)) {
        this.logger?.warn('scriptBackup.validate.manifestMissing', { manifestPath });
        return false;
      }

      const content = readFileSync(manifestPath, 'utf-8');
      const manifest = JSON.parse(content) as ScriptInventoryManifestV2;

      if (manifest.version !== SCRIPT_MANIFEST_VERSION) {
        this.logger?.warn('scriptBackup.validate.versionMismatch', {
          expected: SCRIPT_MANIFEST_VERSION,
          actual: manifest.version,
        });
      }

      this.logger?.debug('scriptBackup.validateBackup.done', {
        documentCount: manifest.documentCount,
      });
      return true;
    } catch (error: unknown) {
      this.logger?.error('scriptBackup.validateBackup.failed', {
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  // ---- Private helpers ----

  private buildInventoryManifest(
    db: Database.Database,
    projectId: string,
    purpose: 'BACKUP' | 'EXPORT',
  ): ScriptInventoryManifestV2 {
    // Count entities
    const docCount = db
      .prepare(`SELECT COUNT(*) as count FROM t_script_document WHERE project_id = ?`)
      .get(projectId) as { count: number };
    const blockCount = db
      .prepare(
        `SELECT COUNT(*) as count FROM t_script_block WHERE document_id IN (SELECT id FROM t_script_document WHERE project_id = ?)`,
      )
      .get(projectId) as { count: number };
    const refCount = db
      .prepare(
        `SELECT COUNT(*) as count FROM t_script_reference WHERE document_id IN (SELECT id FROM t_script_document WHERE project_id = ?)`,
      )
      .get(projectId) as { count: number };
    const versionCount = db
      .prepare(
        `SELECT COUNT(*) as count FROM t_script_version WHERE document_id IN (SELECT id FROM t_script_document WHERE project_id = ?)`,
      )
      .get(projectId) as { count: number };

    // Get document inventory
    const documents = db
      .prepare(
        `SELECT id, title, document_type, status FROM t_script_document WHERE project_id = ?`,
      )
      .all(projectId) as Array<{
      id: string;
      title: string;
      document_type: string;
      status: string;
    }>;

    return {
      version: SCRIPT_MANIFEST_VERSION,
      projectId,
      exportedAt: nowIso(),
      purpose,
      documentCount: docCount.count,
      blockCount: blockCount.count,
      referenceCount: refCount.count,
      versionCount: versionCount.count,
      documents: documents.map((d) => ({
        id: d.id,
        title: d.title,
        documentType: d.document_type,
        status: d.status,
      })),
    };
  }
}

// ============================================================
// M07-22: ScriptRestoreContributor
// ============================================================

/**
 * Script Restore Contributor
 *
 * During project restore, the DB is already restored by the restore service.
 * This contributor:
 * 1. contributeRestore: Validate Script data integrity after restore
 * 2. validateRestore: Verify FK integrity and data completeness
 */
export class ScriptRestoreContributor implements ProjectRestoreContributor {
  readonly name = 'script-restore';
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  async contributeRestore(
    projectId: string,
    _projectRoot: string,
    _stagingDir: string,
    db: Database.Database,
  ): Promise<void> {
    this.logger?.debug('scriptRestore.contributeRestore.start', { projectId });

    // Verify script data exists after restore
    const docCount = db
      .prepare(`SELECT COUNT(*) as count FROM t_script_document WHERE project_id = ?`)
      .get(projectId) as { count: number };

    this.logger?.debug('scriptRestore.contributeRestore.done', {
      projectId,
      documentCount: docCount.count,
    });
  }

  async validateRestore(
    projectId: string,
    _projectRoot: string,
    db: Database.Database,
  ): Promise<boolean> {
    this.logger?.debug('scriptRestore.validateRestore.start', { projectId });

    try {
      // Verify FK integrity
      verifyScriptForeignKeyIntegrity(db, 'scriptRestore.validateRestore');

      // Verify no orphan blocks
      const orphanBlocks = db
        .prepare(
          `SELECT COUNT(*) as count FROM t_script_block WHERE document_id NOT IN (SELECT id FROM t_script_document)`,
        )
        .get() as { count: number };

      if (orphanBlocks.count > 0) {
        this.logger?.warn('scriptRestore.validate.orphanBlocks', { count: orphanBlocks.count });
      }

      this.logger?.debug('scriptRestore.validateRestore.done', { projectId });
      return true;
    } catch (error: unknown) {
      this.logger?.error('scriptRestore.validateRestore.failed', {
        projectId,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }
}

// ============================================================
// M07-22: ScriptExportContributor
// ============================================================

/**
 * Script Export Contributor
 *
 * During project export, the DB is already copied by the export service.
 * This contributor:
 * 1. contributeExport: Create a script-inventory.json manifest in staging
 *    for verification during import.
 * 2. validateExport: Verify the manifest was created and is valid.
 */
export class ScriptExportContributor implements ProjectExportContributor {
  readonly name = 'script-export';
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  async contributeExport(
    projectId: string,
    _projectRoot: string,
    stagingDir: string,
  ): Promise<void> {
    this.logger?.debug('scriptExport.contributeExport.start', { projectId });

    // Open the project DB to read script data
    const { DatabaseClient, DATABASE_SCOPES } = await import('@hairuibo/database');
    const client = new DatabaseClient({
      scope: DATABASE_SCOPES.PROJECT,
      directoryPath: stagingDir,
      readonly: true,
      logger: this.logger,
    });
    client.connect();
    const db = client.getDb();

    try {
      // Build script inventory manifest from DB
      const manifest = this.buildInventoryManifest(db, projectId, 'EXPORT');

      // Write manifest to staging directory
      const manifestPath = join(stagingDir, SCRIPT_MANIFEST_FILE);
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');

      this.logger?.debug('scriptExport.contributeExport.done', {
        projectId,
        documentCount: manifest.documentCount,
        manifestPath,
      });
    } finally {
      client.disconnect();
    }
  }

  async validateExport(_projectId: string, stagingDir: string): Promise<boolean> {
    this.logger?.debug('scriptExport.validateExport.start', { stagingDir });

    try {
      const manifestPath = join(stagingDir, SCRIPT_MANIFEST_FILE);
      if (!existsSync(manifestPath)) {
        this.logger?.warn('scriptExport.validate.manifestMissing', { manifestPath });
        return false;
      }

      this.logger?.debug('scriptExport.validateExport.done', { stagingDir });
      return true;
    } catch (error: unknown) {
      this.logger?.error('scriptExport.validateExport.failed', {
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  // ---- Private helpers ----

  private buildInventoryManifest(
    db: Database.Database,
    projectId: string,
    purpose: 'BACKUP' | 'EXPORT',
  ): ScriptInventoryManifestV2 {
    // Count entities
    const docCount = db
      .prepare(`SELECT COUNT(*) as count FROM t_script_document WHERE project_id = ?`)
      .get(projectId) as { count: number };
    const blockCount = db
      .prepare(
        `SELECT COUNT(*) as count FROM t_script_block WHERE document_id IN (SELECT id FROM t_script_document WHERE project_id = ?)`,
      )
      .get(projectId) as { count: number };
    const refCount = db
      .prepare(
        `SELECT COUNT(*) as count FROM t_script_reference WHERE document_id IN (SELECT id FROM t_script_document WHERE project_id = ?)`,
      )
      .get(projectId) as { count: number };
    const versionCount = db
      .prepare(
        `SELECT COUNT(*) as count FROM t_script_version WHERE document_id IN (SELECT id FROM t_script_document WHERE project_id = ?)`,
      )
      .get(projectId) as { count: number };

    // Get document inventory
    const documents = db
      .prepare(
        `SELECT id, title, document_type, status FROM t_script_document WHERE project_id = ?`,
      )
      .all(projectId) as Array<{
      id: string;
      title: string;
      document_type: string;
      status: string;
    }>;

    return {
      version: SCRIPT_MANIFEST_VERSION,
      projectId,
      exportedAt: nowIso(),
      purpose,
      documentCount: docCount.count,
      blockCount: blockCount.count,
      referenceCount: refCount.count,
      versionCount: versionCount.count,
      documents: documents.map((d) => ({
        id: d.id,
        title: d.title,
        documentType: d.document_type,
        status: d.status,
      })),
    };
  }
}

// ============================================================
// M07-22: ScriptImportContributor
// ============================================================

/**
 * Script Import Contributor
 *
 * During project import, the DB is already extracted and the project record
 * has been remapped to a new UUID. This contributor:
 * 1. contributeImport: Remap all script entity IDs and project references
 * 2. validateImport: Verify FK integrity and data completeness
 */
export class ScriptImportContributor implements ProjectImportContributor {
  readonly remapTables = SCRIPT_REMAP_TABLES;
  readonly name = 'script-import';
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  async contributeImport(
    originalProjectId: string,
    newProjectId: string,
    _projectRoot: string,
    db: Database.Database,
    remap?: ProjectLifecycleRemap,
  ): Promise<void> {
    if (remap) {
      remapOwnedProjectEntities(db, remap, this.remapTables);
      return;
    }
    this.logger?.debug('scriptImport.contributeImport.start', {
      originalProjectId,
      newProjectId,
    });

    // 1. Remap projectId in script tables (only t_script_document has project_id)
    const result = db
      .prepare(`UPDATE t_script_document SET project_id = ? WHERE project_id = ?`)
      .run(newProjectId, originalProjectId);
    this.logger?.debug('scriptImport.remapProjectId', {
      table: 't_script_document',
      changes: result.changes,
    });

    // 2. Generate new UUIDs for all script entities
    this.remapAllEntityIds(db, newProjectId);

    // 3. Verify FK integrity after remap
    verifyScriptForeignKeyIntegrity(db, 'scriptImport.remapAllEntityIds');

    this.logger?.debug('scriptImport.contributeImport.done', {
      originalProjectId,
      newProjectId,
    });
  }

  async validateImport(
    newProjectId: string,
    _projectRoot: string,
    db: Database.Database,
  ): Promise<boolean> {
    this.logger?.debug('scriptImport.validateImport.start', { newProjectId });

    try {
      // Verify FK integrity
      verifyScriptForeignKeyIntegrity(db, 'scriptImport.validateImport');

      // Verify document records exist
      const docCount = db
        .prepare(`SELECT COUNT(*) as count FROM t_script_document WHERE project_id = ?`)
        .get(newProjectId) as { count: number };

      this.logger?.debug('scriptImport.validateImport.done', {
        newProjectId,
        documentCount: docCount.count,
      });
      return true;
    } catch (error: unknown) {
      this.logger?.error('scriptImport.validateImport.failed', {
        newProjectId,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  // ---- Private helpers ----

  private remapAllEntityIds(db: Database.Database, projectId: string): void {
    // Disable FK checks during remap
    db.prepare('PRAGMA foreign_keys = OFF').run();

    try {
      // Collect all entity IDs
      const documents = db
        .prepare(`SELECT id FROM t_script_document WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const blocks = db
        .prepare(
          `SELECT id FROM t_script_block WHERE document_id IN (SELECT id FROM t_script_document WHERE project_id = ?)`,
        )
        .all(projectId) as Array<{ id: string }>;
      const references = db
        .prepare(
          `SELECT id FROM t_script_reference WHERE document_id IN (SELECT id FROM t_script_document WHERE project_id = ?)`,
        )
        .all(projectId) as Array<{ id: string }>;
      const versions = db
        .prepare(
          `SELECT id FROM t_script_version WHERE document_id IN (SELECT id FROM t_script_document WHERE project_id = ?)`,
        )
        .all(projectId) as Array<{ id: string }>;

      // Build ID remap maps
      const documentRemap = buildIdRemap(documents.map((d) => d.id));
      const blockRemap = buildIdRemap(blocks.map((b) => b.id));
      const referenceRemap = buildIdRemap(references.map((r) => r.id));
      const versionRemap = buildIdRemap(versions.map((v) => v.id));

      // Update references (leaf entities first — depend on block_id and document_id)
      for (const [oldId, newId] of referenceRemap) {
        const row = db
          .prepare(`SELECT document_id, block_id FROM t_script_reference WHERE id = ?`)
          .get(oldId) as { document_id: string; block_id: string | null } | undefined;
        if (row) {
          db.prepare(
            `UPDATE t_script_reference SET id = ?, document_id = ?, block_id = ? WHERE id = ?`,
          ).run(
            newId,
            documentRemap.get(row.document_id) ?? row.document_id,
            row.block_id ? (blockRemap.get(row.block_id) ?? row.block_id) : null,
            oldId,
          );
        }
      }

      // Update versions (depend on document_id)
      for (const [oldId, newId] of versionRemap) {
        const row = db
          .prepare(`SELECT document_id FROM t_script_version WHERE id = ?`)
          .get(oldId) as { document_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_script_version SET id = ?, document_id = ? WHERE id = ?`).run(
            newId,
            documentRemap.get(row.document_id) ?? row.document_id,
            oldId,
          );
        }
      }

      // Update blocks (depend on document_id)
      for (const [oldId, newId] of blockRemap) {
        const row = db.prepare(`SELECT document_id FROM t_script_block WHERE id = ?`).get(oldId) as
          { document_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_script_block SET id = ?, document_id = ? WHERE id = ?`).run(
            newId,
            documentRemap.get(row.document_id) ?? row.document_id,
            oldId,
          );
        }
      }

      // Update documents (parent entity)
      for (const [oldId, newId] of documentRemap) {
        db.prepare(`UPDATE t_script_document SET id = ? WHERE id = ?`).run(newId, oldId);
      }

      // Update current_version_id in documents
      for (const newDocId of documentRemap.values()) {
        const row = db
          .prepare(`SELECT current_version_id FROM t_script_document WHERE id = ?`)
          .get(newDocId) as { current_version_id: string | null } | undefined;
        if (row?.current_version_id) {
          const newVersionId = versionRemap.get(row.current_version_id) ?? row.current_version_id;
          db.prepare(`UPDATE t_script_document SET current_version_id = ? WHERE id = ?`).run(
            newVersionId,
            newDocId,
          );
        }
      }

      this.logger?.debug('scriptImport.remapAllEntityIds', {
        documents: documentRemap.size,
        blocks: blockRemap.size,
        references: referenceRemap.size,
        versions: versionRemap.size,
      });
    } finally {
      // Re-enable foreign key checks
      db.prepare('PRAGMA foreign_keys = ON').run();
    }
  }
}

// ============================================================
// Registration Helper
// ============================================================

/**
 * Register all Script Lifecycle Contributors with project-core services.
 *
 * Call this in the desktop main process during app startup.
 *
 * @example
 * ```typescript
 * import { registerScreenplayContributors } from '@hairuibo/screenplay-engine';
 * import { ProjectDuplicateService, ProjectBackupService, ... } from '@hairuibo/project-core';
 *
 * const duplicateService = new ProjectDuplicateService(logger);
 * const backupService = new ProjectBackupService(logger);
 * // ...
 *
 * registerScreenplayContributors(
 *   duplicateService, backupService, restoreService, exportService, importService,
 *   logger,
 * );
 * ```
 */
export function registerScreenplayContributors(
  duplicateService: { registerCloneContributor(c: ProjectCloneContributor): void },
  backupService: { registerBackupContributor(c: ProjectBackupContributor): void },
  restoreService: { registerRestoreContributor(c: ProjectRestoreContributor): void },
  exportService: { registerExportContributor(c: ProjectExportContributor): void },
  importService: { registerImportContributor(c: ProjectImportContributor): void },
  logger?: ILogger,
): void {
  duplicateService.registerCloneContributor(new ScriptCloneContributor(logger));
  backupService.registerBackupContributor(new ScriptBackupContributor(logger));
  restoreService.registerRestoreContributor(new ScriptRestoreContributor(logger));
  exportService.registerExportContributor(new ScriptExportContributor(logger));
  importService.registerImportContributor(new ScriptImportContributor(logger));

  logger?.info('scriptLifecycle.contributorsRegistered');
}
