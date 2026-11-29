/**
 * Story Engine Entity Types (M06)
 *
 * Domain types for the Story Engine.
 * These types represent the core entities stored in project.db.
 *
 * Hierarchy: Story → Act → Sequence → Scene → Beat
 * Cross-references: Scene ↔ Character (via SceneCharacterReference)
 *                   Scene ↔ Asset (via AssetReferenceService with domainType='STORY', targetType='SCENE')
 */

import type {
  Story as SharedStory,
  StoryAct as SharedStoryAct,
  StorySequence as SharedStorySequence,
  StoryScene as SharedStoryScene,
  StoryBeat as SharedStoryBeat,
  SceneCharacterReference as SharedSceneCharacterReference,
} from '@hairuibo/shared-types';

// Re-export shared types for convenience
export type {
  Story,
  StoryAct,
  StorySequence,
  StoryScene,
  StoryBeat,
  SceneCharacterReference,
} from '@hairuibo/shared-types';

// ---- Story Input Types ----

export interface CreateStoryInput {
  readonly projectId: string;
  readonly title: string;
  readonly logline?: string;
  readonly synopsis?: string;
  readonly genre?: string;
  readonly tone?: string;
  readonly sortOrder?: number;
  readonly metadata?: string;
}

export interface UpdateStoryInput {
  readonly title?: string;
  readonly logline?: string | null;
  readonly synopsis?: string | null;
  readonly genre?: string | null;
  readonly tone?: string | null;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
}

// ---- Story Act Input Types ----

export interface CreateStoryActInput {
  readonly projectId: string;
  readonly storyId: string;
  readonly title?: string;
  readonly summary?: string;
  readonly sortOrder?: number;
  readonly metadata?: string;
}

export interface UpdateStoryActInput {
  readonly title?: string | null;
  readonly summary?: string | null;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
}

// ---- Story Sequence Input Types ----

export interface CreateStorySequenceInput {
  readonly projectId: string;
  readonly actId: string;
  readonly title?: string;
  readonly summary?: string;
  readonly sortOrder?: number;
  readonly metadata?: string;
}

export interface UpdateStorySequenceInput {
  readonly title?: string | null;
  readonly summary?: string | null;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
}

// ---- Story Scene Input Types ----

export interface CreateStorySceneInput {
  readonly projectId: string;
  readonly sequenceId: string;
  readonly title?: string;
  readonly location?: string;
  readonly locationId?: string | null;
  readonly timeOfDay?: string;
  readonly summary?: string;
  readonly sortOrder?: number;
  readonly metadata?: string;
}

export interface UpdateStorySceneInput {
  readonly title?: string | null;
  readonly location?: string | null;
  readonly locationId?: string | null;
  readonly timeOfDay?: string | null;
  readonly summary?: string | null;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
}

// ---- Story Beat Input Types ----

export interface CreateStoryBeatInput {
  readonly projectId: string;
  readonly sceneId: string;
  readonly beatType: string;
  readonly content?: string;
  readonly sortOrder?: number;
  readonly metadata?: string;
}

export interface UpdateStoryBeatInput {
  readonly beatType?: string;
  readonly content?: string | null;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
}

// ---- Scene Character Reference Input Types ----

export interface CreateSceneCharacterReferenceInput {
  readonly projectId: string;
  readonly sceneId: string;
  readonly characterId: string;
  readonly role?: string;
  readonly note?: string;
}

export interface UpdateSceneCharacterReferenceInput {
  readonly role?: string | null;
  readonly note?: string | null;
}

// ---- Scene Asset Binding Constants ----

/**
 * Domain type for Scene→Asset references via AssetReferenceService.
 * M06 uses domainType='STORY' to namespace all Story Engine asset bindings.
 */
export const STORY_DOMAIN_TYPE = 'STORY' as const;

/**
 * Target type for Scene-level asset references.
 * M06 uses targetType='SCENE' to identify scene-specific asset bindings.
 */
