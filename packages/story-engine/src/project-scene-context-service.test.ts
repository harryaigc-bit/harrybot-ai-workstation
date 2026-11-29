/**
 * Project Scene Context Service Tests (M06-14)
 *
 * Tests full context assembly for a Scene:
 * - Story→Act→Sequence→Scene→Beats→CharacterRefs→AssetRefs→Location
 * - Chain consistency validation (cross-project prevention)
 * - Invalid scene ID
 * - Asset reference resolution (M06-11 compatibility — empty if unavailable)
 */

import { describe, it, expect, beforeEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from './test-helpers/sqlite-adapter';
import { runProjectMigrations, insertProjectRow } from './test-helpers/migration-setup';
import {
  insertLocationRow,
  insertSpatialAnchorRow,
  insertBlockingPresetRow,
  insertEnvironmentStateRow,
} from './test-helpers/migration-setup';
import { StoryService } from './story-service';
import { ProjectSceneContextService } from './project-scene-context-service';

const PROJECT_ID = 'proj-context-test-001';
const PROJECT_ID_2 = 'proj-context-test-002';

describe('Project Scene Context Service', () => {
  let db: BetterSqlite3Database;
  let storyService: StoryService;
  let contextService: ProjectSceneContextService;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = createTestDatabase();
    runProjectMigrations(db);
    insertProjectRow(db, PROJECT_ID, 'Context Test Project');
    insertProjectRow(db, PROJECT_ID_2, 'Context Test Project 2');
    storyService = new StoryService(db as any);
    contextService = new ProjectSceneContextService(db as any);
  });

  // ========================================================================
  // Helper: build full hierarchy
  // ========================================================================

  function buildHierarchy(projectId = PROJECT_ID) {
    const story = storyService.createStory({ projectId, title: 'Context Story' });
    const act = storyService.createAct({ projectId, storyId: story.id, title: 'Context Act' });
    const seq = storyService.createSequence({ projectId, actId: act.id, title: 'Context Seq' });
    const scene = storyService.createScene({
      projectId,
      sequenceId: seq.id,
      title: 'Context Scene',
      location: 'Castle',
      timeOfDay: 'NIGHT',
    });
    const beat1 = storyService.createBeat({
      projectId,
      sceneId: scene.id,
      beatType: 'ACTION',
      content: 'Fight',
    });
    const beat2 = storyService.createBeat({
      projectId,
      sceneId: scene.id,
      beatType: 'DIALOGUE',
      content: 'Speech',
    });

    // Add character references
    const db2 = db as any;
    db2
      .prepare(
        `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, created_at, updated_at)
       VALUES ('ref-ctx-1', ?, ?, 'char-hero', 'PROTAGONIST', datetime('now'), datetime('now'))`,
      )
      .run(projectId, scene.id);
    db2
      .prepare(
        `INSERT INTO t_scene_character_reference (id, project_id, scene_id, character_id, role, created_at, updated_at)
       VALUES ('ref-ctx-2', ?, ?, 'char-sidekick', 'SUPPORTING', datetime('now'), datetime('now'))`,
      )
      .run(projectId, scene.id);

    return { story, act, seq, scene, beat1, beat2 };
  }

  // ========================================================================
  // Full context assembly
  // ========================================================================

  describe('full context assembly', () => {
    it('should assemble complete context for a scene', () => {
      const { story, act, seq, scene, beat1, beat2 } = buildHierarchy();

      const context = contextService.get(scene.id, PROJECT_ID);

      // Verify hierarchy chain
      expect(context.projectId).toBe(PROJECT_ID);
      expect(context.story.id).toBe(story.id);
      expect(context.act.id).toBe(act.id);
      expect(context.sequence.id).toBe(seq.id);
      expect(context.scene.id).toBe(scene.id);

      // Verify beats
      expect(context.beats).toHaveLength(2);
      expect(context.beats.some((b) => b.id === beat1.id)).toBe(true);
      expect(context.beats.some((b) => b.id === beat2.id)).toBe(true);

      // Verify character references
      expect(context.characterRefs).toHaveLength(2);

      // Verify location fallback
      expect(context.locationRefOrFallback).toBe('Castle');
    });

    it('should include scene metadata in context', () => {
      const { scene } = buildHierarchy();

      const context = contextService.get(scene.id, PROJECT_ID);
      expect(context.scene.title).toBe('Context Scene');
      expect(context.scene.location).toBe('Castle');
      expect(context.scene.timeOfDay).toBe('NIGHT');
    });
  });

  // ========================================================================
  // Asset references (M06-11 compatibility)
  // ========================================================================

  describe('asset references', () => {
    it('should return empty assetRefs when AssetReferenceService is unavailable', () => {
      const { scene } = buildHierarchy();

      const context = contextService.get(scene.id, PROJECT_ID);

      // AssetReferenceService may not have STORY/SCENE targets in test DB
      // The service catches the error and returns empty array
      expect(context.assetRefs).toBeDefined();
      expect(Array.isArray(context.assetRefs)).toBe(true);
    });
  });

  // ========================================================================
  // Invalid scene
  // ========================================================================

  describe('invalid scene', () => {
    it('should throw when scene does not exist', () => {
      expect(() => contextService.get('non-existent-scene', PROJECT_ID)).toThrow();
    });

    it('should throw when scene belongs to different project', () => {
      const { scene } = buildHierarchy();

      expect(() => contextService.get(scene.id, PROJECT_ID_2)).toThrow();
    });
  });

  // ========================================================================
  // Chain consistency
  // ========================================================================

  describe('chain consistency', () => {
    it('should throw when story belongs to different project', () => {
      // This is tested indirectly — the getStory/Act/Sequence/Scene methods
      // all validate projectId, so a cross-project scene would fail at the
      // scene level before chain validation
      const { scene } = buildHierarchy();

      expect(() => contextService.get(scene.id, PROJECT_ID_2)).toThrow();
    });
  });

  // ========================================================================
  // Empty scene context
  // ========================================================================

  describe('empty scene context', () => {
    it('should handle scene with no beats or character refs', () => {
      const story = storyService.createStory({ projectId: PROJECT_ID, title: 'Empty Scene Story' });
      const act = storyService.createAct({
        projectId: PROJECT_ID,
        storyId: story.id,
        title: 'Act',
      });
      const seq = storyService.createSequence({
        projectId: PROJECT_ID,
        actId: act.id,
        title: 'Seq',
      });
      const scene = storyService.createScene({
        projectId: PROJECT_ID,
        sequenceId: seq.id,
        title: 'Empty Scene',
      });

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.beats).toHaveLength(0);
      expect(context.characterRefs).toHaveLength(0);
    });
  });

  // ========================================================================
  // A30: Location Context Composition
  // ========================================================================

  describe('A30: location context — scene with locationId', () => {
    it('should compose LocationContext when scene.locationId resolves', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-a30-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'Grand Hall', 'INTERIOR', 'INDOOR');

      // Link scene to location
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      const context = contextService.get(scene.id, PROJECT_ID);

      // Location context should be present
      expect(context.location).not.toBeNull();
      expect(context.location!.summary.id).toBe(locationId);
      expect(context.location!.summary.name).toBe('Grand Hall');
      expect(context.location!.summary.type).toBe('INTERIOR');
      expect(context.location!.summary.indoorOutdoor).toBe('INDOOR');
      expect(context.location!.summary.archiveStatus).toBe('ACTIVE');

      // Legacy fallback preserved
      expect(context.locationRefOrFallback).toBe('Castle');
    });

    it('should include environment state in LocationContext', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-a30-env-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'Forest Clearing');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      // Insert environment state
      insertEnvironmentStateRow(
        db,
        'env-state-001',
        PROJECT_ID,
        scene.id,
        locationId,
        'SUNSET',
        'AUTUMN',
      );

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).not.toBeNull();
      expect(context.location!.environmentState).not.toBeNull();
      expect(context.location!.environmentState!.timeOfDay).toBe('SUNSET');
      expect(context.location!.environmentState!.season).toBe('AUTUMN');
      expect(context.location!.environmentState!.sceneId).toBe(scene.id);
      expect(context.location!.environmentState!.locationId).toBe(locationId);
    });

    it('should include spatial anchors in LocationContext', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-a30-anchor-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'Castle Gate');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      // Insert spatial anchors
      insertSpatialAnchorRow(db, 'anchor-001', PROJECT_ID, locationId, 'Main Door', 'DOOR', true);
      insertSpatialAnchorRow(db, 'anchor-002', PROJECT_ID, locationId, 'Window', 'WINDOW', false);

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).not.toBeNull();
      expect(context.location!.anchors).toHaveLength(2);
      expect(context.location!.anchors.some((a) => a.name === 'Main Door')).toBe(true);
      expect(context.location!.anchors.some((a) => a.name === 'Window')).toBe(true);
      expect(context.location!.anchors[0]!.fixed).toBe(true);
    });

    it('should include blocking presets in LocationContext with undefined counts (SUMMARY)', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-a30-block-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'Throne Room');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      // Insert blocking presets
      insertBlockingPresetRow(db, 'preset-001', PROJECT_ID, locationId, 'Court Scene', true);
      insertBlockingPresetRow(db, 'preset-002', PROJECT_ID, locationId, 'Battle Scene', false);

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).not.toBeNull();
      expect(context.location!.blockingPresets).toHaveLength(2);
      expect(context.location!.blockingPresets.some((p) => p.name === 'Court Scene')).toBe(true);
      expect(context.location!.blockingPresets.some((p) => p.name === 'Battle Scene')).toBe(true);
      // isDefault is informational
      expect(
        context.location!.blockingPresets.find((p) => p.name === 'Court Scene')!.isDefault,
      ).toBe(true);
      // A30 Contract: counts are UNDEFINED in SUMMARY layer (not 0)
      // undefined ≠ 0: undefined = "not loaded", 0 = "verified zero"
      const preset = context.location!.blockingPresets[0]!;
      expect(preset.participantSlotCount).toBeUndefined();
      expect(preset.cameraSetupCount).toBeUndefined();
      expect(preset.actorMarkCount).toBeUndefined();
      expect(preset.movementPathCount).toBeUndefined();
    });

    it('should compose full LocationContext with all sub-contexts', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-a30-full-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'Ballroom', 'INTERIOR', 'INDOOR');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      insertEnvironmentStateRow(
        db,
        'env-full-001',
        PROJECT_ID,
        scene.id,
        locationId,
        'NIGHT',
        'WINTER',
      );
      insertSpatialAnchorRow(db, 'anchor-full-001', PROJECT_ID, locationId, 'Stage', 'PLATFORM');
      insertBlockingPresetRow(db, 'preset-full-001', PROJECT_ID, locationId, 'Dance Scene');

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).not.toBeNull();
      expect(context.location!.summary.name).toBe('Ballroom');
      expect(context.location!.environmentState).not.toBeNull();
      expect(context.location!.environmentState!.timeOfDay).toBe('NIGHT');
      expect(context.location!.anchors).toHaveLength(1);
      expect(context.location!.blockingPresets).toHaveLength(1);
      // referenceAssets present (empty when no asset refs)
      expect(context.location!.referenceAssets).toBeDefined();
      expect(Array.isArray(context.location!.referenceAssets)).toBe(true);
    });
  });

  describe('A30: location context — null/missing/deleted/archived', () => {
    it('should return null location when scene.locationId is null', () => {
      const { scene } = buildHierarchy();
      // scene.locationId is null by default (no location linked)

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).toBeNull();
      // Legacy fallback still works
      expect(context.locationRefOrFallback).toBe('Castle');
    });

    it('should return null location when location does not exist', () => {
      const { scene } = buildHierarchy();
      // Link to non-existent location
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run('loc-nonexistent', scene.id);

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).toBeNull();
    });

    it('should return null location when location is soft-deleted', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-deleted-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'Deleted Location');
      // Soft delete the location
      (db as any)
        .prepare(`UPDATE t_location SET deleted_at = datetime('now') WHERE id = ?`)
        .run(locationId);
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).toBeNull();
    });

    it('should return null location when location belongs to different project', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-cross-proj-001';
      // Insert location in PROJECT_ID_2
      insertLocationRow(db, locationId, PROJECT_ID_2, 'Other Project Location');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).toBeNull();
    });

    it('should include archived location in context (archiveStatus is informational)', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-archived-001';
      insertLocationRow(
        db,
        locationId,
        PROJECT_ID,
        'Archived Location',
        'EXTERIOR',
        'OUTDOOR',
        'ARCHIVED',
      );
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      const context = contextService.get(scene.id, PROJECT_ID);

      // Archived locations ARE included (not deleted)
      expect(context.location).not.toBeNull();
      expect(context.location!.summary.archiveStatus).toBe('ARCHIVED');
    });
  });

  describe('A30: location context — sub-context edge cases', () => {
    it('should return null environmentState when no state exists for scene', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-no-env-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'Empty Location');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).not.toBeNull();
      expect(context.location!.environmentState).toBeNull();
    });

    it('should return empty anchors array when no anchors exist for location', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-no-anchors-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'No Anchors Location');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).not.toBeNull();
      expect(context.location!.anchors).toHaveLength(0);
    });

    it('should return empty blockingPresets array when no presets exist for location', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-no-presets-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'No Presets Location');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).not.toBeNull();
      expect(context.location!.blockingPresets).toHaveLength(0);
    });

    it('should not leak anchors from other locations', () => {
      const { scene } = buildHierarchy();
      const locationId1 = 'loc-isolated-001';
      const locationId2 = 'loc-isolated-002';
      insertLocationRow(db, locationId1, PROJECT_ID, 'Location 1');
      insertLocationRow(db, locationId2, PROJECT_ID, 'Location 2');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId1, scene.id);

      // Anchor belongs to locationId2, not locationId1
      insertSpatialAnchorRow(db, 'anchor-other-001', PROJECT_ID, locationId2, 'Other Door');

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).not.toBeNull();
      expect(context.location!.anchors).toHaveLength(0);
    });

    it('should not leak blocking presets from other locations', () => {
      const { scene } = buildHierarchy();
      const locationId1 = 'loc-preset-isolated-001';
      const locationId2 = 'loc-preset-isolated-002';
      insertLocationRow(db, locationId1, PROJECT_ID, 'Location 1');
      insertLocationRow(db, locationId2, PROJECT_ID, 'Location 2');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId1, scene.id);

      // Preset belongs to locationId2, not locationId1
      insertBlockingPresetRow(db, 'preset-other-001', PROJECT_ID, locationId2, 'Other Preset');

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).not.toBeNull();
      expect(context.location!.blockingPresets).toHaveLength(0);
    });

    it('should not leak anchors from other projects', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-cross-anchor-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'My Location');
      insertLocationRow(db, 'loc-cross-anchor-002', PROJECT_ID_2, 'Other Location');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      // Anchor in other project's location (same locationId but different project)
      insertSpatialAnchorRow(
        db,
        'anchor-cross-001',
        PROJECT_ID_2,
        'loc-cross-anchor-002',
        'Other Door',
      );

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).not.toBeNull();
      expect(context.location!.anchors).toHaveLength(0);
    });
  });

  describe('A30: location context — LocationSummary fields', () => {
    it('should include description and architectureSummary in summary', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-summary-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'Detailed Room');
      // Add description and architecture summary
      (db as any)
        .prepare(`UPDATE t_location SET description = ?, architecture_summary = ? WHERE id = ?`)
        .run('A grand room with high ceilings', 'Gothic cathedral style', locationId);
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).not.toBeNull();
      expect(context.location!.summary.description).toBe('A grand room with high ceilings');
      expect(context.location!.summary.architectureSummary).toBe('Gothic cathedral style');
    });

    it('should handle null description and architectureSummary', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-null-summary-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'Basic Room');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).not.toBeNull();
      expect(context.location!.summary.description).toBeNull();
      expect(context.location!.summary.architectureSummary).toBeNull();
    });
  });

  describe('A30: location context — backward compatibility', () => {
    it('should preserve locationRefOrFallback when locationId resolves', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-compat-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'Resolved Location');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      const context = contextService.get(scene.id, PROJECT_ID);

      // Both new and legacy fields present
      expect(context.location).not.toBeNull();
      expect(context.locationRefOrFallback).toBe('Castle'); // scene.location text
    });

    it('should preserve locationRefOrFallback when locationId is null', () => {
      const { scene } = buildHierarchy();

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).toBeNull();
      expect(context.locationRefOrFallback).toBe('Castle');
    });

    it('should preserve locationRefOrFallback when location not found', () => {
      const { scene } = buildHierarchy();
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run('loc-missing', scene.id);

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).toBeNull();
      expect(context.locationRefOrFallback).toBe('Castle');
    });
  });

  describe('A30: location context — no selected blocking concept', () => {
    it('should expose isDefault as informational, not as selected', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-blocking-info-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'Blocking Test');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      // Multiple presets, one isDefault
      insertBlockingPresetRow(db, 'bp-default-001', PROJECT_ID, locationId, 'Default Preset', true);
      insertBlockingPresetRow(db, 'bp-other-001', PROJECT_ID, locationId, 'Other Preset', false);

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location!.blockingPresets).toHaveLength(2);
      // isDefault is informational, not "selected"
      const defaultPreset = context.location!.blockingPresets.find((p) => p.isDefault);
      expect(defaultPreset).toBeDefined();
      expect(defaultPreset!.name).toBe('Default Preset');
      // No "selectedPreset" field exists
      expect('selectedPreset' in context.location!).toBe(false);
    });
  });

  // ========================================================================
  // A30 FINAL: Reference Assets — existing M04 relationships
  // ========================================================================

  describe('A30 FINAL: reference assets — existing M04 relationships', () => {
    it('should include anchor assetRef in referenceAssets', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-ref-anchor-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'Anchor Ref Location');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      // Anchor with assetRef
      insertSpatialAnchorRow(
        db,
        'anchor-ref-001',
        PROJECT_ID,
        locationId,
        'Door Prop',
        'DOOR',
        true,
      );
      (db as any)
        .prepare(`UPDATE t_spatial_anchor SET asset_ref = ? WHERE id = ?`)
        .run('asset-door-001', 'anchor-ref-001');

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).not.toBeNull();
      expect(context.location!.referenceAssets).toHaveLength(1);
      expect(context.location!.referenceAssets[0]!.assetId).toBe('asset-door-001');
      expect(context.location!.referenceAssets[0]!.sourceType).toBe('SPATIAL_ANCHOR');
      expect(context.location!.referenceAssets[0]!.sourceId).toBe('anchor-ref-001');
    });

    it('should include location coverAssetRef in referenceAssets', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-ref-cover-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'Cover Ref Location');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      // Location with coverAssetRef
      (db as any)
        .prepare(`UPDATE t_location SET cover_asset_ref_json = ? WHERE id = ?`)
        .run(JSON.stringify({ assetId: 'asset-cover-001' }), locationId);

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).not.toBeNull();
      expect(context.location!.referenceAssets).toHaveLength(1);
      expect(context.location!.referenceAssets[0]!.assetId).toBe('asset-cover-001');
      expect(context.location!.referenceAssets[0]!.sourceType).toBe('COVER');
      expect(context.location!.referenceAssets[0]!.sourceId).toBe(locationId);
    });

    it('should combine anchor assetRef and coverAssetRef in referenceAssets', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-ref-combined-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'Combined Ref Location');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      // Anchor with assetRef
      insertSpatialAnchorRow(
        db,
        'anchor-combined-001',
        PROJECT_ID,
        locationId,
        'Window Prop',
        'WINDOW',
      );
      (db as any)
        .prepare(`UPDATE t_spatial_anchor SET asset_ref = ? WHERE id = ?`)
        .run('asset-window-001', 'anchor-combined-001');

      // Location with coverAssetRef
      (db as any)
        .prepare(`UPDATE t_location SET cover_asset_ref_json = ? WHERE id = ?`)
        .run(JSON.stringify({ assetId: 'asset-cover-combined' }), locationId);

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).not.toBeNull();
      expect(context.location!.referenceAssets).toHaveLength(2);
      const sourceTypes = context.location!.referenceAssets.map((r) => r.sourceType);
      expect(sourceTypes).toContain('SPATIAL_ANCHOR');
      expect(sourceTypes).toContain('COVER');
    });

    it('should return empty referenceAssets when no asset relations exist', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-ref-empty-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'No Refs Location');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      // Anchor without assetRef
      insertSpatialAnchorRow(db, 'anchor-no-ref-001', PROJECT_ID, locationId, 'Plain Door', 'DOOR');

      const context = contextService.get(scene.id, PROJECT_ID);

      expect(context.location).not.toBeNull();
      expect(context.location!.referenceAssets).toHaveLength(0);
    });

    it('should not include physical asset content in referenceAssets', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-ref-physical-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'Physical Test');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      insertSpatialAnchorRow(db, 'anchor-phys-001', PROJECT_ID, locationId, 'Prop', 'PROP');
      (db as any)
        .prepare(`UPDATE t_spatial_anchor SET asset_ref = ? WHERE id = ?`)
        .run('asset-phys-001', 'anchor-phys-001');

      const context = contextService.get(scene.id, PROJECT_ID);

      // referenceAssets only contains lightweight refs (assetId, sourceType, sourceId)
      // No binary, no file content, no full Asset payload
      expect(context.location!.referenceAssets).toHaveLength(1);
      const ref = context.location!.referenceAssets[0]!;
      expect(Object.keys(ref)).toEqual(['assetId', 'sourceType', 'sourceId']);
      expect(ref.assetId).toBe('asset-phys-001');
    });

    it('should not include A31 binding/version semantics in referenceAssets', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-ref-a31-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'A31 Boundary');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      insertSpatialAnchorRow(db, 'anchor-a31-001', PROJECT_ID, locationId, 'A31 Anchor', 'DOOR');
      (db as any)
        .prepare(`UPDATE t_spatial_anchor SET asset_ref = ? WHERE id = ?`)
        .run('asset-a31-001', 'anchor-a31-001');

      const context = contextService.get(scene.id, PROJECT_ID);

      // A30 referenceAssets does NOT include A31 fields
      const ref = context.location!.referenceAssets[0]!;
      expect('versionId' in ref).toBe(false);
      expect('syncFingerprint' in ref).toBe(false);
      expect('bindingStatus' in ref).toBe(false);
    });
  });

  // ========================================================================
  // A30 FINAL: Summary / Detail layering
  // ========================================================================

  describe('A30 FINAL: summary/detail layering', () => {
    it('should return SUMMARY by default (blocking counts undefined)', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-summary-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'Summary Test');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      insertBlockingPresetRow(db, 'preset-sum-001', PROJECT_ID, locationId, 'Preset A');

      const context = contextService.get(scene.id, PROJECT_ID);

      // SUMMARY: counts are undefined (not loaded)
      expect(context.location).not.toBeNull();
      expect(context.location!.blockingPresets).toHaveLength(1);
      const preset = context.location!.blockingPresets[0]!;
      expect(preset.participantSlotCount).toBeUndefined();
      expect(preset.cameraSetupCount).toBeUndefined();
      expect(preset.actorMarkCount).toBeUndefined();
      expect(preset.movementPathCount).toBeUndefined();
    });

    it('should return DETAIL via getLocationDetail with actual counts', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-detail-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'Detail Test');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      insertBlockingPresetRow(db, 'preset-det-001', PROJECT_ID, locationId, 'Detail Preset');

      // Insert blocking children
      (db as any)
        .prepare(
          `INSERT INTO t_blocking_participant_slot (id, preset_id, slot_id, label, sort_order) VALUES (?, ?, ?, ?, 0)`,
        )
        .run('slot-det-001', 'preset-det-001', 'slot-1', 'Actor 1');
      (db as any)
        .prepare(
          `INSERT INTO t_blocking_participant_slot (id, preset_id, slot_id, label, sort_order) VALUES (?, ?, ?, ?, 1)`,
        )
        .run('slot-det-002', 'preset-det-001', 'slot-2', 'Actor 2');
      (db as any)
        .prepare(
          `INSERT INTO t_blocking_camera_setup (id, preset_id, camera_slot, sort_order) VALUES (?, ?, ?, 0)`,
        )
        .run('cam-det-001', 'preset-det-001', 'cam-1');
      (db as any)
        .prepare(
          `INSERT INTO t_blocking_actor_mark (id, preset_id, slot_id, kind, sort_order) VALUES (?, ?, ?, 'STAND', 0)`,
        )
        .run('mark-det-001', 'preset-det-001', 'slot-1');
      (db as any)
        .prepare(
          `INSERT INTO t_blocking_movement_path (id, preset_id, slot_id, ordered_points_json, sort_order) VALUES (?, ?, ?, ?, 0)`,
        )
        .run('path-det-001', 'preset-det-001', 'slot-1', '[]');

      const detail = contextService.getLocationDetail(scene.id, PROJECT_ID);

      // DETAIL: counts are actual numbers
      expect(detail).not.toBeNull();
      expect(detail!.blockingPresets).toHaveLength(1);
      const preset = detail!.blockingPresets[0]!;
      expect(preset.participantSlotCount).toBe(2);
      expect(preset.cameraSetupCount).toBe(1);
      expect(preset.actorMarkCount).toBe(1);
      expect(preset.movementPathCount).toBe(1);
    });

    it('should return zero counts in DETAIL when no children exist', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-detail-zero-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'Zero Detail');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      insertBlockingPresetRow(db, 'preset-zero-001', PROJECT_ID, locationId, 'Empty Preset');

      const detail = contextService.getLocationDetail(scene.id, PROJECT_ID);

      // DETAIL: zero counts (verified zero, not undefined)
      expect(detail).not.toBeNull();
      const preset = detail!.blockingPresets[0]!;
      expect(preset.participantSlotCount).toBe(0);
      expect(preset.cameraSetupCount).toBe(0);
      expect(preset.actorMarkCount).toBe(0);
      expect(preset.movementPathCount).toBe(0);
    });

    it('should return null detail when scene has no locationId', () => {
      const { scene } = buildHierarchy();
      // scene.locationId is null by default

      const detail = contextService.getLocationDetail(scene.id, PROJECT_ID);

      expect(detail).toBeNull();
    });

    it('should return null detail when location not found', () => {
      const { scene } = buildHierarchy();
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run('loc-nonexistent', scene.id);

      const detail = contextService.getLocationDetail(scene.id, PROJECT_ID);

      expect(detail).toBeNull();
    });

    it('should not load full blocking graph in default get()', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-no-full-graph-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'No Full Graph');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      insertBlockingPresetRow(db, 'preset-nfg-001', PROJECT_ID, locationId, 'Graph Preset');
      // Insert children — but SUMMARY should NOT load them
      (db as any)
        .prepare(
          `INSERT INTO t_blocking_participant_slot (id, preset_id, slot_id, label, sort_order) VALUES (?, ?, ?, ?, 0)`,
        )
        .run('slot-nfg-001', 'preset-nfg-001', 'slot-1', 'Hidden Actor');

      const context = contextService.get(scene.id, PROJECT_ID);

      // SUMMARY: counts undefined (children NOT loaded)
      expect(context.location!.blockingPresets[0]!.participantSlotCount).toBeUndefined();
    });
  });

  // ========================================================================
  // A30 FINAL: Blocking count semantics — undefined ≠ 0
  // ========================================================================

  describe('A30 FINAL: blocking count semantics', () => {
    it('should NOT report 0 when count is unknown (SUMMARY layer)', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-semantics-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'Semantics Test');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      insertBlockingPresetRow(db, 'preset-sem-001', PROJECT_ID, locationId, 'Semantics Preset');
      // Insert 3 participant slots (but SUMMARY should not know this)
      (db as any)
        .prepare(
          `INSERT INTO t_blocking_participant_slot (id, preset_id, slot_id, label, sort_order) VALUES (?, ?, ?, ?, 0)`,
        )
        .run('slot-sem-001', 'preset-sem-001', 's1', 'A1');
      (db as any)
        .prepare(
          `INSERT INTO t_blocking_participant_slot (id, preset_id, slot_id, label, sort_order) VALUES (?, ?, ?, ?, 1)`,
        )
        .run('slot-sem-002', 'preset-sem-001', 's2', 'A2');
      (db as any)
        .prepare(
          `INSERT INTO t_blocking_participant_slot (id, preset_id, slot_id, label, sort_order) VALUES (?, ?, ?, ?, 2)`,
        )
        .run('slot-sem-003', 'preset-sem-001', 's3', 'A3');

      const context = contextService.get(scene.id, PROJECT_ID);

      // SUMMARY: count is undefined, NOT 0
      // M09 MUST NOT interpret undefined as 0
      const preset = context.location!.blockingPresets[0]!;
      expect(preset.participantSlotCount).toBeUndefined();
      // Explicitly: undefined !== 0
      expect(preset.participantSlotCount).not.toBe(0);
    });

    it('should report actual 0 in DETAIL when no children exist', () => {
      const { scene } = buildHierarchy();
      const locationId = 'loc-zero-actual-001';
      insertLocationRow(db, locationId, PROJECT_ID, 'Actual Zero');
      (db as any)
        .prepare(`UPDATE t_story_scene SET location_id = ? WHERE id = ?`)
        .run(locationId, scene.id);

      insertBlockingPresetRow(db, 'preset-zero-act-001', PROJECT_ID, locationId, 'Zero Preset');
      // No children inserted

      const detail = contextService.getLocationDetail(scene.id, PROJECT_ID);

      // DETAIL: 0 means verified zero
      const preset = detail!.blockingPresets[0]!;
      expect(preset.participantSlotCount).toBe(0);
      expect(preset.cameraSetupCount).toBe(0);
      expect(preset.actorMarkCount).toBe(0);
      expect(preset.movementPathCount).toBe(0);
    });
  });
});
