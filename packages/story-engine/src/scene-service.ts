/**
 * Scene Service (M06 / M08-A28)
 *
 * Independent business boundary for Scene-level operations.
 * Extracted from StoryService to enforce single-responsibility:
 * - Scene CRUD (list, get, create, update, delete)
 * - Scene Character Reference management
 * - Scene Asset Binding (via AssetReferenceService)
 * - Scene Location Binding (M08-A28): validates locationId references
 *
 * Cross-domain dependencies:
 * - CharacterService: validates character existence, archive status, state ownership
 * - AssetReferenceService: manages Scene→Asset references
 * - LocationRepository: validates locationId existence, project ownership, archive status
 *
 * Architecture:
 * - Constructor takes (db: Database.Database, logger?: ILogger)
 * - Creates repositories internally
 * - Validates existence via void this.getXxx() pattern
 * - Wraps errors in HairuiboError with STORY_ERROR_CODES / LOCATION_ERROR_CODES
 */

import type Database from 'better-sqlite3';
import type { ILogger } from '@hairuibo/logger';
import { HairuiboError, STORY_ERROR_CODES, LOCATION_ERROR_CODES } from '@hairuibo/error-codes';
import { AssetReferenceService } from '@hairuibo/asset-core';
import { CharacterService } from '@hairuibo/character-core';
import { LocationRepository } from '@hairuibo/database';
import type { StoryScene, StoryBeat, SceneCharacterReference } from '@hairuibo/shared-types';
import { StorySceneRepository } from './story-scene-repository';
import { StoryBeatRepository } from './story-beat-repository';
import { SceneCharacterReferenceRepository } from './scene-character-reference-repository';
import type {
  CreateStorySceneInput,
  UpdateStorySceneInput,
  CreateSceneCharacterReferenceInput,
  UpdateSceneCharacterReferenceInput,
  SceneCharacterReferenceListFilter,
  AssetReferenceInfo,
} from './types';
import { STORY_DOMAIN_TYPE, SCENE_TARGET_TYPE, SCENE_ASSET_ROLE_VALUES } from './types';

export class SceneService {
  private readonly sceneRepo: StorySceneRepository;
  private readonly beatRepo: StoryBeatRepository;
  private readonly sceneCharRefRepo: SceneCharacterReferenceRepository;
  private readonly locationRepo: LocationRepository;

  constructor(db: Database.Database, _logger?: ILogger) {
    this.sceneRepo = new StorySceneRepository(db);
    this.beatRepo = new StoryBeatRepository(db);
    this.sceneCharRefRepo = new SceneCharacterReferenceRepository(db);
    this.locationRepo = new LocationRepository(db);
  }

  // ---- Repository accessors (for lifecycle contributors) ----

  getSceneRepository(): StorySceneRepository {
    return this.sceneRepo;
  }
  getBeatRepository(): StoryBeatRepository {
    return this.beatRepo;
  }
  getSceneCharacterReferenceRepository(): SceneCharacterReferenceRepository {
    return this.sceneCharRefRepo;
  }

  // ========================================================================
  // Scene CRUD
  // ========================================================================

  listScenes(sequenceId: string): ReturnType<StorySceneRepository['findBySequenceId']> {
    return this.sceneRepo.findBySequenceId(sequenceId);
  }

  getScene(sceneId: string, projectId: string): StoryScene {
    const scene = this.sceneRepo.findByIdAndProject(sceneId, projectId);
    if (!scene) {
      throw new HairuiboError(
        STORY_ERROR_CODES.STORY_SCENE_NOT_FOUND,
        `Scene not found: ${sceneId}`,
        { sceneId, projectId },
      );
    }
    return scene;
  }

  createScene(input: CreateStorySceneInput): StoryScene {
    // Validate locationId if provided (M08-A28)
    if (input.locationId !== undefined && input.locationId !== null) {
      this.validateLocationId(input.locationId, input.projectId);
    }
    // Validate parent sequence exists — caller must verify via StoryService.getSequence
    const sortOrder = input.sortOrder ?? this.sceneRepo.getNextSortOrder(input.sequenceId);
    return this.sceneRepo.create({ ...input, sortOrder });
  }

  /** Create scene with explicit sequence validation (preferred for IPC handlers) */
  createSceneWithValidation(input: CreateStorySceneInput, sequenceExists: boolean): StoryScene {
    if (!sequenceExists) {
      throw new HairuiboError(
        STORY_ERROR_CODES.STORY_SEQUENCE_NOT_FOUND,
        `Sequence not found: ${input.sequenceId}`,
        { sequenceId: input.sequenceId, projectId: input.projectId },
      );
    }
    return this.createScene(input);
  }

