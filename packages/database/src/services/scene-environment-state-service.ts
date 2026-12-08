import {
  SceneEnvironmentStateRepository,
  type SceneEnvironmentStateRow,
} from '../repositories/scene-environment-state-repository';
import { LocationRepository } from '../repositories/location-repository';
import type {
  CreateSceneEnvironmentStateInput,
  UpdateSceneEnvironmentStateInput,
} from '@hairuibo/shared-types';
import { HairuiboError, LOCATION_ERROR_CODES } from '@hairuibo/error-codes';
import type { StorySceneLookup, SceneInfo } from '@hairuibo/shared-types';
export interface SceneEnvironmentStateServiceDeps {
  readonly sceneLookup: StorySceneLookup;
  readonly locationRepo: LocationRepository;
  readonly repo: SceneEnvironmentStateRepository;
}
export class SceneEnvironmentStateService {
  private readonly repo: SceneEnvironmentStateRepository;
  private readonly locationRepo: LocationRepository;
  private readonly sceneLookup: StorySceneLookup;
  constructor(deps: SceneEnvironmentStateServiceDeps) {
    this.sceneLookup = deps.sceneLookup;
    this.locationRepo = deps.locationRepo;
    this.repo = deps.repo;
  }
  createState(input: CreateSceneEnvironmentStateInput): SceneEnvironmentStateRow {
    const { projectId, sceneId, locationId } = input;
    this.validateSceneProject(sceneId, projectId);
    this.validateLocationProject(locationId, projectId);
    this.validateSceneLocationConsistency(sceneId, projectId, locationId);
    if (this.repo.existsBySceneId(sceneId, projectId)) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.ENVIRONMENT_STATE_ALREADY_EXISTS,
        `SceneEnvironmentState already exists for scene ${sceneId} in project ${projectId}`,
        { sceneId, projectId },
      );
    }
    return this.repo.create(input);
  }
  getState(id: string, projectId: string): SceneEnvironmentStateRow {
    const state = this.repo.findByIdAndProject(id, projectId);
    if (state === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.ENVIRONMENT_STATE_NOT_FOUND,
        `SceneEnvironmentState not found: ${id}`,
        { id, projectId },
      );
    }
    return state;
  }
  getStateForScene(sceneId: string, projectId: string): SceneEnvironmentStateRow | null {
    return this.repo.findBySceneId(sceneId, projectId);
  }
  listByLocation(locationId: string, projectId: string): SceneEnvironmentStateRow[] {
    return this.repo.findByLocationId(locationId, projectId);
  }
  listByProject(projectId: string): SceneEnvironmentStateRow[] {
    return this.repo.findByProjectId(projectId);
  }
  updateState(
    id: string,
    projectId: string,
    input: UpdateSceneEnvironmentStateInput,
  ): SceneEnvironmentStateRow {
    const existing = this.repo.findByIdAndProject(id, projectId);
    if (existing === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.ENVIRONMENT_STATE_NOT_FOUND,
        `SceneEnvironmentState not found: ${id}`,
        { id, projectId },
      );
    }
    if (input.locationId !== undefined && input.locationId !== existing.locationId) {
      this.validateLocationProject(input.locationId, projectId);
      this.validateSceneLocationConsistency(existing.sceneId, projectId, input.locationId);
    }
    return this.repo.update(id, input);
  }
  deleteState(id: string, projectId: string): void {
    const existing = this.repo.findByIdAndProject(id, projectId);
    if (existing === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.ENVIRONMENT_STATE_NOT_FOUND,
        `SceneEnvironmentState not found: ${id}`,
        { id, projectId },
      );
    }
    this.repo.softDelete(id);
  }
  restoreState(id: string, projectId: string): void {
    const existing = this.repo.findById(id, true);
    if (existing === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.ENVIRONMENT_STATE_NOT_FOUND,
        `SceneEnvironmentState not found: ${id}`,
        { id, projectId },
      );
    }
    if (existing.projectId !== projectId) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.SCENE_ENVIRONMENT_LOCATION_PROJECT_MISMATCH,
        `SceneEnvironmentState ${id} does not belong to project ${projectId}`,
        { id, expectedProjectId: projectId, actualProjectId: existing.projectId },
      );
    }
    if (this.repo.existsBySceneId(existing.sceneId, projectId)) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.ENVIRONMENT_STATE_ALREADY_EXISTS,
        `Active SceneEnvironmentState already exists for scene ${existing.sceneId} in project ${projectId}`,
        { sceneId: existing.sceneId, projectId },
      );
    }
    this.repo.restore(id);
  }
  validateSceneProject(sceneId: string, projectId: string): SceneInfo {
    const scene = this.sceneLookup.findSceneForProject(sceneId, projectId);
    if (scene === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.SCENE_ENVIRONMENT_SCENE_NOT_FOUND,
        `StoryScene not found: ${sceneId}`,
        { sceneId, projectId },
      );
    }
    return scene;
  }
  validateLocationProject(locationId: string, projectId: string): void {
    const location = this.locationRepo.findByIdAndProject(locationId, projectId);
    if (location === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.SCENE_ENVIRONMENT_LOCATION_NOT_FOUND,
        `Location not found or does not belong to project: ${locationId}`,
        { locationId, projectId },
      );
    }
  }
  validateSceneLocationConsistency(
    sceneId: string,
    projectId: string,
    stateLocationId: string,
  ): void {
    const scene = this.validateSceneProject(sceneId, projectId);
    if (scene.locationId !== null && scene.locationId !== stateLocationId) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.SCENE_ENVIRONMENT_LOCATION_CONFLICT,
        `Scene ${sceneId} has locationId='${scene.locationId}' but state specifies locationId='${stateLocationId}'`,
        { sceneId, sceneLocationId: scene.locationId, stateLocationId },
      );
    }
  }
}
