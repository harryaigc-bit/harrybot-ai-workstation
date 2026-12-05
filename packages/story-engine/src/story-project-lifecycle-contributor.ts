/**
 * Story Project Lifecycle Contributors (M06)
 *
 * Implements project-core Contributor interfaces for Story Engine data.
 * These contributors are registered in the desktop main process to
 * integrate Story data into project lifecycle operations:
 *
 * M06-19: StoryCloneContributor    — Clone: clean up soft-deleted + remap IDs
 * M06-19: StoryBackupContributor   — Backup: snapshot Story inventory manifest
 * M06-19: StoryRestoreContributor  — Restore: validate Story data integrity
 * M06-19: StoryExportContributor   — Export: snapshot Story inventory manifest
 * M06-19: StoryImportContributor   — Import: remap IDs + verify FK integrity
 *
 * Architecture (follows M04 Asset pattern):
 * - story-engine depends on project-core (for Contributor interface types only)
 * - project-core does NOT import story-engine (no circular dependency)
 * - Contributors are registered at app startup in desktop main process
 *
 * Clone flow:
 *   1. contributeClone: Delete soft-deleted stories (deleted_at IS NOT NULL)
 *   2. remapProjectReferences: Remap project_id + generate new UUIDs for all entities
 *   3. validateClone: Verify FK integrity and data completeness
 */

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

import type { StoryInventoryManifest } from './types';
import { StoryService } from './story-service';
import { assertDefined } from '@hairuibo/shared-types';

import {
  remapOwnedProjectEntities,
  type ProjectLifecycleRemap,
  type ProjectRemapTable,
} from '@hairuibo/project-core';

const STORY_REMAP_TABLES: readonly ProjectRemapTable[] = [
  { table: 't_story' },
  { table: 't_story_act' },
  { table: 't_story_sequence' },
  { table: 't_story_scene', references: { location_id: 't_location' } },
  { table: 't_story_beat' },
  { table: 't_scene_character_reference', references: { character_id: 't_character' } },
  // Pre-M14 G-11: the story cast references a story and a character of the same project.
  { table: 't_cast_member', references: { story_id: 't_story', character_id: 't_character' } },
  // Pre-M14 DEC-01 + G-11: Writing Desk domain (world, events, arc points, notes).
  { table: 't_wd_world_entry', references: { story_id: 't_story' } },
  {
    table: 't_wd_world_link',
    references: {
      entry_id: 't_wd_world_entry',
      character_id: 't_character',
      location_id: 't_location',
    },
  },
  { table: 't_wd_event', references: { story_id: 't_story' } },
  {
    table: 't_wd_event_link',
    references: {
      event_id: 't_wd_event',
      scene_id: 't_story_scene',
      beat_id: 't_story_beat',
      character_id: 't_character',
    },
  },
  {
    table: 't_wd_arc_point',
    references: {
      story_id: 't_story',
      character_id: 't_character',
      event_id: 't_wd_event',
      scene_id: 't_story_scene',
      relation_id: 't_char_relation',
      character_state_id: 't_character_state',
    },
  },
  {
    table: 't_wd_note',
    references: {
      story_id: 't_story',
      scene_id: 't_story_scene',
      beat_id: 't_story_beat',
      character_id: 't_character',
      world_entry_id: 't_wd_world_entry',
      event_id: 't_wd_event',
      script_document_id: 't_script_document',
    },
  },
  // Pre-M14 G-11: the 作品 category lock binds a story to a character collection.
  {
    table: 't_work_link',
    references: { story_id: 't_story', collection_id: 't_character_collection' },
  },
  // M14: the entries a 作品 owns in the 数据库 libraries (作品集) follow the story they belong to.
  { table: 't_work_entry', references: { work_id: 't_story' } },
];

// ---- Constants ----

/** Manifest file name for Story inventory in backup/export staging */
const STORY_MANIFEST_FILE = 'story-inventory.json';

/** Manifest version for forward compatibility */
const STORY_MANIFEST_VERSION = '1.0.0';

// ---- Story Inventory Manifest (for Backup/Export/Restore/Import) ----

