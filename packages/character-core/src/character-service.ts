/**
 * Character Service
 *
 * Business logic layer for the Character Engine.
 * Orchestrates repositories, enforces invariants, handles transactions.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, CHARACTER_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid } from '@hairuibo/database';
import { characterBehaviors, characterLookScenes, characterLookNotes, withoutCharacterIpMetadata } from '@hairuibo/shared-types';
import type { ILogger } from '@hairuibo/logger';
import type {
  CharacterCollection,
  Character,
  CharacterState,
  CharacterTimelineEvent,
  CharacterTimelineEventParticipant,
  CharacterDeleteGuardResult,
  CharacterDeleteGuardReference,
} from '@hairuibo/shared-types';
import type {
  CreateCharacterCollectionInput,
  UpdateCharacterCollectionInput,
  CreateCharacterInput,
  UpdateCharacterInput,
  CreateCharacterStateInput,
  UpdateCharacterStateInput,
  EffectiveCharacterProfile,
  CharacterCopyResult,
  CharacterListFilter,
  CharacterInventoryManifest,
  CharacterIdRemapMap,
  CreateTimelineEventInput,
  UpdateTimelineEventInput,
  AddTimelineParticipantInput,
  TimelineEventListFilter,
} from './types';
import { CharacterCollectionRepository } from './character-collection-repository';
import { CharacterRepository } from './character-repository';
import { CharacterStateRepository } from './character-state-repository';
import { CharacterPlatformRepository } from './character-platform-repository';
import {
  CharacterTimelineEventRepository,
  CharacterTimelineParticipantRepository,
} from './character-timeline-repository';
import { assertDefined } from '@hairuibo/shared-types';

export class CharacterService {
  private readonly db: Database.Database;
  private readonly collectionRepo: CharacterCollectionRepository;
  private readonly characterRepo: CharacterRepository;
  private readonly stateRepo: CharacterStateRepository;
  private readonly platforms: CharacterPlatformRepository;
  private readonly timelineEventRepo: CharacterTimelineEventRepository;
  private readonly timelineParticipantRepo: CharacterTimelineParticipantRepository;
  private readonly logger?: ILogger;

  constructor(db: Database.Database, logger?: ILogger) {
    this.db = db;
    this.collectionRepo = new CharacterCollectionRepository(db);
    this.characterRepo = new CharacterRepository(db);
    this.stateRepo = new CharacterStateRepository(db);
    this.platforms = new CharacterPlatformRepository(db);
    this.timelineEventRepo = new CharacterTimelineEventRepository(db);
    this.timelineParticipantRepo = new CharacterTimelineParticipantRepository(db);
    this.logger = logger;
  }

  // ---- Collection CRUD ----

  /** M14 C-2: a collection together with the platform (电影台 / 短剧台) it belongs to. */
  private withPlatform(collection: CharacterCollection): CharacterCollection {
    return {
      ...collection,
      platform: this.platforms.platformOf(collection.id, collection.projectId),
    };
  }

  listCollections(projectId: string): CharacterCollection[] {
    return this.collectionRepo.findByProject(projectId).map((c) => this.withPlatform(c));
  }

  getCollection(projectId: string, collectionId: string): CharacterCollection {
    const coll = this.collectionRepo.findByIdAndProject(collectionId, projectId);
    if (!coll) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_COLLECTION_NOT_FOUND,
        `Collection not found: ${collectionId}`,
      );
    }
    return this.withPlatform(coll);
  }

  createCollection(input: CreateCharacterCollectionInput): CharacterCollection {
    const collection = this.db.transaction(() => {
      const created = this.collectionRepo.create(input);
      if (input.platform) this.platforms.assign(input.projectId, created.id, input.platform);
      return created;
    })();
    this.logger?.info('Character collection created', {
      collectionId: collection.id,
      projectId: input.projectId,
      name: input.name,
    });
    return this.withPlatform(collection);
  }

  updateCollection(
    projectId: string,
    collectionId: string,
    input: UpdateCharacterCollectionInput,
  ): CharacterCollection {
    return this.withPlatform(this.collectionRepo.update(collectionId, projectId, input));
  }

  deleteCollection(projectId: string, collectionId: string, force = false): boolean {
    const coll = this.collectionRepo.findByIdAndProject(collectionId, projectId);
    if (!coll) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_COLLECTION_NOT_FOUND,
        `Collection not found: ${collectionId}`,
      );
    }

    const characterCount = this.characterRepo.countByCollection(collectionId);
    if (characterCount > 0 && !force) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_COLLECTION_NOT_EMPTY,
        `Collection "${coll.name}" has ${characterCount} characters. Use force=true to delete.`,
      );
    }

    return this.db.transaction(() => {
      for (const character of this.characterRepo.findByCollection(collectionId)) {
        this.removeCharacterAssetReferences(projectId, character.id);
      }
      return this.collectionRepo.deleteById(collectionId, projectId);
    })();
  }

  /** Ensure a project has a default collection. Call when creating/opening a project. */
  ensureDefaultCollection(projectId: string): CharacterCollection {
    const collections = this.collectionRepo.findByProject(projectId);
    if (collections.length > 0)
      return assertDefined(
        collections[0],
        'Expected defined value (collections[0]) in character-service.ts',
      );

    return this.collectionRepo.create({
      projectId,
      name: '默认角色集',
      sortOrder: 0,
    });
  }

  // ---- Character CRUD ----

  listCharacters(projectId: string, filter?: CharacterListFilter): Character[] {
    return this.characterRepo.list({ projectId, ...filter });
  }

  listArchivedCharacters(projectId: string): Character[] {
    return this.characterRepo.findArchivedByProject(projectId);
  }

  getCharacter(projectId: string, characterId: string): Character {
    const char = this.characterRepo.findByIdAndProject(characterId, projectId);
    if (!char) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_NOT_FOUND,
        `Character not found: ${characterId}`,
      );
    }
    return char;
  }

  getCharacterWithStates(
    projectId: string,
    characterId: string,
  ): { character: Character; states: CharacterState[] } {
    const character = this.getCharacter(projectId, characterId);
    const states = this.stateRepo.findByCharacterId(characterId);
    return { character, states };
  }

  /** Create Character + initial default State atomically (M05-06 invariant) */
  createCharacter(input: CreateCharacterInput): {
    character: Character;
    defaultState: CharacterState;
  } {
    // Validate collection exists and belongs to project
    const coll = this.collectionRepo.findByIdAndProject(input.collectionId, input.projectId);
    if (!coll) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_COLLECTION_NOT_FOUND,
        `Collection not found: ${input.collectionId}`,
      );
    }

    const createState = this.db.transaction(() => {
      // Pre-generate state ID (no FK on t_character.default_state_id, so referencing a
      // not-yet-existing state is safe; the state will be inserted right after)
      const stateId = generateUuid();
      const now = new Date().toISOString();
      const stateName = '默认状态';

      // Create character first — default_state_id has no FK constraint,
      // so it can reference a state that doesn't exist yet.
      const character = this.characterRepo.create(input, stateId);

      // Create state with correct character_id — FK constraint on
      // t_character_state.character_id is satisfied because the character now exists.
      this.db
        .prepare(
          `INSERT INTO t_character_state (id, project_id, character_id, name, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(stateId, input.projectId, character.id, stateName, now, now);

      const defaultState = assertDefined(
        this.stateRepo.findById(stateId),
        'Expected defined value (this.stateRepo.findById(stateId)) in character-service.ts',
      );
      return { character, defaultState };
    });

    return createState();
  }

  updateCharacter(projectId: string, characterId: string, input: UpdateCharacterInput): Character {
    const character = this.characterRepo.update(characterId, projectId, input);
    this.logger?.info('Character updated', { characterId, projectId });
    return character;
  }

  renameCharacter(projectId: string, characterId: string, newName: string): Character {
    const character = this.characterRepo.update(characterId, projectId, { name: newName });
    this.logger?.info('Character renamed', { characterId, newName, projectId });
    return character;
  }

  /** M14 C-2: 电影台 and 短剧台 are independent; nothing moves or is copied between them. */
  private assertSamePlatform(
    projectId: string,
    fromCollectionId: string,
    toCollectionId: string,
  ): void {
    if (
      this.platforms.platformOf(fromCollectionId, projectId) !==
      this.platforms.platformOf(toCollectionId, projectId)
    ) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_PLATFORM_MISMATCH,
        '电影台与短剧台的角色互相独立，不能在两者之间移动或复制。',
      );
    }
  }

  // ---- Move (M05-13: same-project collection change only) ----

  moveCharacter(projectId: string, characterId: string, targetCollectionId: string): Character {
    const char = this.getCharacter(projectId, characterId);

    // Validate target collection exists and belongs to same project
    const targetColl = this.collectionRepo.findByIdAndProject(targetCollectionId, projectId);
    if (!targetColl) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_COLLECTION_NOT_FOUND,
        `Target collection not found: ${targetCollectionId}`,
      );
    }

    if (char.collectionId === targetCollectionId) {
      return char; // No-op
    }
    this.assertSamePlatform(projectId, char.collectionId, targetCollectionId);

    this.characterRepo.updateCollectionId(characterId, targetCollectionId);
    const moved = assertDefined(
      this.characterRepo.findByIdAndProject(characterId, projectId),
      'Expected defined value (this.characterRepo.findByIdAndProject(characterId, projec...) in character-service.ts',
    );
    this.logger?.info('Character moved', {
      characterId,
      fromCollection: char.collectionId,
      toCollection: targetCollectionId,
      projectId,
    });
    return moved;
  }

  // ---- Archive / Restore (M05-15) ----

  archiveCharacter(projectId: string, characterId: string): Character {
    const char = this.getCharacter(projectId, characterId);
    if (char.archiveStatus === 'ARCHIVED') {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_ARCHIVED,
        `Character is already archived: ${characterId}`,
      );
    }
    const archived = this.characterRepo.archive(characterId, projectId);
    this.logger?.info('Character archived', { characterId, projectId });
    return archived;
  }

  restoreCharacter(projectId: string, characterId: string): Character {
    const char = this.getCharacter(projectId, characterId);
    if (char.archiveStatus !== 'ARCHIVED') {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_NOT_ARCHIVED,
        `Character is not archived: ${characterId}`,
      );
    }
    const restored = this.characterRepo.restore(characterId, projectId);
    this.logger?.info('Character restored from archive', { characterId, projectId });
    return restored;
  }

  // ---- Copy (M05-14: new UUIDs for Character+State, same Asset.id references, no Timeline copy) ----

  copyCharacter(
    projectId: string,
    sourceCharacterId: string,
    targetCollectionId?: string,
    newName?: string,
  ): CharacterCopyResult {
    const source = this.getCharacter(projectId, sourceCharacterId);
    const sourceStates = this.stateRepo.findByCharacterId(sourceCharacterId);

    const collectionId = targetCollectionId ?? source.collectionId;
    // Validate target collection
    const targetColl = this.collectionRepo.findByIdAndProject(collectionId, projectId);
    if (!targetColl) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_COLLECTION_NOT_FOUND,
        `Target collection not found: ${collectionId}`,
      );
    }

    this.assertSamePlatform(projectId, source.collectionId, collectionId);

    const idRemap: CharacterIdRemapMap = new Map();

    const doCopy = this.db.transaction(() => {
      // Create character first with a temporary defaultStateId.
      // (No FK on t_character.default_state_id, so a placeholder is safe.)
      const tempDefaultStateId = generateUuid();
      const newCharacter = this.characterRepo.create(
        {
          projectId,
          collectionId,
          name: newName ?? `${source.name} (副本)`,
          aliases: source.aliases ?? undefined,
          roleLabel: source.roleLabel ?? undefined,
        },
        tempDefaultStateId,
      );

      // Copy states with correct character_id — FK on t_character_state.character_id
      // is satisfied because the character now exists.
      const newStates: CharacterState[] = [];
      let newDefaultStateId = '';

      for (const state of sourceStates) {
        let newState = this.stateRepo.copyFromState(
          state.id,
          newCharacter.id,
          state.name,
          projectId,
        );
        const metadata = withoutCharacterIpMetadata(newState.metadata);
        if (metadata !== newState.metadata) {
          newState = this.stateRepo.update(newState.id, projectId, { metadata });
        }
        idRemap.set(state.id, newState.id);
        newStates.push(newState);
        if (state.id === source.defaultStateId) {
          newDefaultStateId = newState.id;
        }
      }

      // Update character's defaultStateId to the correct new state
      if (newDefaultStateId) {
        this.characterRepo.updateDefaultStateId(newCharacter.id, newDefaultStateId);
      }

      // Refresh character and state objects
      const finalCharacter = assertDefined(
        this.characterRepo.findByIdAndProject(newCharacter.id, projectId),
        'Expected defined value (this.characterRepo.findByIdAndProject(newCharacter.id, pr...) in character-service.ts',
      );
      const finalStates = this.stateRepo.findByCharacterId(newCharacter.id);

      return {
        character: finalCharacter,
        states: finalStates,
        defaultStateId: newDefaultStateId,
        idRemap,
      };
    });

    const result = doCopy();
    this.logger?.info('Character copied', {
      sourceCharacterId,
      newCharacterId: result.character.id,
      projectId,
    });
    return {
      character: result.character,
      states: result.states,
      defaultStateId: result.defaultStateId,
      idRemap: result.idRemap,
    };
  }

  // ---- Delete Guard (M05-16) ----

  checkCharacterDeleteGuard(projectId: string, characterId: string): CharacterDeleteGuardResult {
    void this.getCharacter(projectId, characterId); // validates existence
    const references: CharacterDeleteGuardReference[] = [];

    // Check timeline participant references
    const participants = this.timelineParticipantRepo.findByCharacterId(characterId);
    for (const p of participants) {
      references.push({
        sourceType: 'TIMELINE_PARTICIPANT',
        sourceId: p.eventId,
        description: `Character participates in timeline event`,
      });
    }

    // Check asset references (via M04 AssetReference with targetType='CHARACTER_STATE')
    // This is checked at service layer since AssetReference is in asset-core
    // For now, we return what we can check locally
    // The IPC handler will also query asset-core for AssetReference guards

    return {
      canDelete: references.length === 0,
      references,
    };
  }

  private hasAssetReferences(): boolean {
    return !!this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='t_asset_reference'").get();
  }

  private removeCharacterAssetReferences(projectId: string, characterId: string): void {
    if (!this.hasAssetReferences()) return;
    this.db.prepare(
      "DELETE FROM t_asset_reference WHERE project_id = ? AND domain_type = 'CHARACTER' AND " +
      "((target_type = 'CHARACTER' AND target_id = ?) OR (target_type = 'CHARACTER_STATE' AND target_id IN " +
      "(SELECT id FROM t_character_state WHERE character_id = ? AND project_id = ?)))"
    ).run(projectId, characterId, characterId, projectId);
  }

  deleteCharacter(projectId: string, characterId: string, force = false): boolean {
    const guard = this.checkCharacterDeleteGuard(projectId, characterId);
    if (!guard.canDelete && !force) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_HAS_ACTIVE_REFERENCES,
        `Character has active references that prevent deletion. Use force=true to delete anyway.`,
      );
    }

    // CASCADE DELETE will handle states and timeline participants
    const deleted = this.db.transaction(() => {
      this.removeCharacterAssetReferences(projectId, characterId);
      return this.characterRepo.deleteById(characterId, projectId);
    })();
    this.logger?.info('Character deleted', { characterId, projectId, force });
    return deleted;
  }

  // ---- State CRUD ----

  listStates(projectId: string, characterId: string): CharacterState[] {
    const char = this.getCharacter(projectId, characterId);
    return this.stateRepo.findByCharacterId(char.id);
  }

  getState(projectId: string, stateId: string): CharacterState {
    const state = this.stateRepo.findByIdAndProject(stateId, projectId);
    if (!state) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_STATE_NOT_FOUND,
        `State not found: ${stateId}`,
      );
    }
    return state;
  }

  createState(input: CreateCharacterStateInput): CharacterState {
    // Validate character exists
    const char = this.characterRepo.findByIdAndProject(input.characterId, input.projectId);
    if (!char) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_NOT_FOUND,
        `Character not found: ${input.characterId}`,
      );
    }

    if (input.copyFromStateId) {
      if (this.getState(input.projectId, input.copyFromStateId).characterId !== input.characterId)
        throw new HairuiboError(
          CHARACTER_ERROR_CODES.CHARACTER_STATE_PROJECT_MISMATCH,
          '来源形象不属于当前角色。',
        );
      return this.stateRepo.copyFromState(
        input.copyFromStateId,
        input.characterId,
        input.name,
        input.projectId,
      );
    }

    return this.stateRepo.create(input);
  }

  updateState(
    projectId: string,
    stateId: string,
    input: UpdateCharacterStateInput,
  ): CharacterState {
    if (input.metadata !== undefined && input.metadata !== null) {
      const state = this.getState(projectId, stateId);
      let scenes: ReturnType<typeof characterLookScenes>;
      try {
        scenes = characterLookScenes(input.metadata);
        characterLookNotes(input.metadata);
        characterBehaviors(input.metadata);
      } catch (error) {
        throw new HairuiboError(
          CHARACTER_ERROR_CODES.CHARACTER_PROFILE_INVALID,
          error instanceof Error ? error.message : '适用场次、形象备注或特征行为格式无效。',
        );
      }
      for (const scene of scenes) {
        const heading = this.db
          .prepare(
            `SELECT 1 FROM t_script_block b JOIN t_script_document d ON d.id=b.document_id WHERE b.id=? AND d.id=? AND d.project_id=? AND d.status='ACTIVE' AND b.type='SCENE_HEADING'`,
          )
          .get(scene.headingBlockId, scene.scriptId, projectId);
        if (!heading)
          throw new HairuiboError(
            CHARACTER_ERROR_CODES.CHARACTER_PROFILE_INVALID,
            '适用场次不属于当前项目的有效剧本。',
          );
        for (const other of this.listStates(projectId, state.characterId)) {
          if (
            other.id !== stateId &&
            characterLookScenes(other.metadata).some(
              (item) =>
                item.scriptId === scene.scriptId && item.headingBlockId === scene.headingBlockId,
            )
          )
            throw new HairuiboError(
              CHARACTER_ERROR_CODES.CHARACTER_PROFILE_INVALID,
              `该场已使用「${other.name}」，请先解除原形象的场次关联。`,
            );
        }
      }
    }
    return this.stateRepo.update(stateId, projectId, input);
  }

  copyState(projectId: string, sourceStateId: string, newName: string): CharacterState {
    const source = this.stateRepo.findByIdAndProject(sourceStateId, projectId);
    if (!source) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_STATE_NOT_FOUND,
        `Source state not found: ${sourceStateId}`,
      );
    }
    return this.stateRepo.copyFromState(sourceStateId, source.characterId, newName, projectId);
  }

  setDefaultState(projectId: string, characterId: string, stateId: string): Character {
    void this.getCharacter(projectId, characterId); // validates existence
    const state = this.stateRepo.findByIdAndProject(stateId, projectId);
    if (!state) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_STATE_NOT_FOUND,
        `State not found: ${stateId}`,
      );
    }
    if (state.characterId !== characterId) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_STATE_PROJECT_MISMATCH,
        `State ${stateId} does not belong to character ${characterId}`,
      );
    }
    this.characterRepo.updateDefaultStateId(characterId, stateId);
    return assertDefined(
      this.characterRepo.findByIdAndProject(characterId, projectId),
      'Expected defined value (this.characterRepo.findByIdAndProject(characterId, projec...) in character-service.ts',
    );
  }

  // ---- State Delete Guard (M05-17) ----

  checkStateDeleteGuard(projectId: string, stateId: string): CharacterDeleteGuardResult {
    const state = this.stateRepo.findByIdAndProject(stateId, projectId);
    if (!state) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_STATE_NOT_FOUND,
        `State not found: ${stateId}`,
      );
    }

    const references: CharacterDeleteGuardReference[] = [];

    // Invariant: last required state cannot be deleted
    const stateCount = this.stateRepo.countByCharacter(state.characterId);
    if (stateCount <= 1) {
      references.push({
        sourceType: 'LAST_STATE',
        sourceId: state.characterId,
        description: 'Cannot delete the last remaining state of a character',
      });
    }

    // Check if this is the default state
    const char = this.characterRepo.findById(state.characterId);
    if (char && char.defaultStateId === stateId) {
      references.push({
        sourceType: 'DEFAULT_STATE',
        sourceId: char.id,
        description: 'Cannot delete the default state. Set another state as default first.',
      });
    }

    // Check timeline participant resulting_state_id references
    const participants = this.timelineParticipantRepo.findByCharacterId(state.characterId);
    for (const p of participants) {
      if (p.resultingStateId === stateId) {
        references.push({
          sourceType: 'TIMELINE_RESULTING_STATE',
          sourceId: p.eventId,
          description: `State is referenced as resulting state in timeline event`,
        });
      }
    }

    return {
      canDelete: references.length === 0,
      references,
    };
  }

  deleteState(projectId: string, stateId: string): boolean {
    const guard = this.checkStateDeleteGuard(projectId, stateId);
    if (!guard.canDelete) {
      // Check specific errors
      for (const ref of guard.references) {
        if (ref.sourceType === 'LAST_STATE') {
          throw new HairuiboError(
            CHARACTER_ERROR_CODES.CHARACTER_STATE_LAST_REQUIRED,
            ref.description,
          );
        }
        if (ref.sourceType === 'DEFAULT_STATE') {
          throw new HairuiboError(CHARACTER_ERROR_CODES.DEFAULT_REASSIGN_REQUIRED, ref.description);
        }
      }
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_STATE_HAS_REFERENCES,
        `State has references that prevent deletion`,
      );
    }

    return this.db.transaction(() => {
      if (this.hasAssetReferences()) {
        this.db.prepare(
          "DELETE FROM t_asset_reference WHERE project_id = ? AND domain_type = 'CHARACTER' AND target_type = 'CHARACTER_STATE' AND target_id = ?",
        ).run(projectId, stateId);
      }
      return this.stateRepo.deleteById(stateId, projectId);
    })();
  }

  // ---- Effective Profile (M05-08: Base Profile + State Override Resolver) ----

  getEffectiveProfile(
    projectId: string,
    characterId: string,
    stateId?: string,
  ): EffectiveCharacterProfile {
    const char = this.getCharacter(projectId, characterId);
    const targetStateId = stateId ?? char.defaultStateId;
    const state = this.stateRepo.findByIdAndProject(targetStateId, projectId);
    if (!state) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_STATE_NOT_FOUND,
        `State not found: ${targetStateId}`,
      );
    }
    if (state.characterId !== characterId) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_STATE_PROJECT_MISMATCH,
        `State does not belong to character`,
      );
    }

    // Override resolution: effectiveValue = override exists ? override : base
    // Base values come from Character (name, aliases, roleLabel are Character-level, not overridable)
    // Override-able fields: ageLabel, aliases, birthDate, birthplace, coreBiography,
    //   corePersonality, baseSpeechStyle, baseBehaviorHabits, backgroundStory,
    //   generalNotes, baseRelationshipNotes, baseVoiceReference
    // Note: Character base profile fields are stored as State override NULL = inherit
    // Since Character table doesn't store these base fields directly (they live in State),
    // the "base" is the default state's values when override is NULL.
    const base = this.getState(projectId, char.defaultStateId);
    const appearanceNotes = characterLookNotes(state.metadata) ?? characterLookNotes(base.metadata);
    return {
      ...(appearanceNotes ? { appearanceNotes } : {}),
      characterId: char.id,
      stateId: state.id,
      characterName: char.name,
      stateName: state.name,
      ageLabel: state.ageLabel ?? base.ageLabel,
      aliases: state.aliasesOverride ?? base.aliasesOverride ?? char.aliases,
      birthDate: state.birthDateOverride ?? base.birthDateOverride,
      birthplace: state.birthplaceOverride ?? base.birthplaceOverride,
      coreBiography: state.coreBiographyOverride ?? base.coreBiographyOverride,
      corePersonality: state.corePersonalityOverride ?? base.corePersonalityOverride,
      baseSpeechStyle: state.baseSpeechStyleOverride ?? base.baseSpeechStyleOverride,
      baseBehaviorHabits: state.baseBehaviorHabitsOverride ?? base.baseBehaviorHabitsOverride,
      backgroundStory: state.backgroundStoryOverride ?? base.backgroundStoryOverride,
      generalNotes: state.generalNotesOverride ?? base.generalNotesOverride,
      baseRelationshipNotes:
        state.baseRelationshipNotesOverride ?? base.baseRelationshipNotesOverride,
      baseVoiceReference: state.baseVoiceReferenceOverride ?? base.baseVoiceReferenceOverride,
      visualMetadata: state.visualMetadata ?? base.visualMetadata,
      profileFields:
        base.profileFields || state.profileFields
          ? { ...base.profileFields, ...state.profileFields }
          : null,
    };
  }

  // ---- Search ----

  searchCharacters(
    projectId: string,
    query: string,
    includeArchived = false,
    limit?: number,
  ): Character[] {
    return this.characterRepo.search(projectId, query, includeArchived, limit);
  }

  // ---- Inventory (for lifecycle contributors) ----

  getInventory(projectId: string): CharacterInventoryManifest {
    const collections = this.collectionRepo.findByProject(projectId);
    const characters = this.characterRepo.findByProject(projectId);
    const allStates: CharacterState[] = [];
    for (const char of characters) {
      allStates.push(...this.stateRepo.findByCharacterId(char.id));
    }
    const timelineEvents = this.timelineEventRepo.list({ projectId });
    const allParticipants: CharacterTimelineEventParticipant[] = [];
    for (const event of timelineEvents) {
      allParticipants.push(...this.timelineParticipantRepo.findByEventId(event.id));
    }

    return {
      collections,
      characters,
      states: allStates,
      timelineEvents,
      timelineParticipants: allParticipants,
    };
  }

  // ---- Timeline CRUD ----

  listTimelineEvents(
    projectId: string,
    filter?: TimelineEventListFilter,
  ): CharacterTimelineEvent[] {
    return this.timelineEventRepo.list({ projectId, ...filter });
  }

  getTimelineEvent(projectId: string, eventId: string): CharacterTimelineEvent {
    const event = this.timelineEventRepo.findByIdAndProject(eventId, projectId);
    if (!event) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.TIMELINE_EVENT_NOT_FOUND,
        `Timeline event not found: ${eventId}`,
      );
    }
    return event;
  }

  createTimelineEvent(input: CreateTimelineEventInput): CharacterTimelineEvent {
    return this.timelineEventRepo.create(input);
  }

  updateTimelineEvent(
    projectId: string,
    eventId: string,
    input: UpdateTimelineEventInput,
  ): CharacterTimelineEvent {
    return this.timelineEventRepo.update(eventId, projectId, input);
  }

  deleteTimelineEvent(projectId: string, eventId: string): boolean {
    return this.timelineEventRepo.deleteById(eventId, projectId);
  }

  addTimelineParticipant(input: AddTimelineParticipantInput): CharacterTimelineEventParticipant {
    return this.timelineParticipantRepo.add(input);
  }

  removeTimelineParticipant(projectId: string, participantId: string): boolean {
    return this.timelineParticipantRepo.remove(participantId, projectId);
  }

  reorderTimelineEvent(
    projectId: string,
    eventId: string,
    newOrderIndex: number,
  ): CharacterTimelineEvent {
    return this.timelineEventRepo.reorder(eventId, projectId, newOrderIndex);
  }

  // ---- Repository accessors (for lifecycle contributors) ----

  getCollectionRepository(): CharacterCollectionRepository {
    return this.collectionRepo;
  }
  getCharacterRepository(): CharacterRepository {
    return this.characterRepo;
  }
  getStateRepository(): CharacterStateRepository {
    return this.stateRepo;
  }
  getTimelineEventRepository(): CharacterTimelineEventRepository {
    return this.timelineEventRepo;
  }
  getTimelineParticipantRepository(): CharacterTimelineParticipantRepository {
    return this.timelineParticipantRepo;
  }
  getDatabase(): Database.Database {
    return this.db;
  }
}
