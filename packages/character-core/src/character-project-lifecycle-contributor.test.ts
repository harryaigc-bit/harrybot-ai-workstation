/**
 * Character Project Lifecycle Contributor Tests
 *
 * M05-20 — Tests for Clone, Backup, Restore, Export, Import contributors.
 * All contributors now implement Project-core Contributor interfaces.
 *
 * Clone flow: contributeClone → remapProjectReferences → validateClone
 * Backup flow: contributeBackup (writes manifest to stagingDir) → validateBackup
 * Restore flow: contributeRestore → validateRestore
 * Export flow: contributeExport (writes manifest to stagingDir) → validateExport
 * Import flow: contributeImport (remaps IDs) → validateImport
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import {
  createCharacterTables,
  createProjectTable,
  insertTestProject,
} from './test-helpers/character-schema';
import { CharacterService } from './character-service';
import {
  CharacterCloneContributor,
  CharacterBackupContributor,
  CharacterRestoreContributor,
  CharacterExportContributor,
  CharacterImportContributor,
  registerCharacterContributors,
} from './character-project-lifecycle-contributor';
import type {
  ProjectCloneContributor,
  ProjectBackupContributor,
  ProjectRestoreContributor,
  ProjectExportContributor,
  ProjectImportContributor,
} from '@hairuibo/project-core';

// Helper: create a target database with character tables and FK disabled
function createTargetDatabase(targetProjectId: string): BetterSqlite3Database {
  const targetDb = createTestDatabase();
  createProjectTable(targetDb);
  createCharacterTables(targetDb);
  insertTestProject(targetDb, targetProjectId);
  // Disable FK constraints for unit tests — createCharacter uses a placeholder
  // character_id pattern that violates FK. FK constraints are tested in migration tests.
  targetDb.exec('PRAGMA foreign_keys = OFF');
  return targetDb;
}

// Helper: create a temp staging directory (auto-cleaned in afterEach if tracked)
let stagingDirs: string[] = [];
function createStagingDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'char-lifecycle-test-'));
  stagingDirs.push(dir);
  return dir;
}

describe('Character Lifecycle Contributors', () => {
  let db: BetterSqlite3Database;
  let service: CharacterService;
  const projectId = 'proj-test-1';

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    createProjectTable(db);
    createCharacterTables(db);
    insertTestProject(db, projectId);
    // Disable FK constraints for unit tests — createCharacter uses a placeholder
    // character_id pattern that violates FK. FK constraints are tested in migration tests.
    db.exec('PRAGMA foreign_keys = OFF');
    service = new CharacterService(db as any);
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

  // ---- Helpers ----

  function populateTestData(): {
    collectionId: string;
    characterId: string;
    defaultStateId: string;
    extraStateId: string;
    eventId: string;
    participantId: string;
  } {
    const coll = service.createCollection({ projectId, name: 'Heroes' });
    const charResult = service.createCharacter({
      projectId,
      collectionId: coll.id,
      name: 'Alice',
      aliases: 'Ali',
      roleLabel: 'Protagonist',
    });
    const extraState = service.createState({
      projectId,
      characterId: charResult.character.id,
      name: 'Young',
    });
    service.updateState(projectId, extraState.id, { ageLabel: '10' });
    const event = service
      .getTimelineEventRepository()
      .create({ projectId, eventType: 'STORY', title: 'Origin Story' });
    const participant = service.getTimelineParticipantRepository().add({
      projectId,
      eventId: event.id,
      characterId: charResult.character.id,
      resultingStateId: extraState.id,
      participantRole: 'PROTAGONIST',
    });

    return {
      collectionId: coll.id,
      characterId: charResult.character.id,
      defaultStateId: charResult.defaultState.id,
      extraStateId: extraState.id,
      eventId: event.id,
      participantId: participant.id,
    };
  }

  // ================================================================
  // registerCharacterContributors
  // ================================================================

  describe('registerCharacterContributors()', () => {
    it('should register all 5 contributors with project-core services', () => {
      const registered: string[] = [];
      const mockDuplicateService = {
        registerCloneContributor: (c: ProjectCloneContributor) => {
          registered.push(`clone:${c.name}`);
        },
      };
      const mockBackupService = {
        registerBackupContributor: (c: ProjectBackupContributor) => {
          registered.push(`backup:${c.name}`);
        },
      };
      const mockRestoreService = {
        registerRestoreContributor: (c: ProjectRestoreContributor) => {
          registered.push(`restore:${c.name}`);
        },
      };
      const mockExportService = {
        registerExportContributor: (c: ProjectExportContributor) => {
          registered.push(`export:${c.name}`);
        },
      };
      const mockImportService = {
        registerImportContributor: (c: ProjectImportContributor) => {
          registered.push(`import:${c.name}`);
        },
      };

      registerCharacterContributors(
        mockDuplicateService,
        mockBackupService,
        mockRestoreService,
        mockExportService,
        mockImportService,
      );

      expect(registered).toHaveLength(5);
      expect(registered).toContain('clone:character-clone');
      expect(registered).toContain('backup:character-backup');
      expect(registered).toContain('restore:character-restore');
      expect(registered).toContain('export:character-export');
      expect(registered).toContain('import:character-import');
    });
  });

  // ================================================================
  // Backup Contributor
  // ================================================================

  describe('CharacterBackupContributor', () => {
    it('should write inventory manifest to staging directory', async () => {
      populateTestData();
      const contributor = new CharacterBackupContributor();
      const stagingDir = createStagingDir();

      await contributor.contributeBackup(projectId, '', stagingDir, db as any);

      // Verify manifest file was created
      const manifestPath = join(stagingDir, 'character-inventory.json');
      expect(existsSync(manifestPath)).toBe(true);

      const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
      expect(manifest.version).toBe('1.0.0');
      expect(manifest.projectId).toBe(projectId);
      expect(manifest.purpose).toBe('BACKUP');
      expect(manifest.collectionCount).toBe(1);
      expect(manifest.characterCount).toBe(1);
      expect(manifest.stateCount).toBe(2); // default + extra
      expect(manifest.timelineEventCount).toBe(1);
      expect(manifest.timelineParticipantCount).toBe(1);
    });

    it('should create manifest even for project with no characters', async () => {
      const contributor = new CharacterBackupContributor();
      const stagingDir = createStagingDir();

      await contributor.contributeBackup(projectId, '', stagingDir, db as any);

      const manifestPath = join(stagingDir, 'character-inventory.json');
      expect(existsSync(manifestPath)).toBe(true);

      const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
      expect(manifest.collectionCount).toBe(0);
      expect(manifest.characterCount).toBe(0);
      expect(manifest.stateCount).toBe(0);
    });

    it('should validate backup and return true when manifest exists', async () => {
      populateTestData();
      const contributor = new CharacterBackupContributor();
      const stagingDir = createStagingDir();

      // First create the manifest
      await contributor.contributeBackup(projectId, '', stagingDir, db as any);

      // Then validate
      const result = await contributor.validateBackup(projectId, stagingDir);
      expect(result).toBe(true);
    });

    it('should validate backup and return false when manifest missing', async () => {
      const contributor = new CharacterBackupContributor();
      const stagingDir = createStagingDir();

      const result = await contributor.validateBackup(projectId, stagingDir);
      expect(result).toBe(false);
    });
  });

  // ================================================================
  // Export Contributor
  // ================================================================

  describe('CharacterExportContributor', () => {
    it('should validate export and return true when manifest exists', async () => {
      const contributor = new CharacterExportContributor();
      const stagingDir = createStagingDir();

      // Create a manifest file manually (simulating what contributeExport would write)
      const manifest = {
        version: '1.0.0',
        projectId,
        exportedAt: new Date().toISOString(),
        purpose: 'EXPORT',
        collectionCount: 1,
        characterCount: 1,
        stateCount: 2,
        timelineEventCount: 1,
        timelineParticipantCount: 1,
        inventory: {
          collections: [],
          characters: [],
          states: [],
          timelineEvents: [],
          timelineParticipants: [],
        },
      };
      writeFileSync(
        join(stagingDir, 'character-inventory.json'),
        JSON.stringify(manifest, null, 2),
        'utf-8',
      );

      const result = await contributor.validateExport(projectId, stagingDir);
      expect(result).toBe(true);
    });

    it('should validate export and return false when manifest missing', async () => {
      const contributor = new CharacterExportContributor();
      const stagingDir = createStagingDir();

      const result = await contributor.validateExport(projectId, stagingDir);
      expect(result).toBe(false);
    });

    // Note: contributeExport opens its own DatabaseClient from projectRoot,
    // which requires a real file-based DB. This is tested in integration tests.
    // Unit test only covers validateExport.
  });

  // ================================================================
  // Restore Contributor
  // ================================================================

  describe('CharacterRestoreContributor', () => {
    it('should complete contributeRestore without errors', async () => {
      populateTestData();
      const contributor = new CharacterRestoreContributor();

      // contributeRestore validates data integrity after DB restore
      await expect(
        contributor.contributeRestore(projectId, '', '', db as any),
      ).resolves.toBeUndefined();
    });

    it('should validate restore and return true for valid data', async () => {
      populateTestData();
      const contributor = new CharacterRestoreContributor();

      const result = await contributor.validateRestore(projectId, '', db as any);
      expect(result).toBe(true);
    });

    it('should validate restore and return true for empty project', async () => {
      const contributor = new CharacterRestoreContributor();

      const result = await contributor.validateRestore(projectId, '', db as any);
      expect(result).toBe(true);
    });
  });

  // ================================================================
  // Import Contributor
  // ================================================================

  describe('CharacterImportContributor', () => {
    it('should remap project IDs and generate new UUIDs', async () => {
      populateTestData();
      const contributor = new CharacterImportContributor();

      const originalProjectId = projectId;
      const newProjectId = 'proj-import-new';

      // Insert a project row for the new project ID
      insertTestProject(db, newProjectId);

      // contributeImport remaps project_id and generates new UUIDs
      await contributor.contributeImport(originalProjectId, newProjectId, '', db as any);

      // Verify project_id was remapped
      const characters = db
        .prepare('SELECT * FROM t_character WHERE project_id = ?')
        .all(newProjectId) as Array<{ id: string; name: string }>;
      expect(characters).toHaveLength(1);
      expect(characters[0]!.name).toBe('Alice');

      // Verify old project_id has no characters
      const oldCharacters = db
        .prepare('SELECT * FROM t_character WHERE project_id = ?')
        .all(originalProjectId) as Array<unknown>;
      expect(oldCharacters).toHaveLength(0);
    });

    it('should validate import and return true for valid data', async () => {
      populateTestData();
      const contributor = new CharacterImportContributor();

      const result = await contributor.validateImport(projectId, '', db as any);
      expect(result).toBe(true);
    });
  });

  // ================================================================
  // Clone Contributor
  // ================================================================

  describe('CharacterCloneContributor', () => {
    it('should delete archived characters during contributeClone', async () => {
      populateTestData();

      // Archive the character
      service.archiveCharacter(projectId, service.listCharacters(projectId)[0]!.id);

      // Create target DB as a "verbatim copy" of source
      const targetProjectId = 'proj-clone-1';
      const targetDb = createTargetDatabase(targetProjectId);

      // Copy data from source to target (simulating verbatim DB copy)
      // Data retains sourceProjectId — remapProjectReferences changes it later
      copyCharacterData(db, targetDb, projectId, targetProjectId);

      // Verify archived character exists in target before cleanup
      const beforeChars = targetDb
        .prepare("SELECT * FROM t_character WHERE project_id = ? AND archive_status = 'ARCHIVED'")
        .all(projectId) as Array<unknown>;
      expect(beforeChars.length).toBeGreaterThan(0);

      const contributor = new CharacterCloneContributor();
      await contributor.contributeClone(projectId, '', targetProjectId, '', targetDb as any);

      // Archived characters should be deleted from target
      const afterChars = targetDb
        .prepare("SELECT * FROM t_character WHERE project_id = ? AND archive_status = 'ARCHIVED'")
        .all(projectId) as Array<unknown>;
      expect(afterChars).toHaveLength(0);

      targetDb.close();
    });

    it('should remap project references and generate new UUIDs', async () => {
      const { collectionId, characterId, defaultStateId } = populateTestData();

      // Create target DB as a "verbatim copy" of source
      const targetProjectId = 'proj-clone-2';
      const targetDb = createTargetDatabase(targetProjectId);

      // Copy data from source to target (simulating verbatim DB copy)
      copyCharacterData(db, targetDb, projectId, targetProjectId);

      const contributor = new CharacterCloneContributor();

      // Step 1: contributeClone (cleanup archived)
      await contributor.contributeClone(projectId, '', targetProjectId, '', targetDb as any);

      // Step 2: remapProjectReferences (remap project_id + generate new UUIDs)
      await contributor.remapProjectReferences(projectId, targetProjectId, targetDb as any);

      // Verify project_id was remapped
      const characters = targetDb
        .prepare('SELECT * FROM t_character WHERE project_id = ?')
        .all(targetProjectId) as Array<{ id: string; name: string }>;
      expect(characters).toHaveLength(1);
      expect(characters[0]!.name).toBe('Alice');

      // Verify IDs were remapped (new UUIDs generated)
      expect(characters[0]!.id).not.toBe(characterId);

      // Verify collections were remapped
      const collections = targetDb
        .prepare('SELECT * FROM t_character_collection WHERE project_id = ?')
        .all(targetProjectId) as Array<{ id: string }>;
      expect(collections).toHaveLength(1);
      expect(collections[0]!.id).not.toBe(collectionId);

      // Verify states were remapped
      const states = targetDb
        .prepare('SELECT * FROM t_character_state WHERE project_id = ?')
        .all(targetProjectId) as Array<{ id: string }>;
      expect(states).toHaveLength(2);
      for (const state of states) {
        expect(state.id).not.toBe(defaultStateId);
      }

      targetDb.close();
    });

    it('should validate clone and return true for valid data', async () => {
      populateTestData();

      const targetProjectId = 'proj-clone-3';
      const targetDb = createTargetDatabase(targetProjectId);
      copyCharacterData(db, targetDb, projectId, targetProjectId);

      const contributor = new CharacterCloneContributor();
      await contributor.contributeClone(projectId, '', targetProjectId, '', targetDb as any);
      await contributor.remapProjectReferences(projectId, targetProjectId, targetDb as any);

      const result = await contributor.validateClone(targetProjectId, '', targetDb as any);
      expect(result).toBe(true);

      targetDb.close();
    });

    it('should handle empty project clone without errors', async () => {
      const targetProjectId = 'proj-clone-4';
      const targetDb = createTargetDatabase(targetProjectId);

      const contributor = new CharacterCloneContributor();
      await contributor.contributeClone(projectId, '', targetProjectId, '', targetDb as any);
      await contributor.remapProjectReferences(projectId, targetProjectId, targetDb as any);

      const result = await contributor.validateClone(targetProjectId, '', targetDb as any);
      expect(result).toBe(true);

      targetDb.close();
    });
  });

  // ================================================================
  // Round-trip: Backup → Restore
  // ================================================================

  describe('Round-trip: Backup → Restore', () => {
    it('should create backup manifest and validate restore', async () => {
      populateTestData();

      const backupContributor = new CharacterBackupContributor();
      const stagingDir = createStagingDir();

      // Backup: write manifest
      await backupContributor.contributeBackup(projectId, '', stagingDir, db as any);

      // Validate backup
      const backupValid = await backupContributor.validateBackup(projectId, stagingDir);
      expect(backupValid).toBe(true);

      // Restore: validate data integrity
      const restoreContributor = new CharacterRestoreContributor();
      await restoreContributor.contributeRestore(projectId, '', stagingDir, db as any);

      const restoreValid = await restoreContributor.validateRestore(projectId, '', db as any);
      expect(restoreValid).toBe(true);
    });
  });

  // ================================================================
  // Round-trip: Clone (full flow)
  // ================================================================

  describe('Round-trip: Clone full flow', () => {
    it('should preserve data through contributeClone → remap → validate', async () => {
      populateTestData();

      const targetProjectId = 'proj-clone-roundtrip';
      const targetDb = createTargetDatabase(targetProjectId);
      copyCharacterData(db, targetDb, projectId, targetProjectId);

      const contributor = new CharacterCloneContributor();

      // Full clone flow
      await contributor.contributeClone(projectId, '', targetProjectId, '', targetDb as any);
      await contributor.remapProjectReferences(projectId, targetProjectId, targetDb as any);
      const valid = await contributor.validateClone(targetProjectId, '', targetDb as any);

      expect(valid).toBe(true);

      // Verify data in target
      const targetService = new CharacterService(targetDb as any);
      const collections = targetService.listCollections(targetProjectId);
      expect(collections).toHaveLength(1);

      const characters = targetService.listCharacters(targetProjectId);
      expect(characters).toHaveLength(1);
      expect(characters[0]!.name).toBe('Alice');

      targetDb.close();
    });
  });
});

// ---- Helper: Copy character data from source DB to target DB ----
// Simulates the "verbatim DB copy" that happens before contributors run.
// In the real clone flow, the target DB is a byte-for-byte copy of the source DB,
// so all project_id values remain as sourceProjectId. The remapProjectReferences
// step (called after contributeClone) is what remaps project_id to targetProjectId.
function copyCharacterData(
  sourceDb: BetterSqlite3Database,
  targetDb: BetterSqlite3Database,
  sourceProjectId: string,
  _targetProjectId: string,
): void {
  // Copy collections — keep sourceProjectId (verbatim copy)
  const collections = sourceDb
    .prepare('SELECT * FROM t_character_collection WHERE project_id = ?')
    .all(sourceProjectId);
  for (const coll of collections) {
    targetDb
      .prepare(
        `INSERT INTO t_character_collection (id, project_id, name, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        coll['id'],
        sourceProjectId, // verbatim copy keeps source project_id
        coll['name'],
        coll['sort_order'],
        coll['created_at'],
        coll['updated_at'],
      );
  }

  // Copy characters — keep sourceProjectId
  const characters = sourceDb
    .prepare('SELECT * FROM t_character WHERE project_id = ?')
    .all(sourceProjectId);
  for (const char of characters) {
    targetDb
      .prepare(
        `INSERT INTO t_character (id, project_id, collection_id, name, aliases, role_label, default_state_id, archive_status, archived_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        char['id'],
        sourceProjectId,
        char['collection_id'],
        char['name'],
        char['aliases'] ?? null,
        char['role_label'] ?? null,
        char['default_state_id'],
        char['archive_status'] ?? 'ACTIVE',
        char['archived_at'] ?? null,
        char['created_at'],
        char['updated_at'],
      );
  }

  // Copy states — keep sourceProjectId
  const states = sourceDb
    .prepare('SELECT * FROM t_character_state WHERE project_id = ?')
    .all(sourceProjectId);
  for (const state of states) {
    targetDb
      .prepare(
        `INSERT INTO t_character_state (id, project_id, character_id, name, age_label, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        state['id'],
        sourceProjectId,
        state['character_id'],
        state['name'],
        state['age_label'] ?? null,
        state['created_at'],
        state['updated_at'],
      );
  }

  // Copy timeline events — keep sourceProjectId
  const events = sourceDb
    .prepare('SELECT * FROM t_character_timeline_event WHERE project_id = ?')
    .all(sourceProjectId);
  for (const event of events) {
    targetDb
      .prepare(
        `INSERT INTO t_character_timeline_event (id, project_id, event_type, title, description, order_index, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        event['id'],
        sourceProjectId,
        event['event_type'],
        event['title'],
        event['description'] ?? null,
        event['order_index'] ?? 0,
        event['created_at'],
        event['updated_at'],
      );
  }

  // Copy timeline participants — keep sourceProjectId
  const participants = sourceDb
    .prepare('SELECT * FROM t_character_timeline_event_participant WHERE project_id = ?')
    .all(sourceProjectId);
  for (const p of participants) {
    targetDb
      .prepare(
        `INSERT INTO t_character_timeline_event_participant (id, project_id, event_id, character_id, resulting_state_id, participant_role, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        p['id'],
        sourceProjectId,
        p['event_id'],
        p['character_id'],
        p['resulting_state_id'] ?? null,
        p['participant_role'] ?? null,
        p['created_at'],
      );
  }
}
