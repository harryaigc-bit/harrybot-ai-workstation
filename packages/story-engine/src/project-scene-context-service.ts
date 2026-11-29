/**
 * Project Scene Context Service (M06-14, extended M08-A30)
 *
 * Assembles full context for a Scene from multiple services.
 * Resolved data from other domains (Character, Asset, Location) is read-only
 * and NOT re-persisted to Story tables.
 *
 * A30 extension: Location context composition
 * - scene.locationId → LocationRepository → LocationSummary
 * - SceneEnvironmentStateRepository → scene-specific state (1:1)
 * - SpatialAnchorRepository → location-scoped anchors
 * - BlockingPresetRepository → location-scoped blocking presets
 * - Truth: scene.locationId is the single source of truth
 * - Legacy: scene.location text preserved as locationRefOrFallback
 *
 * Context consistency validation:
 * - scene belongs to current project
 * - story/act/sequence all in same chain
 * - character refs same project
 * - asset refs targetId = scene.id
 * - assetId is real asset ID (not referenceId)
 * - no cross-project data leakage
 */

import type {
  ProjectSceneContext,
  AssetReferenceInfo,
  LocationContext,
  LocationDetail,
  LocationReferenceAsset,
  LocationSummary,
  SpatialAnchorSummary,
  BlockingPresetContextSummary,
  BlockingPresetDetailSummary,
  SceneEnvironmentStateSummary,
} from './types';
import type { StoryAct, StorySequence } from '@hairuibo/shared-types';
import { StoryService } from './story-service';
import { AssetReferenceService } from '@hairuibo/asset-core';
import { SCENE_TARGET_TYPE } from './types';
import { HairuiboError, STORY_ERROR_CODES } from '@hairuibo/error-codes';
import {
  LocationRepository,
  SceneEnvironmentStateRepository,
  SpatialAnchorRepository,
  BlockingPresetRepository,
} from '@hairuibo/database';
import type { LocationRow, BlockingPresetRow } from '@hairuibo/database';
import type Database from 'better-sqlite3';

export class ProjectSceneContextService {
  private readonly storyService: StoryService;
  private readonly assetReferenceService: AssetReferenceService;
  private readonly locationRepo: LocationRepository;
  private readonly envStateRepo: SceneEnvironmentStateRepository;
  private readonly spatialAnchorRepo: SpatialAnchorRepository;
  private readonly blockingPresetRepo: BlockingPresetRepository;

  constructor(db: Database.Database) {
    this.storyService = new StoryService(db);
    this.assetReferenceService = new AssetReferenceService(db);
    this.locationRepo = new LocationRepository(db);
    this.envStateRepo = new SceneEnvironmentStateRepository(db);
    this.spatialAnchorRepo = new SpatialAnchorRepository(db);
    this.blockingPresetRepo = new BlockingPresetRepository(db);
  }

  /**
   * Get full context for a Scene.
   * Validates consistency and assembles data from Story + Asset + Location domains.
   */
  get(sceneId: string, projectId: string): ProjectSceneContext {
    // 1. Validate scene exists and belongs to project
    const scene = this.storyService.getScene(sceneId, projectId);

    // 2. Walk up the hierarchy to get sequence, act, story
    const sequence = this.storyService.getSequence(scene.sequenceId, projectId);
    const act = this.storyService.getAct(sequence.actId, projectId);
    const story = this.storyService.getStory(act.storyId, projectId);

    // 3. Validate chain consistency
    this.validateChain(sceneId, sequence, act, story, projectId);

    // 4. Get beats
    const beats = this.storyService.listBeats(sceneId).records;

    // 5. Get character references
    const characterRefs = this.storyService.listSceneCharacterReferences({
      projectId,
      sceneId,
    }).records;

    // 6. Get asset references via AssetReferenceService
    let assetRefs: AssetReferenceInfo[] = [];
    try {
      const result = this.assetReferenceService.list(
        projectId,
        undefined, // assetId — not filtering by specific asset
        SCENE_TARGET_TYPE,
        sceneId,
      );
      assetRefs = result.references.map((ref) => ({
        referenceId: ref.referenceId,
        assetId: ref.assetId,
        domainType: ref.domainType,
        targetType: ref.targetType,
        targetId: ref.targetId,
        role: ref.role,
      }));
    } catch {
      // AssetReferenceService may not have STORY/SCENE targets yet
      // Return empty array — M06-11 compatibility
    }

    // 7. Location context composition (A30)
    // Truth: scene.locationId → LocationRepository
    // Legacy: scene.location text → locationRefOrFallback
    const location = this.composeLocationContext(scene.id, scene.locationId, projectId);
    const locationRefOrFallback = scene.location;

    return {
      projectId,
      story,
      act,
      sequence,
      scene,
      beats,
      characterRefs,
      assetRefs,
      location,
      locationRefOrFallback,
    };
  }

