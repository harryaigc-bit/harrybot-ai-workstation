/**
 * FK ON Integration Test
 *
 * M05 FINAL CHECK 1 — Verifies Character Engine FK constraints work correctly
 * when PRAGMA foreign_keys = ON (the production default).
 *
 * This test does NOT disable FK constraints. All operations must succeed
 * with FK enforcement active, proving the production database integrity.
 *
 * Cases:
 *   A — Character → CharacterState normal relation
 *   B — Invalid CharacterState FK rejected by database
 *   C — Character → AssetReference normal relation
 *   D — Character delete protection
 *   E — CharacterState delete protection / reference handling
 *   F — Cross-project reference rejection
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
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
import { createAssetTables } from '@hairuibo/asset-core/src/test-helpers/asset-schema';
import { CharacterService } from './character-service';
import {
  CharacterAssetService,
  CHARACTER_ASSET_ROLES,
  CHARACTER_DOMAIN_TYPE,
  CHARACTER_STATE_TARGET_TYPE,
} from './character-asset-service';
import { AssetReferenceService } from '@hairuibo/asset-core/src/asset-reference-service';

/**
 * Create a test database with ALL required tables and FK ON.
 * This mirrors the real project DB setup as closely as possible.
 */
function createFkOnDatabase(): BetterSqlite3Database {
  const db = createTestDatabase();

  // Verify FK is ON (createTestDatabase enables it by default)
  const fkResult = db.prepare('PRAGMA foreign_keys').get();
  if (fkResult?.['foreign_keys'] !== 1) {
    db.exec('PRAGMA foreign_keys = ON');
  }

  // Re-verify FK is ON
  const verify = db.prepare('PRAGMA foreign_keys').get();
  if (verify?.['foreign_keys'] !== 1) {
    throw new Error('Failed to enable foreign_keys pragma');
  }

  // Create all tables (project, character, asset)
  createProjectTable(db);
  createCharacterTables(db);
  createAssetTables(db);

  return db;
}

/**
 * Insert a test asset row. Returns the asset ID.
 */
function insertTestAsset(
  db: BetterSqlite3Database,
  projectId: string,
  name = 'Test Asset',
): string {
  const id = `asset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO t_asset (id, project_id, type, name, mime_type, storage_path, size_bytes, hash_sha256, created_at, updated_at)
     VALUES (?, ?, 'image', ?, 'image/png', '/test/asset.png', 1024, 'abc123', ?, ?)`,
  ).run(id, projectId, name, now, now);
  return id;
}

