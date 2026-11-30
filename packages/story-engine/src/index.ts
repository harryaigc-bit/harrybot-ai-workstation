/**
 * @hairuibo/story-engine
 *
 * Story Engine for Harrybot AI Workstation.
 * Story, Act, Sequence, Scene, Beat, Scene-Character Reference, Scene-Asset Binding, Lifecycle management.
 */

// Types
export type {
  Story,
  StoryAct,
  StorySequence,
  StoryScene,
  StoryBeat,
  SceneCharacterReference,
} from '@hairuibo/shared-types';

export type {
  CreateStoryInput,
  UpdateStoryInput,
  CreateStoryActInput,
  UpdateStoryActInput,
  CreateStorySequenceInput,
  UpdateStorySequenceInput,
  CreateStorySceneInput,
  UpdateStorySceneInput,
  CreateStoryBeatInput,
  UpdateStoryBeatInput,
  CreateSceneCharacterReferenceInput,
  UpdateSceneCharacterReferenceInput,
  StoryListFilter,
  SceneCharacterReferenceListFilter,
  StoryDeleteGuardResult,
  StoryDeleteGuardReference,
  StoryInventoryManifest,
  StoryIdRemapMap,
  StorySnapshot,
  StorySnapshotAct,
  StorySnapshotSequence,
  StorySnapshotScene,
  OutlineTree,
  OutlineActNode,
  OutlineSequenceNode,
  OutlineSceneNode,
  OutlineBeatNode,
  SceneCard,
  StoryTimelineResult,
  StoryTimelineEntry,
  CharacterEventMarker,
  StoryStatisticsResult,
  ProjectSceneContext,
  AIProposal,
  AIProposalStatus,
  StoryAITaskType,
  AIModelCapability,
  ReorderInput,
  MoveInput,
  AssetReferenceInfo,
  LocationSummary,
  LocationContext,
  LocationDetail,
  LocationReferenceAsset,
  BlockingPresetContextSummary,
  BlockingPresetDetailSummary,
  SpatialAnchorSummary,
  SceneEnvironmentStateSummary,
} from './types';

export {
  STORY_DOMAIN_TYPE,
  SCENE_TARGET_TYPE,
  SCENE_ASSET_ROLE_VALUES,
  STORY_AI_TASK_TYPES,
  AI_MODEL_CAPABILITIES,
  AI_PROPOSAL_STATUSES,
} from './types';

export type { SceneAssetRole } from './types';

// Repositories
export { StoryRepository } from './story-repository';
export { StoryActRepository } from './story-act-repository';
export { StorySequenceRepository } from './story-sequence-repository';
export { StorySceneRepository } from './story-scene-repository';
export { StoryBeatRepository } from './story-beat-repository';
export { SceneCharacterReferenceRepository } from './scene-character-reference-repository';

// Services
export { StoryService } from './story-service';
export { SceneService } from './scene-service';
export { OutlineService } from './outline-service';
export { StoryTimelineService } from './story-timeline-service';
export { StoryStatisticsService } from './story-statistics-service';
export { ProjectSceneContextService } from './project-scene-context-service';
export { StorySceneServiceLookupAdapter } from './story-scene-lookup-adapter';
export { StoryCreativeService, MockAICapabilityGateway } from './story-creative-service';
export type {
  AICapabilityGateway,
  AIModelCapability as CreativeAIModelCapability,
  AIGenerationContext,
  AIGenerationResult,
} from './story-creative-service';

// ---- Project Lifecycle Contributors (M06) ----
export {
  StoryCloneContributor,
  StoryBackupContributor,
  StoryRestoreContributor,
  StoryExportContributor,
  StoryImportContributor,
  registerStoryContributors,
  verifyStoryForeignKeyIntegrity,
} from './story-project-lifecycle-contributor';
export type {
  StoryInventoryManifestV2,
  StoryIdRemapMapV2,
} from './story-project-lifecycle-contributor';

export { StoryProfileService, STORY_PROFILE_LIMITS } from './story-profile-service';
export type { StoryProfile, StoryProfileFields, ScenePurpose } from './story-profile-service';

export { StoryCastService, CAST_TEXT_MAX } from './story-cast-service';
export type { CastMember, CastScene, CastFields } from './story-cast-service';

export {
  WD_STATUSES,
  WD_ORIGINS,
  WD_LIMITS,
  requireLiveStory,
  type WdStatus,
  type WdOrigin,
} from './writing-desk-common';
export { WritingWorldService, WORLD_KINDS } from './writing-world-service';
export type {
  WorldKind,
  WorldEntryView,
  WorldLinkView,
  WorldEntryCreate,
  WorldEntryPatch,
  WorldLinkInput,
} from './writing-world-service';
export { WritingEventService } from './writing-event-service';
export type {
  EventView,
  EventLinkView,
  EventCreate,
  EventPatch,
  EventLinkInput,
} from './writing-event-service';
export { WritingArcService, ARC_DIMENSIONS } from './writing-arc-service';
export type {
  ArcPointView,
  ArcPointCreate,
  ArcPointPatch,
  ArcDimension,
} from './writing-arc-service';
export { WritingNoteService, NOTE_KINDS, NOTE_ATTACHMENT_ROLES } from './writing-note-service';
export type {
  NoteView,
  NoteKind,
  NoteAnchorInput,
  NoteAnchorType,
  NoteAttachmentView,
  NoteCreate,
  NotePatch,
  NoteFilter,
} from './writing-note-service';
export { WritingOverviewService } from './writing-overview-service';
export type { WritingOverview } from './writing-overview-service';
export { WritingDeskContextService, WRITING_CONTEXT_SCHEMA } from './writing-context-service';
export type {
  ContextItem,
  ContextProvenance,
  WritingContextOptions,
  WritingDeskStoryContext,
} from './writing-context-service';