export const SCENE_TARGET_TYPE = 'SCENE' as const;

/**
 * Scene asset roles for AssetReferenceService.role field.
 * These map to the SCENE_ASSET_ROLES defined in shared-types.
 */
export const SCENE_ASSET_ROLE_VALUES = [
  'SCENE_BACKGROUND',
  'SCENE_CONCEPT_ART',
  'SCENE_REFERENCE',
  'SCENE_MOOD_BOARD',
  'SCENE_STORYBOARD',
  'SCENE_ATMOSPHERE',
  'OTHER',
] as const;

/** Scene asset role type */
export type SceneAssetRole = (typeof SCENE_ASSET_ROLE_VALUES)[number];

// ---- Story Inventory Manifest (for lifecycle contributors) ----

/**
 * Complete inventory of Story Engine data for a project.
 * Used by backup/restore/export/import lifecycle contributors.
 */
export interface StoryInventoryManifest {
  readonly stories: readonly SharedStory[];
  readonly acts: readonly SharedStoryAct[];
  readonly sequences: readonly SharedStorySequence[];
  readonly scenes: readonly SharedStoryScene[];
  readonly beats: readonly SharedStoryBeat[];
  readonly sceneCharacterReferences: readonly SharedSceneCharacterReference[];
}

/**
 * ID remapping for Story Engine entities during clone/import.
 * Maps old IDs to new IDs for all Story hierarchy entities.
 */
export type StoryIdRemapMap = Map<string, string>;

// ---- Story List Filter ----

export interface StoryListFilter {
  readonly projectId: string;
  readonly genre?: string;
  readonly tone?: string;
  readonly includeDeleted?: boolean;
}

// ---- Scene Character Reference List Filter ----

export interface SceneCharacterReferenceListFilter {
  readonly projectId: string;
  readonly sceneId?: string;
  readonly characterId?: string;
}

// ---- Story Delete Guard Result ----

/**
 * Result of checking whether a Story can be deleted.
 * If blocked=true, the entity has active references that prevent deletion.
 */
export interface StoryDeleteGuardResult {
  readonly canDelete: boolean;
  readonly references: readonly StoryDeleteGuardReference[];
}

/**
 * A single reference that blocks Story deletion.
 */
export interface StoryDeleteGuardReference {
  readonly sourceType: string;
  readonly sourceId: string;
  readonly description: string;
}

// ---- Asset Reference Info (IPC-aligned, inlined) ----

/**
 * Asset reference info returned by AssetReferenceService.
 * Inlined from ipc-contracts to avoid cross-package type dependency.
 */
export interface AssetReferenceInfo {
  readonly referenceId: string;
  readonly assetId: string;
  readonly domainType: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly role: string;
}

// ---- Story Snapshot (M06-07) ----

/**
 * Complete snapshot of a Story with all its children.
 * Used by StoryService.getStorySnapshot().
 */
export interface StorySnapshot {
  readonly story: SharedStory;
  readonly acts: readonly StorySnapshotAct[];
}

export interface StorySnapshotAct {
  readonly act: SharedStoryAct;
  readonly sequences: readonly StorySnapshotSequence[];
}

export interface StorySnapshotSequence {
  readonly sequence: SharedStorySequence;
  readonly scenes: readonly StorySnapshotScene[];
}

export interface StorySnapshotScene {
  readonly scene: SharedStoryScene;
  readonly beats: readonly SharedStoryBeat[];
  readonly characterRefs: readonly SharedSceneCharacterReference[];
}

// ---- Outline Tree (M06-08) ----

/**
 * Hierarchical outline tree for a Story.
 * Used by OutlineService.generateOutlineTree().
 */
export interface OutlineTree {
  readonly storyId: string;
  readonly storyTitle: string;
  readonly acts: readonly OutlineActNode[];
}

export interface OutlineActNode {
  readonly id: string;
  readonly title: string | null;
  readonly sortOrder: number;
  readonly sequences: readonly OutlineSequenceNode[];
}

