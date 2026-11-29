/**
 * SceneEnvironmentState Service — M08-A21
 *
 * Business logic layer for SceneEnvironmentState CRUD operations.
 * Wraps SceneEnvironmentStateRepository with project-scoped access control,
 * scene/location validation, and Scene.locationId consistency checks.
 *
 * A21 Key Design:
 * - Scene-centric: one state per (projectId, sceneId) — 1:1 cardinality
 * - Scene must exist and belong to the same project
 * - Location must exist and belong to the same project
 * - Scene.locationId consistency: if Scene.locationId is set, must match state.locationId
 * - Scene.locationId null policy: allow state.locationId, don't auto-update Scene
 *
 * A21 Integration Boundary:
 * - Uses StorySceneLookup port (from @hairuibo/shared-types) — no direct SQL on Story tables
 * - StorySceneServiceLookupAdapter (story-engine) is the production implementation
 * - DI constructor: SceneEnvironmentStateServiceDeps must be injected by composition root
 * - Tests inject FakeStorySceneLookup
 */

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

/** Dependencies for SceneEnvironmentStateService (DI for tests) */
export interface SceneEnvironmentStateServiceDeps {
  readonly sceneLookup: StorySceneLookup;
  readonly locationRepo: LocationRepository;
  readonly repo: SceneEnvironmentStateRepository;
}

/**
 * SceneEnvironmentState Service
 *
 * Provides project-scoped business operations for SceneEnvironmentState entities.
 * Enforces project boundaries, scene/location validation, and 1:1 cardinality.
 */
export class SceneEnvironmentStateService {
  private readonly repo: SceneEnvironmentStateRepository;
  private readonly locationRepo: LocationRepository;
  private readonly sceneLookup: StorySceneLookup;

  constructor(deps: SceneEnvironmentStateServiceDeps) {
    this.sceneLookup = deps.sceneLookup;
    this.locationRepo = deps.locationRepo;
    this.repo = deps.repo;
  }

  // ---- CRUD ----

  /** Create a new SceneEnvironmentState with full validation */
  createState(input: CreateSceneEnvironmentStateInput): SceneEnvironmentStateRow {
    const { projectId, sceneId, locationId } = input;

    // Validate scene exists and belongs to project
    this.validateSceneProject(sceneId, projectId);

    // Validate location exists and belongs to project
    this.validateLocationProject(locationId, projectId);

    // Validate Scene.locationId consistency
    this.validateSceneLocationConsistency(sceneId, projectId, locationId);

    // 1:1 cardinality guard: only one state per scene
    if (this.repo.existsBySceneId(sceneId, projectId)) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.ENVIRONMENT_STATE_ALREADY_EXISTS,
        `SceneEnvironmentState already exists for scene ${sceneId} in project ${projectId}`,
        { sceneId, projectId },
      );
    }

    return this.repo.create(input);
  }

  /** Get a SceneEnvironmentState by ID, verifying project ownership */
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

  /** Get SceneEnvironmentState for a specific scene (1:1 lookup) */
  getStateForScene(sceneId: string, projectId: string): SceneEnvironmentStateRow | null {
    return this.repo.findBySceneId(sceneId, projectId);
  }

  /** Get all states for a location within a project */
  listByLocation(locationId: string, projectId: string): SceneEnvironmentStateRow[] {
    return this.repo.findByLocationId(locationId, projectId);
  }

  /** Get all states for a project */
  listByProject(projectId: string): SceneEnvironmentStateRow[] {
    return this.repo.findByProjectId(projectId);
  }

  /** Update a SceneEnvironmentState, verifying project ownership and consistency */
  updateState(
    id: string,
    projectId: string,
    input: UpdateSceneEnvironmentStateInput,
  ): SceneEnvironmentStateRow {
    // Verify project ownership
    const existing = this.repo.findByIdAndProject(id, projectId);
    if (existing === null) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.ENVIRONMENT_STATE_NOT_FOUND,
        `SceneEnvironmentState not found: ${id}`,
        { id, projectId },
      );
    }

    // If locationId is being changed, re-validate
    if (input.locationId !== undefined && input.locationId !== existing.locationId) {
      this.validateLocationProject(input.locationId, projectId);

      // Re-check Scene.locationId consistency with new locationId
      this.validateSceneLocationConsistency(existing.sceneId, projectId, input.locationId);
    }

    return this.repo.update(id, input);
  }

  /** Soft-delete a SceneEnvironmentState, verifying project ownership */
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

  /** Restore a soft-deleted SceneEnvironmentState, verifying project ownership */
  restoreState(id: string, projectId: string): void {
    // Check including deleted records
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

    // A21: Reject restore if an active state already exists for the same scene
    if (this.repo.existsBySceneId(existing.sceneId, projectId)) {
      throw new HairuiboError(
        LOCATION_ERROR_CODES.ENVIRONMENT_STATE_ALREADY_EXISTS,
        `Active SceneEnvironmentState already exists for scene ${existing.sceneId} in project ${projectId}`,
        { sceneId: existing.sceneId, projectId },
      );
    }

    this.repo.restore(id);
  }

  // ---- Validation helpers ----

  /** Validate that a StoryScene exists and belongs to the specified project */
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

  /** Validate that a Location exists and belongs to the specified project */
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

  /**
   * Validate Scene.locationId consistency.
   * If Scene.locationId is set (not null) and differs from the state's locationId → REJECT.
   * If Scene.locationId is null → allow (A28 will handle auto-update).
   */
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