  updateScene(sceneId: string, projectId: string, input: UpdateStorySceneInput): StoryScene {
    void this.getScene(sceneId, projectId);
    // Validate locationId if provided (M08-A28)
    if (input.locationId !== undefined && input.locationId !== null) {
      this.validateLocationId(input.locationId, projectId);
    }
    this.sceneRepo.update(sceneId, input);
    return this.getScene(sceneId, projectId);
  }

  deleteScene(sceneId: string, projectId: string): void {
    void this.getScene(sceneId, projectId);
    this.cascadeDeleteScene(sceneId, projectId);
    this.sceneRepo.deleteById(sceneId, projectId);
  }

  /** Cascade delete: beats + scene character references */
  private cascadeDeleteScene(sceneId: string, projectId: string): void {
    // Delete beats
    const beats = this.beatRepo.findBySceneId(sceneId).records;
    for (const beat of beats) {
      this.beatRepo.deleteById(beat.id, projectId);
    }
    // Delete scene character references
    const refs = this.sceneCharRefRepo.findByFilter({ projectId, sceneId });
    for (const ref of refs.records) {
      this.sceneCharRefRepo.deleteById(ref.id, projectId);
    }
  }

  // ========================================================================
  // Scene Location Binding (M08-A28)
  // ========================================================================