export interface OutlineSequenceNode {
  readonly id: string;
  readonly title: string | null;
  readonly sortOrder: number;
  readonly scenes: readonly OutlineSceneNode[];
}

export interface OutlineSceneNode {
  readonly id: string;
  readonly title: string | null;
  readonly location: string | null;
  readonly timeOfDay: string | null;
  readonly sortOrder: number;
  readonly beats: readonly OutlineBeatNode[];
}

export interface OutlineBeatNode {
  readonly id: string;
  readonly beatType: string;
  readonly content: string | null;
  readonly sortOrder: number;
}

// ---- Scene Card (M06-10) ----

/**
 * Lightweight scene info for listing/context.
 */
export interface SceneCard {
  readonly id: string;
  readonly projectId: string;
  readonly sequenceId: string;
  readonly title: string | null;
  readonly location: string | null;
  readonly timeOfDay: string | null;
  readonly sortOrder: number;
  readonly characterCount: number;
  readonly assetCount: number;
  readonly beatCount: number;
}

// ---- Story Timeline (M06-12) ----

/**
 * Timeline view of a Story's narrative structure.
 * Deterministic only — no AI, no continuity analysis.
 */
export interface StoryTimelineResult {
  readonly storyId: string;
  readonly narrativeOrder: readonly StoryTimelineEntry[];
  readonly characterEventMarkers: readonly CharacterEventMarker[];
}

export interface StoryTimelineEntry {
  readonly sceneId: string;
  readonly sortOrder: number;
  readonly title: string | null;
  readonly location: string | null;
  readonly timeOfDay: string | null;
  readonly actTitle: string | null;
  readonly sequenceTitle: string | null;
  readonly metadata: string | null;
}

export interface CharacterEventMarker {
  readonly characterId: string;
  readonly sceneId: string;
  readonly role: string | null;
  readonly sceneTitle: string | null;
  readonly sortOrder: number;
}

// ---- Story Statistics (M06-13) ----

/**
 * Deterministic statistics for a Story.
 * No AI evaluation — only counts, durations, distributions.
 */
export interface StoryStatisticsResult {
  readonly storyId: string;
  readonly counts: {
    readonly acts: number;
    readonly sequences: number;
    readonly scenes: number;
    readonly beats: number;
    readonly characters: number;
  };
  readonly durations: {
    readonly totalTargetDurationSec: number;
    readonly actDurationRatios: readonly { actId: string; title: string | null; ratio: number }[];
    readonly sceneAverageDurationSec: number;
  };
  readonly distributions: {
    readonly beatTypeDistribution: readonly { key: string; count: number }[];
    readonly characterAppearanceCount: readonly { characterId: string; count: number }[];
    readonly roleInSceneDistribution: readonly { key: string; count: number }[];
    readonly locationUsage: readonly { key: string; count: number }[];
  };
}

// ---- Location Context Types (M08-A30) ----

/**
 * Lightweight summary of a Location entity.
 * Extracted from LocationRow for scene context composition.
 * SUMMARY layer: always present when scene.locationId resolves.
 */
export interface LocationSummary {
  readonly id: string;
  readonly projectId: string;
  readonly name: string;
  readonly type: string;
  readonly indoorOutdoor: string;
  readonly description: string | null;
  readonly architectureSummary: string | null;
  readonly archiveStatus: string;
}

/**
 * Spatial anchor summary for LocationContext.
 * Lightweight projection of SpatialAnchorRow — only fields needed for scene context.
 */
export interface SpatialAnchorSummary {
  readonly id: string;
  readonly locationId: string;
  readonly type: string;
  readonly name: string;
  readonly position: import('@hairuibo/shared-types').SpatialPosition | null;
  readonly fixed: boolean;
  readonly assetRef: string | null;
}

