/**
 * Character Project Lifecycle Contributors (M05-20)
 *
 * Implements project-core Contributor interfaces for Character Engine data.
 * These contributors are registered in the desktop main process to
 * integrate Character data into project lifecycle operations:
 *
 * M05-20: CharacterCloneContributor    — Clone: clean up archived + remap IDs
 * M05-20: CharacterBackupContributor   — Backup: snapshot Character inventory manifest
 * M05-20: CharacterRestoreContributor  — Restore: validate Character data integrity
 * M05-20: CharacterExportContributor   — Export: snapshot Character inventory manifest
 * M05-20: CharacterImportContributor   — Import: remap IDs + verify FK integrity
 *
 * Architecture (follows M04 Asset pattern):
 * - character-core depends on project-core (for Contributor interface types only)
 * - project-core does NOT import character-core (no circular dependency)
 * - Contributors are registered at app startup in desktop main process
 *
 * Clone flow:
 *   1. contributeClone: Delete archived characters (archive_status = 'ARCHIVED')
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

import type { CharacterInventoryManifest } from './types';
import { CharacterService } from './character-service';
import { assertDefined } from '@hairuibo/shared-types';
import { characterLookScenes, withCharacterLookScenes } from '@hairuibo/shared-types';

import {
  remapOwnedProjectEntities,
  type ProjectLifecycleRemap,
  type ProjectRemapTable,
} from '@hairuibo/project-core';

const CHARACTER_REMAP_TABLES: readonly ProjectRemapTable[] = [
  { table: 't_character_collection' },
  // M14 C-2: the platform row follows its collection.
  { table: 't_char_collection_scope', references: { collection_id: 't_character_collection' } },
  { table: 't_character', references: { default_state_id: 't_character_state' } },
  {
    table: 't_character_state',
    rewrite: (row, remap) => {
      const metadata = typeof row['metadata'] === 'string' ? row['metadata'] : null;
      const scenes = characterLookScenes(metadata);
      if (!scenes.length) return {};
      return {
        metadata: withCharacterLookScenes(
          metadata,
          scenes.map((scene) => ({
            scriptId: String(remap.id('t_script_document', scene.scriptId)),
            headingBlockId: String(remap.id('t_script_block', scene.headingBlockId)),
          })),
        ),
      };
    },
  },
  // M14 C-1: the extended profile row follows its state (state_id is a declared foreign key).
  { table: 't_char_profile', references: { state_id: 't_character_state' } },
  // M14 C-1: the 动作联动 snapshots follow their state.
  { table: 't_char_action_link', references: { state_id: 't_character_state' } },
  // Pre-M14 G-08: both endpoints are characters of the same project and are remapped with them.
  {
    table: 't_char_relation',
    references: { from_character_id: 't_character', to_character_id: 't_character' },
  },
  { table: 't_character_timeline_event' },
  {
    table: 't_character_timeline_event_participant',
    references: { resulting_state_id: 't_character_state' },
  },
];

// ---- Constants ----

/** Manifest file name for Character inventory in backup/export staging */
const CHARACTER_MANIFEST_FILE = 'character-inventory.json';

/** Manifest version for forward compatibility */
const CHARACTER_MANIFEST_VERSION = '1.0.0';

// ---- Character Inventory Manifest (for Backup/Export/Restore/Import) ----

/** Character inventory manifest for backup/export staging */
export interface CharacterInventoryManifestV2 {
  /** Manifest format version */
  readonly version: string;
  /** Source project ID */
  readonly projectId: string;
  /** Timestamp of manifest creation */
  readonly exportedAt: string;
  /** Purpose: BACKUP or EXPORT */
  readonly purpose: 'BACKUP' | 'EXPORT';
  /** Counts */
  readonly collectionCount: number;
  readonly characterCount: number;
  readonly stateCount: number;
  readonly timelineEventCount: number;
  readonly timelineParticipantCount: number;
  /** Character inventory data */
  readonly inventory: CharacterInventoryManifest;
}

