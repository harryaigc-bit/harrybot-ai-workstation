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