/** Story inventory manifest for backup/export staging */
export interface StoryInventoryManifestV2 {
  /** Manifest format version */
  readonly version: string;
  /** Source project ID */
  readonly projectId: string;
  /** Timestamp of manifest creation */
  readonly exportedAt: string;
  /** Purpose: BACKUP or EXPORT */
  readonly purpose: 'BACKUP' | 'EXPORT';
  /** Counts */
  readonly storyCount: number;
  readonly actCount: number;
  readonly sequenceCount: number;
  readonly sceneCount: number;
  readonly beatCount: number;
  readonly sceneCharacterReferenceCount: number;
  /** Story inventory data */
  readonly inventory: StoryInventoryManifest;
}

// ---- ID Remap Utility ----

/** Bidirectional ID remap map (old → new) */
export type StoryIdRemapMapV2 = Map<string, string>;

/**
 * Build an ID remap map for a set of old IDs.
 * Each old ID gets a new randomly-generated UUID.
 */
function buildIdRemap(oldIds: readonly string[]): StoryIdRemapMapV2 {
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
export function verifyStoryForeignKeyIntegrity(db: Database.Database, context: string): void {
  const violations = db.prepare('PRAGMA foreign_key_check').all() as Array<Record<string, unknown>>;
  if (violations.length > 0) {
    const first = assertDefined(
      violations[0],
      'Expected defined value (violations[0]) in story-project-lifecycle-contributor.ts',
    );
    throw new Error(
      `FK integrity check failed after ${context}: ${violations.length} violation(s) found. ` +
        `First violation: table=${first['table'] ?? 'unknown'}, rowid=${first['rowid'] ?? 'unknown'}, parent=${first['parent'] ?? 'unknown'}`,
    );
  }
}

// ============================================================
// M06-19: StoryCloneContributor
// ============================================================

/**
 * Story Clone Contributor
 *
 * During project duplication, the entire project.db is copied verbatim.
 * This contributor:
 * 1. contributeClone: Clean up soft-deleted stories (deleted_at IS NOT NULL)
 * 2. remapProjectReferences: Remap projectIds and generate new UUIDs
 *    for all story entities to ensure independence
 * 3. validateClone: Verify story data integrity in the cloned project
 */
function clearProjectExchangeStagingTables(db: Database.Database, projectId: string): void {
  for (const table of ['t_creative_exchange_candidate', 't_gemini_exchange_reply']) {
    const exists = db
      .prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`)
      .get(table);
    if (!exists) continue;
    db.prepare(`DELETE FROM ${table} WHERE story_id IN (SELECT id FROM t_story WHERE project_id = ?)`).run(
      projectId,
    );
  }
}

export class StoryCloneContributor implements ProjectCloneContributor {
  readonly remapTables = STORY_REMAP_TABLES;
  readonly name = 'story-clone';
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
    this.logger?.debug('storyClone.contributeClone.start', { sourceProjectId });

    // 1. Delete soft-deleted stories and their cascaded data
    //    (we don't clone trash)
    this.deleteSoftDeletedStories(targetDb, sourceProjectId);
    // 2. Drop source-project Gemini exchange receipts / candidates before story ID rekeying
    clearProjectExchangeStagingTables(targetDb, sourceProjectId);

    this.logger?.debug('storyClone.contributeClone.done', { sourceProjectId });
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
    this.logger?.debug('storyClone.remapProjectReferences.start', {
      sourceProjectId,
      targetProjectId,
    });

    // 1. Remap projectId in all story tables
    this.remapProjectIdInTables(targetDb, sourceProjectId, targetProjectId);

    // 2. Generate new UUIDs for all story entities to ensure independence
    this.remapAllEntityIds(targetDb, targetProjectId);

    // 3. Verify FK integrity after remap (must be 0 violations)
    verifyStoryForeignKeyIntegrity(targetDb, 'storyClone.remapAllEntityIds');

    this.logger?.debug('storyClone.remapProjectReferences.done', {
      sourceProjectId,
      targetProjectId,
    });
  }

  async validateClone(
    targetProjectId: string,
    _targetRoot: string,
    targetDb: Database.Database,
  ): Promise<boolean> {
    this.logger?.debug('storyClone.validateClone.start', { targetProjectId });

    try {
      // 1. Verify story records exist
      const storyCount = targetDb
        .prepare(`SELECT COUNT(*) as count FROM t_story WHERE project_id = ?`)
        .get(targetProjectId) as { count: number };

      // 2. Verify no orphan scenes (scene without a sequence)
      const orphanScenes = targetDb
        .prepare(
          `SELECT COUNT(*) as count FROM t_story_scene WHERE project_id = ? AND sequence_id NOT IN (SELECT id FROM t_story_sequence)`,
        )
        .get(targetProjectId) as { count: number };

      if (orphanScenes.count > 0) {
        this.logger?.warn('storyClone.validate.orphanScenes', { count: orphanScenes.count });
      }

      // 3. Verify no orphan beats (beat without a scene)
      const orphanBeats = targetDb
        .prepare(
          `SELECT COUNT(*) as count FROM t_story_beat WHERE project_id = ? AND scene_id NOT IN (SELECT id FROM t_story_scene)`,
        )
        .get(targetProjectId) as { count: number };

      if (orphanBeats.count > 0) {
        this.logger?.warn('storyClone.validate.orphanBeats', { count: orphanBeats.count });
      }

      this.logger?.debug('storyClone.validateClone.done', {
        targetProjectId,
        storyCount: storyCount.count,
      });
      return true;
    } catch (error: unknown) {
      this.logger?.error('storyClone.validateClone.failed', {
        targetProjectId,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  // ---- Private helpers ----

  private deleteSoftDeletedStories(db: Database.Database, projectId: string): void {
    // Find soft-deleted story IDs
    const deletedStories = db
      .prepare(`SELECT id FROM t_story WHERE project_id = ? AND deleted_at IS NOT NULL`)
      .all(projectId) as Array<{ id: string }>;

    for (const story of deletedStories) {
      const storyId = story.id;
      // Delete cascaded data in dependency order
      // Beats (via scenes)
      db.prepare(
        `DELETE FROM t_story_beat WHERE scene_id IN (SELECT id FROM t_story_scene WHERE sequence_id IN (SELECT id FROM t_story_sequence WHERE act_id IN (SELECT id FROM t_story_act WHERE story_id = ?)))`,
      ).run(storyId);
      // Scene-Character References (via scenes)
      db.prepare(
        `DELETE FROM t_scene_character_reference WHERE scene_id IN (SELECT id FROM t_story_scene WHERE sequence_id IN (SELECT id FROM t_story_sequence WHERE act_id IN (SELECT id FROM t_story_act WHERE story_id = ?)))`,
      ).run(storyId);
      // Scenes (via sequences)
      db.prepare(
        `DELETE FROM t_story_scene WHERE sequence_id IN (SELECT id FROM t_story_sequence WHERE act_id IN (SELECT id FROM t_story_act WHERE story_id = ?))`,
      ).run(storyId);
      // Sequences (via acts)
      db.prepare(
        `DELETE FROM t_story_sequence WHERE act_id IN (SELECT id FROM t_story_act WHERE story_id = ?)`,
      ).run(storyId);
      // Acts
      db.prepare(`DELETE FROM t_story_act WHERE story_id = ?`).run(storyId);
      // Story
      db.prepare(`DELETE FROM t_story WHERE id = ?`).run(storyId);
    }

    this.logger?.debug('storyClone.deletedSoftDeletedStories', { count: deletedStories.length });
  }

  private remapProjectIdInTables(
    db: Database.Database,
    sourceProjectId: string,
    targetProjectId: string,
  ): void {
    const tables = [
      't_story',
      't_story_act',
      't_story_sequence',
      't_story_scene',
      't_story_beat',
      't_scene_character_reference',
    ];

    for (const table of tables) {
      const result = db
        .prepare(`UPDATE ${table} SET project_id = ? WHERE project_id = ?`)
        .run(targetProjectId, sourceProjectId);
      this.logger?.debug('storyClone.remapProjectId', { table, changes: result.changes });
    }
  }

  private remapAllEntityIds(db: Database.Database, projectId: string): void {
    // Disable FK checks during remap
    db.prepare('PRAGMA foreign_keys = OFF').run();

    try {
      // 1. Collect all entity IDs
      const stories = db
        .prepare(`SELECT id FROM t_story WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const acts = db
        .prepare(`SELECT id FROM t_story_act WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const sequences = db
        .prepare(`SELECT id FROM t_story_sequence WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const scenes = db
        .prepare(`SELECT id FROM t_story_scene WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const beats = db
        .prepare(`SELECT id FROM t_story_beat WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const sceneCharRefs = db
        .prepare(`SELECT id FROM t_scene_character_reference WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;

      // 2. Build ID remap maps
      const storyRemap = buildIdRemap(stories.map((s) => s.id));
      const actRemap = buildIdRemap(acts.map((a) => a.id));
      const sequenceRemap = buildIdRemap(sequences.map((s) => s.id));
      const sceneRemap = buildIdRemap(scenes.map((s) => s.id));
      const beatRemap = buildIdRemap(beats.map((b) => b.id));

      // 3. Update beats (leaf entities first — no FK dependencies within story domain)
      for (const [oldId, newId] of beatRemap) {
        const row = db.prepare(`SELECT scene_id FROM t_story_beat WHERE id = ?`).get(oldId) as
          { scene_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_story_beat SET id = ?, scene_id = ? WHERE id = ?`).run(
            newId,
            sceneRemap.get(row.scene_id) ?? row.scene_id,
            oldId,
          );
        }
      }

      // 4. Update scene-character references (also leaf entities)
      for (const ref of sceneCharRefs) {
        const newId = generateUuid();
        const row = db
          .prepare(`SELECT scene_id FROM t_scene_character_reference WHERE id = ?`)
          .get(ref.id) as { scene_id: string } | undefined;
        if (row) {
          db.prepare(
            `UPDATE t_scene_character_reference SET id = ?, scene_id = ? WHERE id = ?`,
          ).run(newId, sceneRemap.get(row.scene_id) ?? row.scene_id, ref.id);
        }
      }

      // 5. Update scenes (depends on sequence_id)
      for (const [oldId, newId] of sceneRemap) {
        const row = db.prepare(`SELECT sequence_id FROM t_story_scene WHERE id = ?`).get(oldId) as
          { sequence_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_story_scene SET id = ?, sequence_id = ? WHERE id = ?`).run(
            newId,
            sequenceRemap.get(row.sequence_id) ?? row.sequence_id,
            oldId,
          );
        }
      }

      // 6. Update sequences (depends on act_id)
      for (const [oldId, newId] of sequenceRemap) {
        const row = db.prepare(`SELECT act_id FROM t_story_sequence WHERE id = ?`).get(oldId) as
          { act_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_story_sequence SET id = ?, act_id = ? WHERE id = ?`).run(
            newId,
            actRemap.get(row.act_id) ?? row.act_id,
            oldId,
          );
        }
      }

      // 7. Update acts (depends on story_id)
      for (const [oldId, newId] of actRemap) {
        const row = db.prepare(`SELECT story_id FROM t_story_act WHERE id = ?`).get(oldId) as
          { story_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_story_act SET id = ?, story_id = ? WHERE id = ?`).run(
            newId,
            storyRemap.get(row.story_id) ?? row.story_id,
            oldId,
          );
        }
      }

      // 8. Update stories (parent entity — no FK within story domain)
      for (const [oldId, newId] of storyRemap) {
        db.prepare(`UPDATE t_story SET id = ? WHERE id = ?`).run(newId, oldId);
      }

      this.logger?.debug('storyClone.remapAllEntityIds', {
        stories: storyRemap.size,
        acts: actRemap.size,
        sequences: sequenceRemap.size,
        scenes: sceneRemap.size,
        beats: beatRemap.size,
        sceneCharRefs: sceneCharRefs.length,
      });
    } finally {
      // Re-enable foreign key checks
      db.prepare('PRAGMA foreign_keys = ON').run();
    }
  }
}

// ============================================================
// M06-19: StoryBackupContributor
// ============================================================

/**
 * Story Backup Contributor
 *
 * During project backup, the DB is already copied by the backup service.
 * This contributor:
 * 1. contributeBackup: Create a story-inventory.json manifest in staging
 *    for verification during restore.
 * 2. validateBackup: Verify the manifest was created and is valid.
 */
export class StoryBackupContributor implements ProjectBackupContributor {
  readonly name = 'story-backup';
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
    this.logger?.debug('storyBackup.contributeBackup.start', { projectId });

    // Build story inventory manifest from DB
    const manifest = this.buildInventoryManifest(db, projectId, 'BACKUP');

    // Write manifest to staging directory
    const manifestPath = join(stagingDir, STORY_MANIFEST_FILE);
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');

    this.logger?.debug('storyBackup.contributeBackup.done', {
      projectId,
      storyCount: manifest.storyCount,
      manifestPath,
    });
  }

  async validateBackup(_projectId: string, stagingDir: string): Promise<boolean> {
    this.logger?.debug('storyBackup.validateBackup.start', { stagingDir });

    try {
      const manifestPath = join(stagingDir, STORY_MANIFEST_FILE);
      if (!existsSync(manifestPath)) {
        this.logger?.warn('storyBackup.validate.manifestMissing', { manifestPath });
        return false;
      }

      const content = readFileSync(manifestPath, 'utf-8');
      const manifest = JSON.parse(content) as StoryInventoryManifestV2;

      if (manifest.version !== STORY_MANIFEST_VERSION) {
        this.logger?.warn('storyBackup.validate.versionMismatch', {
          expected: STORY_MANIFEST_VERSION,
          actual: manifest.version,
        });
      }

      this.logger?.debug('storyBackup.validateBackup.done', {
        storyCount: manifest.storyCount,
      });
      return true;
    } catch (error: unknown) {
      this.logger?.error('storyBackup.validateBackup.failed', {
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
  ): StoryInventoryManifestV2 {
    const service = new StoryService(db);
    const inventory = service.getInventory(projectId);

    return {
      version: STORY_MANIFEST_VERSION,
      projectId,
      exportedAt: nowIso(),
      purpose,
      storyCount: inventory.stories.length,
      actCount: inventory.acts.length,
      sequenceCount: inventory.sequences.length,
      sceneCount: inventory.scenes.length,
      beatCount: inventory.beats.length,
      sceneCharacterReferenceCount: inventory.sceneCharacterReferences.length,
      inventory,
    };
  }
}

// ============================================================
// M06-19: StoryRestoreContributor
// ============================================================

/**
 * Story Restore Contributor
 *
 * During project restore, the DB is already restored by the restore service.
 * This contributor:
 * 1. contributeRestore: Validate Story data integrity after restore
 * 2. validateRestore: Verify FK integrity and data completeness
 */
export class StoryRestoreContributor implements ProjectRestoreContributor {
  readonly name = 'story-restore';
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
    this.logger?.debug('storyRestore.contributeRestore.start', { projectId });

    // Verify story data exists after restore
    const storyCount = db
      .prepare(`SELECT COUNT(*) as count FROM t_story WHERE project_id = ?`)
      .get(projectId) as { count: number };

    this.logger?.debug('storyRestore.contributeRestore.done', {
      projectId,
      storyCount: storyCount.count,
    });
  }

  async validateRestore(
    projectId: string,
    _projectRoot: string,
    db: Database.Database,
  ): Promise<boolean> {
    this.logger?.debug('storyRestore.validateRestore.start', { projectId });

    try {
      // Verify FK integrity
      verifyStoryForeignKeyIntegrity(db, 'storyRestore.validateRestore');

      // Verify no orphan scenes
      const orphanScenes = db
        .prepare(
          `SELECT COUNT(*) as count FROM t_story_scene WHERE project_id = ? AND sequence_id NOT IN (SELECT id FROM t_story_sequence)`,
        )
        .get(projectId) as { count: number };

      if (orphanScenes.count > 0) {
        this.logger?.warn('storyRestore.validate.orphanScenes', { count: orphanScenes.count });
      }

      this.logger?.debug('storyRestore.validateRestore.done', { projectId });
      return true;
    } catch (error: unknown) {
      this.logger?.error('storyRestore.validateRestore.failed', {
        projectId,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }
}

// ============================================================
// M06-19: StoryExportContributor
// ============================================================

/**
 * Story Export Contributor
 *
 * During project export, the DB is already copied by the export service.
 * This contributor:
 * 1. contributeExport: Create a story-inventory.json manifest in staging
 *    for verification during import.
 * 2. validateExport: Verify the manifest was created and is valid.
 */
export class StoryExportContributor implements ProjectExportContributor {
  readonly name = 'story-export';
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  async contributeExport(
    projectId: string,
    _projectRoot: string,
    stagingDir: string,
  ): Promise<void> {
    this.logger?.debug('storyExport.contributeExport.start', { projectId });

    // Open the project DB to read story data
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
      // Build story inventory manifest from DB
      const manifest = this.buildInventoryManifest(db, projectId, 'EXPORT');

      // Write manifest to staging directory
      const manifestPath = join(stagingDir, STORY_MANIFEST_FILE);
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');

      this.logger?.debug('storyExport.contributeExport.done', {
        projectId,
        storyCount: manifest.storyCount,
        manifestPath,
      });
    } finally {
      client.disconnect();
    }
  }

  async validateExport(_projectId: string, stagingDir: string): Promise<boolean> {
    this.logger?.debug('storyExport.validateExport.start', { stagingDir });

    try {
      const manifestPath = join(stagingDir, STORY_MANIFEST_FILE);
      if (!existsSync(manifestPath)) {
        this.logger?.warn('storyExport.validate.manifestMissing', { manifestPath });
        return false;
      }

      this.logger?.debug('storyExport.validateExport.done', { stagingDir });
      return true;
    } catch (error: unknown) {
      this.logger?.error('storyExport.validateExport.failed', {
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
  ): StoryInventoryManifestV2 {
    const service = new StoryService(db);
    const inventory = service.getInventory(projectId);

    return {
      version: STORY_MANIFEST_VERSION,
      projectId,
      exportedAt: nowIso(),
      purpose,
      storyCount: inventory.stories.length,
      actCount: inventory.acts.length,
      sequenceCount: inventory.sequences.length,
      sceneCount: inventory.scenes.length,
      beatCount: inventory.beats.length,
      sceneCharacterReferenceCount: inventory.sceneCharacterReferences.length,
      inventory,
    };
  }
}

// ============================================================
// M06-19: StoryImportContributor
// ============================================================

/**
 * Story Import Contributor
 *
 * During project import, the DB is already extracted and the project record
 * has been remapped to a new UUID. This contributor:
 * 1. contributeImport: Remap all story entity IDs and project references
 * 2. validateImport: Verify FK integrity and data completeness
 */
export class StoryImportContributor implements ProjectImportContributor {
  readonly remapTables = STORY_REMAP_TABLES;
  readonly name = 'story-import';
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  async prepareImport(
    originalProjectId: string,
    _stagingDir: string,
    db: Database.Database,
  ): Promise<void> {
    clearProjectExchangeStagingTables(db, originalProjectId);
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
    this.logger?.debug('storyImport.contributeImport.start', {
      originalProjectId,
      newProjectId,
    });

    // 1. Remap projectId in all story tables
    const tables = [
      't_story',
      't_story_act',
      't_story_sequence',
      't_story_scene',
      't_story_beat',
      't_scene_character_reference',
    ];

    for (const table of tables) {
      const result = db
        .prepare(`UPDATE ${table} SET project_id = ? WHERE project_id = ?`)
        .run(newProjectId, originalProjectId);
      this.logger?.debug('storyImport.remapProjectId', { table, changes: result.changes });
    }

    // 2. Generate new UUIDs for all story entities
    this.remapAllEntityIds(db, newProjectId);

    // 3. Verify FK integrity after remap
    verifyStoryForeignKeyIntegrity(db, 'storyImport.remapAllEntityIds');

    this.logger?.debug('storyImport.contributeImport.done', {
      originalProjectId,
      newProjectId,
    });
  }

  async validateImport(
    newProjectId: string,
    _projectRoot: string,
    db: Database.Database,
  ): Promise<boolean> {
    this.logger?.debug('storyImport.validateImport.start', { newProjectId });

    try {
      // Verify FK integrity
      verifyStoryForeignKeyIntegrity(db, 'storyImport.validateImport');

      // Verify story records exist
      const storyCount = db
        .prepare(`SELECT COUNT(*) as count FROM t_story WHERE project_id = ?`)
        .get(newProjectId) as { count: number };

      this.logger?.debug('storyImport.validateImport.done', {
        newProjectId,
        storyCount: storyCount.count,
      });
      return true;
    } catch (error: unknown) {
      this.logger?.error('storyImport.validateImport.failed', {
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
      const stories = db
        .prepare(`SELECT id FROM t_story WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const acts = db
        .prepare(`SELECT id FROM t_story_act WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const sequences = db
        .prepare(`SELECT id FROM t_story_sequence WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const scenes = db
        .prepare(`SELECT id FROM t_story_scene WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const beats = db
        .prepare(`SELECT id FROM t_story_beat WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const sceneCharRefs = db
        .prepare(`SELECT id FROM t_scene_character_reference WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;

      // Build ID remap maps
      const storyRemap = buildIdRemap(stories.map((s) => s.id));
      const actRemap = buildIdRemap(acts.map((a) => a.id));
      const sequenceRemap = buildIdRemap(sequences.map((s) => s.id));
      const sceneRemap = buildIdRemap(scenes.map((s) => s.id));
      const beatRemap = buildIdRemap(beats.map((b) => b.id));

      // Update beats (leaf entities first)
      for (const [oldId, newId] of beatRemap) {
        const row = db.prepare(`SELECT scene_id FROM t_story_beat WHERE id = ?`).get(oldId) as
          { scene_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_story_beat SET id = ?, scene_id = ? WHERE id = ?`).run(
            newId,
            sceneRemap.get(row.scene_id) ?? row.scene_id,
            oldId,
          );
        }
      }

      // Update scene-character references
      for (const ref of sceneCharRefs) {
        const newId = generateUuid();
        const row = db
          .prepare(`SELECT scene_id FROM t_scene_character_reference WHERE id = ?`)
          .get(ref.id) as { scene_id: string } | undefined;
        if (row) {
          db.prepare(
            `UPDATE t_scene_character_reference SET id = ?, scene_id = ? WHERE id = ?`,
          ).run(newId, sceneRemap.get(row.scene_id) ?? row.scene_id, ref.id);
        }
      }

      // Update scenes
      for (const [oldId, newId] of sceneRemap) {
        const row = db.prepare(`SELECT sequence_id FROM t_story_scene WHERE id = ?`).get(oldId) as
          { sequence_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_story_scene SET id = ?, sequence_id = ? WHERE id = ?`).run(
            newId,
            sequenceRemap.get(row.sequence_id) ?? row.sequence_id,
            oldId,
          );
        }
      }

      // Update sequences
      for (const [oldId, newId] of sequenceRemap) {
        const row = db.prepare(`SELECT act_id FROM t_story_sequence WHERE id = ?`).get(oldId) as
          { act_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_story_sequence SET id = ?, act_id = ? WHERE id = ?`).run(
            newId,
            actRemap.get(row.act_id) ?? row.act_id,
            oldId,
          );
        }
      }

      // Update acts
      for (const [oldId, newId] of actRemap) {
        const row = db.prepare(`SELECT story_id FROM t_story_act WHERE id = ?`).get(oldId) as
          { story_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_story_act SET id = ?, story_id = ? WHERE id = ?`).run(
            newId,
            storyRemap.get(row.story_id) ?? row.story_id,
            oldId,
          );
        }
      }

      // Update stories
      for (const [oldId, newId] of storyRemap) {
        db.prepare(`UPDATE t_story SET id = ? WHERE id = ?`).run(newId, oldId);
      }

      this.logger?.debug('storyImport.remapAllEntityIds', {
        stories: storyRemap.size,
        acts: actRemap.size,
        sequences: sequenceRemap.size,
        scenes: sceneRemap.size,
        beats: beatRemap.size,
        sceneCharRefs: sceneCharRefs.length,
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
 * Register all Story Lifecycle Contributors with project-core services.
 *
 * Call this in the desktop main process during app startup.
 *
 * @example
 * ```typescript
 * import { registerStoryContributors } from '@hairuibo/story-engine';
 * import { ProjectDuplicateService, ProjectBackupService, ... } from '@hairuibo/project-core';
 *
 * const duplicateService = new ProjectDuplicateService(logger);
 * const backupService = new ProjectBackupService(logger);
 * // ...
 *
 * registerStoryContributors(
 *   duplicateService, backupService, restoreService, exportService, importService,
 *   logger,
 * );
 * ```
 */
export function registerStoryContributors(
  duplicateService: { registerCloneContributor(c: ProjectCloneContributor): void },
  backupService: { registerBackupContributor(c: ProjectBackupContributor): void },
  restoreService: { registerRestoreContributor(c: ProjectRestoreContributor): void },
  exportService: { registerExportContributor(c: ProjectExportContributor): void },
  importService: { registerImportContributor(c: ProjectImportContributor): void },
  logger?: ILogger,
): void {
  duplicateService.registerCloneContributor(new StoryCloneContributor(logger));
  backupService.registerBackupContributor(new StoryBackupContributor(logger));
  restoreService.registerRestoreContributor(new StoryRestoreContributor(logger));
  exportService.registerExportContributor(new StoryExportContributor(logger));
  importService.registerImportContributor(new StoryImportContributor(logger));

  logger?.info('storyLifecycle.contributorsRegistered');
}