// ---- ID Remap Utility ----

/** Bidirectional ID remap map (old → new) */
export type CharacterIdRemapMapV2 = Map<string, string>;

/**
 * Build an ID remap map for a set of old IDs.
 * Each old ID gets a new randomly-generated UUID.
 */
function buildIdRemap(oldIds: readonly string[]): CharacterIdRemapMapV2 {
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
export function verifyCharacterForeignKeyIntegrity(db: Database.Database, context: string): void {
  const violations = db.prepare('PRAGMA foreign_key_check').all() as Array<Record<string, unknown>>;
  if (violations.length > 0) {
    const first = assertDefined(
      violations[0],
      'Expected defined value (violations[0]) in character-project-lifecycle-contributor.ts',
    );
    throw new Error(
      `FK integrity check failed after ${context}: ${violations.length} violation(s) found. ` +
        `First violation: table=${first['table'] ?? 'unknown'}, rowid=${first['rowid'] ?? 'unknown'}, parent=${first['parent'] ?? 'unknown'}`,
    );
  }
}

// ============================================================
// M05-20: CharacterCloneContributor
// ============================================================

/**
 * Character Clone Contributor
 *
 * During project duplication, the entire project.db is copied verbatim.
 * This contributor:
 * 1. contributeClone: Clean up archived characters (archive_status = 'ARCHIVED')
 * 2. remapProjectReferences: Remap projectIds and generate new UUIDs
 *    for all character entities to ensure independence
 * 3. validateClone: Verify character data integrity in the cloned project
 */
export class CharacterCloneContributor implements ProjectCloneContributor {
  readonly remapTables = CHARACTER_REMAP_TABLES;
  readonly name = 'character-clone';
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
    this.logger?.debug('characterClone.contributeClone.start', { sourceProjectId });

    // 1. Delete archived characters and their cascaded data
    //    (we don't clone archived characters)
    this.deleteArchivedCharacters(targetDb, sourceProjectId);

    this.logger?.debug('characterClone.contributeClone.done', { sourceProjectId });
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
    this.logger?.debug('characterClone.remapProjectReferences.start', {
      sourceProjectId,
      targetProjectId,
    });

    // 1. Remap projectId in all character tables
    this.remapProjectIdInTables(targetDb, sourceProjectId, targetProjectId);

    // 2. Generate new UUIDs for all character entities to ensure independence
    this.remapAllEntityIds(targetDb, targetProjectId);

    // 3. Verify FK integrity after remap (must be 0 violations)
    verifyCharacterForeignKeyIntegrity(targetDb, 'characterClone.remapAllEntityIds');

    this.logger?.debug('characterClone.remapProjectReferences.done', {
      sourceProjectId,
      targetProjectId,
    });
  }

  async validateClone(
    targetProjectId: string,
    _targetRoot: string,
    targetDb: Database.Database,
  ): Promise<boolean> {
    this.logger?.debug('characterClone.validateClone.start', { targetProjectId });

    try {
      // 1. Verify character records exist
      const characterCount = targetDb
        .prepare(`SELECT COUNT(*) as count FROM t_character WHERE project_id = ?`)
        .get(targetProjectId) as { count: number };

      // 2. Verify no characters without states
      const charactersWithoutStates = targetDb
        .prepare(
          `SELECT COUNT(*) as count FROM t_character c WHERE c.project_id = ? AND NOT EXISTS (SELECT 1 FROM t_character_state s WHERE s.character_id = c.id)`,
        )
        .get(targetProjectId) as { count: number };

      if (charactersWithoutStates.count > 0) {
        this.logger?.warn('characterClone.validate.charactersWithoutStates', {
          count: charactersWithoutStates.count,
        });
      }

      this.logger?.debug('characterClone.validateClone.done', {
        targetProjectId,
        characterCount: characterCount.count,
      });
      return true;
    } catch (error: unknown) {
      this.logger?.error('characterClone.validateClone.failed', {
        targetProjectId,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  // ---- Private helpers ----

  private deleteArchivedCharacters(db: Database.Database, projectId: string): void {
    // Find archived character IDs
    const archivedCharacters = db
      .prepare(`SELECT id FROM t_character WHERE project_id = ? AND archive_status = 'ARCHIVED'`)
      .all(projectId) as Array<{ id: string }>;

    for (const char of archivedCharacters) {
      const charId = char.id;
      // Delete cascaded data in dependency order
      // Timeline participants (via events)
      db.prepare(
        `DELETE FROM t_character_timeline_event_participant WHERE event_id IN (SELECT id FROM t_character_timeline_event WHERE project_id = ?) AND character_id = ?`,
      ).run(projectId, charId);
      // Timeline events are project-level, not character-level — skip
      // States
      db.prepare(`DELETE FROM t_character_state WHERE character_id = ?`).run(charId);
      // Character
      db.prepare(`DELETE FROM t_character WHERE id = ?`).run(charId);
    }

    this.logger?.debug('characterClone.deletedArchivedCharacters', {
      count: archivedCharacters.length,
    });
  }

  private remapProjectIdInTables(
    db: Database.Database,
    sourceProjectId: string,
    targetProjectId: string,
  ): void {
    const tables = [
      't_character_collection',
      't_character',
      't_character_state',
      't_character_timeline_event',
      't_character_timeline_event_participant',
    ];

    for (const table of tables) {
      const result = db
        .prepare(`UPDATE ${table} SET project_id = ? WHERE project_id = ?`)
        .run(targetProjectId, sourceProjectId);
      this.logger?.debug('characterClone.remapProjectId', { table, changes: result.changes });
    }
  }

  private remapAllEntityIds(db: Database.Database, projectId: string): void {
    // Disable FK checks during remap
    db.prepare('PRAGMA foreign_keys = OFF').run();

    try {
      // 1. Collect all entity IDs
      const collections = db
        .prepare(`SELECT id FROM t_character_collection WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const characters = db
        .prepare(`SELECT id FROM t_character WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const states = db
        .prepare(`SELECT id FROM t_character_state WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const timelineEvents = db
        .prepare(`SELECT id FROM t_character_timeline_event WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const timelineParticipants = db
        .prepare(`SELECT id FROM t_character_timeline_event_participant WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;

      // 2. Build ID remap maps
      const collectionRemap = buildIdRemap(collections.map((c) => c.id));
      const characterRemap = buildIdRemap(characters.map((c) => c.id));
      const stateRemap = buildIdRemap(states.map((s) => s.id));
      const eventRemap = buildIdRemap(timelineEvents.map((e) => e.id));

      // 3. Update timeline participants (leaf entities first)
      for (const participant of timelineParticipants) {
        const newId = generateUuid();
        const row = db
          .prepare(
            `SELECT event_id, character_id, resulting_state_id FROM t_character_timeline_event_participant WHERE id = ?`,
          )
          .get(participant.id) as
          | {
              event_id: string;
              character_id: string;
              resulting_state_id: string | null;
            }
          | undefined;
        if (row) {
          const newResultingStateId = row.resulting_state_id
            ? (stateRemap.get(row.resulting_state_id) ?? row.resulting_state_id)
            : null;
          db.prepare(
            `UPDATE t_character_timeline_event_participant SET id = ?, event_id = ?, character_id = ?, resulting_state_id = ? WHERE id = ?`,
          ).run(
            newId,
            eventRemap.get(row.event_id) ?? row.event_id,
            characterRemap.get(row.character_id) ?? row.character_id,
            newResultingStateId,
            participant.id,
          );
        }
      }

      // 4. Update timeline events
      for (const [oldId, newId] of eventRemap) {
        db.prepare(`UPDATE t_character_timeline_event SET id = ? WHERE id = ?`).run(newId, oldId);
      }

      // 5. Update states (depends on character_id)
      for (const [oldId, newId] of stateRemap) {
        const row = db
          .prepare(`SELECT character_id FROM t_character_state WHERE id = ?`)
          .get(oldId) as { character_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_character_state SET id = ?, character_id = ? WHERE id = ?`).run(
            newId,
            characterRemap.get(row.character_id) ?? row.character_id,
            oldId,
          );
        }
      }

      // 6. Update characters (depends on collection_id, default_state_id)
      for (const [oldId, newId] of characterRemap) {
        const row = db
          .prepare(`SELECT collection_id, default_state_id FROM t_character WHERE id = ?`)
          .get(oldId) as
          | {
              collection_id: string | null;
              default_state_id: string | null;
            }
          | undefined;
        if (row) {
          const newCollectionId = row.collection_id
            ? (collectionRemap.get(row.collection_id) ?? row.collection_id)
            : null;
          const newDefaultStateId = row.default_state_id
            ? (stateRemap.get(row.default_state_id) ?? row.default_state_id)
            : null;
          db.prepare(
            `UPDATE t_character SET id = ?, collection_id = ?, default_state_id = ? WHERE id = ?`,
          ).run(newId, newCollectionId, newDefaultStateId, oldId);
        }
      }

      // 7. Update collections (parent entity)
      for (const [oldId, newId] of collectionRemap) {
        db.prepare(`UPDATE t_character_collection SET id = ? WHERE id = ?`).run(newId, oldId);
      }

      this.logger?.debug('characterClone.remapAllEntityIds', {
        collections: collectionRemap.size,
        characters: characterRemap.size,
        states: stateRemap.size,
        timelineEvents: eventRemap.size,
        timelineParticipants: timelineParticipants.length,
      });
    } finally {
      // Re-enable foreign key checks
      db.prepare('PRAGMA foreign_keys = ON').run();
    }
  }
}

// ============================================================
// M05-20: CharacterBackupContributor
// ============================================================

/**
 * Character Backup Contributor
 *
 * During project backup, the DB is already copied by the backup service.
 * This contributor:
 * 1. contributeBackup: Create a character-inventory.json manifest in staging
 *    for verification during restore.
 * 2. validateBackup: Verify the manifest was created and is valid.
 */
export class CharacterBackupContributor implements ProjectBackupContributor {
  readonly name = 'character-backup';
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
    this.logger?.debug('characterBackup.contributeBackup.start', { projectId });

    // Build character inventory manifest from DB
    const manifest = this.buildInventoryManifest(db, projectId, 'BACKUP');

    // Write manifest to staging directory
    const manifestPath = join(stagingDir, CHARACTER_MANIFEST_FILE);
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');

    this.logger?.debug('characterBackup.contributeBackup.done', {
      projectId,
      characterCount: manifest.characterCount,
      manifestPath,
    });
  }

  async validateBackup(_projectId: string, stagingDir: string): Promise<boolean> {
    this.logger?.debug('characterBackup.validateBackup.start', { stagingDir });

    try {
      const manifestPath = join(stagingDir, CHARACTER_MANIFEST_FILE);
      if (!existsSync(manifestPath)) {
        this.logger?.warn('characterBackup.validate.manifestMissing', { manifestPath });
        return false;
      }

      const content = readFileSync(manifestPath, 'utf-8');
      const manifest = JSON.parse(content) as CharacterInventoryManifestV2;

      if (manifest.version !== CHARACTER_MANIFEST_VERSION) {
        this.logger?.warn('characterBackup.validate.versionMismatch', {
          expected: CHARACTER_MANIFEST_VERSION,
          actual: manifest.version,
        });
      }

      this.logger?.debug('characterBackup.validateBackup.done', {
        characterCount: manifest.characterCount,
      });
      return true;
    } catch (error: unknown) {
      this.logger?.error('characterBackup.validateBackup.failed', {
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
  ): CharacterInventoryManifestV2 {
    const service = new CharacterService(db);
    const inventory = service.getInventory(projectId);

    return {
      version: CHARACTER_MANIFEST_VERSION,
      projectId,
      exportedAt: nowIso(),
      purpose,
      collectionCount: inventory.collections.length,
      characterCount: inventory.characters.length,
      stateCount: inventory.states.length,
      timelineEventCount: inventory.timelineEvents.length,
      timelineParticipantCount: inventory.timelineParticipants.length,
      inventory,
    };
  }
}

// ============================================================
// M05-20: CharacterRestoreContributor
// ============================================================

/**
 * Character Restore Contributor
 *
 * During project restore, the DB is already restored by the restore service.
 * This contributor:
 * 1. contributeRestore: Validate Character data integrity after restore
 * 2. validateRestore: Verify FK integrity and data completeness
 */
export class CharacterRestoreContributor implements ProjectRestoreContributor {
  readonly name = 'character-restore';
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
    this.logger?.debug('characterRestore.contributeRestore.start', { projectId });

    // Verify character data exists after restore
    const characterCount = db
      .prepare(`SELECT COUNT(*) as count FROM t_character WHERE project_id = ?`)
      .get(projectId) as { count: number };

    this.logger?.debug('characterRestore.contributeRestore.done', {
      projectId,
      characterCount: characterCount.count,
    });
  }

  async validateRestore(
    projectId: string,
    _projectRoot: string,
    db: Database.Database,
  ): Promise<boolean> {
    this.logger?.debug('characterRestore.validateRestore.start', { projectId });

    try {
      // Verify FK integrity
      verifyCharacterForeignKeyIntegrity(db, 'characterRestore.validateRestore');

      // Verify no characters without states
      const charactersWithoutStates = db
        .prepare(
          `SELECT COUNT(*) as count FROM t_character c WHERE c.project_id = ? AND NOT EXISTS (SELECT 1 FROM t_character_state s WHERE s.character_id = c.id)`,
        )
        .get(projectId) as { count: number };

      if (charactersWithoutStates.count > 0) {
        this.logger?.warn('characterRestore.validate.charactersWithoutStates', {
          count: charactersWithoutStates.count,
        });
      }

      this.logger?.debug('characterRestore.validateRestore.done', { projectId });
      return true;
    } catch (error: unknown) {
      this.logger?.error('characterRestore.validateRestore.failed', {
        projectId,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }
}

// ============================================================
// M05-20: CharacterExportContributor
// ============================================================

/**
 * Character Export Contributor
 *
 * During project export, the DB is already copied by the export service.
 * This contributor:
 * 1. contributeExport: Create a character-inventory.json manifest in staging
 *    for verification during import.
 * 2. validateExport: Verify the manifest was created and is valid.
 */
export class CharacterExportContributor implements ProjectExportContributor {
  readonly name = 'character-export';
  private readonly logger?: ILogger;

  constructor(logger?: ILogger) {
    this.logger = logger;
  }

  async contributeExport(
    projectId: string,
    _projectRoot: string,
    stagingDir: string,
  ): Promise<void> {
    this.logger?.debug('characterExport.contributeExport.start', { projectId });

    // Open the project DB to read character data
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
      // Build character inventory manifest from DB
      const manifest = this.buildInventoryManifest(db, projectId, 'EXPORT');

      // Write manifest to staging directory
      const manifestPath = join(stagingDir, CHARACTER_MANIFEST_FILE);
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');

      this.logger?.debug('characterExport.contributeExport.done', {
        projectId,
        characterCount: manifest.characterCount,
        manifestPath,
      });
    } finally {
      client.disconnect();
    }
  }

  async validateExport(_projectId: string, stagingDir: string): Promise<boolean> {
    this.logger?.debug('characterExport.validateExport.start', { stagingDir });

    try {
      const manifestPath = join(stagingDir, CHARACTER_MANIFEST_FILE);
      if (!existsSync(manifestPath)) {
        this.logger?.warn('characterExport.validate.manifestMissing', { manifestPath });
        return false;
      }

      this.logger?.debug('characterExport.validateExport.done', { stagingDir });
      return true;
    } catch (error: unknown) {
      this.logger?.error('characterExport.validateExport.failed', {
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
  ): CharacterInventoryManifestV2 {
    const service = new CharacterService(db);
    const inventory = service.getInventory(projectId);

    return {
      version: CHARACTER_MANIFEST_VERSION,
      projectId,
      exportedAt: nowIso(),
      purpose,
      collectionCount: inventory.collections.length,
      characterCount: inventory.characters.length,
      stateCount: inventory.states.length,
      timelineEventCount: inventory.timelineEvents.length,
      timelineParticipantCount: inventory.timelineParticipants.length,
      inventory,
    };
  }
}

// ============================================================
// M05-20: CharacterImportContributor
// ============================================================

/**
 * Character Import Contributor
 *
 * During project import, the DB is already extracted and the project record
 * has been remapped to a new UUID. This contributor:
 * 1. contributeImport: Remap all character entity IDs and project references
 * 2. validateImport: Verify FK integrity and data completeness
 */
export class CharacterImportContributor implements ProjectImportContributor {
  readonly remapTables = CHARACTER_REMAP_TABLES;
  readonly name = 'character-import';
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
    this.logger?.debug('characterImport.contributeImport.start', {
      originalProjectId,
      newProjectId,
    });

    // 1. Remap projectId in all character tables
    const tables = [
      't_character_collection',
      't_character',
      't_character_state',
      't_character_timeline_event',
      't_character_timeline_event_participant',
    ];

    for (const table of tables) {
      const result = db
        .prepare(`UPDATE ${table} SET project_id = ? WHERE project_id = ?`)
        .run(newProjectId, originalProjectId);
      this.logger?.debug('characterImport.remapProjectId', { table, changes: result.changes });
    }

    // 2. Generate new UUIDs for all character entities
    this.remapAllEntityIds(db, newProjectId);

    // 3. Verify FK integrity after remap
    verifyCharacterForeignKeyIntegrity(db, 'characterImport.remapAllEntityIds');

    this.logger?.debug('characterImport.contributeImport.done', {
      originalProjectId,
      newProjectId,
    });
  }

  async validateImport(
    newProjectId: string,
    _projectRoot: string,
    db: Database.Database,
  ): Promise<boolean> {
    this.logger?.debug('characterImport.validateImport.start', { newProjectId });

    try {
      // Verify FK integrity
      verifyCharacterForeignKeyIntegrity(db, 'characterImport.validateImport');

      // Verify character records exist
      const characterCount = db
        .prepare(`SELECT COUNT(*) as count FROM t_character WHERE project_id = ?`)
        .get(newProjectId) as { count: number };

      this.logger?.debug('characterImport.validateImport.done', {
        newProjectId,
        characterCount: characterCount.count,
      });
      return true;
    } catch (error: unknown) {
      this.logger?.error('characterImport.validateImport.failed', {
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
      const collections = db
        .prepare(`SELECT id FROM t_character_collection WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const characters = db
        .prepare(`SELECT id FROM t_character WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const states = db
        .prepare(`SELECT id FROM t_character_state WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const timelineEvents = db
        .prepare(`SELECT id FROM t_character_timeline_event WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;
      const timelineParticipants = db
        .prepare(`SELECT id FROM t_character_timeline_event_participant WHERE project_id = ?`)
        .all(projectId) as Array<{ id: string }>;

      // Build ID remap maps
      const collectionRemap = buildIdRemap(collections.map((c) => c.id));
      const characterRemap = buildIdRemap(characters.map((c) => c.id));
      const stateRemap = buildIdRemap(states.map((s) => s.id));
      const eventRemap = buildIdRemap(timelineEvents.map((e) => e.id));

      // Update timeline participants (leaf entities first)
      for (const participant of timelineParticipants) {
        const newId = generateUuid();
        const row = db
          .prepare(
            `SELECT event_id, character_id, resulting_state_id FROM t_character_timeline_event_participant WHERE id = ?`,
          )
          .get(participant.id) as
          | {
              event_id: string;
              character_id: string;
              resulting_state_id: string | null;
            }
          | undefined;
        if (row) {
          const newResultingStateId = row.resulting_state_id
            ? (stateRemap.get(row.resulting_state_id) ?? row.resulting_state_id)
            : null;
          db.prepare(
            `UPDATE t_character_timeline_event_participant SET id = ?, event_id = ?, character_id = ?, resulting_state_id = ? WHERE id = ?`,
          ).run(
            newId,
            eventRemap.get(row.event_id) ?? row.event_id,
            characterRemap.get(row.character_id) ?? row.character_id,
            newResultingStateId,
            participant.id,
          );
        }
      }

      // Update timeline events
      for (const [oldId, newId] of eventRemap) {
        db.prepare(`UPDATE t_character_timeline_event SET id = ? WHERE id = ?`).run(newId, oldId);
      }

      // Update states
      for (const [oldId, newId] of stateRemap) {
        const row = db
          .prepare(`SELECT character_id FROM t_character_state WHERE id = ?`)
          .get(oldId) as { character_id: string } | undefined;
        if (row) {
          db.prepare(`UPDATE t_character_state SET id = ?, character_id = ? WHERE id = ?`).run(
            newId,
            characterRemap.get(row.character_id) ?? row.character_id,
            oldId,
          );
        }
      }

      // Update characters
      for (const [oldId, newId] of characterRemap) {
        const row = db
          .prepare(`SELECT collection_id, default_state_id FROM t_character WHERE id = ?`)
          .get(oldId) as
          | {
              collection_id: string | null;
              default_state_id: string | null;
            }
          | undefined;
        if (row) {
          const newCollectionId = row.collection_id
            ? (collectionRemap.get(row.collection_id) ?? row.collection_id)
            : null;
          const newDefaultStateId = row.default_state_id
            ? (stateRemap.get(row.default_state_id) ?? row.default_state_id)
            : null;
          db.prepare(
            `UPDATE t_character SET id = ?, collection_id = ?, default_state_id = ? WHERE id = ?`,
          ).run(newId, newCollectionId, newDefaultStateId, oldId);
        }
      }

      // Update collections
      for (const [oldId, newId] of collectionRemap) {
        db.prepare(`UPDATE t_character_collection SET id = ? WHERE id = ?`).run(newId, oldId);
      }

      this.logger?.debug('characterImport.remapAllEntityIds', {
        collections: collectionRemap.size,
        characters: characterRemap.size,
        states: stateRemap.size,
        timelineEvents: eventRemap.size,
        timelineParticipants: timelineParticipants.length,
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
 * Register all Character Lifecycle Contributors with project-core services.
 *
 * Call this in the desktop main process during app startup.
 *
 * @example
 * ```typescript
 * import { registerCharacterContributors } from '@hairuibo/character-core';
 * import { ProjectDuplicateService, ProjectBackupService, ... } from '@hairuibo/project-core';
 *
 * const duplicateService = new ProjectDuplicateService(logger);
 * const backupService = new ProjectBackupService(logger);
 * // ...
 *
 * registerCharacterContributors(
 *   duplicateService, backupService, restoreService, exportService, importService,
 *   logger,
 * );
 * ```
 */
export function registerCharacterContributors(
  duplicateService: { registerCloneContributor(c: ProjectCloneContributor): void },
  backupService: { registerBackupContributor(c: ProjectBackupContributor): void },
  restoreService: { registerRestoreContributor(c: ProjectRestoreContributor): void },
  exportService: { registerExportContributor(c: ProjectExportContributor): void },
  importService: { registerImportContributor(c: ProjectImportContributor): void },
  logger?: ILogger,
): void {
  duplicateService.registerCloneContributor(new CharacterCloneContributor(logger));
  backupService.registerBackupContributor(new CharacterBackupContributor(logger));
  restoreService.registerRestoreContributor(new CharacterRestoreContributor(logger));
  exportService.registerExportContributor(new CharacterExportContributor(logger));
  importService.registerImportContributor(new CharacterImportContributor(logger));

  logger?.info('characterLifecycle.contributorsRegistered');
}
