import type {
  Story as SharedStory,
  StoryAct as SharedStoryAct,
  StorySequence as SharedStorySequence,
  StoryScene as SharedStoryScene,
  StoryBeat as SharedStoryBeat,
  SceneCharacterReference as SharedSceneCharacterReference,
} from '@hairuibo/shared-types';
export type {
  Story,
  StoryAct,
  StorySequence,
  StoryScene,
  StoryBeat,
  SceneCharacterReference,
} from '@hairuibo/shared-types';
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
export const STORY_DOMAIN_TYPE = 'STORY' as const;
export const SCENE_TARGET_TYPE = 'SCENE' as const;
export const SCENE_ASSET_ROLE_VALUES = [
  'SCENE_BACKGROUND',
  'SCENE_CONCEPT_ART',
  'SCENE_REFERENCE',
  'SCENE_MOOD_BOARD',
  'SCENE_STORYBOARD',
  'SCENE_ATMOSPHERE',
  'OTHER',
] as const;
export type SceneAssetRole = (typeof SCENE_ASSET_ROLE_VALUES)[number];
export interface StoryInventoryManifest {
  readonly stories: readonly SharedStory[];
  readonly acts: readonly SharedStoryAct[];
  readonly sequences: readonly SharedStorySequence[];
  readonly scenes: readonly SharedStoryScene[];
  readonly beats: readonly SharedStoryBeat[];
  readonly sceneCharacterReferences: readonly SharedSceneCharacterReference[];
}
export type StoryIdRemapMap = Map<string, string>;
export interface StoryListFilter {
  readonly projectId: string;
  readonly genre?: string;
  readonly tone?: string;
  readonly includeDeleted?: boolean;
}
export interface SceneCharacterReferenceListFilter {
  readonly projectId: string;
  readonly sceneId?: string;
  readonly characterId?: string;
}
export interface StoryDeleteGuardResult {
  readonly canDelete: boolean;
  readonly references: readonly StoryDeleteGuardReference[];
}
export interface StoryDeleteGuardReference {
  readonly sourceType: string;
  readonly sourceId: string;
  readonly description: string;
}
export interface AssetReferenceInfo {
  readonly referenceId: string;
  readonly assetId: string;
  readonly domainType: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly role: string;
}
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
export interface SpatialAnchorSummary {
  readonly id: string;
  readonly locationId: string;
  readonly type: string;
  readonly name: string;
  readonly position: import('@hairuibo/shared-types').SpatialPosition | null;
  readonly fixed: boolean;
  readonly assetRef: string | null;
}
export interface BlockingPresetContextSummary {
  readonly id: string;
  readonly locationId: string;
  readonly name: string;
  readonly description: string | null;
  readonly isDefault: boolean;
  readonly participantSlotCount?: number;
  readonly cameraSetupCount?: number;
  readonly actorMarkCount?: number;
  readonly movementPathCount?: number;
}
export interface SceneEnvironmentStateSummary {
  readonly id: string;
  readonly sceneId: string;
  readonly locationId: string;
  readonly timeOfDay: string | null;
  readonly season: string | null;
}
export interface LocationReferenceAsset {
  readonly assetId: string;
  readonly sourceType: 'SPATIAL_ANCHOR' | 'COVER';
  readonly sourceId: string;
}
export interface LocationContext {
  readonly summary: LocationSummary;
  readonly environmentState: SceneEnvironmentStateSummary | null;
  readonly anchors: readonly SpatialAnchorSummary[];
  readonly blockingPresets: readonly BlockingPresetContextSummary[];
  readonly referenceAssets: readonly LocationReferenceAsset[];
}
export interface LocationDetail extends LocationContext {
  readonly blockingPresets: readonly BlockingPresetDetailSummary[];
}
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
export interface ProjectSceneContext {
  readonly projectId: string;
  readonly story: SharedStory;
  readonly act: SharedStoryAct;
  readonly sequence: SharedStorySequence;
  readonly scene: SharedStoryScene;
  readonly beats: readonly SharedStoryBeat[];
  readonly characterRefs: readonly SharedSceneCharacterReference[];
  readonly assetRefs: readonly AssetReferenceInfo[];
  readonly location: LocationContext | null;
  readonly locationRefOrFallback: string | null;
}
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