describe('FK ON Integration', () => {
  let db: BetterSqlite3Database;
  let service: CharacterService;
  const projectId = 'proj-fk-test-1';

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createFkOnDatabase();
    insertTestProject(db, projectId);
    service = new CharacterService(db as any);
  });

  afterEach(() => {
    db.close();
  });

  // ================================================================
  // Pragma Verification
  // ================================================================

  describe('PRAGMA foreign_keys = ON verification', () => {
    it('must have foreign_keys = ON at test start', () => {
      const result = db.prepare('PRAGMA foreign_keys').get() as Record<string, unknown>;
      expect(result['foreign_keys']).toBe(1);
    });

    it('must reject FK violation — insert state with non-existent character_id', () => {
      const stateId = 'state-fk-violation-test';
      const now = new Date().toISOString();
      expect(() => {
        db.prepare(
          `INSERT INTO t_character_state (id, project_id, character_id, name, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(stateId, projectId, 'non-existent-character-id', 'FK Test State', now, now);
      }).toThrow(/FOREIGN KEY/);
    });
  });

  // ================================================================
  // Case A — Character → CharacterState normal relation
  // ================================================================

  describe('Case A: Character → CharacterState normal relation', () => {
    it('should create Character with default State under FK ON', () => {
      const coll = service.createCollection({ projectId, name: 'FK Test Collection' });
      const result = service.createCharacter({
        projectId,
        collectionId: coll.id,
        name: 'FK Test Character',
      });

      // Character and default state both exist
      expect(result.character.id).toBeTruthy();
      expect(result.defaultState.id).toBeTruthy();
      expect(result.character.defaultStateId).toBe(result.defaultState.id);

      // State correctly references character
      expect(result.defaultState.characterId).toBe(result.character.id);

      // No orphan states — state count matches
      const states = service.listStates(projectId, result.character.id);
      expect(states).toHaveLength(1);
    });

    it('should query Effective Profile without FK issues', () => {
      const coll = service.createCollection({ projectId, name: 'FK Profile Collection' });
      const { character } = service.createCharacter({
        projectId,
        collectionId: coll.id,
        name: 'Profile Character',
      });

      const profile = service.getEffectiveProfile(projectId, character.id);
      expect(profile.characterId).toBe(character.id);
      expect(profile.stateId).toBe(character.defaultStateId);
      expect(profile.characterName).toBe('Profile Character');
    });

    it('should create additional states under FK ON', () => {
      const coll = service.createCollection({ projectId, name: 'FK States Collection' });
      const { character } = service.createCharacter({
        projectId,
        collectionId: coll.id,
        name: 'States Character',
      });

      const state2 = service.createState({ projectId, characterId: character.id, name: 'State 2' });
      expect(state2.characterId).toBe(character.id);

      const states = service.listStates(projectId, character.id);
      expect(states).toHaveLength(2);
    });
  });

  // ================================================================
  // Case B — Invalid CharacterState FK rejected by database
  // ================================================================

  describe('Case B: Invalid CharacterState FK rejected', () => {
    it('must reject INSERT with non-existent character_id', () => {
      const now = new Date().toISOString();
      expect(() => {
        db.prepare(
          `INSERT INTO t_character_state (id, project_id, character_id, name, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).run('state-invalid-fk', projectId, 'uuid-that-does-not-exist', 'Orphan State', now, now);
      }).toThrow(/FOREIGN KEY/);
    });

    it('must not produce orphan records after FK rejection', () => {
      const now = new Date().toISOString();
      try {
        db.prepare(
          `INSERT INTO t_character_state (id, project_id, character_id, name, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).run('state-orphan-check', projectId, 'non-existent-char', 'Orphan', now, now);
      } catch {
        // Expected FK violation
      }

      // Verify no orphan record was created
      const row = db
        .prepare(`SELECT * FROM t_character_state WHERE id = ?`)
        .get('state-orphan-check');
      expect(row).toBeUndefined();
    });

    it('service.createState must reject non-existent characterId', () => {
      expect(() => {
        service.createState({
          projectId,
          characterId: 'non-existent-character',
          name: 'Invalid State',
        });
      }).toThrow();
    });
  });

  // ================================================================
  // Case C — Character → AssetReference normal relation
  // ================================================================

  describe('Case C: Character → AssetReference normal relation', () => {
    it('should bind asset to character state via AssetReferenceService', () => {
      const coll = service.createCollection({ projectId, name: 'FK Asset Collection' });
      const { defaultState } = service.createCharacter({
        projectId,
        collectionId: coll.id,
        name: 'Asset Character',
      });

      // Create a real asset
      const assetId = insertTestAsset(db, projectId, 'Character Portrait');

      // Use real AssetReferenceService (not mock)
      const refService = new AssetReferenceService(db as any);
      const assetService = new CharacterAssetService(db as any, refService);

      // Bind asset to state
      const ref = assetService.bindAssetToState(
        projectId,
        assetId,
        defaultState.id,
        CHARACTER_ASSET_ROLES.PORTRAIT,
      );

      // Verify reference properties
      expect(ref.domainType).toBe(CHARACTER_DOMAIN_TYPE);
      expect(ref.targetType).toBe(CHARACTER_STATE_TARGET_TYPE);
      expect(ref.targetId).toBe(defaultState.id);
      expect(ref.role).toBe(CHARACTER_ASSET_ROLES.PORTRAIT);
    });

    it('should list character references through AssetReferenceService', () => {
      const coll = service.createCollection({ projectId, name: 'FK Ref Collection' });
      const { character, defaultState } = service.createCharacter({
        projectId,
        collectionId: coll.id,
        name: 'Ref Character',
      });

      const assetId = insertTestAsset(db, projectId, 'Ref Asset');
      const refService = new AssetReferenceService(db as any);
      const assetService = new CharacterAssetService(db as any, refService);

      assetService.bindAssetToState(
        projectId,
        assetId,
        defaultState.id,
        CHARACTER_ASSET_ROLES.FACE_CLOSEUP,
      );

      const refs = assetService.listCharacterReferences(projectId, character.id);
      expect(refs.total).toBe(1);
      expect(refs.references[0]!.role).toBe(CHARACTER_ASSET_ROLES.FACE_CLOSEUP);
    });

    it('should resolve portrait through real AssetReferenceService', () => {
      const coll = service.createCollection({ projectId, name: 'FK Resolve Collection' });
      const { defaultState } = service.createCharacter({
        projectId,
        collectionId: coll.id,
        name: 'Resolve Character',
      });

      const assetId = insertTestAsset(db, projectId, 'Portrait Asset');
      const refService = new AssetReferenceService(db as any);
      const assetService = new CharacterAssetService(db as any, refService);

      assetService.bindAssetToState(
        projectId,
        assetId,
        defaultState.id,
        CHARACTER_ASSET_ROLES.PORTRAIT,
      );

      const resolved = assetService.resolvePortrait(projectId, defaultState.id);
      expect(resolved).not.toBeNull();
      expect(resolved!.assetId).toBe(assetId);
      expect(resolved!.role).toBe(CHARACTER_ASSET_ROLES.PORTRAIT);
    });
  });

  // ================================================================
  // Case D — Character delete protection
  // ================================================================

  describe('Case D: Character delete protection', () => {
    it('should allow deleting character with no references (service path)', () => {
      const coll = service.createCollection({ projectId, name: 'FK Delete Collection' });
      const { character } = service.createCharacter({
        projectId,
        collectionId: coll.id,
        name: 'Delete Character',
      });

      // Check delete guard — should be deletable (no timeline participants)
      const guard = service.checkCharacterDeleteGuard(projectId, character.id);
      expect(guard.canDelete).toBe(true);

      // Delete via service
      const deleted = service.deleteCharacter(projectId, character.id);
      expect(deleted).toBe(true);

      // Verify character is gone
      expect(() => service.getCharacter(projectId, character.id)).toThrow();

      // Verify states are cascade-deleted
      const states = db
        .prepare(`SELECT * FROM t_character_state WHERE character_id = ?`)
        .all(character.id);
      expect(states).toHaveLength(0);
    });

    it('should block deleting character with timeline participants (service guard)', () => {
      const coll = service.createCollection({ projectId, name: 'FK Guard Collection' });
      const { character } = service.createCharacter({
        projectId,
        collectionId: coll.id,
        name: 'Guarded Character',
      });

      // Add a timeline participant
      const eventRepo = service.getTimelineEventRepository();
      const event = eventRepo.create({ projectId, eventType: 'STORY', title: 'Guard Event' });
      const participantRepo = service.getTimelineParticipantRepository();
      participantRepo.add({
        projectId,
        eventId: event.id,
        characterId: character.id,
        participantRole: 'PROTAGONIST',
      });

      // Check delete guard — should NOT be deletable
      const guard = service.checkCharacterDeleteGuard(projectId, character.id);
      expect(guard.canDelete).toBe(false);
      expect(guard.references.length).toBeGreaterThan(0);
      expect(guard.references.some((r) => r.sourceType === 'TIMELINE_PARTICIPANT')).toBe(true);

      // Attempt delete without force should throw
      expect(() => service.deleteCharacter(projectId, character.id, false)).toThrow();
    });

    it('should allow force-deleting character with references (service path)', () => {
      const coll = service.createCollection({ projectId, name: 'FK Force Collection' });
      const { character } = service.createCharacter({
        projectId,
        collectionId: coll.id,
        name: 'Force Delete Character',
      });

      // Add a timeline participant
      const eventRepo = service.getTimelineEventRepository();
      const event = eventRepo.create({ projectId, eventType: 'STORY', title: 'Force Event' });
      const participantRepo = service.getTimelineParticipantRepository();
      participantRepo.add({
        projectId,
        eventId: event.id,
        characterId: character.id,
        participantRole: 'PROTAGONIST',
      });

      // Force delete should succeed
      const deleted = service.deleteCharacter(projectId, character.id, true);
      expect(deleted).toBe(true);

      // Verify character and states are gone
      expect(() => service.getCharacter(projectId, character.id)).toThrow();
    });

    it('database CASCADE DELETE should remove states when character is deleted', () => {
      const coll = service.createCollection({ projectId, name: 'FK Cascade Collection' });
      const { character } = service.createCharacter({
        projectId,
        collectionId: coll.id,
        name: 'Cascade Character',
      });

      // Create additional state
      service.createState({ projectId, characterId: character.id, name: 'Extra State' });

      // Verify states exist
      const statesBefore = service.listStates(projectId, character.id);
      expect(statesBefore.length).toBeGreaterThanOrEqual(2);

      // Delete character directly via repository (bypasses service guard)
      // This tests the DB-level CASCADE DELETE
      db.prepare(`DELETE FROM t_character WHERE id = ?`).run(character.id);

      // Verify all states are cascade-deleted
      const statesAfter = db
        .prepare(`SELECT * FROM t_character_state WHERE character_id = ?`)
        .all(character.id);
      expect(statesAfter).toHaveLength(0);
    });
  });

  // ================================================================
  // Case E — CharacterState delete protection / reference handling
  // ================================================================

  describe('Case E: CharacterState delete protection', () => {
    it('should block deleting the last remaining state', () => {
      const coll = service.createCollection({ projectId, name: 'FK State Guard Collection' });
      const { defaultState } = service.createCharacter({
        projectId,
        collectionId: coll.id,
        name: 'State Guard Character',
      });

      // Only 1 state (the default) — cannot delete
      expect(() => service.deleteState(projectId, defaultState.id)).toThrow();

      // State should still exist
      const state = service.getState(projectId, defaultState.id);
      expect(state.id).toBe(defaultState.id);
    });

    it('should block deleting the default state even with multiple states', () => {
      const coll = service.createCollection({ projectId, name: 'FK Default State Collection' });
      const { character, defaultState } = service.createCharacter({
        projectId,
        collectionId: coll.id,
        name: 'Default State Character',
      });

      // Create a second state
      const state2 = service.createState({
        projectId,
        characterId: character.id,
        name: 'Second State',
      });

      // Default state cannot be deleted (must reassign first)
      expect(() => service.deleteState(projectId, defaultState.id)).toThrow();

      // Set state2 as new default
      service.setDefaultState(projectId, character.id, state2.id);

      // Now the old default can be deleted (it's no longer the default, and there are 2 states)
      const deleted = service.deleteState(projectId, defaultState.id);
      expect(deleted).toBe(true);
    });

    it('should allow deleting non-default state when multiple exist', () => {
      const coll = service.createCollection({ projectId, name: 'FK State Delete Collection' });
      const { character } = service.createCharacter({
        projectId,
        collectionId: coll.id,
        name: 'State Delete Character',
      });

      const state2 = service.createState({
        projectId,
        characterId: character.id,
        name: 'Deletable State',
      });
      service.createState({ projectId, characterId: character.id, name: 'Third State' });

      // Non-default state can be deleted
      const deleted = service.deleteState(projectId, state2.id);
      expect(deleted).toBe(true);

      // State should be gone
      expect(() => service.getState(projectId, state2.id)).toThrow();
    });

    it('should not leave dangling references after state deletion', () => {
      const coll = service.createCollection({ projectId, name: 'FK Dangling Collection' });
      const { character } = service.createCharacter({
        projectId,
        collectionId: coll.id,
        name: 'Dangling Character',
      });

      const state2 = service.createState({
        projectId,
        characterId: character.id,
        name: 'To Delete',
      });
      service.createState({ projectId, characterId: character.id, name: 'Keeper' });

      // Delete state2
      service.deleteState(projectId, state2.id);

      // Verify no dangling references in the database
      const danglingStates = db
        .prepare(`SELECT * FROM t_character_state WHERE character_id = ? AND id = ?`)
        .all(character.id, state2.id);
      expect(danglingStates).toHaveLength(0);

      // Other states are intact
      const remainingStates = service.listStates(projectId, character.id);
      expect(remainingStates.length).toBeGreaterThanOrEqual(2); // default + state3
    });
  });

  // ================================================================
  // Case F — Cross-project reference rejection
  // ================================================================

  describe('Case F: Cross-project reference rejection', () => {
    const projectBId = 'proj-fk-test-B';

    beforeEach(() => {
      // Create a second project in the same database
      insertTestProject(db, projectBId);
    });

    it('should reject creating state in wrong project context', () => {
      const collA = service.createCollection({ projectId, name: 'Project A Collection' });
      const { character } = service.createCharacter({
        projectId,
        collectionId: collA.id,
        name: 'Project A Character',
      });

      // Attempt to create state with characterId from project A but projectId B
      // The service validates characterId belongs to the given projectId
      expect(() => {
        service.createState({
          projectId: projectBId,
          characterId: character.id,
          name: 'Cross Project State',
        });
      }).toThrow();

      // Verify no state was created in project B
      const statesB = db
        .prepare(`SELECT * FROM t_character_state WHERE project_id = ? AND character_id = ?`)
        .all(projectBId, character.id);
      expect(statesB).toHaveLength(0);
    });

    it('should reject asset binding to state in wrong project', () => {
      const collA = service.createCollection({ projectId, name: 'Project A Asset Collection' });
      const { defaultState } = service.createCharacter({
        projectId,
        collectionId: collA.id,
        name: 'Project A Asset Character',
      });

      // Create an asset in project B
      const assetBId = insertTestAsset(db, projectBId, 'Project B Asset');

      // AssetReferenceService validates project ownership
      const refService = new AssetReferenceService(db as any);
      const assetService = new CharacterAssetService(db as any, refService);

      // Attempt to bind project B asset to project A state
      // AssetReferenceService should reject because asset belongs to project B
      expect(() => {
        assetService.bindAssetToState(
          projectBId,
          assetBId,
          defaultState.id,
          CHARACTER_ASSET_ROLES.PORTRAIT,
        );
      }).toThrow();

      // Verify no reference was created
      const refs = assetService.listStateReferences(projectId, defaultState.id);
      expect(refs.total).toBe(0);
    });

    it('should reject moving character to collection in different project', () => {
      const collA = service.createCollection({ projectId, name: 'Project A Move Collection' });
      const collB = service.createCollection({
        projectId: projectBId,
        name: 'Project B Move Collection',
      });
      const { character } = service.createCharacter({
        projectId,
        collectionId: collA.id,
        name: 'Move Character',
      });

      // Attempt to move character to project B's collection
      // Service validates target collection belongs to same project
      expect(() => {
        service.moveCharacter(projectId, character.id, collB.id);
      }).toThrow();

      // Character should still be in project A's collection
      const char = service.getCharacter(projectId, character.id);
      expect(char.collectionId).toBe(collA.id);
    });

    it('project A data should be unchanged after rejected cross-project operations', () => {
      const collA = service.createCollection({ projectId, name: 'Project A Integrity Collection' });
      const { character } = service.createCharacter({
        projectId,
        collectionId: collA.id,
        name: 'Integrity Character',
      });

      // Snapshot project A data
      const charsBefore = service.listCharacters(projectId);
      const statesBefore = service.listStates(projectId, character.id);

      // Attempt various cross-project operations (all should fail)
      try {
        service.createState({ projectId: projectBId, characterId: character.id, name: 'Cross' });
      } catch {
        /* expected */
      }

      // Verify project A data unchanged
      const charsAfter = service.listCharacters(projectId);
      const statesAfter = service.listStates(projectId, character.id);

      expect(charsAfter).toHaveLength(charsBefore.length);
      expect(statesAfter).toHaveLength(statesBefore.length);
    });
  });
});