/**
 * Blocking preset summary for LocationContext.
 * SUMMARY layer: counts are undefined (not loaded).
 * DETAIL layer: counts are populated with actual values via getLocationDetail().
 *
 * A30 Contract: undefined ≠ 0.
 * - undefined = "count not loaded in summary layer" (use getLocationDetail() for actual counts)
 * - 0 = "verified zero children exist"
 * - N = "N children exist"
 * M09 MUST NOT interpret undefined as 0.
 */
export interface BlockingPresetContextSummary {
  readonly id: string;
  readonly locationId: string;
  readonly name: string;
  readonly description: string | null;
  readonly isDefault: boolean;
  /** Undefined in SUMMARY layer — use getLocationDetail() for actual count */
  readonly participantSlotCount?: number;
  /** Undefined in SUMMARY layer — use getLocationDetail() for actual count */
  readonly cameraSetupCount?: number;
  /** Undefined in SUMMARY layer — use getLocationDetail() for actual count */
  readonly actorMarkCount?: number;
  /** Undefined in SUMMARY layer — use getLocationDetail() for actual count */
  readonly movementPathCount?: number;
}

/**
 * Scene environment state summary for LocationContext.
 * Lightweight projection — only dynamic state fields needed for scene context.
 */
export interface SceneEnvironmentStateSummary {
  readonly id: string;
  readonly sceneId: string;
  readonly locationId: string;
  readonly timeOfDay: string | null;
  readonly season: string | null;
}

/**
 * Lightweight reference asset from existing Location asset relationships.
 * Source: SpatialAnchor.assetRef (M04 asset ID reference) and Location.coverAssetRef.
 * A30 does NOT create a second Asset truth — reuses existing M04 references.
 * A31 will add version/sync/binding semantics (NOT in A30).
 */
export interface LocationReferenceAsset {
  readonly assetId: string;
  /** Source type: SPATIAL_ANCHOR (from anchor.assetRef) or COVER (from location.coverAssetRef) */
  readonly sourceType: 'SPATIAL_ANCHOR' | 'COVER';
  /** Source entity ID (anchor ID or location ID) */
  readonly sourceId: string;
}

/**
 * Location context for a Scene — SUMMARY layer.
 * Returned by default from ProjectSceneContextService.get().
 * Lightweight: no full blocking children, no asset detail payloads.
 *
 * A30 Contract:
 * - summary: always present (non-null) — the Location truth
 * - environmentState: scene-specific, 1:1 with scene (lightweight)
 * - anchors: location-scoped spatial structure (lightweight projections)
 * - blockingPresets: location-scoped blocking configurations (counts undefined in summary)
 * - referenceAssets: lightweight asset refs from existing M04 relationships
 * - NO "selected blocking" concept — isDefault is informational only
 * - NO binary/file content, NO full Asset payload, NO second Asset database
 *
 * For DETAIL layer (blocking children counts, full preset details),
 * use ProjectSceneContextService.getLocationDetail().
 */
export interface LocationContext {
  readonly summary: LocationSummary;
  readonly environmentState: SceneEnvironmentStateSummary | null;
  readonly anchors: readonly SpatialAnchorSummary[];
  readonly blockingPresets: readonly BlockingPresetContextSummary[];
  /** Lightweight asset references from existing M04 relationships (anchor.assetRef, location.coverAssetRef) */
  readonly referenceAssets: readonly LocationReferenceAsset[];
}

/**
 * Location DETAIL layer — explicit request via getLocationDetail().
 * Extends SUMMARY with actual blocking preset child counts.
 * A30 Contract: caller must explicitly request DETAIL; default get() returns SUMMARY only.
 */
export interface LocationDetail extends LocationContext {
  /** Blocking presets with actual child counts populated (not undefined) */
  readonly blockingPresets: readonly BlockingPresetDetailSummary[];
}

/**
 * Blocking preset with actual child counts — DETAIL layer only.
 * Counts are populated from COUNT queries or getDetail() aggregation.
 */
