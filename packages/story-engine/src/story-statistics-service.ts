/**
 * Story Statistics Service (M06-13)
 *
 * Provides deterministic statistics for a Story.
 * No AI evaluation — only counts, durations, distributions.
 *
 * Prohibited:
 * - Plot quality evaluation
 * - Logic consistency assessment
 * - Character arc quality scoring
 * - Pacing analysis
 */

import type { StoryStatisticsResult } from './types';
import type {
  StoryAct,
  StorySequence,
  StoryScene,
  StoryBeat,
  SceneCharacterReference,
} from '@hairuibo/shared-types';
import { StoryService } from './story-service';
import type Database from 'better-sqlite3';

export class StoryStatisticsService {
  private readonly storyService: StoryService;

  constructor(db: Database.Database) {
    this.storyService = new StoryService(db);
  }

  /**
   * Get deterministic statistics for a Story.
   */
  getStatistics(storyId: string, projectId: string): StoryStatisticsResult {
    // Validate story exists
    this.storyService.getStory(storyId, projectId);

    // Collect all entities
    const acts = this.storyService.listActs(storyId).records as StoryAct[];
    const allSequences: StorySequence[] = [];
    const allScenes: StoryScene[] = [];
    const allBeats: StoryBeat[] = [];
    const allCharRefs: SceneCharacterReference[] = [];

    for (const act of acts) {
      const sequences = this.storyService.listSequences(act.id).records as StorySequence[];
      allSequences.push(...sequences);

      for (const seq of sequences) {
        const scenes = this.storyService.listScenes(seq.id).records as StoryScene[];
        allScenes.push(...scenes);

        for (const scene of scenes) {
          const beats = this.storyService.listBeats(scene.id).records as StoryBeat[];
          allBeats.push(...beats);

          const charRefs = this.storyService.listSceneCharacterReferences({
            projectId,
            sceneId: scene.id,
          }).records as SceneCharacterReference[];
          allCharRefs.push(...charRefs);
        }
      }
    }

    // Counts
    const uniqueCharacterIds = new Set(allCharRefs.map((r) => r.characterId));

    // Durations (from metadata if available, otherwise 0)
    const totalTargetDurationSec = this.extractTotalDuration(allScenes);
    const actDurationRatios = this.calculateActDurationRatios(acts, projectId);
    const sceneAverageDurationSec =
      allScenes.length > 0 ? totalTargetDurationSec / allScenes.length : 0;

    // Distributions
    const beatTypeDistribution = this.countByField(
      allBeats as unknown as Record<string, unknown>[],
      'beatType',
    );
    const characterAppearanceCount = this.countCharacterAppearances(allCharRefs);
    const roleInSceneDistribution = this.countByField(
      allCharRefs as unknown as Record<string, unknown>[],
      'role',
    );
    const locationUsage = this.countByField(
      allScenes as unknown as Record<string, unknown>[],
      'location',
    );

    return {
      storyId,
      counts: {
        acts: acts.length,
        sequences: allSequences.length,
        scenes: allScenes.length,
        beats: allBeats.length,
        characters: uniqueCharacterIds.size,
      },
      durations: {
        totalTargetDurationSec,
        actDurationRatios,
        sceneAverageDurationSec,
      },
      distributions: {
        beatTypeDistribution,
        characterAppearanceCount,
        roleInSceneDistribution,
        locationUsage,
      },
    };
  }

  /**
   * Extract total target duration from scene metadata.
   * M06 scenes may store target_duration_sec in metadata JSON.
   */
  private extractTotalDuration(scenes: StoryScene[]): number {
    let total = 0;
    for (const scene of scenes) {
      if (scene.metadata) {
        try {
          const meta: unknown = JSON.parse(scene.metadata);
          if (meta && typeof meta === 'object' && 'target_duration_sec' in meta) {
            const duration = (meta as Record<string, unknown>)['target_duration_sec'];
            if (typeof duration === 'number' && duration >= 0) {
              total += duration;
            }
          }
        } catch {
          // Invalid JSON metadata — skip
        }
      }
    }
    return total;
  }

  private calculateActDurationRatios(
    acts: StoryAct[],
    _projectId: string,
  ): readonly { actId: string; title: string | null; ratio: number }[] {
    // Simple ratio based on scene count per act
    // A more accurate version would use actual durations
    const totalScenes = acts.reduce((sum, act) => {
      const seqs = this.storyService.listSequences(act.id).records;
      let count = 0;
      for (const seq of seqs) {
        count += this.storyService.listScenes(seq.id).records.length;
      }
      return sum + count;
    }, 0);

    if (totalScenes === 0) return [];

    return acts.map((act) => {
      const seqs = this.storyService.listSequences(act.id).records;
      let sceneCount = 0;
      for (const seq of seqs) {
        sceneCount += this.storyService.listScenes(seq.id).records.length;
      }
      return {
        actId: act.id,
        title: act.title,
        ratio: sceneCount / totalScenes,
      };
    });
  }

  private countByField(
    items: readonly Record<string, unknown>[],
    field: string,
  ): readonly { key: string; count: number }[] {
    const counts = new Map<string, number>();
    for (const item of items) {
      const value = item[field];
      if (value !== null && value !== undefined) {
        const key = String(value);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries()).map(([key, count]) => ({ key, count }));
  }

  private countCharacterAppearances(
    refs: SceneCharacterReference[],
  ): readonly { characterId: string; count: number }[] {
    const counts = new Map<string, number>();
    for (const ref of refs) {
      counts.set(ref.characterId, (counts.get(ref.characterId) ?? 0) + 1);
    }
    return Array.from(counts.entries()).map(([characterId, count]) => ({ characterId, count }));
  }
}
