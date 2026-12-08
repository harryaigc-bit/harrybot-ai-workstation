import type Database from 'better-sqlite3';
import { HairuiboError, STORY_ERROR_CODES } from '@hairuibo/error-codes';
import type { StoryAct, StorySequence, StoryScene, StoryBeat } from '@hairuibo/shared-types';
import type {
  OutlineTree,
  OutlineActNode,
  OutlineSequenceNode,
  OutlineSceneNode,
  OutlineBeatNode,
  ReorderInput,
  MoveInput,
} from './types';
import { StoryService } from './story-service';
export class OutlineService {
  private readonly db: Database.Database;
  private readonly storyService: StoryService;
  constructor(db: Database.Database) {
    this.db = db;
    this.storyService = new StoryService(db);
  }
  generateOutlineTree(storyId: string, projectId: string): OutlineTree {
    const story = this.storyService.getStory(storyId, projectId);
    const acts = this.storyService.listActs(storyId).records as StoryAct[];
    const actNodes: OutlineActNode[] = acts.map((act) => {
      const sequences = this.storyService.listSequences(act.id).records as StorySequence[];
      const sequenceNodes: OutlineSequenceNode[] = sequences.map((seq) => {
        const scenes = this.storyService.listScenes(seq.id).records as StoryScene[];
        const sceneNodes: OutlineSceneNode[] = scenes.map((scene) => {
          const beats = this.storyService.listBeats(scene.id).records as StoryBeat[];
          const beatNodes: OutlineBeatNode[] = beats.map((beat) => ({
            id: beat.id,
            beatType: beat.beatType,
            content: beat.content,
            sortOrder: beat.sortOrder,
          }));
          return {
            id: scene.id,
            title: scene.title,
            location: scene.location,
            timeOfDay: scene.timeOfDay,
            sortOrder: scene.sortOrder,
            beats: beatNodes,
          };
        });
        return {
          id: seq.id,
          title: seq.title,
          sortOrder: seq.sortOrder,
          scenes: sceneNodes,
        };
      });
      return {
        id: act.id,
        title: act.title,
        sortOrder: act.sortOrder,
        sequences: sequenceNodes,
      };
    });
    return {
      storyId: story.id,
      storyTitle: story.title,
      acts: actNodes,
    };
  }
  reorder(input: ReorderInput): void {
    const { projectId, entityType, ids } = input;
    if (ids.length === 0) return;
    const transaction = this.db.transaction(() => {
      switch (entityType) {
        case 'ACT':
          this.reorderActs(projectId, ids);
          break;
        case 'SEQUENCE':
          this.reorderSequences(projectId, ids);
          break;
        case 'SCENE':
          this.reorderScenes(projectId, ids);
          break;
        case 'BEAT':
          this.reorderBeats(projectId, ids);
          break;
        default:
          throw new HairuiboError(
            STORY_ERROR_CODES.STORY_INVALID_OUTLINE_PARENT,
            `Invalid entity type for reorder: ${entityType}`,
            { entityType },
          );
      }
    });
    transaction();
  }
  private reorderActs(projectId: string, ids: readonly string[]): void {
    for (const id of ids) {
      this.storyService.getAct(id, projectId);
    }
    for (let i = 0; i < ids.length; i++) {
      this.db
        .prepare('UPDATE t_story_act SET sort_order = ?, updated_at = ? WHERE id = ?')
        .run(i, new Date().toISOString(), ids[i]);
    }
  }
  private reorderSequences(projectId: string, ids: readonly string[]): void {
    for (const id of ids) {
      this.storyService.getSequence(id, projectId);
    }
    for (let i = 0; i < ids.length; i++) {
      this.db
        .prepare('UPDATE t_story_sequence SET sort_order = ?, updated_at = ? WHERE id = ?')
        .run(i, new Date().toISOString(), ids[i]);
    }
  }
  private reorderScenes(projectId: string, ids: readonly string[]): void {
    for (const id of ids) {
      this.storyService.getScene(id, projectId);
    }
    for (let i = 0; i < ids.length; i++) {
      this.db
        .prepare('UPDATE t_story_scene SET sort_order = ?, updated_at = ? WHERE id = ?')
        .run(i, new Date().toISOString(), ids[i]);
    }
  }
  private reorderBeats(projectId: string, ids: readonly string[]): void {
    for (const id of ids) {
      this.storyService.getBeat(id, projectId);
    }
    for (let i = 0; i < ids.length; i++) {
      this.db
        .prepare('UPDATE t_story_beat SET sort_order = ?, updated_at = ? WHERE id = ?')
        .run(i, new Date().toISOString(), ids[i]);
    }
  }
  move(input: MoveInput): void {
    const { projectId, entityType, entityId, targetParentId, targetSortOrder } = input;
    const transaction = this.db.transaction(() => {
      switch (entityType) {
        case 'SCENE':
          this.moveScene(projectId, entityId, targetParentId, targetSortOrder);
          break;
        case 'SEQUENCE':
          this.moveSequence(projectId, entityId, targetParentId, targetSortOrder);
          break;
        default:
          throw new HairuiboError(
            STORY_ERROR_CODES.STORY_INVALID_OUTLINE_PARENT,
            `Invalid entity type for move: ${entityType}`,
            { entityType },
          );
      }
    });
    transaction();
  }
  private moveScene(
    projectId: string,
    sceneId: string,
    targetSequenceId: string,
    targetSortOrder?: number,
  ): void {
    const scene = this.storyService.getScene(sceneId, projectId);
    const targetSequence = this.storyService.getSequence(targetSequenceId, projectId);
    void targetSequence;
    const sourceSequence = this.storyService.getSequence(scene.sequenceId, projectId);
    const sourceAct = this.storyService.getAct(sourceSequence.actId, projectId);
    const targetAct = this.storyService.getAct(targetSequence.actId, projectId);
    const sourceStory = this.storyService.getStory(sourceAct.storyId, projectId);
    const targetStory = this.storyService.getStory(targetAct.storyId, projectId);
    if (sourceStory.id !== targetStory.id) {
      throw new HairuiboError(
        STORY_ERROR_CODES.STORY_CROSS_PROJECT_REFERENCE,
        `Cannot move scene across stories`,
        { sceneId, sourceStoryId: sourceStory.id, targetStoryId: targetStory.id },
      );
    }
    const newSortOrder =
      targetSortOrder ?? this.storyService.getSceneRepository().getNextSortOrder(targetSequenceId);
    this.db
      .prepare(
        'UPDATE t_story_scene SET sequence_id = ?, sort_order = ?, updated_at = ? WHERE id = ?',
      )
      .run(targetSequenceId, newSortOrder, new Date().toISOString(), sceneId);
    this.normalizeSceneSortOrders(scene.sequenceId);
    this.normalizeSceneSortOrders(targetSequenceId);
  }
  private moveSequence(
    projectId: string,
    sequenceId: string,
    targetActId: string,
    targetSortOrder?: number,
  ): void {
    const sequence = this.storyService.getSequence(sequenceId, projectId);
    const targetAct = this.storyService.getAct(targetActId, projectId);
    const sourceAct = this.storyService.getAct(sequence.actId, projectId);
    const sourceStory = this.storyService.getStory(sourceAct.storyId, projectId);
    const targetStory = this.storyService.getStory(targetAct.storyId, projectId);
    if (sourceStory.id !== targetStory.id) {
      throw new HairuiboError(
        STORY_ERROR_CODES.STORY_CROSS_PROJECT_REFERENCE,
        `Cannot move sequence across stories`,
        { sequenceId, sourceStoryId: sourceStory.id, targetStoryId: targetStory.id },
      );
    }
    const newSortOrder =
      targetSortOrder ?? this.storyService.getSequenceRepository().getNextSortOrder(targetActId);
    this.db
      .prepare(
        'UPDATE t_story_sequence SET act_id = ?, sort_order = ?, updated_at = ? WHERE id = ?',
      )
      .run(targetActId, newSortOrder, new Date().toISOString(), sequenceId);
    this.normalizeSequenceSortOrders(sequence.actId);
    this.normalizeSequenceSortOrders(targetActId);
  }
  normalizeActSortOrders(storyId: string): void {
    const acts = this.storyService.listActs(storyId).records as StoryAct[];
    for (const [i, act] of acts.entries()) {
      if (act.sortOrder !== i) {
        this.db
          .prepare('UPDATE t_story_act SET sort_order = ?, updated_at = ? WHERE id = ?')
          .run(i, new Date().toISOString(), act.id);
      }
    }
  }
  normalizeSequenceSortOrders(actId: string): void {
    const sequences = this.storyService.listSequences(actId).records as StorySequence[];
    for (const [i, seq] of sequences.entries()) {
      if (seq.sortOrder !== i) {
        this.db
          .prepare('UPDATE t_story_sequence SET sort_order = ?, updated_at = ? WHERE id = ?')
          .run(i, new Date().toISOString(), seq.id);
      }
    }
  }
  normalizeSceneSortOrders(sequenceId: string): void {
    const scenes = this.storyService.listScenes(sequenceId).records as StoryScene[];
    for (const [i, scene] of scenes.entries()) {
      if (scene.sortOrder !== i) {
        this.db
          .prepare('UPDATE t_story_scene SET sort_order = ?, updated_at = ? WHERE id = ?')
          .run(i, new Date().toISOString(), scene.id);
      }
    }
  }
  normalizeBeatSortOrders(sceneId: string): void {
    const beats = this.storyService.listBeats(sceneId).records as StoryBeat[];
    for (const [i, beat] of beats.entries()) {
      if (beat.sortOrder !== i) {
        this.db
          .prepare('UPDATE t_story_beat SET sort_order = ?, updated_at = ? WHERE id = ?')
          .run(i, new Date().toISOString(), beat.id);
      }
    }
  }
}