export interface BlockingPresetDetailSummary {
  readonly id: string;
  readonly locationId: string;
  readonly name: string;
  readonly description: string | null;
  readonly isDefault: boolean;
  readonly participantSlotCount: number;
  readonly cameraSetupCount: number;
  readonly actorMarkCount: number;
  readonly movementPathCount: number;
}

// ---- Project Scene Context (M06-14, extended M08-A30) ----

/**
 * Full context for a Scene, assembled from multiple services.
 * Used by ProjectSceneContextService.get(sceneId).
 * Resolved data from other domains is read-only and NOT re-persisted.
 *
 * A30 extension:
 * - location: structured LocationContext when scene.locationId resolves
 * - locationRefOrFallback: legacy text fallback (scene.location), preserved for backward compat
 */
export interface ProjectSceneContext {
  readonly projectId: string;
  readonly story: SharedStory;
  readonly act: SharedStoryAct;
  readonly sequence: SharedStorySequence;
  readonly scene: SharedStoryScene;
  readonly beats: readonly SharedStoryBeat[];
  readonly characterRefs: readonly SharedSceneCharacterReference[];
  readonly assetRefs: readonly AssetReferenceInfo[];
  /** A30: structured Location context when scene.locationId resolves to a valid Location */
  readonly location: LocationContext | null;
  /** Legacy: scene.location text fallback, preserved for backward compatibility */
  readonly locationRefOrFallback: string | null;
}

// ---- AI Task Types (M06-16) ----

/**
 * AI task types for Story creative generation.
 * Provider-neutral — no specific AI vendor.
 */
export const STORY_AI_TASK_TYPES = [
  'STORY_LOGLINE',
  'STORY_SYNOPSIS',
  'STORY_PREMISE',
  'STORY_OUTLINE',
  'SCENE_DESCRIPTION',
  'BEAT_SUGGESTION',
  'WORLD_BUILDING',
] as const;

export type StoryAITaskType = (typeof STORY_AI_TASK_TYPES)[number];

export const AI_MODEL_CAPABILITIES = ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'] as const;

export type AIModelCapability = (typeof AI_MODEL_CAPABILITIES)[number];

// ---- AI Proposal (M06-17) ----

/**
 * AI Proposal contract.
 * All AI output must form an AIProposal before applying to the database.
 * AI never directly writes Story DB — apply goes through Story/Outline/Scene Service.
 *
 * **SESSION-ONLY PERSISTENCE**: AIProposal instances are stored in-memory only
 * (Map<string, AIProposal> in StoryCreativeService). They are NEVER persisted
 * to the database or filesystem. Proposals are lost when the application
 * restarts or the StoryCreativeService instance is garbage-collected.
 * This is by design — proposals are transient AI suggestions that must be
 * explicitly applied or rejected within the current session.
 */
export const AI_PROPOSAL_STATUSES = ['PENDING', 'APPLIED', 'REJECTED', 'STALE'] as const;

export type AIProposalStatus = (typeof AI_PROPOSAL_STATUSES)[number];

export interface AIProposal {
  readonly id: string;
  readonly requestId: string | null;
  readonly projectId: string;
  readonly taskType: StoryAITaskType;
  readonly entityType: string;
  readonly entityId: string;
  readonly original: string | null;
  readonly originalChecksum: string | null;
  readonly proposed: string;
  readonly warnings: readonly string[];
  readonly status: AIProposalStatus;
  readonly providerTraceId: string | null;
  readonly modelProfileId: string | null;
  readonly providerMetadata: string | null;
  readonly createdAt: string;
}

// ---- Reorder / Move Input (M06-09) ----

export interface ReorderInput {
  readonly projectId: string;
  readonly entityType: 'ACT' | 'SEQUENCE' | 'SCENE' | 'BEAT';
  readonly ids: readonly string[];
}

export interface MoveInput {
  readonly projectId: string;
  readonly entityType: 'SCENE' | 'SEQUENCE';
  readonly entityId: string;
  readonly targetParentId: string;
  readonly targetSortOrder?: number;
}