  /**
   * Compose LocationContext (SUMMARY layer) from scene.locationId.
   * A30 Contract:
   * - scene.locationId is the single truth source
   * - Returns null if locationId is null (no Location linked)
   * - Returns null if Location not found / deleted (soft-deleted rows filtered by repo)
   * - Returns null if Location belongs to different project (cross-project guard)
   * - Includes archived Locations (archiveStatus is informational, not a filter)
   * - environmentState: scene-specific, 1:1 (null if absent)
   * - anchors: location-scoped (empty array if absent)
   * - blockingPresets: location-scoped (empty array if absent, counts undefined in summary)
   * - referenceAssets: lightweight asset refs from existing M04 relationships
   * - NO "selected blocking" concept — isDefault is informational only
   * - SUMMARY layer: blocking counts are undefined (not loaded)
   * - For DETAIL layer with actual counts, use getLocationDetail()
   */
  private composeLocationContext(
    sceneId: string,
    locationId: string | null,
    projectId: string,
  ): LocationContext | null {
    if (locationId === null) {
      return null;
    }

    // Resolve Location via repository (project-scoped, filters deleted)
    const locationRow = this.locationRepo.findByIdAndProject(locationId, projectId);
    if (locationRow === null) {
      // Location not found, deleted, or cross-project — return null
      return null;
    }

    // Build LocationSummary from LocationRow
    const summary = this.toLocationSummary(locationRow);

    // Get scene-specific environment state (1:1 with scene)
    const environmentState = this.composeEnvironmentState(sceneId, projectId);

    // Get location-scoped spatial anchors
    const anchors = this.composeSpatialAnchors(locationId, projectId);

    // Get location-scoped blocking presets (SUMMARY: counts undefined)
    const blockingPresets = this.composeBlockingPresets(locationId, projectId);

    // Get lightweight reference assets from existing M04 relationships
    const referenceAssets = this.composeReferenceAssets(locationId, projectId, locationRow);

    return {
      summary,
      environmentState,
      anchors,
      blockingPresets,
      referenceAssets,
    };
  }

  /**
   * Get Location DETAIL for a scene — explicit request required.
   * Returns SUMMARY + actual blocking preset child counts.
   * A30 Contract: this is the ONLY way to get actual blocking counts.
   * Default get() returns SUMMARY only (counts undefined).
   */
  getLocationDetail(sceneId: string, projectId: string): LocationDetail | null {
    const scene = this.storyService.getScene(sceneId, projectId);
    if (scene.locationId === null) {
      return null;
    }

    const locationRow = this.locationRepo.findByIdAndProject(scene.locationId, projectId);
    if (locationRow === null) {
      return null;
    }

    const summary = this.toLocationSummary(locationRow);
    const environmentState = this.composeEnvironmentState(sceneId, projectId);
    const anchors = this.composeSpatialAnchors(scene.locationId, projectId);
    const referenceAssets = this.composeReferenceAssets(scene.locationId, projectId, locationRow);

    // DETAIL layer: blocking presets with actual child counts
    const blockingPresets = this.composeBlockingPresetsDetail(scene.locationId, projectId);

    return {
      summary,
      environmentState,
      anchors,
      blockingPresets,
      referenceAssets,
    };
  }

  /**
   * Compose scene-specific environment state summary.
   * 1:1 cardinality with scene — returns null if no state exists.
   */
  private composeEnvironmentState(
    sceneId: string,
    projectId: string,
  ): SceneEnvironmentStateSummary | null {
    try {
      const row = this.envStateRepo.findBySceneId(sceneId, projectId);
      if (row === null) {
        return null;
      }
      return {
        id: row.id,
        sceneId: row.sceneId,
        locationId: row.locationId,
        timeOfDay: row.timeOfDay,
        season: row.season,
      };
    } catch {
      // SceneEnvironmentStateRepository may not be available in all contexts
      return null;
    }
  }

  /**
   * Extract LocationSummary from LocationRow.
   * SUMMARY layer: lightweight projection for scene context.
   */
  private toLocationSummary(row: LocationRow): LocationSummary {
    return {
      id: row.id,
      projectId: row.projectId,
      name: row.name,
      type: row.type,
      indoorOutdoor: row.indoorOutdoor,
      description: row.description,
      architectureSummary: row.architectureSummary,
      archiveStatus: row.archiveStatus,
    };
  }

  /**
   * Compose spatial anchor summaries for a location.
   * Returns lightweight projections — only fields needed for scene context.
   */
  private composeSpatialAnchors(locationId: string, projectId: string): SpatialAnchorSummary[] {
    try {
      const rows = this.spatialAnchorRepo.findByLocationId(locationId, projectId);
      return rows.map((row) => ({
        id: row.id,
        locationId: row.locationId,
        type: row.type,
        name: row.name,
        position: row.position,
        fixed: row.fixed,
        assetRef: row.assetRef,
      }));
    } catch {
      // SpatialAnchorRepository may not be available in all contexts
      return [];
    }
  }

