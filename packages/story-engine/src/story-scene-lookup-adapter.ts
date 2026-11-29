/**
 * StorySceneServiceLookupAdapter — M08-A21 Production Adapter
 *
 * Implements StorySceneLookup (from @hairuibo/shared-types) using SceneService.
 * This is the ONLY adapter that bridges A21 (database/location-core) to M06 (story-engine).
 *
 * Architecture:
 * - A21 Service depends on StorySceneLookup port (shared-types)
 * - This adapter implements the port using SceneService.getSceneRepository()
 * - Composition root injects this adapter into SceneEnvironmentStateService
 *
 * SceneService.getScene() throws on not-found; this adapter catches and returns null.
 * Uses getSceneRepository().findByIdAndProject() for null-return semantics.
 */

import type { StorySceneLookup, SceneInfo } from '@hairuibo/shared-types';
import { SceneService } from './scene-service';

export class StorySceneServiceLookupAdapter implements StorySceneLookup {
  private readonly sceneService: SceneService;

  constructor(sceneService: SceneService) {
    this.sceneService = sceneService;
  }

  findSceneForProject(sceneId: string, projectId: string): SceneInfo | null {
    const scene = this.sceneService.getSceneRepository().findByIdAndProject(sceneId, projectId);
    if (scene === null) return null;
    return {
      id: scene.id,
      projectId: scene.projectId,
      locationId: scene.locationId,
    };
  }
}
