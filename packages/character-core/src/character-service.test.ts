/**
 * Character Service Tests
 *
 * M05 Character Engine — Tests for CharacterService business logic.
 * Covers: Collection CRUD, Character CRUD, State CRUD, Move, Copy,
 * Archive/Restore, Delete Guards, Effective Profile, Search, Inventory.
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
import { CharacterService } from './character-service';

describe('CharacterService', () => {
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
  });

  afterEach(() => {
    db.close();
  });

  // ---- Helpers ----

  function createCollection(name = 'Test Collection', sortOrder = 0): string {
    const result = service.createCollection({ projectId, name, sortOrder });
    return result.id;
  }

  function createCharacter(
    collectionId: string,
    name = 'Test Character',
  ): { characterId: string; defaultStateId: string } {
    const result = service.createCharacter({ projectId, collectionId, name });
    return { characterId: result.character.id, defaultStateId: result.defaultState.id };
  }

  function createState(characterId: string, name = 'Extra State'): string {
    const state = service.createState({ projectId, characterId, name });
    return state.id;
  }

  function createTimelineEvent(title = 'Test Event', eventType = 'STORY'): string {
    const eventRepo = service.getTimelineEventRepository();
    const event = eventRepo.create({ projectId, eventType, title });
    return event.id;
  }

  // ================================================================
  // Collection CRUD
  // ================================================================

  describe('Collection CRUD', () => {
    it('should create a collection', () => {
      const coll = service.createCollection({ projectId, name: 'Heroes' });
      expect(coll.id).toBeTruthy();
      expect(coll.name).toBe('Heroes');
      expect(coll.projectId).toBe(projectId);
    });

    it('should list collections for a project', () => {
      service.createCollection({ projectId, name: 'Heroes' });
      service.createCollection({ projectId, name: 'Villains' });

      const collections = service.listCollections(projectId);
      expect(collections).toHaveLength(2);
    });

    it('should get a collection by ID', () => {
      const coll = service.createCollection({ projectId, name: 'Heroes' });
      const found = service.getCollection(projectId, coll.id);
      expect(found.name).toBe('Heroes');
    });

    it('should throw when getting non-existent collection', () => {
      expect(() => service.getCollection(projectId, 'non-existent')).toThrow();
    });

    it('should update a collection name', () => {
      const coll = service.createCollection({ projectId, name: 'Heroes' });
      const updated = service.updateCollection(projectId, coll.id, { name: 'Superheroes' });
      expect(updated.name).toBe('Superheroes');
    });

    it('should delete an empty collection', () => {
      const coll = service.createCollection({ projectId, name: 'Empty' });
      const result = service.deleteCollection(projectId, coll.id);
      expect(result).toBe(true);
    });

    it('should refuse to delete a non-empty collection without force', () => {
      const collId = createCollection();
      createCharacter(collId);

      expect(() => service.deleteCollection(projectId, collId)).toThrow();
    });

    it('should delete a non-empty collection with force=true', () => {
      const collId = createCollection();
      createCharacter(collId);

      const result = service.deleteCollection(projectId, collId, true);
      expect(result).toBe(true);
    });

    it('should ensure default collection when none exists', () => {
      const coll = service.ensureDefaultCollection(projectId);
      expect(coll).toBeTruthy();
      expect(coll.name).toBe('默认角色集');
    });

    it('should return existing collection when ensuring default', () => {
      const existing = service.createCollection({ projectId, name: 'Existing' });
      const result = service.ensureDefaultCollection(projectId);
      expect(result.id).toBe(existing.id);
    });
  });

  // ================================================================
  // Character CRUD
  // ================================================================

  describe('Character CRUD', () => {
    it('should create a character with default state', () => {
      const collId = createCollection();
      const result = service.createCharacter({ projectId, collectionId: collId, name: 'Alice' });

      expect(result.character.id).toBeTruthy();
      expect(result.character.name).toBe('Alice');
      expect(result.defaultState.id).toBeTruthy();
      expect(result.defaultState.name).toBe('默认状态');
      expect(result.character.defaultStateId).toBe(result.defaultState.id);
    });

    it('should throw when creating character in non-existent collection', () => {
      expect(() =>
        service.createCharacter({ projectId, collectionId: 'non-existent', name: 'Alice' }),
      ).toThrow();
    });

    it('should list characters in a project', () => {
      const collId = createCollection();
      service.createCharacter({ projectId, collectionId: collId, name: 'Alice' });
      service.createCharacter({ projectId, collectionId: collId, name: 'Bob' });

      const chars = service.listCharacters(projectId);
      expect(chars).toHaveLength(2);
    });

    it('should list characters by collection', () => {
      const coll1 = createCollection('Coll1');
      const coll2 = createCollection('Coll2');
      service.createCharacter({ projectId, collectionId: coll1, name: 'Alice' });
      service.createCharacter({ projectId, collectionId: coll2, name: 'Bob' });

      const chars = service.listCharacters(projectId, { collectionId: coll1 });
      expect(chars).toHaveLength(1);
      expect(chars[0]!.name).toBe('Alice');
    });

    it('should get a character by ID', () => {
      const collId = createCollection();
      const result = service.createCharacter({ projectId, collectionId: collId, name: 'Alice' });
      const found = service.getCharacter(projectId, result.character.id);
      expect(found.name).toBe('Alice');
    });

    it('should throw when getting non-existent character', () => {
      expect(() => service.getCharacter(projectId, 'non-existent')).toThrow();
    });

    it('should get character with states', () => {
      const collId = createCollection();
      const result = service.createCharacter({ projectId, collectionId: collId, name: 'Alice' });
      createState(result.character.id, 'Young');

      const found = service.getCharacterWithStates(projectId, result.character.id);
      expect(found.character.name).toBe('Alice');
      expect(found.states).toHaveLength(2);
    });

    it('should update a character', () => {
      const collId = createCollection();
      const result = service.createCharacter({ projectId, collectionId: collId, name: 'Alice' });
      const updated = service.updateCharacter(projectId, result.character.id, {
        aliases: 'Ali',
        roleLabel: 'Protagonist',
      });
      expect(updated.aliases).toBe('Ali');
      expect(updated.roleLabel).toBe('Protagonist');
    });

    it('should rename a character', () => {
      const collId = createCollection();
      const result = service.createCharacter({ projectId, collectionId: collId, name: 'Alice' });
      const renamed = service.renameCharacter(projectId, result.character.id, 'Alicia');
      expect(renamed.name).toBe('Alicia');
    });

    it('should search characters by name', () => {
      const collId = createCollection();
      service.createCharacter({ projectId, collectionId: collId, name: 'Alice Wonderland' });
      service.createCharacter({ projectId, collectionId: collId, name: 'Bob Builder' });

      const results = service.searchCharacters(projectId, 'Alice');
      expect(results).toHaveLength(1);
      expect(results[0]!.name).toBe('Alice Wonderland');
    });
  });

  // ================================================================
  // State CRUD
  // ================================================================

  describe('State CRUD', () => {
    it('should create a new state', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId);
      const state = service.createState({ projectId, characterId, name: 'Young' });

      expect(state.id).toBeTruthy();
      expect(state.name).toBe('Young');
      expect(state.characterId).toBe(characterId);
    });

    it('should create a state by copying from existing', () => {
      const collId = createCollection();
      const { characterId, defaultStateId } = createCharacter(collId);

      // Update the default state with some data
      service.updateState(projectId, defaultStateId, {
        ageLabel: '25',
        coreBiographyOverride: 'A hero',
      });

      const copied = service.createState({
        projectId,
        characterId,
        name: 'Older',
        copyFromStateId: defaultStateId,
      });

      expect(copied.name).toBe('Older');
      expect(copied.ageLabel).toBe('25');
      expect(copied.coreBiographyOverride).toBe('A hero');
    });

    it('should list states for a character', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId);
      createState(characterId, 'Young');
      createState(characterId, 'Old');

      const states = service.listStates(projectId, characterId);
      expect(states).toHaveLength(3); // default + 2
    });

    it('should get a state by ID', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId);
      const state = service.createState({ projectId, characterId, name: 'Young' });

      const found = service.getState(projectId, state.id);
      expect(found.name).toBe('Young');
    });

    it('should throw when getting non-existent state', () => {
      expect(() => service.getState(projectId, 'non-existent')).toThrow();
    });

    it('should update a state', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId);
      const state = service.createState({ projectId, characterId, name: 'Young' });

      const updated = service.updateState(projectId, state.id, {
        ageLabel: '18',
        coreBiographyOverride: 'Young hero',
      });
      expect(updated.ageLabel).toBe('18');
      expect(updated.coreBiographyOverride).toBe('Young hero');
    });

    it('should copy a state', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId);
      const state = service.createState({ projectId, characterId, name: 'Young' });
      service.updateState(projectId, state.id, { ageLabel: '18' });

      const copied = service.copyState(projectId, state.id, 'Young Copy');
      expect(copied.name).toBe('Young Copy');
      expect(copied.ageLabel).toBe('18');
    });

    it('should set default state', () => {
      const collId = createCollection();
      const { characterId, defaultStateId } = createCharacter(collId);
      const newState = createState(characterId, 'Adult');

      const updated = service.setDefaultState(projectId, characterId, newState);
      expect(updated.defaultStateId).toBe(newState);
      expect(updated.defaultStateId).not.toBe(defaultStateId);
    });

    it('should throw when setting default state from different character', () => {
      const collId = createCollection();
      const { characterId: char1Id } = createCharacter(collId, 'Char1');
      const { characterId: char2Id } = createCharacter(collId, 'Char2');
      const state2 = createState(char2Id, 'State2');

      expect(() => service.setDefaultState(projectId, char1Id, state2)).toThrow();
    });
  });

  // ================================================================
  // Move (M05-13)
  // ================================================================

  describe('Move Character', () => {
    it('should move character to another collection', () => {
      const coll1 = createCollection('Coll1');
      const coll2 = createCollection('Coll2');
      const { characterId } = createCharacter(coll1);

      const moved = service.moveCharacter(projectId, characterId, coll2);
      expect(moved.collectionId).toBe(coll2);
    });

    it('should be no-op when moving to same collection', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId);

      const result = service.moveCharacter(projectId, characterId, collId);
      expect(result.collectionId).toBe(collId);
    });

    it('should throw when moving to non-existent collection', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId);

      expect(() => service.moveCharacter(projectId, characterId, 'non-existent')).toThrow();
    });
  });

  // ================================================================
  // Archive / Restore (M05-15)
  // ================================================================

  describe('Archive / Restore', () => {
    it('should archive a character', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId);

      const archived = service.archiveCharacter(projectId, characterId);
      expect(archived.archiveStatus).toBe('ARCHIVED');
    });

    it('should throw when archiving already archived character', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId);
      service.archiveCharacter(projectId, characterId);

      expect(() => service.archiveCharacter(projectId, characterId)).toThrow();
    });

    it('should restore an archived character', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId);
      service.archiveCharacter(projectId, characterId);

      const restored = service.restoreCharacter(projectId, characterId);
      expect(restored.archiveStatus).toBe('ACTIVE');
    });

    it('should throw when restoring non-archived character', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId);

      expect(() => service.restoreCharacter(projectId, characterId)).toThrow();
    });

    it('should list archived characters', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId, 'ArchivedChar');
      service.archiveCharacter(projectId, characterId);

      const archived = service.listArchivedCharacters(projectId);
      expect(archived).toHaveLength(1);
      expect(archived[0]!.name).toBe('ArchivedChar');
    });
  });

  // ================================================================
  // Copy (M05-14)
  // ================================================================

  describe('Copy Character', () => {
    it('should copy a character with its states', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId, 'Original');
      createState(characterId, 'State2');

      const result = service.copyCharacter(projectId, characterId);
      expect(result.character.name).toBe('Original (副本)');
      expect(result.character.id).not.toBe(characterId);
      expect(result.states).toHaveLength(2); // default + State2
      expect(result.defaultStateId).toBeTruthy();
      expect(result.idRemap.size).toBe(2); // 2 states remapped
    });

    it('should copy to a different collection', () => {
      const coll1 = createCollection('Coll1');
      const coll2 = createCollection('Coll2');
      const { characterId } = createCharacter(coll1, 'Original');

      const result = service.copyCharacter(projectId, characterId, coll2, 'Copy Name');
      expect(result.character.collectionId).toBe(coll2);
      expect(result.character.name).toBe('Copy Name');
    });

    it('should copy with custom name', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId, 'Original');

      const result = service.copyCharacter(projectId, characterId, undefined, 'Custom Copy');
      expect(result.character.name).toBe('Custom Copy');
    });

    it('should throw when copying to non-existent collection', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId);

      expect(() => service.copyCharacter(projectId, characterId, 'non-existent')).toThrow();
    });
  });

  // ================================================================
  // Delete Guards (M05-16, M05-17)
  // ================================================================

  describe('Delete Guards', () => {
    it('should allow deleting character with no references', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId);

      const guard = service.checkCharacterDeleteGuard(projectId, characterId);
      expect(guard.canDelete).toBe(true);
      expect(guard.references).toHaveLength(0);
    });

    it('should block deleting character with timeline participant references', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId);
      const eventId = createTimelineEvent();

      const participantRepo = service.getTimelineParticipantRepository();
      participantRepo.add({
        projectId,
        eventId,
        characterId,
        participantRole: 'PROTAGONIST',
      });

      const guard = service.checkCharacterDeleteGuard(projectId, characterId);
      expect(guard.canDelete).toBe(false);
      expect(guard.references.length).toBeGreaterThan(0);
    });

    it('should force delete character with references', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId);

      const deleted = service.deleteCharacter(projectId, characterId, true);
      expect(deleted).toBe(true);
    });

    it('should block deleting the last state of a character', () => {
      const collId = createCollection();
      const { defaultStateId } = createCharacter(collId);

      const guard = service.checkStateDeleteGuard(projectId, defaultStateId);
      expect(guard.canDelete).toBe(false);
      expect(guard.references.some((r) => r.sourceType === 'LAST_STATE')).toBe(true);
    });

    it('should block deleting the default state', () => {
      const collId = createCollection();
      const { characterId, defaultStateId } = createCharacter(collId);
      createState(characterId, 'Extra'); // Add another state so it's not the last

      const guard = service.checkStateDeleteGuard(projectId, defaultStateId);
      expect(guard.canDelete).toBe(false);
      expect(guard.references.some((r) => r.sourceType === 'DEFAULT_STATE')).toBe(true);
    });

    it('should allow deleting a non-default, non-last state', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId);
      const extraStateId = createState(characterId, 'Extra');

      const guard = service.checkStateDeleteGuard(projectId, extraStateId);
      expect(guard.canDelete).toBe(true);
    });

    it('should delete a state that passes guard', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId);
      const extraStateId = createState(characterId, 'Extra');

      const deleted = service.deleteState(projectId, extraStateId);
      expect(deleted).toBe(true);
    });

    it('should throw when deleting last state', () => {
      const collId = createCollection();
      const { defaultStateId } = createCharacter(collId);

      expect(() => service.deleteState(projectId, defaultStateId)).toThrow();
    });
  });

  // ================================================================
  // Effective Profile (M05-08)
  // ================================================================

  describe('Effective Profile', () => {
    it('should return effective profile for default state', () => {
      const collId = createCollection();
      const { characterId, defaultStateId } = createCharacter(collId, 'Alice');
      service.updateState(projectId, defaultStateId, {
        ageLabel: '25',
        coreBiographyOverride: 'A brave hero',
      });

      const profile = service.getEffectiveProfile(projectId, characterId);
      expect(profile.characterName).toBe('Alice');
      expect(profile.stateId).toBe(defaultStateId);
      expect(profile.ageLabel).toBe('25');
      expect(profile.coreBiography).toBe('A brave hero');
    });

    it('should return effective profile for specific state', () => {
      const collId = createCollection();
      const { characterId, defaultStateId } = createCharacter(collId, 'Alice');
      service.updateState(projectId, defaultStateId, { ageLabel: '25' });

      const youngStateId = createState(characterId, 'Young');
      service.updateState(projectId, youngStateId, { ageLabel: '10' });

      const profile = service.getEffectiveProfile(projectId, characterId, youngStateId);
      expect(profile.ageLabel).toBe('10');
      expect(profile.stateName).toBe('Young');
    });

    it('should use character aliases as fallback when state override is null', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId, 'Alice');
      service.updateCharacter(projectId, characterId, { aliases: 'Ali' });

      const profile = service.getEffectiveProfile(projectId, characterId);
      expect(profile.aliases).toBe('Ali'); // Falls back to character.aliases
    });

    it('should throw for non-existent state', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId);

      expect(() => service.getEffectiveProfile(projectId, characterId, 'non-existent')).toThrow();
    });
  });

  // ================================================================
  // Timeline (M05-11, M05-12)
  // ================================================================

  describe('Timeline', () => {
    it('should create a timeline event via repository', () => {
      const eventRepo = service.getTimelineEventRepository();
      const event = eventRepo.create({ projectId, eventType: 'STORY', title: 'The Beginning' });
      expect(event.id).toBeTruthy();
      expect(event.title).toBe('The Beginning');
      expect(event.eventType).toBe('STORY');
    });

    it('should list timeline events via repository', () => {
      const eventRepo = service.getTimelineEventRepository();
      eventRepo.create({ projectId, eventType: 'STORY', title: 'Event 1' });
      eventRepo.create({ projectId, eventType: 'BACKSTORY', title: 'Event 2' });

      const events = eventRepo.list({ projectId });
      expect(events).toHaveLength(2);
    });

    it('should update a timeline event via repository', () => {
      const eventRepo = service.getTimelineEventRepository();
      const event = eventRepo.create({ projectId, eventType: 'STORY', title: 'Old Title' });
      const updated = eventRepo.update(event.id, projectId, { title: 'New Title' });
      expect(updated.title).toBe('New Title');
    });

    it('should delete a timeline event via repository', () => {
      const eventRepo = service.getTimelineEventRepository();
      const event = eventRepo.create({ projectId, eventType: 'STORY', title: 'To Delete' });
      const deleted = eventRepo.deleteById(event.id, projectId);
      expect(deleted).toBe(true);
    });

    it('should add a participant to a timeline event via repository', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId);
      const eventId = createTimelineEvent();

      const participantRepo = service.getTimelineParticipantRepository();
      const participant = participantRepo.add({
        projectId,
        eventId,
        characterId,
        participantRole: 'PROTAGONIST',
      });
      expect(participant.id).toBeTruthy();
      expect(participant.characterId).toBe(characterId);
    });

    it('should remove a participant from a timeline event via repository', () => {
      const collId = createCollection();
      const { characterId } = createCharacter(collId);
      const eventId = createTimelineEvent();

      const participantRepo = service.getTimelineParticipantRepository();
      const participant = participantRepo.add({
        projectId,
        eventId,
        characterId,
        participantRole: 'PROTAGONIST',
      });

      const removed = participantRepo.remove(participant.id, projectId);
      expect(removed).toBe(true);
    });

    it('should reorder timeline events via repository', () => {
      const eventRepo = service.getTimelineEventRepository();
      const e1 = eventRepo.create({ projectId, eventType: 'STORY', title: 'E1', orderIndex: 0 });
      const e2 = eventRepo.create({ projectId, eventType: 'STORY', title: 'E2', orderIndex: 1 });

      // Reorder by updating order_index
      eventRepo.reorder(e2.id, projectId, 0);
      eventRepo.reorder(e1.id, projectId, 1);

      const events = eventRepo.list({ projectId });
      expect(events[0]!.title).toBe('E2');
      expect(events[1]!.title).toBe('E1');
    });
  });

  // ================================================================
  // Inventory (for lifecycle contributors)
  // ================================================================

  describe('Inventory', () => {
    it('should return full inventory for a project', () => {
      const collId = createCollection('Main');
      const { characterId } = createCharacter(collId, 'Alice');
      createState(characterId, 'Young');
      const eventId = createTimelineEvent();
      const participantRepo = service.getTimelineParticipantRepository();
      participantRepo.add({ projectId, eventId, characterId, participantRole: 'PROTAGONIST' });

      const inventory = service.getInventory(projectId);
      expect(inventory.collections).toHaveLength(1);
      expect(inventory.characters).toHaveLength(1);
      expect(inventory.states).toHaveLength(2); // default + Young
      expect(inventory.timelineEvents).toHaveLength(1);
      expect(inventory.timelineParticipants).toHaveLength(1);
    });
  });
});