  /**
   * Validate that a locationId can be bound to a scene.
   *
   * Rules:
   * 1. Location must exist → else LOCATION_NOT_FOUND (E_0001)
   * 2. Location must belong to the same project → else SCENE_LOCATION_CROSS_PROJECT (E_0403)
   * 3. Location must not be archived → else SCENE_LOCATION_ARCHIVED (E_0404)
   *
   * Note: locationId=null is always valid (unbind/clear), validated at call site.
   */
  private validateLocationId(locationId: string, projectId: string): void {
    const location = this.locationRepo.findById(locationId);
    if (location === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.LOCATION_NOT_FOUND,
        `Location not found: ${locationId}`,
        { locationId, projectId },
      );
    }
    if (location.projectId !== projectId) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.SCENE_LOCATION_CROSS_PROJECT,
        `Location does not belong to project: ${locationId}`,
        { locationId, projectId, locationProjectId: location.projectId },
      );
    }
    if (location.archiveStatus === 'ARCHIVED') {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.SCENE_LOCATION_ARCHIVED,
        `Cannot bind scene to archived location: ${locationId}`,
        { locationId, projectId, archiveStatus: location.archiveStatus },
      );
    }
  }

  // ========================================================================
  // Beat CRUD (Scene-owned)
  // ========================================================================

  listBeats(sceneId: string): ReturnType<StoryBeatRepository['findBySceneId']> {
    return this.beatRepo.findBySceneId(sceneId);
  }

  getBeat(beatId: string, projectId: string): StoryBeat {
    const beat = this.beatRepo.findByIdAndProject(beatId, projectId);
    if (!beat) {
      throw new HairuiboError(STORY_ERROR_CODES.STORY_BEAT_NOT_FOUND, `Beat not found: ${beatId}`, {
        beatId,
        projectId,
      });
    }
    return beat;
  }

  createBeat(input: import('./types').CreateStoryBeatInput): StoryBeat {
    // Validate parent scene exists — caller must verify via SceneService.getScene
    const sortOrder = input.sortOrder ?? this.beatRepo.getNextSortOrder(input.sceneId);
    return this.beatRepo.create({ ...input, sortOrder });
  }

  /** Create beat with explicit scene validation (preferred for IPC handlers) */
  createBeatWithValidation(
    input: import('./types').CreateStoryBeatInput,
    sceneExists: boolean,
  ): StoryBeat {
    if (!sceneExists) {
      throw new HairuiboError(
        STORY_ERROR_CODES.STORY_SCENE_NOT_FOUND,
        `Scene not found: ${input.sceneId}`,
        { sceneId: input.sceneId, projectId: input.projectId },
      );
    }
    return this.createBeat(input);
  }

  updateBeat(
    beatId: string,
    projectId: string,
    input: import('./types').UpdateStoryBeatInput,
  ): StoryBeat {
    void this.getBeat(beatId, projectId);
    this.beatRepo.update(beatId, input);
    return this.getBeat(beatId, projectId);
  }

  deleteBeat(beatId: string, projectId: string): void {
    void this.getBeat(beatId, projectId);
    this.beatRepo.deleteById(beatId, projectId);
  }

  // ========================================================================
  // Scene Character Reference
  // ========================================================================

  listSceneCharacterReferences(
    filter: SceneCharacterReferenceListFilter,
  ): ReturnType<SceneCharacterReferenceRepository['findByFilter']> {
    return this.sceneCharRefRepo.findByFilter(filter);
  }

  getSceneCharacterReference(refId: string, projectId: string): SceneCharacterReference {
    const ref = this.sceneCharRefRepo.findByIdAndProject(refId, projectId);
    if (!ref) {
      throw new HairuiboError(
        STORY_ERROR_CODES.SCENE_CHARACTER_REF_NOT_FOUND,
        `Scene character reference not found: ${refId}`,
        { refId, projectId },
      );
    }
    return ref;
  }

  /**
   * Add a character to a scene.
   *
   * Validates:
   * 1. Scene exists in project
   * 2. Character exists in project (via CharacterService)
   * 3. Character is not archived (archiveStatus !== 'ARCHIVED')
   * 4. Character has at least one state (state ownership)
   * 5. No duplicate scene-character binding
   */
  addCharacterToScene(
    input: CreateSceneCharacterReferenceInput,
    characterService: CharacterService,
  ): SceneCharacterReference {
    // 1. Validate scene exists
    void this.getScene(input.sceneId, input.projectId);

    // 2. Validate character exists (throws if not found)
    const character = characterService.getCharacter(input.projectId, input.characterId);

    // 3. Validate character is not archived
    if (character.archiveStatus === 'ARCHIVED') {
      throw new HairuiboError(
        STORY_ERROR_CODES.SCENE_CHARACTER_REF_ALREADY_EXISTS,
        `Cannot add archived character ${input.characterId} to scene`,
        {
          sceneId: input.sceneId,
          characterId: input.characterId,
          archiveStatus: character.archiveStatus,
        },
      );
    }

    // 4. Validate character has at least one state (state ownership)
    const states = characterService.getCharacterWithStates(input.projectId, input.characterId);
    if (states.states.length === 0) {
      throw new HairuiboError(
        STORY_ERROR_CODES.SCENE_CHARACTER_REF_ALREADY_EXISTS,
        `Character ${input.characterId} has no states — cannot add to scene`,
        { sceneId: input.sceneId, characterId: input.characterId },
      );
    }

    // 5. Check for duplicate
    if (this.sceneCharRefRepo.existsBySceneAndCharacter(input.sceneId, input.characterId)) {
      throw new HairuiboError(
        STORY_ERROR_CODES.SCENE_CHARACTER_REF_ALREADY_EXISTS,
        `Character ${input.characterId} is already in scene ${input.sceneId}`,
        { sceneId: input.sceneId, characterId: input.characterId },
      );
    }

    return this.sceneCharRefRepo.create(input);
  }

  updateSceneCharacterReference(
    refId: string,
    projectId: string,
    input: UpdateSceneCharacterReferenceInput,
  ): SceneCharacterReference {
    void this.getSceneCharacterReference(refId, projectId);
    this.sceneCharRefRepo.update(refId, input);
    return this.getSceneCharacterReference(refId, projectId);
  }

  removeCharacterFromScene(refId: string, projectId: string): void {
    void this.getSceneCharacterReference(refId, projectId);
    this.sceneCharRefRepo.deleteById(refId, projectId);
  }

  // ========================================================================
  // Scene Asset Binding (wraps AssetReferenceService)
  // ========================================================================

  listSceneAssets(
    projectId: string,
    sceneId: string,
    assetReferenceService: AssetReferenceService,
  ): { references: AssetReferenceInfo[]; total: number } {
    return assetReferenceService.list(projectId, undefined, SCENE_TARGET_TYPE, sceneId);
  }

  bindAssetToScene(
    projectId: string,
    sceneId: string,
    assetId: string,
    role: string,
    assetReferenceService: AssetReferenceService,
    context?: Record<string, unknown>,
  ): AssetReferenceInfo {
    // Validate scene exists
    void this.getScene(sceneId, projectId);
    // Validate role
    if (!SCENE_ASSET_ROLE_VALUES.includes(role as (typeof SCENE_ASSET_ROLE_VALUES)[number])) {
      throw new HairuiboError(
        STORY_ERROR_CODES.SCENE_ASSET_ROLE_INVALID,
        `Invalid scene asset role: ${role}`,
        { role },
      );
    }
    return assetReferenceService.attach(
      projectId,
      assetId,
      STORY_DOMAIN_TYPE,
      SCENE_TARGET_TYPE,
      sceneId,
      role,
      context,
    );
  }

  unbindAssetFromScene(
    projectId: string,
    referenceId: string,
    assetReferenceService: AssetReferenceService,
  ): void {
    assetReferenceService.detach(projectId, referenceId);
  }
}
