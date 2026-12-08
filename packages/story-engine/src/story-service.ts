import type Database from 'better-sqlite3';
import type { ILogger } from '@hairuibo/logger';
import { HairuiboError, STORY_ERROR_CODES } from '@hairuibo/error-codes';
import type {
  Story,
  StoryAct,
  StorySequence,
  StoryScene,
  StoryBeat,
  SceneCharacterReference,
} from '@hairuibo/shared-types';
import { StoryRepository } from './story-repository';
import { StoryActRepository } from './story-act-repository';
import { StorySequenceRepository } from './story-sequence-repository';
import { StorySceneRepository } from './story-scene-repository';
import { StoryBeatRepository } from './story-beat-repository';
import { SceneCharacterReferenceRepository } from './scene-character-reference-repository';
import { SceneService } from './scene-service';
import type {
  CreateStoryInput,
  UpdateStoryInput,
  CreateStoryActInput,
  UpdateStoryActInput,
  CreateStorySequenceInput,
  UpdateStorySequenceInput,
  CreateStorySceneInput,
  UpdateStorySceneInput,
  CreateStoryBeatInput,
  UpdateStoryBeatInput,
  CreateSceneCharacterReferenceInput,
  UpdateSceneCharacterReferenceInput,
  StoryListFilter,
  SceneCharacterReferenceListFilter,
  StoryDeleteGuardResult,
  StoryInventoryManifest,
  AssetReferenceInfo,
  StorySnapshot,
  StorySnapshotAct,
  StorySnapshotSequence,
  StorySnapshotScene,
} from './types';
export class StoryService {
  private readonly storyRepo: StoryRepository;
  private readonly actRepo: StoryActRepository;
  private readonly sequenceRepo: StorySequenceRepository;
  private readonly sceneRepo: StorySceneRepository;
  private readonly beatRepo: StoryBeatRepository;
  private readonly sceneCharRefRepo: SceneCharacterReferenceRepository;
  private readonly sceneService: SceneService;
  constructor(db: Database.Database, logger?: ILogger) {
    this.storyRepo = new StoryRepository(db);
    this.actRepo = new StoryActRepository(db);
    this.sequenceRepo = new StorySequenceRepository(db);
    this.sceneRepo = new StorySceneRepository(db);
    this.beatRepo = new StoryBeatRepository(db);
    this.sceneCharRefRepo = new SceneCharacterReferenceRepository(db);
    this.sceneService = new SceneService(db, logger);
  }
  getStoryRepository(): StoryRepository {
    return this.storyRepo;
  }
  getActRepository(): StoryActRepository {
    return this.actRepo;
  }
  getSequenceRepository(): StorySequenceRepository {
    return this.sequenceRepo;
  }
  getSceneRepository(): StorySceneRepository {
    return this.sceneRepo;
  }
  getBeatRepository(): StoryBeatRepository {
    return this.beatRepo;
  }
  getSceneCharacterReferenceRepository(): SceneCharacterReferenceRepository {
    return this.sceneCharRefRepo;
  }
  getSceneService(): SceneService {
    return this.sceneService;
  }
  getInventory(projectId: string): StoryInventoryManifest {
    const stories = this.storyRepo.findByProject(projectId).records;
    const storyIds = new Set(stories.map((s) => s.id));
    const acts = storyIds.size > 0
      ? this.actRepo.findByProject(projectId).records.filter((a) => storyIds.has(a.storyId))
      : [];
    const actIds = new Set(acts.map((a) => a.id));
    const sequences = actIds.size > 0
      ? this.sequenceRepo.findByProject(projectId).records.filter((s) => actIds.has(s.actId))
      : [];
    const sequenceIds = new Set(sequences.map((s) => s.id));
    const scenes = sequenceIds.size > 0
      ? this.sceneRepo.findByProject(projectId).records.filter((s) => sequenceIds.has(s.sequenceId))
      : [];
    const sceneIds = new Set(scenes.map((s) => s.id));
    const beats = sceneIds.size > 0
      ? this.beatRepo.findByProject(projectId).records.filter((b) => sceneIds.has(b.sceneId))
      : [];
    const sceneCharacterReferences = this.sceneCharRefRepo.findByFilter({ projectId }).records;
    return { stories, acts, sequences, scenes, beats, sceneCharacterReferences };
  }
  listStories(
    projectId: string,
    filter?: Omit<StoryListFilter, 'projectId'>,
  ): ReturnType<StoryRepository['findByProject']> {
    return this.storyRepo.findByProject(projectId, filter);
  }
  getStory(storyId: string, projectId: string): Story {
    const story = this.storyRepo.findByIdAndProject(storyId, projectId);
    if (!story) {
      throw new HairuiboError(STORY_ERROR_CODES.STORY_NOT_FOUND, `Story not found: ${storyId}`, {
        storyId,
        projectId,
      });
    }
    return story;
  }
  getStorySnapshot(storyId: string, projectId: string): StorySnapshot {
    const story = this.getStory(storyId, projectId);
    const acts = this.actRepo.findByStoryId(storyId).records as StoryAct[];
    const snapshotActs: StorySnapshotAct[] = acts.map((act) => {
      const sequences = this.sequenceRepo.findByActId(act.id).records as StorySequence[];
      const snapshotSequences: StorySnapshotSequence[] = sequences.map((seq) => {
        const scenes = this.sceneRepo.findBySequenceId(seq.id).records as StoryScene[];
        const snapshotScenes: StorySnapshotScene[] = scenes.map((scene) => {
          const beats = this.beatRepo.findBySceneId(scene.id).records as StoryBeat[];
          const characterRefs = this.sceneCharRefRepo.findByFilter({ projectId, sceneId: scene.id })
            .records as SceneCharacterReference[];
          return { scene, beats, characterRefs };
        });
        return { sequence: seq, scenes: snapshotScenes };
      });
      return { act, sequences: snapshotSequences };
    });
    return { story, acts: snapshotActs };
  }
  createStory(input: CreateStoryInput): Story {
    const sortOrder = input.sortOrder ?? this.storyRepo.getNextSortOrder(input.projectId);
    return this.storyRepo.create({ ...input, sortOrder });
  }
  updateStory(storyId: string, projectId: string, input: UpdateStoryInput): Story {
    void this.getStory(storyId, projectId);
    try {
      this.storyRepo.update(storyId, input);
    } catch (error) {
      if (error instanceof Error && /UNIQUE constraint failed: t_character_collection\./.test(error.message)) {
        throw new HairuiboError(STORY_ERROR_CODES.WORK_COLLECTION_NAME_TAKEN, '同名角色合集已存在。');
      }
      throw error;
    }
    return this.getStory(storyId, projectId);
  }
  deleteStory(storyId: string, projectId: string): void {
    void this.getStory(storyId, projectId);
    this.cascadeDeleteStory(storyId, projectId);
    this.storyRepo.deleteById(storyId, projectId);
  }
  private cascadeDeleteStory(storyId: string, projectId: string): void {
    const acts = this.actRepo.findByStoryId(storyId).records;
    for (const act of acts) {
      this.cascadeDeleteAct(act.id, projectId);
      this.actRepo.deleteById(act.id, projectId);
    }
  }
  private cascadeDeleteAct(actId: string, projectId: string): void {
    const sequences = this.sequenceRepo.findByActId(actId).records;
    for (const seq of sequences) {
      this.cascadeDeleteSequence(seq.id, projectId);
      this.sequenceRepo.deleteById(seq.id, projectId);
    }
  }
  private cascadeDeleteSequence(sequenceId: string, projectId: string): void {
    const scenes = this.sceneRepo.findBySequenceId(sequenceId).records;
    for (const scene of scenes) {
      this.sceneService.deleteScene(scene.id, projectId);
    }
  }
  storyDeleteGuard(storyId: string, _projectId: string): StoryDeleteGuardResult {
    const references: { sourceType: string; sourceId: string; description: string }[] = [];
    const acts = this.actRepo.findByStoryId(storyId).records;
    if (acts.length > 0) {
      references.push({
        sourceType: 'STORY_ACT',
        sourceId: storyId,
        description: `Story has ${acts.length} act(s) that will be cascade-deleted`,
      });
    }
    return {
      canDelete: true, // Story deletion is always allowed (cascades are informational)
      references,
    };
  }
  listActs(storyId: string): ReturnType<StoryActRepository['findByStoryId']> {
    return this.actRepo.findByStoryId(storyId);
  }
  getAct(actId: string, projectId: string): StoryAct {
    const act = this.actRepo.findByIdAndProject(actId, projectId);
    if (!act) {
      throw new HairuiboError(STORY_ERROR_CODES.STORY_ACT_NOT_FOUND, `Act not found: ${actId}`, {
        actId,
        projectId,
      });
    }
    return act;
  }
  createAct(input: CreateStoryActInput): StoryAct {
    void this.getStory(input.storyId, input.projectId);
    const sortOrder = input.sortOrder ?? this.actRepo.getNextSortOrder(input.storyId);
    return this.actRepo.create({ ...input, sortOrder });
  }
  updateAct(actId: string, projectId: string, input: UpdateStoryActInput): StoryAct {
    void this.getAct(actId, projectId);
    this.actRepo.update(actId, input);
    return this.getAct(actId, projectId);
  }
  deleteAct(actId: string, projectId: string): void {
    void this.getAct(actId, projectId);
    this.cascadeDeleteAct(actId, projectId);
    this.actRepo.deleteById(actId, projectId);
  }
  listSequences(actId: string): ReturnType<StorySequenceRepository['findByActId']> {
    return this.sequenceRepo.findByActId(actId);
  }
  getSequence(sequenceId: string, projectId: string): StorySequence {
    const sequence = this.sequenceRepo.findByIdAndProject(sequenceId, projectId);
    if (!sequence) {
      throw new HairuiboError(
        STORY_ERROR_CODES.STORY_SEQUENCE_NOT_FOUND,
        `Sequence not found: ${sequenceId}`,
        { sequenceId, projectId },
      );
    }
    return sequence;
  }
  createSequence(input: CreateStorySequenceInput): StorySequence {
    void this.getAct(input.actId, input.projectId);
    const sortOrder = input.sortOrder ?? this.sequenceRepo.getNextSortOrder(input.actId);
    return this.sequenceRepo.create({ ...input, sortOrder });
  }
  updateSequence(
    sequenceId: string,
    projectId: string,
    input: UpdateStorySequenceInput,
  ): StorySequence {
    void this.getSequence(sequenceId, projectId);
    this.sequenceRepo.update(sequenceId, input);
    return this.getSequence(sequenceId, projectId);
  }
  deleteSequence(sequenceId: string, projectId: string): void {
    void this.getSequence(sequenceId, projectId);
    this.cascadeDeleteSequence(sequenceId, projectId);
    this.sequenceRepo.deleteById(sequenceId, projectId);
  }
  listScenes(sequenceId: string): ReturnType<SceneService['listScenes']> {
    return this.sceneService.listScenes(sequenceId);
  }
  getScene(sceneId: string, projectId: string): ReturnType<SceneService['getScene']> {
    return this.sceneService.getScene(sceneId, projectId);
  }
  createScene(input: CreateStorySceneInput): StoryScene {
    void this.getSequence(input.sequenceId, input.projectId);
    return this.sceneService.createScene(input);
  }
  updateScene(sceneId: string, projectId: string, input: UpdateStorySceneInput): StoryScene {
    return this.sceneService.updateScene(sceneId, projectId, input);
  }
  deleteScene(sceneId: string, projectId: string): void {
    return this.sceneService.deleteScene(sceneId, projectId);
  }
  listBeats(sceneId: string): ReturnType<SceneService['listBeats']> {
    return this.sceneService.listBeats(sceneId);
  }
  getBeat(beatId: string, projectId: string): ReturnType<SceneService['getBeat']> {
    return this.sceneService.getBeat(beatId, projectId);
  }
  createBeat(input: CreateStoryBeatInput): StoryBeat {
    void this.getScene(input.sceneId, input.projectId);
    return this.sceneService.createBeat(input);
  }
  updateBeat(beatId: string, projectId: string, input: UpdateStoryBeatInput): StoryBeat {
    return this.sceneService.updateBeat(beatId, projectId, input);
  }
  deleteBeat(beatId: string, projectId: string): void {
    return this.sceneService.deleteBeat(beatId, projectId);
  }
  listSceneCharacterReferences(
    filter: SceneCharacterReferenceListFilter,
  ): ReturnType<SceneService['listSceneCharacterReferences']> {
    return this.sceneService.listSceneCharacterReferences(filter);
  }
  getSceneCharacterReference(
    refId: string,
    projectId: string,
  ): ReturnType<SceneService['getSceneCharacterReference']> {
    return this.sceneService.getSceneCharacterReference(refId, projectId);
  }
  addCharacterToScene(
    input: CreateSceneCharacterReferenceInput,
    characterService: import('@hairuibo/character-core').CharacterService,
  ): SceneCharacterReference {
    return this.sceneService.addCharacterToScene(input, characterService);
  }
  updateSceneCharacterReference(
    refId: string,
    projectId: string,
    input: UpdateSceneCharacterReferenceInput,
  ): SceneCharacterReference {
    return this.sceneService.updateSceneCharacterReference(refId, projectId, input);
  }
  removeCharacterFromScene(refId: string, projectId: string): void {
    return this.sceneService.removeCharacterFromScene(refId, projectId);
  }
  listSceneAssets(
    projectId: string,
    sceneId: string,
    assetReferenceService: import('@hairuibo/asset-core').AssetReferenceService,
  ): { references: AssetReferenceInfo[]; total: number } {
    return this.sceneService.listSceneAssets(projectId, sceneId, assetReferenceService);
  }
  bindAssetToScene(
    projectId: string,
    sceneId: string,
    assetId: string,
    role: string,
    assetReferenceService: import('@hairuibo/asset-core').AssetReferenceService,
    context?: Record<string, unknown>,
  ): AssetReferenceInfo {
    return this.sceneService.bindAssetToScene(
      projectId,
      sceneId,
      assetId,
      role,
      assetReferenceService,
      context,
    );
  }
  unbindAssetFromScene(
    projectId: string,
    referenceId: string,
    assetReferenceService: import('@hairuibo/asset-core').AssetReferenceService,
  ): void {
    return this.sceneService.unbindAssetFromScene(projectId, referenceId, assetReferenceService);
  }
}
