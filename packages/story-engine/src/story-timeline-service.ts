/**
 * Story Timeline Service (M06-12)
 *
 * Provides deterministic timeline views of Story structure.
 * Only reads existing data — no AI, no continuity analysis, no auto-correction.
 *
 * Input: Act/Sequence/Scene structure + Scene time metadata
 * Output: narrativeOrder, sceneOrder, characterEventMarkers
 *
 * M06 can use versioned storyTime data in Scene.metadata,
 * but fields must be read by typed parser.
 */

import type { StoryTimelineResult, StoryTimelineEntry, CharacterEventMarker } from './types';
import type { StoryAct, StorySequence, StoryScene } from '@hairuibo/shared-types';
import { StoryService } from './story-service';
import type Database from 'better-sqlite3';

export class StoryTimelineService {
  private readonly storyService: StoryService;

  constructor(db: Database.Database) {
    this.storyService = new StoryService(db);
  }

  /**
   * Get the timeline view for a Story.
   * Returns scenes in narrative order with their hierarchy context.
   */
  getTimeline(storyId: string, projectId: string): StoryTimelineResult {
    // Validate story exists
    this.storyService.getStory(storyId, projectId);

    const narrativeOrder: StoryTimelineEntry[] = [];
    const characterEventMarkers: CharacterEventMarker[] = [];

    const acts = this.storyService.listActs(storyId).records as StoryAct[];

    for (const act of acts) {
      const sequences = this.storyService.listSequences(act.id).records as StorySequence[];

      for (const seq of sequences) {
        const scenes = this.storyService.listScenes(seq.id).records as StoryScene[];

        for (const scene of scenes) {
          // Build timeline entry
          narrativeOrder.push({
            sceneId: scene.id,
            sortOrder: scene.sortOrder,
            title: scene.title,
            location: scene.location,
            timeOfDay: scene.timeOfDay,
            actTitle: act.title,
            sequenceTitle: seq.title,
            metadata: scene.metadata,
          });

          // Collect character event markers
          const charRefs = this.storyService.listSceneCharacterReferences({
            projectId,
            sceneId: scene.id,
          }).records;

          for (const ref of charRefs) {
            characterEventMarkers.push({
              characterId: ref.characterId,
              sceneId: scene.id,
              role: ref.role,
              sceneTitle: scene.title,
              sortOrder: scene.sortOrder,
            });
          }
        }
      }
    }

    return {
      storyId,
      narrativeOrder,
      characterEventMarkers,
    };
  }
}