  /**
   * Compose blocking preset summaries for a location — SUMMARY layer.
   * Returns lightweight projections — no "selected" concept.
   * isDefault is informational only.
   * A30 Contract: counts are UNDEFINED in summary (not 0).
   * undefined ≠ 0: undefined = "not loaded", 0 = "verified zero".
   * Use getLocationDetail() for actual counts.
   */
  private composeBlockingPresets(
    locationId: string,
    projectId: string,
  ): BlockingPresetContextSummary[] {
    try {
      const rows: BlockingPresetRow[] = this.blockingPresetRepo.findByLocationId(
        locationId,
        projectId,
      );
      return rows.map((row: BlockingPresetRow) => ({
        id: row.id,
        locationId: row.locationId,
        name: row.name,
        description: row.description,
        isDefault: Boolean(row.isDefault),
        // SUMMARY layer: counts intentionally undefined (not loaded)
        // Use getLocationDetail() for actual counts
      }));
    } catch {
      // BlockingPresetRepository may not be available in all contexts
      return [];
    }
  }

  /**
   * Compose blocking preset DETAIL summaries for a location — DETAIL layer.
   * Actual child counts populated via COUNT queries on sub-tables.
   * Only called by getLocationDetail() — never by default get().
   */
  private composeBlockingPresetsDetail(
    locationId: string,
    projectId: string,
  ): BlockingPresetDetailSummary[] {
    const rows: BlockingPresetRow[] = this.blockingPresetRepo.findByLocationId(
      locationId,
      projectId,
    );
    return rows.map((row: BlockingPresetRow) => {
      const detail = this.blockingPresetRepo.getDetail(row.id, projectId);
      return {
        id: row.id,
        locationId: row.locationId,
        name: row.name,
        description: row.description,
        isDefault: Boolean(row.isDefault),
        participantSlotCount: detail?.participantSlots.length ?? 0,
        cameraSetupCount: detail?.cameraSetups.length ?? 0,
        actorMarkCount: detail?.actorMarks.length ?? 0,
        movementPathCount: detail?.movementPaths.length ?? 0,
      };
    });
  }

  /**
   * Compose lightweight reference assets from existing M04 relationships.
   * Sources:
   * - SpatialAnchor.assetRef: lightweight asset ID reference (string | null)
   * - Location.coverAssetRef: M04 Asset Engine cover image reference
   * A30 does NOT create a second Asset truth — reuses existing references only.
   * A31 will add version/sync/binding semantics (NOT in A30).
   */
  private composeReferenceAssets(
    locationId: string,
    projectId: string,
    locationRow: LocationRow,
  ): LocationReferenceAsset[] {
    const refs: LocationReferenceAsset[] = [];

    // Source 1: SpatialAnchor.assetRef — existing lightweight asset references
    try {
      const anchors = this.spatialAnchorRepo.findByLocationId(locationId, projectId);
      for (const anchor of anchors) {
        if (anchor.assetRef) {
          refs.push({
            assetId: anchor.assetRef,
            sourceType: 'SPATIAL_ANCHOR',
            sourceId: anchor.id,
          });
        }
      }
    } catch {
      // SpatialAnchorRepository may not be available in all contexts
    }

    // Source 2: Location.coverAssetRef — M04 Asset Engine cover image reference
    if (locationRow.coverAssetRef?.assetId) {
      refs.push({
        assetId: locationRow.coverAssetRef.assetId,
        sourceType: 'COVER',
        sourceId: locationId,
      });
    }

    return refs;
  }

  /**
   * Validate the Story→Act→Sequence→Scene chain consistency.
   */
  private validateChain(
    _sceneId: string,
    sequence: StorySequence,
    act: StoryAct,
    story: { id: string; projectId: string },
    projectId: string,
  ): void {
    // All entities must belong to the same project
    if (story.projectId !== projectId) {
      throw new HairuiboError(
        STORY_ERROR_CODES.STORY_CROSS_PROJECT_REFERENCE,
        `Story does not belong to project`,
        { storyId: story.id, expectedProjectId: projectId, actualProjectId: story.projectId },
      );
    }

    // Sequence must belong to the act
    if (sequence.actId !== act.id) {
      throw new HairuiboError(
        STORY_ERROR_CODES.STORY_PROJECT_MISMATCH,
        `Sequence-Act chain broken`,
        { sequenceId: sequence.id, expectedActId: act.id, actualActId: sequence.actId },
      );
    }

    // Act must belong to the story
    if (act.storyId !== story.id) {
      throw new HairuiboError(STORY_ERROR_CODES.STORY_PROJECT_MISMATCH, `Act-Story chain broken`, {
        actId: act.id,
        expectedStoryId: story.id,
        actualStoryId: act.storyId,
      });
    }
  }
}
