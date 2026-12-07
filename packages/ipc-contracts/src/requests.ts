/**
 * IPC Request Types
 *
 * Typed request payloads for each IPC channel.
 * Request types are void when no payload is needed.
 */

import type { IpcChannel } from './channels';
import type {
  ProjectCreateWithDialogRequest,
  ProjectListRequest,
  ProjectListWorksRequest,
  ProjectOpenByIdRequest,
  ProjectPickPathRequest,
} from './project-entry';
import type { WorldMapIpcRequestMap } from './world-map';
import type { WorldMapV2IpcRequestMap } from './world-map-v2';
import type { FilmProductionIpcRequestMap } from './film-production';
import type { PromptWorkspaceIpcRequestMap } from './prompt-workspace';
import type { ReferenceLibraryIpcRequestMap } from './reference-library';
import type { PortfolioIpcRequestMap } from './portfolio';
import type { WorkflowIpcRequestMap } from './workflow';
import type { ComfyUiRequestMap } from './comfyui';
import type { ExecutionIpcRequestMap } from './execution';
import type { SettingsIpcRequestMap } from './settings';
import type { ScreenplayIpcRequestMap } from './screenplay';
import type { CharacterRelationIpcRequestMap } from './character-relation';
import type { StoryProfileIpcRequestMap } from './story-profile';
import type { WorkIpcRequestMap } from './work';
import type { WorkEntryIpcRequestMap } from './work-entry';
import type { WritingIpcRequestMap } from './writing';
import type { WorkspaceIpcRequestMap } from './workspace';
import type { AssetVersionBytesIpcRequestMap } from './asset-version-bytes';
import type { LibraryIpcRequestMap } from './library';

// ---- Project Request Types (M03) ----

/** Request payload for project:create */
export interface ProjectCreateRequest {
  readonly name: string;
  readonly type: string;
  readonly description?: string;
  /**
   * @deprecated Pre-M14 G-02: the Main process refuses a Renderer-supplied location.
   * Use `hairuibo:project:create-with-dialog`; a request carrying this field is rejected.
   */
  readonly parentDir?: string;
  readonly aspectRatio?: string;
  readonly resolutionWidth?: number;
  readonly resolutionHeight?: number;
  readonly targetDurationSec?: number;
  readonly targetEpisodeCount?: number;
}

/** Request payload for project:open */
export interface ProjectOpenRequest {
  readonly projectId: string;
  readonly projectRoot: string;
  readonly readOnly?: boolean;
}

/** Request payload for project:rename */
export interface ProjectRenameRequest {
  readonly projectId: string;
  readonly newName: string;
  readonly projectRoot: string;
}

/** Request payload for project:archive / project:unarchive */
export interface ProjectArchiveRequest {
  readonly projectId: string;
  readonly projectRoot: string;
}

/** Request payload for project:delete */
export interface ProjectDeleteRequest {
  readonly projectId: string;
  readonly projectRoot: string;
  readonly force?: boolean;
}

/** Request payload for project:duplicate */
export interface ProjectDuplicateRequest {
  readonly sourceProjectId: string;
  readonly sourceProjectRoot: string;
  readonly newName?: string;
  readonly targetParent?: string;
}

/** Request payload for project:rebind */
export interface ProjectRebindRequest {
  readonly projectId: string;
  readonly newProjectRoot: string;
}

/** Request payload for project:relocate */
export interface ProjectRelocateRequest {
  readonly projectId: string;
  readonly sourceProjectRoot: string;
  readonly targetProjectRoot: string;
}

/** Request payload for project:backup */
export interface ProjectBackupRequest {
  readonly projectId: string;
  readonly projectRoot: string;
  readonly outputDir: string;
  readonly includeAssets?: boolean;
  readonly includeWorkflows?: boolean;
  readonly description?: string;
  readonly appVersion: string;
}

/** Request payload for project:restore */
export interface ProjectRestoreRequest {
  readonly archivePath: string;
  readonly targetProjectRoot: string;
  readonly expectedProjectId?: string;
  readonly createPreRestoreBackup?: boolean;
  readonly appVersion?: string;
}

/** Request payload for project:export */
export interface ProjectExportRequest {
  readonly projectRoot: string;
  readonly outputDir: string;
  readonly includeAssets?: boolean;
  readonly includeWorkflows?: boolean;
  readonly description?: string;
  readonly appVersion: string;
}

/** Request payload for project:import */
export interface ProjectImportRequest {
  readonly archivePath: string;
  readonly targetParent: string;
  readonly newName?: string;
  readonly appVersion?: string;
}

/** Request payload for project:list-recent */
export interface ProjectListRecentRequest {
  readonly limit?: number;
  readonly statusFilter?: string;
  readonly includeHealthCheck?: boolean;
}

/** Request payload for project:resolve-root */
export interface ProjectResolveRootRequest {
  readonly projectId: string;
}

// ---- Asset Request Types (M04) ----

/** Request payload for asset:get */
export interface AssetGetRequest {
  readonly projectId: string;
  readonly assetId: string;
}

/** Filter parameters for asset:list */
export interface AssetListFilter {
  readonly type?: string;
  readonly lifecycleState?: string;
  readonly healthState?: string;
  readonly tag?: string;
  readonly nameContains?: string;
}

/** Request payload for asset:list */
export interface AssetListRequest {
  readonly projectId: string;
  readonly filter?: AssetListFilter;
  readonly limit?: number;
  readonly offset?: number;
}

/** Request payload for asset:update */
export interface AssetUpdateRequest {
  readonly projectId: string;
  readonly assetId: string;
  readonly name?: string;
  readonly description?: string;
  readonly metadata?: Record<string, unknown>;
}

/** Request payload for asset:import */
export interface AssetImportRequest {
  readonly projectId: string;
  readonly name?: string;
  readonly description?: string;
  readonly tags?: readonly string[];
  /**
   * Decision for a file whose SHA-256 equals an existing Asset: SKIP / KEEP_BOTH / REPLACE.
   * Sent together with the stagingId of a DUPLICATE_DECISION_REQUIRED response; without a
   * stagingId the main process opens the native file dialog (the Renderer never sends a path).
   */
  readonly duplicateDecision?: 'SKIP' | 'KEEP_BOTH' | 'REPLACE';
  readonly stagingId?: string;
  /**
   * IMAGE: the native dialog offers pictures only (a work poster is an image). Absent: every supported
   * media type, as before. It only narrows the dialog; the imported file is still checked by the Asset Engine.
   */
  readonly accept?: 'IMAGE';
}

/** Request payload for asset:replace (the new file is chosen in the main-process dialog) */
export interface AssetReplaceRequest {
  readonly projectId: string;
  readonly assetId: string;
}

/** Request payload for asset:restore-version */
export interface AssetRestoreVersionRequest {
  readonly projectId: string;
  readonly assetId: string;
}

/** Request payload for asset:get-health */
export interface AssetGetHealthRequest {
  readonly projectId: string;
  readonly assetId: string;
  readonly deepVerify?: boolean;
}

/** Request payload for asset:relink */
export interface AssetRelinkRequest {
  readonly projectId: string;
  readonly assetId: string;
}

/** Request payload for asset:recycle */
export interface AssetRecycleRequest {
  readonly projectId: string;
  readonly assetId: string;
}

/** Request payload for asset:restore-from-recycle */
export interface AssetRestoreFromRecycleRequest {
  readonly projectId: string;
  readonly assetId: string;
}

/** Request payload for asset:force-delete */
export interface AssetForceDeleteRequest {
  readonly projectId: string;
  readonly assetId: string;
  readonly reason: string;
}

/** Request payload for asset:purge */
export interface AssetPurgeRequest {
  readonly projectId: string;
  readonly assetId: string;
}

/** Request payload for asset:fork */
export interface AssetForkRequest {
  readonly projectId: string;
  readonly sourceAssetId: string;
  readonly referenceIdsToMove: readonly string[];
  readonly newName?: string;
}

/** Request payload for asset:list-references */
export interface AssetListReferencesRequest {
  readonly projectId: string;
  readonly assetId?: string;
  readonly targetType?: string;
  readonly targetId?: string;
  readonly role?: string;
}

/** Request payload for asset:attach-reference */
export interface AssetAttachReferenceRequest {
  readonly projectId: string;
  readonly assetId: string;
  readonly domainType: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly role: string;
  readonly context?: Record<string, unknown>;
}

/** Request payload for asset:detach-reference */
export interface AssetDetachReferenceRequest {
  readonly projectId: string;
  readonly referenceId: string;
}

/** Request payload for asset:list-tags */
export interface AssetListTagsRequest {
  readonly projectId: string;
  readonly assetId: string;
}

/** Request payload for asset:add-tag */
export interface AssetAddTagRequest {
  readonly projectId: string;
  readonly assetId: string;
  readonly namespace: string;
  readonly name: string;
}

/** Request payload for asset:remove-tag */
export interface AssetRemoveTagRequest {
  readonly projectId: string;
  readonly tagId: string;
}

/** Request payload for asset:create-temporary */
export interface AssetCreateTemporaryRequest {
  readonly projectId: string;
  /** A file already inside the open project's temp/ folder (project-relative or absolute). */
  readonly tempPath: string;
  readonly type: string;
  readonly mime?: string;
  readonly expiresAt?: string;
  readonly provenanceDraft?: Record<string, unknown>;
}

/** Request payload for asset:promote-temporary */
export interface AssetPromoteTemporaryRequest {
  readonly projectId: string;
  readonly tempResultId: string;
  readonly name: string;
  readonly description?: string;
  readonly tags?: readonly string[];
}

/** Request payload for asset:cleanup-expired */
export interface AssetCleanupExpiredRequest {
  readonly projectId: string;
}

/** Request payload for asset:get-provenance */
export interface AssetGetProvenanceRequest {
  readonly projectId: string;
  readonly assetId: string;
}

/** Request payload for asset:create-link */
export interface AssetCreateLinkRequest {
  readonly projectId: string;
  readonly localAssetId: string;
  readonly externalScope: string;
  readonly externalEntityType: string;
  readonly externalEntityId: string;
  readonly relationshipType: string;
}

/** Request payload for asset:update-link */
export interface AssetUpdateLinkRequest {
  readonly projectId: string;
  readonly linkId: string;
  readonly linkState?: string;
  readonly lastSyncedLocalHash?: string;
  readonly lastSyncedExternalHash?: string;
}

/** Request payload for asset:disconnect-link */
export interface AssetDisconnectLinkRequest {
  readonly projectId: string;
  readonly linkId: string;
}

/** Request payload for asset:list-links */
export interface AssetListLinksRequest {
  readonly projectId: string;
  readonly localAssetId?: string;
  readonly externalScope?: string;
}

// ---- Character Request Types (M05) ----

/** Request payload for character:collection-list */
export interface CharacterCollectionListRequest {
  readonly projectId: string;
}

/** Request payload for character:collection-get */
export interface CharacterCollectionGetRequest {
  readonly projectId: string;
  readonly collectionId: string;
}

/** Request payload for character:collection-create */
export interface CharacterCollectionCreateRequest {
  readonly projectId: string;
  readonly name: string;
  readonly sortOrder?: number;
  /** M14 C-2: the platform (电影台 / 短剧台) the collection is created under. */
  readonly platform?: 'MOVIE' | 'SHORT_DRAMA';
}

/** Request payload for character:collection-update */
export interface CharacterCollectionUpdateRequest {
  readonly projectId: string;
  readonly collectionId: string;
  readonly name?: string;
  readonly sortOrder?: number;
}

/** Request payload for character:collection-delete */
export interface CharacterCollectionDeleteRequest {
  readonly projectId: string;
  readonly collectionId: string;
  readonly force?: boolean;
}

/** Request payload for character:list */
export interface CharacterListRequest {
  readonly projectId: string;
  readonly collectionId?: string;
  readonly archiveFilter?: string;
  readonly nameContains?: string;
  readonly roleLabel?: string;
  readonly limit?: number;
  readonly offset?: number;
}

/** Request payload for character:get */
export interface CharacterGetRequest {
  readonly projectId: string;
  readonly characterId: string;
}

/** Request payload for character:create */
export interface CharacterCreateRequest {
  readonly projectId: string;
  readonly collectionId: string;
  readonly name: string;
  readonly aliases?: string;
  readonly roleLabel?: string;
}

/** Request payload for character:update */
export interface CharacterUpdateRequest {
  readonly projectId: string;
  readonly characterId: string;
  readonly name?: string;
  readonly aliases?: string | null;
  readonly roleLabel?: string | null;
}

/** Request payload for character:rename */
export interface CharacterRenameRequest {
  readonly projectId: string;
  readonly characterId: string;
  readonly newName: string;
}

/** Request payload for character:move */
export interface CharacterMoveRequest {
  readonly projectId: string;
  readonly characterId: string;
  readonly targetCollectionId: string;
}

/** Request payload for character:archive / character:restore */
export interface CharacterArchiveRequest {
  readonly projectId: string;
  readonly characterId: string;
}

export interface CharacterIpTransferRequest {
  readonly projectId: string;
  readonly direction: 'to_work' | 'to_general';
  readonly characterId: string;
  readonly targetCollectionIds: readonly string[];
  readonly mode?: import('@hairuibo/shared-types').CharacterIpMode;
  readonly sourceGeneralStateId?: string;
  readonly inWorkName?: string;
  readonly inWorkRoleLabel?: string;
  readonly onExistingSameName?: import('@hairuibo/shared-types').CharacterIpSameNameStrategy;
}

export interface CharacterIpSyncAppearanceRequest {
  readonly projectId: string;
  readonly generalCharacterId: string;
  readonly generalStateId?: string;
  readonly workCharacterId: string;
  readonly direction: 'master_to_work' | 'work_to_master';
  readonly includeStyling?: boolean;
  readonly includeAssets?: boolean;
}

export interface CharacterIpCopyLookAcrossWorksRequest {
  readonly projectId: string;
  readonly sourceWorkCharacterId: string;
  readonly sourceStateId: string;
  readonly targetWorkCharacterIds: readonly string[];
  readonly newStateName?: string;
}

export interface CharacterIpCrossProjectAppearancesRequest {
  readonly projectId: string;
  readonly generalCharacterId: string;
}

export interface CharacterLookReuseTargetRequest {
  readonly projectId: string;
  readonly target: 'work' | 'ip';
  readonly characterId: string;
}

export interface CharacterLookReuseRequest extends CharacterLookReuseTargetRequest {
  readonly source: 'work' | 'ip';
  readonly sourceStateId: string;
}

/** Request payload for character:copy */
export interface CharacterCopyRequest {
  readonly projectId: string;
  readonly sourceCharacterId: string;
  readonly targetCollectionId?: string;
  readonly newName?: string;
}

/** Request payload for character:delete-guard */
export interface CharacterDeleteGuardRequest {
  readonly projectId: string;
  readonly characterId: string;
}

/** Request payload for character:delete */
export interface CharacterDeleteRequest {
  readonly projectId: string;
  readonly characterId: string;
  readonly force?: boolean;
}

/** Request payload for character:search */
export interface CharacterSearchRequest {
  readonly projectId: string;
  readonly query: string;
  readonly includeArchived?: boolean;
  readonly limit?: number;
}

/** Request payload for character:state-list */
export interface CharacterStateListRequest {
  readonly projectId: string;
  readonly characterId: string;
}

/** Request payload for character:state-get */
export interface CharacterStateGetRequest {
  readonly projectId: string;
  readonly stateId: string;
}

/** Request payload for character:state-create */
export interface CharacterStateCreateRequest {
  readonly projectId: string;
  readonly characterId: string;
  readonly name: string;
  readonly ageLabel?: string;
  readonly copyFromStateId?: string;
  readonly profileFields?: Readonly<Record<string, string | null>>;
  readonly generalNotesOverride?: string | null;
  readonly metadata?: string | null;
}

/** Request payload for character:state-update */
export interface CharacterStateUpdateRequest {
  readonly projectId: string;
  readonly stateId: string;
  readonly name?: string;
  readonly ageLabel?: string | null;
  readonly aliasesOverride?: string | null;
  readonly birthDateOverride?: string | null;
  readonly birthplaceOverride?: string | null;
  readonly coreBiographyOverride?: string | null;
  readonly corePersonalityOverride?: string | null;
  readonly baseSpeechStyleOverride?: string | null;
  readonly baseBehaviorHabitsOverride?: string | null;
  readonly backgroundStoryOverride?: string | null;
  readonly generalNotesOverride?: string | null;
  readonly baseRelationshipNotesOverride?: string | null;
  readonly baseVoiceReferenceOverride?: string | null;
  readonly visualMetadata?: string | null;
  readonly metadata?: string | null;
  /** M14 C-1: patch of the extended profile fields (string sets, null clears, absent keeps). */
  readonly profileFields?: Readonly<Record<string, string | null>>;
  /** M14 C-1: add or remove 动作联动 (actions of the 动作库 this state uses). */
  readonly actionLinks?: import('@hairuibo/shared-types').CharacterActionLinkPatch;
}

/** Request payload for character:state-copy */
export interface CharacterStateCopyRequest {
  readonly projectId: string;
  readonly sourceStateId: string;
  readonly newName: string;
}

/** Request payload for character:state-set-default */
export interface CharacterStateSetDefaultRequest {
  readonly projectId: string;
  readonly characterId: string;
  readonly stateId: string;
}

/** Request payload for character:state-delete-guard */
export interface CharacterStateDeleteGuardRequest {
  readonly projectId: string;
  readonly stateId: string;
}

/** Request payload for character:state-delete */
export interface CharacterStateDeleteRequest {
  readonly projectId: string;
  readonly stateId: string;
}

/** Request payload for character:effective-profile */
export interface CharacterEffectiveProfileRequest {
  readonly projectId: string;
  readonly characterId: string;
  readonly stateId?: string;
}

/** Request payload for character:resolve-portrait / resolve-face-closeup / resolve-voice */
export interface CharacterResolveAssetRequest {
  readonly projectId: string;
  readonly characterId: string;
  readonly stateId?: string;
}

/** Request payload for character:timeline-list */
export interface CharacterTimelineListRequest {
  readonly projectId: string;
  readonly characterId?: string;
  readonly eventType?: string;
  readonly limit?: number;
  readonly offset?: number;
}

/** Request payload for character:timeline-get */
export interface CharacterTimelineGetRequest {
  readonly projectId: string;
  readonly eventId: string;
}

/** Request payload for character:timeline-create */
export interface CharacterTimelineCreateRequest {
  readonly projectId: string;
  readonly characterId?: string;
  readonly eventType: string;
  readonly title: string;
  readonly description?: string;
  readonly storyTimeLabel?: string;
  readonly exactDate?: string;
  readonly orderIndex?: number;
  readonly metadata?: Record<string, unknown>;
}

/** Request payload for character:timeline-update */
export interface CharacterTimelineUpdateRequest {
  readonly projectId: string;
  readonly eventId: string;
  readonly title?: string;
  readonly description?: string | null;
  readonly storyTimeLabel?: string | null;
  readonly exactDate?: string | null;
  readonly orderIndex?: number;
  readonly metadata?: Record<string, unknown> | null;
}

/** Request payload for character:timeline-delete */
export interface CharacterTimelineDeleteRequest {
  readonly projectId: string;
  readonly eventId: string;
}

/** Request payload for character:timeline-add-participant */
export interface CharacterTimelineAddParticipantRequest {
  readonly projectId: string;
  readonly eventId: string;
  readonly characterId: string;
  readonly resultingStateId?: string;
  readonly participantRole?: string;
  readonly note?: string;
}

/** Request payload for character:timeline-remove-participant */
export interface CharacterTimelineRemoveParticipantRequest {
  readonly projectId: string;
  readonly participantId: string;
}

/** Request payload for character:timeline-reorder */
export interface CharacterTimelineReorderRequest {
  readonly projectId: string;
  readonly eventId: string;
  readonly newOrderIndex: number;
}

/** Request payload for character:query-character-references */
export interface CharacterQueryReferencesRequest {
  readonly projectId: string;
  readonly characterId: string;
}

/** Request payload for character:query-state-references */
export interface CharacterStateQueryReferencesRequest {
  readonly projectId: string;
  readonly stateId: string;
}

/** Request payload for character:ai-proposal-request */
export interface CharacterAIProposalRequest {
  readonly projectId: string;
  readonly characterId?: string;
  readonly proposalType: string;
  readonly context?: Record<string, unknown>;
}

/** Request payload for character:ai-proposal-apply */
export interface CharacterAIProposalApplyRequest {
  readonly projectId: string;
  readonly proposalId: string;
}

/** Request payload for character:ai-proposal-reject */
export interface CharacterAIProposalRejectRequest {
  readonly projectId: string;
  readonly proposalId: string;
  readonly reason?: string;
}

// ---- Story Request Types (M06) ----

/** Request payload for story:story-list */
export interface StoryListRequest {
  readonly projectId: string;
  readonly genre?: string;
  readonly tone?: string;
}

/** Request payload for story:story-get */
export interface StoryGetRequest {
  readonly projectId: string;
  readonly storyId: string;
}

/** Request payload for story:story-create */
export interface StoryCreateRequest {
  readonly projectId: string;
  readonly title: string;
  readonly logline?: string;
  readonly synopsis?: string;
  readonly genre?: string;
  readonly tone?: string;
  readonly sortOrder?: number;
  readonly metadata?: string;
}

/** Request payload for story:story-update */
export interface StoryUpdateRequest {
  readonly projectId: string;
  readonly storyId: string;
  readonly title?: string;
  readonly logline?: string | null;
  readonly synopsis?: string | null;
  readonly genre?: string | null;
  readonly tone?: string | null;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
}

/** Request payload for story:story-delete */
export interface StoryDeleteRequest {
  readonly projectId: string;
  readonly storyId: string;
}

/** Request payload for story:story-delete-guard */
export interface StoryDeleteGuardRequest {
  readonly projectId: string;
  readonly storyId: string;
}

/** Request payload for story:act-list */
export interface StoryActListRequest {
  readonly projectId: string;
  readonly storyId: string;
}

/** Request payload for story:act-get */
export interface StoryActGetRequest {
  readonly projectId: string;
  readonly actId: string;
}

/** Request payload for story:act-create */
export interface StoryActCreateRequest {
  readonly projectId: string;
  readonly storyId: string;
  readonly title?: string;
  readonly summary?: string;
  readonly sortOrder?: number;
  readonly metadata?: string;
}

/** Request payload for story:act-update */
export interface StoryActUpdateRequest {
  readonly projectId: string;
  readonly actId: string;
  readonly title?: string | null;
  readonly summary?: string | null;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
}

/** Request payload for story:act-delete */
export interface StoryActDeleteRequest {
  readonly projectId: string;
  readonly actId: string;
  /** True once the user confirmed the impact listed by `story:act-impact`; required when dependents exist. */
  readonly acknowledgeImpact?: boolean;
}

/** Request payload for story:act-impact (read-only). */
export interface StoryActImpactRequest {
  readonly projectId: string;
  readonly actId: string;
}

/** Request payload for story:sequence-list */
export interface StorySequenceListRequest {
  readonly projectId: string;
  readonly actId: string;
}

/** Request payload for story:sequence-get */
export interface StorySequenceGetRequest {
  readonly projectId: string;
  readonly sequenceId: string;
}

/** Request payload for story:sequence-create */
export interface StorySequenceCreateRequest {
  readonly projectId: string;
  readonly actId: string;
  readonly title?: string;
  readonly summary?: string;
  readonly sortOrder?: number;
  readonly metadata?: string;
}

/** Request payload for story:sequence-update */
export interface StorySequenceUpdateRequest {
  readonly projectId: string;
  readonly sequenceId: string;
  readonly title?: string | null;
  readonly summary?: string | null;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
}

/** Request payload for story:sequence-delete */
export interface StorySequenceDeleteRequest {
  readonly projectId: string;
  readonly sequenceId: string;
}

/** Request payload for story:scene-list */
export interface StorySceneListRequest {
  readonly projectId: string;
  readonly sequenceId: string;
}

/** Request payload for story:scene-get */
export interface StorySceneGetRequest {
  readonly projectId: string;
  readonly sceneId: string;
}

/** Request payload for story:scene-create */
export interface StorySceneCreateRequest {
  readonly projectId: string;
  readonly sequenceId: string;
  readonly title?: string;
  readonly location?: string;
  readonly timeOfDay?: string;
  readonly summary?: string;
  readonly purpose?: string | null;
  readonly sortOrder?: number;
  readonly metadata?: string;
}

/** Request payload for story:scene-update */
export interface StorySceneUpdateRequest {
  readonly projectId: string;
  readonly sceneId: string;
  readonly title?: string | null;
  readonly location?: string | null;
  readonly timeOfDay?: string | null;
  readonly summary?: string | null;
  readonly purpose?: string | null;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
}

/** Request payload for story:scene-delete */
export interface StorySceneDeleteRequest {
  readonly projectId: string;
  readonly sceneId: string;
}

/** Request payload for story:beat-list */
export interface StoryBeatListRequest {
  readonly projectId: string;
  readonly sceneId: string;
}

/** Request payload for story:beat-get */
export interface StoryBeatGetRequest {
  readonly projectId: string;
  readonly beatId: string;
}

/** Request payload for story:beat-create */
export interface StoryBeatCreateRequest {
  readonly projectId: string;
  readonly sceneId: string;
  readonly beatType: string;
  readonly content?: string;
  readonly sortOrder?: number;
  readonly metadata?: string;
}

/** Request payload for story:beat-update */
export interface StoryBeatUpdateRequest {
  readonly projectId: string;
  readonly beatId: string;
  readonly beatType?: string;
  readonly content?: string | null;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
}

/** Request payload for story:beat-delete */
export interface StoryBeatDeleteRequest {
  readonly projectId: string;
  readonly beatId: string;
}

/** Request payload for story:scene-character-list */
export interface StorySceneCharacterListRequest {
  readonly projectId: string;
  readonly sceneId?: string;
  readonly characterId?: string;
}

/** Request payload for story:scene-character-add */
export interface StorySceneCharacterAddRequest {
  readonly projectId: string;
  readonly sceneId: string;
  readonly characterId: string;
  readonly role?: string;
  readonly note?: string;
}

/** Request payload for story:scene-character-update */
export interface StorySceneCharacterUpdateRequest {
  readonly projectId: string;
  readonly refId: string;
  readonly role?: string | null;
  readonly note?: string | null;
}

/** Request payload for story:scene-character-remove */
export interface StorySceneCharacterRemoveRequest {
  readonly projectId: string;
  readonly refId: string;
}

/** Request payload for story:scene-asset-list */
export interface StorySceneAssetListRequest {
  readonly projectId: string;
  readonly sceneId: string;
}

/** Request payload for story:scene-asset-bind */
export interface StorySceneAssetBindRequest {
  readonly projectId: string;
  readonly sceneId: string;
  readonly assetId: string;
  readonly role: string;
  readonly context?: string;
}

/** Request payload for story:scene-asset-unbind */
export interface StorySceneAssetUnbindRequest {
  readonly projectId: string;
  readonly referenceId: string;
}

// ---- Database Entry Request Types (M08-A) ----

// Database Entry CRUD
export interface DbEntryListRequest {
  readonly category?: string;
  readonly nameContains?: string;
  readonly isBuiltIn?: number;
  readonly includeDeleted?: boolean;
  readonly limit?: number;
  readonly offset?: number;
}

export interface DbEntryGetRequest {
  readonly id: string;
}

export interface DbEntryGetByNameRequest {
  readonly name: string;
  readonly category?: string;
}

export interface DbEntryCreateRequest {
  readonly category: string;
  readonly name: string;
  readonly description?: string;
  readonly contentJson?: string;
  readonly sourceIdentity?: string;
  readonly sourceType?: string;
  readonly sourceVersion?: string;
  readonly sourceFingerprint?: string;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string;
}

export interface DbEntryUpdateRequest {
  readonly id: string;
  readonly category?: string;
  readonly name?: string;
  readonly description?: string | null;
  readonly contentJson?: string | null;
  readonly sourceIdentity?: string | null;
  readonly sourceType?: string | null;
  readonly sourceVersion?: string | null;
  readonly sourceFingerprint?: string | null;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
}

export interface DbEntryDeleteRequest {
  readonly id: string;
  readonly hard?: boolean;
}

export interface DbEntrySearchRequest {
  readonly text: string;
  readonly category?: string;
  readonly tags?: readonly string[];
  readonly limit?: number;
  readonly offset?: number;
}

export interface DbEntryCompareRequest {
  readonly sourceId: string;
  readonly targetId: string;
}

// Database Entry Tag
export interface DbEntryListTagsRequest {
  readonly entryId: string;
}

export interface DbEntryAddTagRequest {
  readonly entryId: string;
  readonly tag: string;
  readonly namespace?: string;
}

export interface DbEntryRemoveTagRequest {
  readonly entryId: string;
  readonly tag: string;
  readonly namespace?: string;
}

export interface DbEntryReplaceTagsRequest {
  readonly entryId: string;
  readonly tags: readonly { readonly tag: string; readonly namespace?: string }[];
}

// FACS Unit
export interface FacsUnitListRequest {
  readonly muscleGroup?: string;
}

export interface FacsUnitGetRequest {
  readonly id: string;
}

export interface FacsUnitGetByAuNumberRequest {
  readonly auNumber: string;
}

export interface FacsUnitCreateRequest {
  readonly auNumber: string;
  readonly name: string;
  readonly description?: string;
  readonly muscleGroup?: string;
  readonly contentJson?: string;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string;
}

export interface FacsUnitUpdateRequest {
  readonly id: string;
  readonly auNumber?: string;
  readonly name?: string;
  readonly description?: string | null;
  readonly muscleGroup?: string | null;
  readonly contentJson?: string | null;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
}

export interface FacsUnitDeleteRequest {
  readonly id: string;
}

// FACS Extension
export interface FacsExtensionListRequest {
  readonly baseAuNumber?: string;
}

export interface FacsExtensionGetRequest {
  readonly id: string;
}

export interface FacsExtensionCreateRequest {
  readonly baseAuNumber: string;
  readonly name: string;
  readonly description?: string;
  readonly contentJson?: string;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string;
}

export interface FacsExtensionUpdateRequest {
  readonly id: string;
  readonly baseAuNumber?: string;
  readonly name?: string;
  readonly description?: string | null;
  readonly contentJson?: string | null;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
}

export interface FacsExtensionDeleteRequest {
  readonly id: string;
}

// Expression
export interface ExpressionListRequest {
  readonly category?: string;
}

export interface ExpressionGetRequest {
  readonly id: string;
}

export interface ExpressionCreateRequest {
  readonly name: string;
  readonly description?: string;
  readonly category?: string;
  readonly facsCompositionJson?: string;
  readonly contentJson?: string;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string;
  readonly entryId?: string;
  readonly mode?: 'STATIC' | 'DYNAMIC';
  readonly facialRegion?: string;
  readonly emotionContext?: string;
  readonly narrativeContext?: string;
  readonly performanceDescription?: string;
  readonly promptDescription?: string;
}

export interface ExpressionUpdateRequest {
  readonly id: string;
  readonly name?: string;
  readonly description?: string | null;
  readonly category?: string | null;
  readonly facsCompositionJson?: string | null;
  readonly contentJson?: string | null;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
  readonly mode?: 'STATIC' | 'DYNAMIC';
  readonly facialRegion?: string | null;
  readonly emotionContext?: string | null;
  readonly narrativeContext?: string | null;
  readonly performanceDescription?: string | null;
  readonly promptDescription?: string | null;
}

export interface ExpressionDeleteRequest {
  readonly id: string;
}

// FACS Extension Set
export interface FacsExtensionSetListRequest {
  readonly includeArchived?: boolean;
}

export interface FacsExtensionSetListActiveRequest {
  // no parameters
}

export interface FacsExtensionSetGetRequest {
  readonly id: string;
}

export interface FacsExtensionSetGetDefaultRequest {
  // no parameters
}

export interface FacsExtensionSetCreateRequest {
  readonly name: string;
  readonly description?: string;
  readonly isDefault?: number;
  readonly metadata?: string;
}

export interface FacsExtensionSetRenameRequest {
  readonly id: string;
  readonly name: string;
}

export interface FacsExtensionSetUpdateRequest {
  readonly id: string;
  readonly name?: string;
  readonly description?: string | null;
  readonly isDefault?: number;
  readonly metadata?: string | null;
}

export interface FacsExtensionSetArchiveRequest {
  readonly id: string;
}

export interface FacsExtensionSetSetDefaultRequest {
  readonly id: string;
}

export interface FacsExtensionSetGetReferenceCountRequest {
  readonly id: string;
}

export interface FacsExtensionSetDeleteGuardRequest {
  readonly id: string;
}

export interface FacsExtensionSetDeleteRequest {
  readonly id: string;
}

// FACS Extension Item
export interface FacsExtensionItemListRequest {
  readonly extensionSetId: string;
}

export interface FacsExtensionItemGetOverrideItemsRequest {
  readonly extensionSetId: string;
}

export interface FacsExtensionItemGetCustomItemsRequest {
  readonly extensionSetId: string;
}

export interface FacsExtensionItemGetOverrideByAuRequest {
  readonly extensionSetId: string;
  readonly baseAuNumber: string;
}

export interface FacsExtensionItemCreateRequest {
  readonly extensionSetId: string;
  readonly mode: string;
  readonly baseAuNumber?: string;
  readonly customAuNumber?: string;
  readonly name?: string;
  readonly laterality?: string;
  readonly facialRegion?: string;
  readonly intensity?: number;
  readonly description?: string;
  readonly contentJson?: string;
  readonly sortOrder?: number;
  readonly metadata?: string;
}

export interface FacsExtensionItemUpdateRequest {
  readonly id: string;
  readonly mode?: string;
  readonly baseAuNumber?: string | null;
  readonly customAuNumber?: string | null;
  readonly name?: string | null;
  readonly laterality?: string | null;
  readonly facialRegion?: string | null;
  readonly intensity?: number;
  readonly description?: string | null;
  readonly contentJson?: string | null;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
}

export interface FacsExtensionItemDeleteRequest {
  readonly id: string;
}

// Expression AU
export interface ExpressionAuGetCompositionRequest {
  readonly expressionId: string;
}

export interface ExpressionAuSetCompositionRequest {
  readonly expressionId: string;
  readonly aus: readonly {
    readonly auNumber: string;
    readonly intensity: number;
    readonly lateralityOverride?: string;
    readonly weight?: number;
    readonly notes?: string;
  }[];
}

export interface ExpressionAuAddRequest {
  readonly expressionId: string;
  readonly auNumber: string;
  readonly intensity: number;
  readonly lateralityOverride?: string;
  readonly weight?: number;
  readonly notes?: string;
}

export interface ExpressionAuUpdateRequest {
  readonly id: string;
  readonly intensity?: number;
  readonly lateralityOverride?: string | null;
  readonly weight?: number;
  readonly notes?: string | null;
}

export interface ExpressionAuRemoveRequest {
  readonly id: string;
}

// Expression Phase
export interface ExpressionPhaseGetRequest {
  readonly expressionId: string;
}

export interface ExpressionPhaseSetRequest {
  readonly expressionId: string;
  readonly phases: readonly {
    readonly phaseType: string;
    readonly orderIndex: number;
    readonly duration?: number;
    readonly gazeDirectionOverride?: string;
    readonly description?: string;
    readonly metadata?: string;
  }[];
}

export interface ExpressionPhaseAddRequest {
  readonly expressionId: string;
  readonly phaseType: string;
  readonly orderIndex: number;
  readonly duration?: number;
  readonly gazeDirectionOverride?: string;
  readonly description?: string;
  readonly metadata?: string;
}

export interface ExpressionPhaseUpdateRequest {
  readonly id: string;
  readonly duration?: number | null;
  readonly gazeDirectionOverride?: string | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
}

export interface ExpressionPhaseRemoveRequest {
  readonly id: string;
}

// Expression Phase AU
export interface ExpressionPhaseAuGetRequest {
  readonly phaseId: string;
}

export interface ExpressionPhaseAuSetRequest {
  readonly phaseId: string;
  readonly aus: readonly {
    readonly auNumber: string;
    readonly intensity: number;
    readonly lateralityOverride?: string;
    readonly weight?: number;
    readonly notes?: string;
  }[];
}

export interface ExpressionPhaseAuAddRequest {
  readonly phaseId: string;
  readonly auNumber: string;
  readonly intensity: number;
  readonly lateralityOverride?: string;
  readonly weight?: number;
  readonly notes?: string;
}

export interface ExpressionPhaseAuUpdateRequest {
  readonly id: string;
  readonly intensity?: number;
  readonly lateralityOverride?: string | null;
  readonly weight?: number;
  readonly notes?: string | null;
}

export interface ExpressionPhaseAuRemoveRequest {
  readonly id: string;
}

// Expression Asset Reference
export interface ExpressionAssetRefListRequest {
  readonly expressionId: string;
}

export interface ExpressionAssetRefListByRoleRequest {
  readonly expressionId: string;
  readonly role: string;
}

export interface ExpressionAssetRefAddRequest {
  readonly expressionId: string;
  readonly assetId: string;
  readonly role: string;
  readonly notes?: string;
}

export interface ExpressionAssetRefUpdateRequest {
  readonly id: string;
  readonly role?: string;
  readonly notes?: string | null;
}

export interface ExpressionAssetRefRemoveRequest {
  readonly id: string;
}

// Character Expression Reference
export interface CharacterExpressionListRequest {
  readonly characterId: string;
}

export interface CharacterExpressionListByRoleRequest {
  readonly characterId: string;
  readonly role: string;
}

export interface CharacterExpressionGetDefaultRequest {
  readonly characterId: string;
}

export interface CharacterExpressionGetReferenceRequest {
  readonly id: string;
}

export interface CharacterExpressionBindRequest {
  readonly characterId: string;
  readonly expressionId: string;
  readonly referenceRole: string;
  readonly isDefault?: number;
  readonly priority?: number;
  readonly notes?: string;
}

export interface CharacterExpressionUnbindRequest {
  readonly referenceId: string;
}

export interface CharacterExpressionSetDefaultRequest {
  readonly characterId: string;
  readonly referenceId: string;
}

export interface CharacterExpressionUpdateReferenceRequest {
  readonly id: string;
  readonly referenceRole?: string;
  readonly isDefault?: number;
  readonly priority?: number;
  readonly notes?: string | null;
}

export interface CharacterExpressionValidateRequest {
  readonly expressionId: string;
}

export interface CharacterExpressionCountByExpressionRequest {
  readonly expressionId: string;
}

export interface CharacterExpressionCountByCharacterRequest {
  readonly characterId: string;
}

export interface CharacterExpressionListReferencingRequest {
  readonly expressionId: string;
}

export interface CharacterExpressionRefreshSyncRequest {
  readonly referenceId: string;
}

export interface CharacterExpressionGetSnapshotRequest {
  readonly referenceId: string;
}

export interface CharacterExpressionGetCharacterSnapshotsRequest {
  readonly characterId: string;
}

// ExpressionAction
export interface ExpressionActionListRequest {
  readonly limit?: number;
  readonly offset?: number;
}

export interface ExpressionActionGetRequest {
  readonly id: string;
}

export interface ExpressionActionGetByEntryRequest {
  readonly entryId: string;
}

export interface ExpressionActionCreateRequest {
  readonly entryId: string;
  readonly expressionId: string;
  readonly actionId: string;
  readonly relationType: string;
  readonly intensity?: number;
  readonly phaseAlignment?: string;
  readonly phaseOffsetMs?: number;
  readonly emotionContext?: string;
  readonly notes?: string;
}

export interface ExpressionActionCreateWithEntryRequest {
  readonly entry: {
    readonly name: string;
    readonly description?: string;
    readonly category?: string;
    readonly tags?: readonly { readonly tag: string; readonly namespace?: string }[];
    readonly metadata?: string;
    readonly sortOrder?: number;
  };
  readonly expressionAction: {
    readonly expressionId: string;
    readonly actionId: string;
    readonly relationType: string;
    readonly intensity?: number;
    readonly phaseAlignment?: string;
    readonly phaseOffsetMs?: number;
    readonly emotionContext?: string;
    readonly notes?: string;
  };
}

export interface ExpressionActionUpdateRequest {
  readonly id: string;
  readonly relationType?: string;
  readonly intensity?: number;
  readonly phaseAlignment?: string;
  readonly phaseOffsetMs?: number | null;
  readonly emotionContext?: string | null;
  readonly notes?: string | null;
}

export interface ExpressionActionDeleteRequest {
  readonly id: string;
}

export interface ExpressionActionFindByExpressionRequest {
  readonly expressionId: string;
}

export interface ExpressionActionFindByActionRequest {
  readonly actionId: string;
}

export interface ExpressionActionFindByRelationTypeRequest {
  readonly relationType: string;
}

export interface ExpressionActionCountRequest {
  // no parameters
}

export interface ExpressionActionGetContextRequest {
  readonly id: string;
}

export interface ExpressionActionResolveByExpressionRequest {
  readonly expressionId: string;
}

export interface ExpressionActionResolveByActionRequest {
  readonly actionId: string;
}

export interface ExpressionActionIsExpressionReferencedRequest {
  readonly expressionId: string;
}

export interface ExpressionActionIsActionReferencedRequest {
  readonly actionId: string;
}

// Action
export interface ActionListRequest {
  readonly category?: string;
  readonly bodyRegion?: string;
}

export interface ActionGetRequest {
  readonly id: string;
}

export interface ActionCreateRequest {
  readonly name: string;
  readonly description?: string;
  readonly category?: string;
  readonly bodyRegion?: string;
  readonly contentJson?: string;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string;
  readonly entryId?: string;
  readonly mode?: string;
  readonly bodyParts?: readonly string[];
  readonly emotionContext?: string;
  readonly promptDescription?: string;
}

export interface ActionUpdateRequest {
  readonly id: string;
  readonly name?: string;
  readonly description?: string | null;
  readonly category?: string | null;
  readonly bodyRegion?: string | null;
  readonly contentJson?: string | null;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
  readonly mode?: string;
  readonly bodyParts?: readonly string[];
  readonly emotionContext?: string | null;
  readonly promptDescription?: string | null;
}

export interface ActionDeleteRequest {
  readonly id: string;
}

export interface ActionArchiveRequest {
  readonly id: string;
}

export interface ActionFindByModeRequest {
  readonly mode: string;
}

export interface ActionFindByBodyPartRequest {
  readonly bodyPart: string;
}

export interface ActionGetBodyPartsRequest {
  readonly actionId: string;
}

export interface ActionAssetRefAddRequest {
  readonly actionId: string;
  readonly assetId: string;
  readonly role: string;
  readonly notes?: string;
}

export interface ActionAssetRefRemoveRequest {
  readonly referenceId: string;
}

export interface ActionAssetRefListRequest {
  readonly actionId: string;
}

// Action Sequence
export interface ActionSequenceListRequest {}

export interface ActionSequenceGetRequest {
  readonly id: string;
}

export interface ActionSequenceGetByActionIdRequest {
  readonly actionId: string;
}

export interface ActionSequenceHasDataRequest {
  readonly actionId: string;
}

export interface ActionSequenceCreateRequest {
  readonly actionId: string;
  readonly duration?: number;
  readonly description?: string;
  readonly metadata?: string;
}

export interface ActionSequenceUpdateRequest {
  readonly id: string;
  readonly duration?: number;
  readonly description?: string | null;
  readonly metadata?: string | null;
}

export interface ActionSequenceDeleteRequest {
  readonly id: string;
}

// Action Participant
export interface ActionParticipantAddRequest {
  readonly sequenceId: string;
  readonly slotId: string;
  readonly label: string;
  readonly role: string;
  readonly description?: string;
  readonly orderIndex?: number;
  readonly metadata?: string;
}

export interface ActionParticipantUpdateRequest {
  readonly id: string;
  readonly label?: string;
  readonly role?: string;
  readonly description?: string | null;
  readonly orderIndex?: number;
  readonly metadata?: string | null;
}

export interface ActionParticipantUpdateTrackRequest {
  readonly id: string;
  readonly name?: string | null;
  readonly description?: string | null;
  readonly orderIndex?: number;
  readonly metadata?: string | null;
}

export interface ActionParticipantRemoveRequest {
  readonly sequenceId: string;
  readonly slotId: string;
}

export interface ActionParticipantListRequest {
  readonly sequenceId: string;
}

export interface ActionParticipantListTracksRequest {
  readonly sequenceId: string;
}

// Action Phase
export interface ActionPhaseCreateRequest {
  readonly sequenceId: string;
  readonly name: string;
  readonly description?: string;
  readonly orderIndex: number;
  readonly startTime: number;
  readonly endTime: number;
  readonly phaseType?: string;
  readonly metadata?: string;
}

export interface ActionPhaseUpdateRequest {
  readonly id: string;
  readonly name?: string;
  readonly description?: string | null;
  readonly orderIndex?: number;
  readonly startTime?: number;
  readonly endTime?: number;
  readonly phaseType?: string | null;
  readonly metadata?: string | null;
}

export interface ActionPhaseRemoveRequest {
  readonly id: string;
}

export interface ActionPhaseListRequest {
  readonly sequenceId: string;
}

export interface ActionPhaseListByTimeRequest {
  readonly sequenceId: string;
}

// Action Track Phase
export interface ActionTrackPhaseSetRequest {
  readonly trackId: string;
  readonly phaseId: string;
  readonly actionDescription?: string;
  readonly pose?: string;
  readonly movement?: string;
  readonly intensity?: number;
  readonly notes?: string;
  readonly metadata?: string;
}

export interface ActionTrackPhaseGetRequest {
  readonly trackId: string;
  readonly phaseId: string;
}

export interface ActionTrackPhaseListRequest {
  readonly trackId: string;
}

// Action Phase Video Range
export interface ActionPhaseVideoRangeAddRequest {
  readonly phaseId: string;
  readonly assetReferenceId: string;
  readonly sourceStartTime: number;
  readonly sourceEndTime: number;
  readonly notes?: string;
}

export interface ActionPhaseVideoRangeUpdateRequest {
  readonly id: string;
  readonly sourceStartTime?: number;
  readonly sourceEndTime?: number;
  readonly notes?: string | null;
}

export interface ActionPhaseVideoRangeRemoveRequest {
  readonly id: string;
}

export interface ActionPhaseVideoRangeListRequest {
  readonly phaseId: string;
}

// Action Interaction
export interface ActionInteractionCreateRequest {
  readonly sequenceId: string;
  readonly sourceSlotId: string;
  readonly targetSlotId: string;
  readonly interactionType: string;
  readonly time: number;
  readonly targetBodyPart?: string;
  readonly distance?: number;
  readonly facing?: string;
  readonly relativePosition?: string;
  readonly notes?: string;
  readonly metadata?: string;
}

export interface ActionInteractionGetRequest {
  readonly id: string;
}

export interface ActionInteractionListRequest {
  readonly sequenceId: string;
}

export interface ActionInteractionUpdateRequest {
  readonly id: string;
  readonly interactionType?: string;
  readonly time?: number;
  readonly targetBodyPart?: string | null;
  readonly distance?: number | null;
  readonly facing?: string | null;
  readonly relativePosition?: string | null;
  readonly notes?: string | null;
  readonly metadata?: string | null;
}

export interface ActionInteractionDeleteRequest {
  readonly id: string;
}

export interface ActionInteractionCountRequest {
  readonly sequenceId: string;
}

// Dialogue Case
export interface DialogueCaseListRequest {
  readonly category?: string;
}

export interface DialogueCaseGetRequest {
  readonly id: string;
}

export interface DialogueCaseGetByEntryIdRequest {
  readonly entryId: string;
}

export interface DialogueCaseCreateRequest {
  readonly entryId: string;
  readonly sourceType?: string;
  readonly sceneContext?: string;
  readonly dramaticGoal?: string;
  readonly conflict?: string;
  readonly overallRhythm?: string;
  readonly emotionalArc?: string;
  readonly dialogueStrategy?: string;
  readonly performanceAnalysis?: string;
  readonly promptAnalysis?: string;
  readonly metadata?: string;
}

export interface DialogueCaseUpdateRequest {
  readonly id: string;
  readonly sourceType?: string | null;
  readonly sceneContext?: string | null;
  readonly dramaticGoal?: string | null;
  readonly conflict?: string | null;
  readonly overallRhythm?: string | null;
  readonly emotionalArc?: string | null;
  readonly dialogueStrategy?: string | null;
  readonly performanceAnalysis?: string | null;
  readonly promptAnalysis?: string | null;
  readonly metadata?: string | null;
}

export interface DialogueCaseDeleteRequest {
  readonly id: string;
}

// Dialogue Participant Slot
export interface DialogueParticipantSlotAddRequest {
  readonly dialogueCaseId: string;
  readonly slotId: string;
  readonly label: string;
  readonly role: string;
  readonly description?: string;
  readonly metadata?: string;
}

export interface DialogueParticipantSlotGetRequest {
  readonly id: string;
}

export interface DialogueParticipantSlotListRequest {
  readonly dialogueCaseId: string;
}

export interface DialogueParticipantSlotUpdateRequest {
  readonly id: string;
  readonly label?: string;
  readonly role?: string;
  readonly description?: string | null;
  readonly metadata?: string | null;
}

export interface DialogueParticipantSlotRemoveRequest {
  readonly id: string;
}

// Dialogue Turn
export interface DialogueTurnListRequest {
  readonly dialogueCaseId: string;
}

export interface DialogueTurnGetRequest {
  readonly id: string;
}

export interface DialogueTurnCreateRequest {
  readonly dialogueCaseId: string;
  readonly index: number;
  readonly speakerSlotId: string;
  readonly text: string;
  readonly speechSpeed?: number;
  readonly pause?: number;
  readonly emphasis?: string;
  readonly tone?: string;
  readonly subtext?: string;
  readonly intention?: string;
  readonly responseToTurnId?: string;
  readonly actionRef?: string;
  readonly expressionRef?: string;
  readonly gaze?: string;
  readonly breath?: string;
  readonly performanceNote?: string;
  readonly metadata?: string;
}

export interface DialogueTurnUpdateRequest {
  readonly id: string;
  readonly index?: number;
  readonly speakerSlotId?: string;
  readonly text?: string;
  readonly speechSpeed?: number | null;
  readonly pause?: number | null;
  readonly emphasis?: string | null;
  readonly tone?: string | null;
  readonly subtext?: string | null;
  readonly intention?: string | null;
  readonly responseToTurnId?: string | null;
  readonly actionRef?: string | null;
  readonly expressionRef?: string | null;
  readonly gaze?: string | null;
  readonly breath?: string | null;
  readonly performanceNote?: string | null;
  readonly metadata?: string | null;
}

export interface DialogueTurnDeleteRequest {
  readonly id: string;
}

export interface DialogueTurnCountRequest {
  readonly dialogueCaseId: string;
}

export interface DialogueTurnReorderRequest {
  readonly dialogueCaseId: string;
  readonly turnIds: readonly string[];
}

// Dialogue Timeline
export interface DialogueGetTimelineRequest {
  readonly dialogueCaseId: string;
}

// Global Scene Template
export interface GlobalSceneTemplateListRequest {
  readonly locationHint?: string;
}

export interface GlobalSceneTemplateGetRequest {
  readonly id: string;
}

export interface GlobalSceneTemplateCreateRequest {
  readonly name: string;
  readonly description?: string;
  readonly locationHint?: string;
  readonly timeOfDay?: string;
  readonly sceneStructureJson?: string;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string;
}

export interface GlobalSceneTemplateUpdateRequest {
  readonly id: string;
  readonly name?: string;
  readonly description?: string | null;
  readonly locationHint?: string | null;
  readonly timeOfDay?: string | null;
  readonly sceneStructureJson?: string | null;
  readonly isBuiltIn?: number;
  readonly sortOrder?: number;
  readonly metadata?: string | null;
}

export interface GlobalSceneTemplateDeleteRequest {
  readonly id: string;
}

export interface GlobalSceneTemplateCopyToProjectRequest {
  readonly templateId: string;
  readonly projectId: string;
}

// ---- Location Domain Request Types (M08-A) ----

// Location CRUD

/** Request payload for location:list */
export interface LocationListRequest {
  readonly projectId: string;
  readonly includeArchived?: boolean;
  readonly orderBy?: string;
  readonly limit?: number;
  readonly offset?: number;
}

/** Request payload for location:get */
export interface LocationGetRequest {
  readonly id: string;
  readonly projectId: string;
}

/** Request payload for location:create */
export interface LocationCreateRequest {
  readonly projectId: string;
  readonly name: string;
  readonly type?: string;
  readonly indoorOutdoor?: string;
  readonly description?: string | null;
  readonly architectureSummary?: string | null;
  readonly dimensions?: unknown | null;
  readonly scaleMetadata?: unknown | null;
  readonly visualTraits?: readonly unknown[];
  readonly baseEnvironment?: unknown | null;
  readonly coverAssetRef?: unknown | null;
  readonly sortOrder?: number;
}

/** Request payload for location:update */
export interface LocationUpdateRequest {
  readonly id: string;
  readonly projectId: string;
  readonly name?: string;
  readonly type?: string;
  readonly indoorOutdoor?: string;
  readonly description?: string | null;
  readonly architectureSummary?: string | null;
  readonly dimensions?: unknown | null;
  readonly scaleMetadata?: unknown | null;
  readonly visualTraits?: readonly unknown[];
  readonly baseEnvironment?: unknown | null;
  readonly coverAssetRef?: unknown | null;
  readonly archiveStatus?: string;
  readonly sortOrder?: number;
}

/** Request payload for location:delete-guard */
export interface LocationDeleteGuardRequest {
  readonly id: string;
  readonly projectId: string;
}

/** Request payload for location:delete */
export interface LocationDeleteRequest {
  readonly id: string;
  readonly projectId: string;
}

/** Request payload for location:search */
export interface LocationSearchRequest {
  readonly projectId: string;
  readonly query: string;
  readonly includeArchived?: boolean;
  readonly limit?: number;
  readonly offset?: number;
}

// Scene Environment State

/** Request payload for location:environment-state-list */
export interface EnvironmentStateListRequest {
  readonly projectId: string;
  readonly locationId?: string;
}

/** Request payload for location:environment-state-get */
export interface EnvironmentStateGetRequest {
  readonly id: string;
  readonly projectId: string;
}

/** Request payload for location:environment-state-create */
export interface EnvironmentStateCreateRequest {
  readonly projectId: string;
  readonly sceneId: string;
  readonly locationId: string;
  readonly timeOfDay?: string | null;
  readonly weather?: unknown | null;
  readonly season?: string | null;
  readonly rain?: unknown | null;
  readonly snow?: unknown | null;
  readonly fog?: unknown | null;
  readonly smoke?: unknown | null;
  readonly crowdDensity?: number | null;
  readonly temporaryDressing?: string | null;
  readonly temporaryPropCondition?: string | null;
  readonly lightsState?: string | null;
  readonly damageState?: unknown | null;
  readonly fireState?: unknown | null;
  readonly floodState?: unknown | null;
  readonly dustState?: unknown | null;
  readonly name?: string;
  readonly lighting?: string | null;
  readonly atmosphere?: string | null;
  readonly environmentDetailsJson?: string | null;
  readonly metadata?: string | null;
}

/** Request payload for location:environment-state-update */
export interface EnvironmentStateUpdateRequest {
  readonly id: string;
  readonly projectId: string;
  readonly locationId?: string;
  readonly timeOfDay?: string | null;
  readonly weather?: unknown | null;
  readonly season?: string | null;
  readonly rain?: unknown | null;
  readonly snow?: unknown | null;
  readonly fog?: unknown | null;
  readonly smoke?: unknown | null;
  readonly crowdDensity?: number | null;
  readonly temporaryDressing?: string | null;
  readonly temporaryPropCondition?: string | null;
  readonly lightsState?: string | null;
  readonly damageState?: unknown | null;
  readonly fireState?: unknown | null;
  readonly floodState?: unknown | null;
  readonly dustState?: unknown | null;
  readonly name?: string;
  readonly lighting?: string | null;
  readonly atmosphere?: string | null;
  readonly environmentDetailsJson?: string | null;
  readonly metadata?: string | null;
}

/** Request payload for location:environment-state-set-default */
export interface EnvironmentStateSetDefaultRequest {
  readonly id: string;
  readonly projectId: string;
}

/** Request payload for location:environment-state-delete */
export interface EnvironmentStateDeleteRequest {
  readonly id: string;
  readonly projectId: string;
}

// Spatial Anchor

/** Request payload for location:spatial-anchor-list */
export interface SpatialAnchorListRequest {
  readonly projectId: string;
  readonly locationId?: string;
}

/** Request payload for location:spatial-anchor-get */
export interface SpatialAnchorGetRequest {
  readonly id: string;
  readonly projectId: string;
}

/** Request payload for location:spatial-anchor-create */
export interface SpatialAnchorCreateRequest {
  readonly projectId: string;
  readonly locationId: string;
  readonly type: string;
  readonly name: string;
  readonly position?: unknown | null;
  readonly orientation?: unknown | null;
  readonly dimensions?: unknown | null;
  readonly fixed?: boolean;
  readonly assetRef?: string | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}

/** Request payload for location:spatial-anchor-update */
export interface SpatialAnchorUpdateRequest {
  readonly id: string;
  readonly projectId: string;
  readonly type?: string;
  readonly name?: string;
  readonly position?: unknown | null;
  readonly orientation?: unknown | null;
  readonly dimensions?: unknown | null;
  readonly fixed?: boolean;
  readonly assetRef?: string | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}

/** Request payload for location:spatial-anchor-delete */
export interface SpatialAnchorDeleteRequest {
  readonly id: string;
  readonly projectId: string;
}

// Blocking Preset

/** Request payload for location:blocking-preset-list */
export interface BlockingPresetListRequest {
  readonly projectId: string;
  readonly locationId?: string;
}

/** Request payload for location:blocking-preset-get */
export interface BlockingPresetGetRequest {
  readonly id: string;
  readonly projectId: string;
}

/** Request payload for location:blocking-preset-create */
export interface BlockingPresetCreateRequest {
  readonly projectId: string;
  readonly locationId: string;
  readonly name: string;
  readonly description?: string | null;
  readonly participantSlots?: readonly unknown[];
  readonly actorMarks?: readonly unknown[];
  readonly movementPaths?: readonly unknown[];
  readonly actionAxes?: readonly unknown[];
  readonly cameraSetups?: readonly unknown[];
  readonly interactionPoints?: readonly unknown[];
  readonly impactPoints?: readonly unknown[];
  readonly previewData?: Record<string, unknown> | null;
  readonly metadata?: Record<string, unknown> | null;
  readonly isDefault?: boolean;
  readonly sortOrder?: number;
}

/** Request payload for location:blocking-preset-update */
export interface BlockingPresetUpdateRequest {
  readonly id: string;
  readonly projectId: string;
  readonly name?: string;
  readonly description?: string | null;
  readonly participantSlots?: readonly unknown[];
  readonly actorMarks?: readonly unknown[];
  readonly movementPaths?: readonly unknown[];
  readonly actionAxes?: readonly unknown[];
  readonly cameraSetups?: readonly unknown[];
  readonly interactionPoints?: readonly unknown[];
  readonly impactPoints?: readonly unknown[];
  readonly previewData?: Record<string, unknown> | null;
  readonly metadata?: Record<string, unknown> | null;
  readonly isDefault?: boolean;
  readonly sortOrder?: number;
}

/** Request payload for location:blocking-preset-set-default */
export interface BlockingPresetSetDefaultRequest {
  readonly id: string;
  readonly projectId: string;
}

/** Request payload for location:blocking-preset-delete */
export interface BlockingPresetDeleteRequest {
  readonly id: string;
  readonly projectId: string;
}

// Location Context / Detail

/** Request payload for location:get-context */
export interface LocationGetContextRequest {
  readonly sceneId: string;
  readonly projectId: string;
}

/** Request payload for location:get-detail */
export interface LocationGetDetailRequest {
  readonly sceneId: string;
  readonly projectId: string;
}

// Scene Location Binding

/** Request payload for location:scene-bind */
export interface SceneLocationBindRequest {
  readonly sceneId: string;
  readonly projectId: string;
  readonly locationId: string;
}

/** Request payload for location:scene-unbind */
export interface SceneLocationUnbindRequest {
  readonly sceneId: string;
  readonly projectId: string;
}

/** Request payload for location:scene-get-binding */
export interface SceneLocationGetBindingRequest {
  readonly sceneId: string;
  readonly projectId: string;
}

// Location Asset Binding

/** Request payload for location:asset-list */
export interface LocationAssetListRequest {
  readonly locationId: string;
  readonly projectId: string;
}

/** Request payload for location:asset-bind */
export interface LocationAssetBindRequest {
  readonly locationId: string;
  readonly projectId: string;
  readonly assetRef: string;
  readonly role: string;
  readonly notes?: string;
}

/** Request payload for location:asset-unbind */
export interface LocationAssetUnbindRequest {
  readonly referenceId: string;
}

// Global↔Project Binding

/** Request payload for location:global-bind */
export interface LocationGlobalBindRequest {
  readonly globalEntryId: string;
  readonly projectId: string;
}

/** Request payload for location:global-unbind */
export interface LocationGlobalUnbindRequest {
  readonly globalEntryId: string;
  readonly projectId: string;
}

/** Request payload for location:global-copy-to-project */
export interface LocationGlobalCopyToProjectRequest {
  readonly templateId: string;
  readonly projectId: string;
}

/** Request payload for location:global-copy-to-global */
export interface LocationGlobalCopyToGlobalRequest {
  readonly projectId: string;
  readonly locationId: string;
  readonly name: string;
  readonly category?: string;
}

/** Request payload for location:global-list-links */
export interface LocationGlobalListLinksRequest {
  readonly projectId: string;
  readonly locationId?: string;
}

// Global↔Project Binding
export interface DbEntryBindToProjectRequest {
  readonly entryId: string;
  readonly projectId: string;
}

export interface DbEntryUnbindFromProjectRequest {
  readonly entryId: string;
  readonly projectId: string;
}

export interface DbEntryListBindingsRequest {
  readonly entryId: string;
}

export interface DbEntryCheckUpdatesRequest {
  readonly entryId: string;
}

// Version/Source/Compare (M08-A07)
export interface DbEntryGetVersionInfoRequest {
  readonly entryId: string;
  readonly versionNumber?: number;
}

export interface DbEntryGetVersionsRequest {
  readonly entryId: string;
  readonly limit?: number;
  readonly offset?: number;
}

export interface DbEntryGetLatestVersionRequest {
  readonly entryId: string;
}

export interface DbEntryCreateVersionSnapshotRequest {
  readonly entryId: string;
  readonly source?: string;
  readonly metadata?: string;
}

export interface DbEntryGetUpdateStateRequest {
  readonly entryId: string;
}

export interface DbEntryForkRequest {
  readonly entryId: string;
  readonly name?: string;
  readonly description?: string;
}

export interface DbEntryDeleteGuardRequest {
  readonly entryId: string;
}

// ---- Global↔Project Binding Request Types (M08-A08) ----

/** Request payload for dbentry:copy-to-project */
export interface DbEntryCopyToProjectRequest {
  readonly sourceEntryId: string;
  readonly projectId: string;
}

/** Request payload for dbentry:get-binding-state */
export interface DbEntryGetBindingStateRequest {
  readonly sourceEntryId: string;
  readonly projectId: string;
}

/** Request payload for dbentry:refresh-binding-state */
export interface DbEntryRefreshBindingStateRequest {
  readonly sourceEntryId: string;
  readonly projectId: string;
}

/** Request payload for dbentry:compare-binding */
export interface DbEntryCompareBindingRequest {
  readonly sourceEntryId: string;
  readonly projectId: string;
}

/** Request payload for dbentry:fork-binding */
export interface DbEntryForkBindingRequest {
  readonly sourceEntryId: string;
  readonly projectId: string;
  readonly name?: string;
}

/** Request payload for dbentry:update-from-source */
export interface DbEntryUpdateFromSourceRequest {
  readonly sourceEntryId: string;
  readonly projectId: string;
}

/** Request payload for dbentry:save-as-global */
export interface DbEntrySaveAsGlobalRequest {
  readonly entryId: string;
  readonly projectId: string;
  readonly name?: string;
  readonly category?: string;
}

// ---- WorkScope Binding Request Types (M08-A31) ----

/** Request payload for dbentry:workscope-bind */
export interface WorkScopeBindRequest {
  readonly sourceEntryId: string;
  readonly scopeType: string;
  readonly scopeId: string;
  readonly relationshipType?: 'REFERENCE' | 'COPY';
}

/** Request payload for dbentry:workscope-unbind */
export interface WorkScopeUnbindRequest {
  readonly sourceEntryId: string;
  readonly scopeType: string;
  readonly scopeId: string;
}

/** Request payload for dbentry:workscope-copy */
export interface WorkScopeCopyRequest {
  readonly sourceEntryId: string;
  readonly scopeType: string;
  readonly scopeId: string;
}

/** Request payload for dbentry:workscope-get-binding */
export interface WorkScopeGetBindingRequest {
  readonly sourceEntryId: string;
  readonly scopeType: string;
  readonly scopeId: string;
}

/** Request payload for dbentry:workscope-refresh-binding */
export interface WorkScopeRefreshBindingRequest {
  readonly sourceEntryId: string;
  readonly scopeType: string;
  readonly scopeId: string;
}

/** Request payload for dbentry:workscope-compare-binding */
export interface WorkScopeCompareBindingRequest {
  readonly sourceEntryId: string;
  readonly scopeType: string;
  readonly scopeId: string;
}

/** Request payload for dbentry:workscope-fork-binding */
export interface WorkScopeForkBindingRequest {
  readonly sourceEntryId: string;
  readonly scopeType: string;
  readonly scopeId: string;
  readonly forkName?: string;
}

/** Request payload for dbentry:workscope-update-from-source */
export interface WorkScopeUpdateFromSourceRequest {
  readonly sourceEntryId: string;
  readonly scopeType: string;
  readonly scopeId: string;
}

/** Request payload for dbentry:workscope-list-bindings */
export interface WorkScopeListBindingsRequest {
  readonly scopeType: string;
  readonly scopeId: string;
  readonly status?: string;
  readonly relationshipType?: string;
  readonly limit?: number;
  readonly offset?: number;
}

/** Request payload for dbentry:workscope-get-binding-with-source */
export interface WorkScopeGetBindingWithSourceRequest {
  readonly sourceEntryId: string;
  readonly scopeType: string;
  readonly scopeId: string;
}

/** Request payload for dbentry:workscope-get-entry-with-asset-refs */
export interface WorkScopeGetEntryWithAssetRefsRequest {
  readonly entryId: string;
}

/** Request payload for dbentry:workscope-count-active-bindings */
export interface WorkScopeCountActiveBindingsRequest {
  readonly sourceEntryId: string;
}

// ---- Explicit Sync Request Types (M08-A32 PART-1) ----

/** Request payload for dbentry:sync-resolve-status */
export interface SyncResolveStatusRequest {
  readonly sourceEntryId: string;
  readonly scopeType: string;
  readonly scopeId: string;
}

/** Request payload for dbentry:sync-compare */
export interface SyncCompareRequest {
  readonly sourceEntryId: string;
  readonly scopeType: string;
  readonly scopeId: string;
}

/** Request payload for dbentry:sync-execute-decision */
export interface SyncExecuteDecisionRequest {
  readonly sourceEntryId: string;
  readonly scopeType: string;
  readonly scopeId: string;
  readonly decision: string;
  readonly forkName?: string;
}

/** Request payload for dbentry:sync-handle-source-missing */
export interface SyncHandleSourceMissingRequest {
  readonly sourceEntryId: string;
  readonly scopeType: string;
  readonly scopeId: string;
}

/** Request payload for dbentry:sync-batch-resolve-status */
export interface SyncBatchResolveStatusRequest {
  readonly scopeType: string;
  readonly scopeId: string;
}

// ---- Database Import Request Types (M08-A32 PART-2) ----

/** Request payload for dbentry:import-from-archive */
export interface ImportFromArchiveRequest {
  readonly archivePath: string;
  readonly validateSchema?: boolean;
  readonly verifyIntegrity?: boolean;
  readonly verifySignature?: boolean;
  readonly signaturePublicKey?: string;
  readonly createBackup?: boolean;
  readonly backupDir?: string;
}

/** Request payload for dbentry:import-from-staging */
export interface ImportFromStagingRequest {
  readonly stagingDir: string;
  readonly manifest: unknown;
  readonly validateSchema?: boolean;
  readonly verifyIntegrity?: boolean;
  readonly verifySignature?: boolean;
  readonly signaturePublicKey?: string;
  readonly createBackup?: boolean;
  readonly backupDir?: string;
}

/** Request payload for dbentry:import-selective-update */
export interface ImportSelectiveUpdateRequest {
  readonly source: string;
  readonly entryIds?: readonly string[];
  readonly validateSchema?: boolean;
  readonly verifyIntegrity?: boolean;
  readonly createBackup?: boolean;
  readonly backupDir?: string;
}

/** Request payload for dbentry:import-check-schema-compatibility */
export interface ImportCheckSchemaCompatibilityRequest {
  readonly manifest: unknown;
}

/** Request payload for dbentry:import-generate-conflict-plan */
export interface ImportGenerateConflictPlanRequest {
  readonly manifest: unknown;
}

/** Request payload for dbentry:import-verify-integrity */
export interface ImportVerifyIntegrityRequest {
  readonly manifest: unknown;
}

// ---- Delete Guard Request Types (M08-A33) ----

/** Request payload for dbentry:delete-guard-check-entry */
export interface DeleteGuardCheckEntryRequest {
  readonly entryId: string;
}

/** Request payload for dbentry:delete-guard-check-expression */
export interface DeleteGuardCheckExpressionRequest {
  readonly expressionId: string;
}

/** Request payload for dbentry:delete-guard-check-action */
export interface DeleteGuardCheckActionRequest {
  readonly actionId: string;
}

/** Request payload for dbentry:delete-guard-check-facs-extension-set */
export interface DeleteGuardCheckFacsExtensionSetRequest {
  readonly extensionSetId: string;
}

/** Request payload for dbentry:delete-guard-check-dialogue-case */
export interface DeleteGuardCheckDialogueCaseRequest {
  readonly caseId: string;
}

/** Request payload for dbentry:delete-guard-check-scene-template */
export interface DeleteGuardCheckSceneTemplateRequest {
  readonly templateId: string;
}

/** Request payload for dbentry:delete-guard-get-reference-graph */
export interface DeleteGuardGetReferenceGraphRequest {
  readonly targetType: string;
}

// ---- Request Type Map ----

/** Map from IPC channel to its request type */
export interface IpcRequestMap
  extends
    WorldMapIpcRequestMap,
    WorldMapV2IpcRequestMap,
    FilmProductionIpcRequestMap,
    PromptWorkspaceIpcRequestMap,
    ReferenceLibraryIpcRequestMap,
    PortfolioIpcRequestMap,
    WorkflowIpcRequestMap,
    ComfyUiRequestMap,
    ExecutionIpcRequestMap,
    SettingsIpcRequestMap,
    ScreenplayIpcRequestMap,
    CharacterRelationIpcRequestMap,
    StoryProfileIpcRequestMap,
    WorkIpcRequestMap,
    WorkEntryIpcRequestMap,
    WritingIpcRequestMap,
    WorkspaceIpcRequestMap,
    AssetVersionBytesIpcRequestMap,
    LibraryIpcRequestMap {
  'hairuibo:app:get-version': void;

  // Project lifecycle
  'hairuibo:project:create': ProjectCreateRequest;
  'hairuibo:project:open': ProjectOpenRequest;
  'hairuibo:project:close': void;
  'hairuibo:project:switch': ProjectOpenRequest;
  'hairuibo:project:rename': ProjectRenameRequest;
  'hairuibo:project:archive': ProjectArchiveRequest;
  'hairuibo:project:unarchive': ProjectArchiveRequest;
  'hairuibo:project:delete': ProjectDeleteRequest;

  // Project session
  'hairuibo:project:get-current-context': void;
  'hairuibo:project:get-current-project-id': void;

  // Project registry
  'hairuibo:project:list-recent': ProjectListRecentRequest;
  'hairuibo:project:resolve-root': ProjectResolveRootRequest;
  'hairuibo:project:remove-registration': ProjectResolveRootRequest;
  'hairuibo:project:batch-health-check': void;

  // Project health
  'hairuibo:project:health-check': ProjectResolveRootRequest;

  // Project operations
  'hairuibo:project:duplicate': ProjectDuplicateRequest;
  'hairuibo:project:rebind': ProjectRebindRequest;
  'hairuibo:project:relocate': ProjectRelocateRequest;

  // Project backup & restore
  'hairuibo:project:backup': ProjectBackupRequest;
  'hairuibo:project:restore': ProjectRestoreRequest;

  // Project export & import
  'hairuibo:project:export': ProjectExportRequest;
  'hairuibo:project:import': ProjectImportRequest;

  // Secure project entry (Pre-M14 G-02)
  'hairuibo:project:create-with-dialog': ProjectCreateWithDialogRequest;
  'hairuibo:project:list': ProjectListRequest;
  'hairuibo:project:list-works': ProjectListWorksRequest;
  'hairuibo:project:open-by-id': ProjectOpenByIdRequest;
  'hairuibo:project:pick-path': ProjectPickPathRequest;
  // FACS Authoring (AUTHORING-A)
  'hairuibo:dbentry:expression-authoring-load': import('./expression-authoring').ExpressionAuthoringRequestMap['hairuibo:dbentry:expression-authoring-load'];
  'hairuibo:dbentry:expression-authoring-save': import('./expression-authoring').ExpressionAuthoringRequestMap['hairuibo:dbentry:expression-authoring-save'];

  // FACS Knowledge (IMPLEMENT-E)
  'hairuibo:facsknowledge:get-status': import('./facs-knowledge').FacsKnowledgeRequestMap['hairuibo:facsknowledge:get-status'];
  'hairuibo:facsknowledge:search': import('./facs-knowledge').FacsKnowledgeRequestMap['hairuibo:facsknowledge:search'];
  'hairuibo:facsknowledge:get-facial-knowledge': import('./facs-knowledge').FacsKnowledgeRequestMap['hairuibo:facsknowledge:get-facial-knowledge'];
  'hairuibo:facsknowledge:get-anatomy': import('./facs-knowledge').FacsKnowledgeRequestMap['hairuibo:facsknowledge:get-anatomy'];
  'hairuibo:facsknowledge:get-builtin-expression': import('./facs-knowledge').FacsKnowledgeRequestMap['hairuibo:facsknowledge:get-builtin-expression'];
  'hairuibo:facsknowledge:list-builtin-expressions': import('./facs-knowledge').FacsKnowledgeRequestMap['hairuibo:facsknowledge:list-builtin-expressions'];
  'hairuibo:facsknowledge:get-performance-profile': import('./facs-knowledge').FacsKnowledgeRequestMap['hairuibo:facsknowledge:get-performance-profile'];
  'hairuibo:facsknowledge:resolve-performance': import('./facs-knowledge').FacsKnowledgeRequestMap['hairuibo:facsknowledge:resolve-performance'];
  'hairuibo:facsknowledge:get-runtime-capability': import('./facs-knowledge').FacsKnowledgeRequestMap['hairuibo:facsknowledge:get-runtime-capability'];
  'hairuibo:facsknowledge:get-provenance-summary': import('./facs-knowledge').FacsKnowledgeRequestMap['hairuibo:facsknowledge:get-provenance-summary'];

  // Asset CRUD
  'hairuibo:asset:get': AssetGetRequest;
  'hairuibo:asset:read-model': import('./model-asset').AssetReadModelRequest;
  'hairuibo:asset:list': AssetListRequest;
  'hairuibo:asset:update': AssetUpdateRequest;

  // Asset import & replace
  'hairuibo:asset:import': AssetImportRequest;
  'hairuibo:asset:replace': AssetReplaceRequest;

  // Asset version
  'hairuibo:asset:restore-version': AssetRestoreVersionRequest;

  // Asset health & repair
  'hairuibo:asset:get-health': AssetGetHealthRequest;
  'hairuibo:asset:relink': AssetRelinkRequest;

  // Asset delete & recycle
  'hairuibo:asset:recycle': AssetRecycleRequest;
  'hairuibo:asset:restore-from-recycle': AssetRestoreFromRecycleRequest;
  'hairuibo:asset:force-delete': AssetForceDeleteRequest;
  'hairuibo:asset:purge': AssetPurgeRequest;

  // Asset fork
  'hairuibo:asset:fork': AssetForkRequest;

  // Asset reference
  'hairuibo:asset:list-references': AssetListReferencesRequest;
  'hairuibo:asset:attach-reference': AssetAttachReferenceRequest;
  'hairuibo:asset:detach-reference': AssetDetachReferenceRequest;

  // Asset tag
  'hairuibo:asset:list-tags': AssetListTagsRequest;
  'hairuibo:asset:add-tag': AssetAddTagRequest;
  'hairuibo:asset:remove-tag': AssetRemoveTagRequest;

  // Asset temporary
  'hairuibo:asset:create-temporary': AssetCreateTemporaryRequest;
  'hairuibo:asset:promote-temporary': AssetPromoteTemporaryRequest;
  'hairuibo:asset:cleanup-expired': AssetCleanupExpiredRequest;

  // Asset provenance
  'hairuibo:asset:get-provenance': AssetGetProvenanceRequest;

  // Asset link
  'hairuibo:asset:create-link': AssetCreateLinkRequest;
  'hairuibo:asset:update-link': AssetUpdateLinkRequest;
  'hairuibo:asset:disconnect-link': AssetDisconnectLinkRequest;
  'hairuibo:asset:list-links': AssetListLinksRequest;

  // Character Collection
  'hairuibo:character:collection-list': CharacterCollectionListRequest;
  'hairuibo:character:collection-get': CharacterCollectionGetRequest;
  'hairuibo:character:collection-create': CharacterCollectionCreateRequest;
  'hairuibo:character:collection-update': CharacterCollectionUpdateRequest;
  'hairuibo:character:collection-delete': CharacterCollectionDeleteRequest;

  // Character CRUD + lifecycle
  'hairuibo:character:list': CharacterListRequest;
  'hairuibo:character:list-by-project': CharacterListRequest;
  'hairuibo:character:get': CharacterGetRequest;
  'hairuibo:character:get-with-states': CharacterGetRequest;
  'hairuibo:character:create': CharacterCreateRequest;
  'hairuibo:character:update': CharacterUpdateRequest;
  'hairuibo:character:rename': CharacterRenameRequest;
  'hairuibo:character:move': CharacterMoveRequest;
  'hairuibo:character:archive': CharacterArchiveRequest;
  'hairuibo:character:restore': CharacterArchiveRequest;
  'hairuibo:character:copy': CharacterCopyRequest;
  'hairuibo:character:ip-transfer': CharacterIpTransferRequest;
  'hairuibo:character:ip-sync-appearance': CharacterIpSyncAppearanceRequest;
  'hairuibo:character:ip-copy-look-across-works': CharacterIpCopyLookAcrossWorksRequest;
  'hairuibo:character:ip-cross-project-appearances': CharacterIpCrossProjectAppearancesRequest;
  'hairuibo:character:look-reuse-options': CharacterLookReuseTargetRequest;
  'hairuibo:character:look-reuse': CharacterLookReuseRequest;
  'hairuibo:character:delete-guard': CharacterDeleteGuardRequest;
  'hairuibo:character:delete': CharacterDeleteRequest;
  'hairuibo:character:search': CharacterSearchRequest;
  'hairuibo:character:list-archived': CharacterListRequest;

  // Character State
  'hairuibo:character:state-list': CharacterStateListRequest;
  'hairuibo:character:state-get': CharacterStateGetRequest;
  'hairuibo:character:state-create': CharacterStateCreateRequest;
  'hairuibo:character:state-update': CharacterStateUpdateRequest;
  'hairuibo:character:state-copy': CharacterStateCopyRequest;
  'hairuibo:character:state-set-default': CharacterStateSetDefaultRequest;
  'hairuibo:character:state-delete-guard': CharacterStateDeleteGuardRequest;
  'hairuibo:character:state-delete': CharacterStateDeleteRequest;
  'hairuibo:character:effective-profile': CharacterEffectiveProfileRequest;

  // Character Portrait / Voice
  'hairuibo:character:resolve-portrait': CharacterResolveAssetRequest;
  'hairuibo:character:resolve-face-closeup': CharacterResolveAssetRequest;
  'hairuibo:character:resolve-voice': CharacterResolveAssetRequest;

  // Character Timeline
  'hairuibo:character:timeline-list': CharacterTimelineListRequest;
  'hairuibo:character:timeline-get': CharacterTimelineGetRequest;
  'hairuibo:character:timeline-create': CharacterTimelineCreateRequest;
  'hairuibo:character:timeline-update': CharacterTimelineUpdateRequest;
  'hairuibo:character:timeline-delete': CharacterTimelineDeleteRequest;
  'hairuibo:character:timeline-add-participant': CharacterTimelineAddParticipantRequest;
  'hairuibo:character:timeline-remove-participant': CharacterTimelineRemoveParticipantRequest;
  'hairuibo:character:timeline-reorder': CharacterTimelineReorderRequest;

  // Character Asset binding
  'hairuibo:character:query-character-references': CharacterQueryReferencesRequest;
  'hairuibo:character:query-state-references': CharacterStateQueryReferencesRequest;

  // Character AI Proposal
  'hairuibo:character:ai-proposal-request': CharacterAIProposalRequest;
  'hairuibo:character:ai-proposal-apply': CharacterAIProposalApplyRequest;
  'hairuibo:character:ai-proposal-reject': CharacterAIProposalRejectRequest;

  // Story CRUD
  'hairuibo:story:story-list': StoryListRequest;
  'hairuibo:story:story-get': StoryGetRequest;
  'hairuibo:story:story-create': StoryCreateRequest;
  'hairuibo:story:story-update': StoryUpdateRequest;
  'hairuibo:story:story-delete': StoryDeleteRequest;
  'hairuibo:story:story-delete-guard': StoryDeleteGuardRequest;

  // Story Act CRUD
  'hairuibo:story:act-list': StoryActListRequest;
  'hairuibo:story:act-get': StoryActGetRequest;
  'hairuibo:story:act-create': StoryActCreateRequest;
  'hairuibo:story:act-update': StoryActUpdateRequest;
  'hairuibo:story:act-delete': StoryActDeleteRequest;
  'hairuibo:story:act-impact': StoryActImpactRequest;

  // Story Sequence CRUD
  'hairuibo:story:sequence-list': StorySequenceListRequest;
  'hairuibo:story:sequence-get': StorySequenceGetRequest;
  'hairuibo:story:sequence-create': StorySequenceCreateRequest;
  'hairuibo:story:sequence-update': StorySequenceUpdateRequest;
  'hairuibo:story:sequence-delete': StorySequenceDeleteRequest;

  // Story Scene CRUD
  'hairuibo:story:scene-list': StorySceneListRequest;
  'hairuibo:story:scene-get': StorySceneGetRequest;
  'hairuibo:story:scene-create': StorySceneCreateRequest;
  'hairuibo:story:scene-update': StorySceneUpdateRequest;
  'hairuibo:story:scene-delete': StorySceneDeleteRequest;

  // Story Beat CRUD
  'hairuibo:story:beat-list': StoryBeatListRequest;
  'hairuibo:story:beat-get': StoryBeatGetRequest;
  'hairuibo:story:beat-create': StoryBeatCreateRequest;
  'hairuibo:story:beat-update': StoryBeatUpdateRequest;
  'hairuibo:story:beat-delete': StoryBeatDeleteRequest;

  // Scene Character Reference
  'hairuibo:story:scene-character-list': StorySceneCharacterListRequest;
  'hairuibo:story:scene-character-add': StorySceneCharacterAddRequest;
  'hairuibo:story:scene-character-update': StorySceneCharacterUpdateRequest;
  'hairuibo:story:scene-character-remove': StorySceneCharacterRemoveRequest;

  // Scene Asset Binding
  'hairuibo:story:scene-asset-list': StorySceneAssetListRequest;
  'hairuibo:story:scene-asset-bind': StorySceneAssetBindRequest;
  'hairuibo:story:scene-asset-unbind': StorySceneAssetUnbindRequest;

  // Database Entry CRUD
  'hairuibo:dbentry:list': DbEntryListRequest;
  'hairuibo:dbentry:get': DbEntryGetRequest;
  'hairuibo:dbentry:get-by-name': DbEntryGetByNameRequest;
  'hairuibo:dbentry:create': DbEntryCreateRequest;
  'hairuibo:dbentry:update': DbEntryUpdateRequest;
  'hairuibo:dbentry:delete': DbEntryDeleteRequest;
  'hairuibo:dbentry:search': DbEntrySearchRequest;
  'hairuibo:dbentry:compare': DbEntryCompareRequest;

  // Database Entry Tag
  'hairuibo:dbentry:list-tags': DbEntryListTagsRequest;
  'hairuibo:dbentry:add-tag': DbEntryAddTagRequest;
  'hairuibo:dbentry:remove-tag': DbEntryRemoveTagRequest;
  'hairuibo:dbentry:replace-tags': DbEntryReplaceTagsRequest;

  // FACS Unit
  'hairuibo:dbentry:facs-unit-list': FacsUnitListRequest;
  'hairuibo:dbentry:facs-unit-get': FacsUnitGetRequest;
  'hairuibo:dbentry:facs-unit-get-by-au-number': FacsUnitGetByAuNumberRequest;
  'hairuibo:dbentry:facs-unit-create': FacsUnitCreateRequest;
  'hairuibo:dbentry:facs-unit-update': FacsUnitUpdateRequest;
  'hairuibo:dbentry:facs-unit-delete': FacsUnitDeleteRequest;

  // FACS Extension
  'hairuibo:dbentry:facs-extension-list': FacsExtensionListRequest;
  'hairuibo:dbentry:facs-extension-get': FacsExtensionGetRequest;
  'hairuibo:dbentry:facs-extension-create': FacsExtensionCreateRequest;
  'hairuibo:dbentry:facs-extension-update': FacsExtensionUpdateRequest;
  'hairuibo:dbentry:facs-extension-delete': FacsExtensionDeleteRequest;

  // Expression
  'hairuibo:dbentry:expression-list': ExpressionListRequest;
  'hairuibo:dbentry:expression-get': ExpressionGetRequest;
  'hairuibo:dbentry:expression-create': ExpressionCreateRequest;
  'hairuibo:dbentry:expression-update': ExpressionUpdateRequest;
  'hairuibo:dbentry:expression-delete': ExpressionDeleteRequest;

  // FACS Extension Set
  'hairuibo:dbentry:facs-extension-set-list': FacsExtensionSetListRequest;
  'hairuibo:dbentry:facs-extension-set-list-active': FacsExtensionSetListActiveRequest;
  'hairuibo:dbentry:facs-extension-set-get': FacsExtensionSetGetRequest;
  'hairuibo:dbentry:facs-extension-set-get-default': FacsExtensionSetGetDefaultRequest;
  'hairuibo:dbentry:facs-extension-set-create': FacsExtensionSetCreateRequest;
  'hairuibo:dbentry:facs-extension-set-rename': FacsExtensionSetRenameRequest;
  'hairuibo:dbentry:facs-extension-set-update': FacsExtensionSetUpdateRequest;
  'hairuibo:dbentry:facs-extension-set-archive': FacsExtensionSetArchiveRequest;
  'hairuibo:dbentry:facs-extension-set-set-default': FacsExtensionSetSetDefaultRequest;
  'hairuibo:dbentry:facs-extension-set-get-reference-count': FacsExtensionSetGetReferenceCountRequest;
  'hairuibo:dbentry:facs-extension-set-delete-guard': FacsExtensionSetDeleteGuardRequest;
  'hairuibo:dbentry:facs-extension-set-delete': FacsExtensionSetDeleteRequest;

  // FACS Extension Item
  'hairuibo:dbentry:facs-extension-item-list': FacsExtensionItemListRequest;
  'hairuibo:dbentry:facs-extension-item-get-override-items': FacsExtensionItemGetOverrideItemsRequest;
  'hairuibo:dbentry:facs-extension-item-get-custom-items': FacsExtensionItemGetCustomItemsRequest;
  'hairuibo:dbentry:facs-extension-item-get-override-by-au': FacsExtensionItemGetOverrideByAuRequest;
  'hairuibo:dbentry:facs-extension-item-create': FacsExtensionItemCreateRequest;
  'hairuibo:dbentry:facs-extension-item-update': FacsExtensionItemUpdateRequest;
  'hairuibo:dbentry:facs-extension-item-delete': FacsExtensionItemDeleteRequest;

  // Expression AU
  'hairuibo:dbentry:expression-au-get-composition': ExpressionAuGetCompositionRequest;
  'hairuibo:dbentry:expression-au-set-composition': ExpressionAuSetCompositionRequest;
  'hairuibo:dbentry:expression-au-add': ExpressionAuAddRequest;
  'hairuibo:dbentry:expression-au-update': ExpressionAuUpdateRequest;
  'hairuibo:dbentry:expression-au-remove': ExpressionAuRemoveRequest;

  // Expression Phase
  'hairuibo:dbentry:expression-phase-get': ExpressionPhaseGetRequest;
  'hairuibo:dbentry:expression-phase-set': ExpressionPhaseSetRequest;
  'hairuibo:dbentry:expression-phase-add': ExpressionPhaseAddRequest;
  'hairuibo:dbentry:expression-phase-update': ExpressionPhaseUpdateRequest;
  'hairuibo:dbentry:expression-phase-remove': ExpressionPhaseRemoveRequest;

  // Expression Phase AU
  'hairuibo:dbentry:expression-phase-au-get': ExpressionPhaseAuGetRequest;
  'hairuibo:dbentry:expression-phase-au-set': ExpressionPhaseAuSetRequest;
  'hairuibo:dbentry:expression-phase-au-add': ExpressionPhaseAuAddRequest;
  'hairuibo:dbentry:expression-phase-au-update': ExpressionPhaseAuUpdateRequest;
  'hairuibo:dbentry:expression-phase-au-remove': ExpressionPhaseAuRemoveRequest;

  // Expression Asset Reference
  'hairuibo:dbentry:expression-asset-ref-list': ExpressionAssetRefListRequest;
  'hairuibo:dbentry:expression-asset-ref-list-by-role': ExpressionAssetRefListByRoleRequest;
  'hairuibo:dbentry:expression-asset-ref-add': ExpressionAssetRefAddRequest;
  'hairuibo:dbentry:expression-asset-ref-update': ExpressionAssetRefUpdateRequest;
  'hairuibo:dbentry:expression-asset-ref-remove': ExpressionAssetRefRemoveRequest;

  // Character Expression Reference
  'hairuibo:dbentry:character-expression-list': CharacterExpressionListRequest;
  'hairuibo:dbentry:character-expression-list-by-role': CharacterExpressionListByRoleRequest;
  'hairuibo:dbentry:character-expression-get-default': CharacterExpressionGetDefaultRequest;
  'hairuibo:dbentry:character-expression-get-reference': CharacterExpressionGetReferenceRequest;
  'hairuibo:dbentry:character-expression-bind': CharacterExpressionBindRequest;
  'hairuibo:dbentry:character-expression-unbind': CharacterExpressionUnbindRequest;
  'hairuibo:dbentry:character-expression-set-default': CharacterExpressionSetDefaultRequest;
  'hairuibo:dbentry:character-expression-update-reference': CharacterExpressionUpdateReferenceRequest;
  'hairuibo:dbentry:character-expression-validate': CharacterExpressionValidateRequest;
  'hairuibo:dbentry:character-expression-count-by-expression': CharacterExpressionCountByExpressionRequest;
  'hairuibo:dbentry:character-expression-count-by-character': CharacterExpressionCountByCharacterRequest;
  'hairuibo:dbentry:character-expression-list-referencing': CharacterExpressionListReferencingRequest;
  'hairuibo:dbentry:character-expression-refresh-sync': CharacterExpressionRefreshSyncRequest;
  'hairuibo:dbentry:character-expression-get-snapshot': CharacterExpressionGetSnapshotRequest;
  'hairuibo:dbentry:character-expression-get-character-snapshots': CharacterExpressionGetCharacterSnapshotsRequest;

  // ExpressionAction
  'hairuibo:dbentry:expression-action-list': ExpressionActionListRequest;
  'hairuibo:dbentry:expression-action-get': ExpressionActionGetRequest;
  'hairuibo:dbentry:expression-action-get-by-entry': ExpressionActionGetByEntryRequest;
  'hairuibo:dbentry:expression-action-create': ExpressionActionCreateRequest;
  'hairuibo:dbentry:expression-action-create-with-entry': ExpressionActionCreateWithEntryRequest;
  'hairuibo:dbentry:expression-action-update': ExpressionActionUpdateRequest;
  'hairuibo:dbentry:expression-action-delete': ExpressionActionDeleteRequest;
  'hairuibo:dbentry:expression-action-find-by-expression': ExpressionActionFindByExpressionRequest;
  'hairuibo:dbentry:expression-action-find-by-action': ExpressionActionFindByActionRequest;
  'hairuibo:dbentry:expression-action-find-by-relation-type': ExpressionActionFindByRelationTypeRequest;
  'hairuibo:dbentry:expression-action-count': ExpressionActionCountRequest;
  'hairuibo:dbentry:expression-action-get-context': ExpressionActionGetContextRequest;
  'hairuibo:dbentry:expression-action-resolve-by-expression': ExpressionActionResolveByExpressionRequest;
  'hairuibo:dbentry:expression-action-resolve-by-action': ExpressionActionResolveByActionRequest;
  'hairuibo:dbentry:expression-action-is-expression-referenced': ExpressionActionIsExpressionReferencedRequest;
  'hairuibo:dbentry:expression-action-is-action-referenced': ExpressionActionIsActionReferencedRequest;

  // Action
  'hairuibo:dbentry:action-list': ActionListRequest;
  'hairuibo:dbentry:action-get': ActionGetRequest;
  'hairuibo:dbentry:action-create': ActionCreateRequest;
  'hairuibo:dbentry:action-update': ActionUpdateRequest;
  'hairuibo:dbentry:action-delete': ActionDeleteRequest;
  'hairuibo:dbentry:action-archive': ActionArchiveRequest;
  'hairuibo:dbentry:action-find-by-mode': ActionFindByModeRequest;
  'hairuibo:dbentry:action-find-by-body-part': ActionFindByBodyPartRequest;
  'hairuibo:dbentry:action-get-body-parts': ActionGetBodyPartsRequest;
  'hairuibo:dbentry:action-asset-ref-add': ActionAssetRefAddRequest;
  'hairuibo:dbentry:action-asset-ref-remove': ActionAssetRefRemoveRequest;
  'hairuibo:dbentry:action-asset-ref-list': ActionAssetRefListRequest;

  // Action Sequence
  'hairuibo:dbentry:action-sequence-list': ActionSequenceListRequest;
  'hairuibo:dbentry:action-sequence-get': ActionSequenceGetRequest;
  'hairuibo:dbentry:action-sequence-get-by-action-id': ActionSequenceGetByActionIdRequest;
  'hairuibo:dbentry:action-sequence-has-data': ActionSequenceHasDataRequest;
  'hairuibo:dbentry:action-sequence-create': ActionSequenceCreateRequest;
  'hairuibo:dbentry:action-sequence-update': ActionSequenceUpdateRequest;
  'hairuibo:dbentry:action-sequence-delete': ActionSequenceDeleteRequest;

  // Action Participant
  'hairuibo:dbentry:action-participant-add': ActionParticipantAddRequest;
  'hairuibo:dbentry:action-participant-update': ActionParticipantUpdateRequest;
  'hairuibo:dbentry:action-participant-update-track': ActionParticipantUpdateTrackRequest;
  'hairuibo:dbentry:action-participant-remove': ActionParticipantRemoveRequest;
  'hairuibo:dbentry:action-participant-list': ActionParticipantListRequest;
  'hairuibo:dbentry:action-participant-list-tracks': ActionParticipantListTracksRequest;

  // Action Phase
  'hairuibo:dbentry:action-phase-create': ActionPhaseCreateRequest;
  'hairuibo:dbentry:action-phase-update': ActionPhaseUpdateRequest;
  'hairuibo:dbentry:action-phase-remove': ActionPhaseRemoveRequest;
  'hairuibo:dbentry:action-phase-list': ActionPhaseListRequest;
  'hairuibo:dbentry:action-phase-list-by-time': ActionPhaseListByTimeRequest;

  // Action Track Phase
  'hairuibo:dbentry:action-track-phase-set': ActionTrackPhaseSetRequest;
  'hairuibo:dbentry:action-track-phase-get': ActionTrackPhaseGetRequest;
  'hairuibo:dbentry:action-track-phase-list': ActionTrackPhaseListRequest;

  // Action Phase Video Range
  'hairuibo:dbentry:action-phase-video-range-add': ActionPhaseVideoRangeAddRequest;
  'hairuibo:dbentry:action-phase-video-range-update': ActionPhaseVideoRangeUpdateRequest;
  'hairuibo:dbentry:action-phase-video-range-remove': ActionPhaseVideoRangeRemoveRequest;
  'hairuibo:dbentry:action-phase-video-range-list': ActionPhaseVideoRangeListRequest;

  // Action Interaction
  'hairuibo:dbentry:action-interaction-create': ActionInteractionCreateRequest;
  'hairuibo:dbentry:action-interaction-get': ActionInteractionGetRequest;
  'hairuibo:dbentry:action-interaction-list': ActionInteractionListRequest;
  'hairuibo:dbentry:action-interaction-update': ActionInteractionUpdateRequest;
  'hairuibo:dbentry:action-interaction-delete': ActionInteractionDeleteRequest;
  'hairuibo:dbentry:action-interaction-count': ActionInteractionCountRequest;

  // Dialogue Case
  'hairuibo:dbentry:dialogue-case-list': DialogueCaseListRequest;
  'hairuibo:dbentry:dialogue-case-get': DialogueCaseGetRequest;
  'hairuibo:dbentry:dialogue-case-get-by-entry-id': DialogueCaseGetByEntryIdRequest;
  'hairuibo:dbentry:dialogue-case-create': DialogueCaseCreateRequest;
  'hairuibo:dbentry:dialogue-case-update': DialogueCaseUpdateRequest;
  'hairuibo:dbentry:dialogue-case-delete': DialogueCaseDeleteRequest;

  // Dialogue Participant Slot
  'hairuibo:dbentry:dialogue-participant-slot-add': DialogueParticipantSlotAddRequest;
  'hairuibo:dbentry:dialogue-participant-slot-get': DialogueParticipantSlotGetRequest;
  'hairuibo:dbentry:dialogue-participant-slot-list': DialogueParticipantSlotListRequest;
  'hairuibo:dbentry:dialogue-participant-slot-update': DialogueParticipantSlotUpdateRequest;
  'hairuibo:dbentry:dialogue-participant-slot-remove': DialogueParticipantSlotRemoveRequest;

  // Dialogue Turn
  'hairuibo:dbentry:dialogue-turn-list': DialogueTurnListRequest;
  'hairuibo:dbentry:dialogue-turn-get': DialogueTurnGetRequest;
  'hairuibo:dbentry:dialogue-turn-create': DialogueTurnCreateRequest;
  'hairuibo:dbentry:dialogue-turn-update': DialogueTurnUpdateRequest;
  'hairuibo:dbentry:dialogue-turn-delete': DialogueTurnDeleteRequest;
  'hairuibo:dbentry:dialogue-turn-count': DialogueTurnCountRequest;
  'hairuibo:dbentry:dialogue-turn-reorder': DialogueTurnReorderRequest;

  // Dialogue Timeline
  'hairuibo:dbentry:dialogue-get-timeline': DialogueGetTimelineRequest;

  // Location CRUD
  'hairuibo:location:list': LocationListRequest;
  'hairuibo:location:get': LocationGetRequest;
  'hairuibo:location:create': LocationCreateRequest;
  'hairuibo:location:update': LocationUpdateRequest;
  'hairuibo:location:delete-guard': LocationDeleteGuardRequest;
  'hairuibo:location:delete': LocationDeleteRequest;
  'hairuibo:location:search': LocationSearchRequest;

  // Scene Environment State
  'hairuibo:location:environment-state-list': EnvironmentStateListRequest;
  'hairuibo:location:environment-state-get': EnvironmentStateGetRequest;
  'hairuibo:location:environment-state-create': EnvironmentStateCreateRequest;
  'hairuibo:location:environment-state-update': EnvironmentStateUpdateRequest;
  'hairuibo:location:environment-state-set-default': EnvironmentStateSetDefaultRequest;
  'hairuibo:location:environment-state-delete': EnvironmentStateDeleteRequest;

  // Spatial Anchor
  'hairuibo:location:spatial-anchor-list': SpatialAnchorListRequest;
  'hairuibo:location:spatial-anchor-get': SpatialAnchorGetRequest;
  'hairuibo:location:spatial-anchor-create': SpatialAnchorCreateRequest;
  'hairuibo:location:spatial-anchor-update': SpatialAnchorUpdateRequest;
  'hairuibo:location:spatial-anchor-delete': SpatialAnchorDeleteRequest;

  // Blocking Preset
  'hairuibo:location:blocking-preset-list': BlockingPresetListRequest;
  'hairuibo:location:blocking-preset-get': BlockingPresetGetRequest;
  'hairuibo:location:blocking-preset-create': BlockingPresetCreateRequest;
  'hairuibo:location:blocking-preset-update': BlockingPresetUpdateRequest;
  'hairuibo:location:blocking-preset-set-default': BlockingPresetSetDefaultRequest;
  'hairuibo:location:blocking-preset-delete': BlockingPresetDeleteRequest;

  // Location Context / Detail
  'hairuibo:location:get-context': LocationGetContextRequest;
  'hairuibo:location:get-detail': LocationGetDetailRequest;

  // Scene Location Binding
  'hairuibo:location:scene-bind': SceneLocationBindRequest;
  'hairuibo:location:scene-unbind': SceneLocationUnbindRequest;
  'hairuibo:location:scene-get-binding': SceneLocationGetBindingRequest;

  // Location Asset Binding
  'hairuibo:location:asset-list': LocationAssetListRequest;
  'hairuibo:location:asset-bind': LocationAssetBindRequest;
  'hairuibo:location:asset-unbind': LocationAssetUnbindRequest;

  // Location Global↔Project Binding
  'hairuibo:location:global-bind': LocationGlobalBindRequest;
  'hairuibo:location:global-unbind': LocationGlobalUnbindRequest;
  'hairuibo:location:global-copy-to-project': LocationGlobalCopyToProjectRequest;
  'hairuibo:location:global-copy-to-global': LocationGlobalCopyToGlobalRequest;
  'hairuibo:location:global-list-links': LocationGlobalListLinksRequest;

  // Global Scene Template
  'hairuibo:dbentry:scene-template-list': GlobalSceneTemplateListRequest;
  'hairuibo:dbentry:scene-template-get': GlobalSceneTemplateGetRequest;
  'hairuibo:dbentry:scene-template-create': GlobalSceneTemplateCreateRequest;
  'hairuibo:dbentry:scene-template-update': GlobalSceneTemplateUpdateRequest;
  'hairuibo:dbentry:scene-template-delete': GlobalSceneTemplateDeleteRequest;
  'hairuibo:dbentry:scene-template-copy-to-project': GlobalSceneTemplateCopyToProjectRequest;

  // Global↔Project Binding
  'hairuibo:dbentry:bind-to-project': DbEntryBindToProjectRequest;
  'hairuibo:dbentry:unbind-from-project': DbEntryUnbindFromProjectRequest;
  'hairuibo:dbentry:list-bindings': DbEntryListBindingsRequest;
  'hairuibo:dbentry:check-updates': DbEntryCheckUpdatesRequest;

  // Version/Source/Compare (M08-A07)
  'hairuibo:dbentry:get-version-info': DbEntryGetVersionInfoRequest;
  'hairuibo:dbentry:get-versions': DbEntryGetVersionsRequest;
  'hairuibo:dbentry:get-latest-version': DbEntryGetLatestVersionRequest;
  'hairuibo:dbentry:create-version-snapshot': DbEntryCreateVersionSnapshotRequest;
  'hairuibo:dbentry:get-update-state': DbEntryGetUpdateStateRequest;
  'hairuibo:dbentry:fork': DbEntryForkRequest;
  'hairuibo:dbentry:delete-guard': DbEntryDeleteGuardRequest;

  // Global↔Project Binding (M08-A08)
  'hairuibo:dbentry:copy-to-project': DbEntryCopyToProjectRequest;
  'hairuibo:dbentry:get-binding-state': DbEntryGetBindingStateRequest;
  'hairuibo:dbentry:refresh-binding-state': DbEntryRefreshBindingStateRequest;
  'hairuibo:dbentry:compare-binding': DbEntryCompareBindingRequest;
  'hairuibo:dbentry:fork-binding': DbEntryForkBindingRequest;
  'hairuibo:dbentry:update-from-source': DbEntryUpdateFromSourceRequest;
  'hairuibo:dbentry:save-as-global': DbEntrySaveAsGlobalRequest;

  // WorkScope Binding (M08-A31)
  'hairuibo:dbentry:workscope-bind': WorkScopeBindRequest;
  'hairuibo:dbentry:workscope-unbind': WorkScopeUnbindRequest;
  'hairuibo:dbentry:workscope-copy': WorkScopeCopyRequest;
  'hairuibo:dbentry:workscope-get-binding': WorkScopeGetBindingRequest;
  'hairuibo:dbentry:workscope-refresh-binding': WorkScopeRefreshBindingRequest;
  'hairuibo:dbentry:workscope-compare-binding': WorkScopeCompareBindingRequest;
  'hairuibo:dbentry:workscope-fork-binding': WorkScopeForkBindingRequest;
  'hairuibo:dbentry:workscope-update-from-source': WorkScopeUpdateFromSourceRequest;
  'hairuibo:dbentry:workscope-list-bindings': WorkScopeListBindingsRequest;
  'hairuibo:dbentry:workscope-get-binding-with-source': WorkScopeGetBindingWithSourceRequest;
  'hairuibo:dbentry:workscope-get-entry-with-asset-refs': WorkScopeGetEntryWithAssetRefsRequest;
  'hairuibo:dbentry:workscope-count-active-bindings': WorkScopeCountActiveBindingsRequest;

  // Explicit Sync (M08-A32 PART-1)
  'hairuibo:dbentry:sync-resolve-status': SyncResolveStatusRequest;
  'hairuibo:dbentry:sync-compare': SyncCompareRequest;
  'hairuibo:dbentry:sync-execute-decision': SyncExecuteDecisionRequest;
  'hairuibo:dbentry:sync-handle-source-missing': SyncHandleSourceMissingRequest;
  'hairuibo:dbentry:sync-batch-resolve-status': SyncBatchResolveStatusRequest;

  // Database Import (M08-A32 PART-2)
  'hairuibo:dbentry:import-from-archive': ImportFromArchiveRequest;
  'hairuibo:dbentry:import-from-staging': ImportFromStagingRequest;
  'hairuibo:dbentry:import-selective-update': ImportSelectiveUpdateRequest;
  'hairuibo:dbentry:import-check-schema-compatibility': ImportCheckSchemaCompatibilityRequest;
  'hairuibo:dbentry:import-generate-conflict-plan': ImportGenerateConflictPlanRequest;
  'hairuibo:dbentry:import-verify-integrity': ImportVerifyIntegrityRequest;

  // Delete Guard (M08-A33)
  'hairuibo:dbentry:delete-guard-check-entry': DeleteGuardCheckEntryRequest;
  'hairuibo:dbentry:delete-guard-check-expression': DeleteGuardCheckExpressionRequest;
  'hairuibo:dbentry:delete-guard-check-action': DeleteGuardCheckActionRequest;
  'hairuibo:dbentry:delete-guard-check-facs-extension-set': DeleteGuardCheckFacsExtensionSetRequest;
  'hairuibo:dbentry:delete-guard-check-dialogue-case': DeleteGuardCheckDialogueCaseRequest;
  'hairuibo:dbentry:delete-guard-check-scene-template': DeleteGuardCheckSceneTemplateRequest;
  'hairuibo:dbentry:delete-guard-get-reference-graph': DeleteGuardGetReferenceGraphRequest;
}

/** Extract request type for a given channel */
export type IpcRequest<T extends IpcChannel> = T extends keyof IpcRequestMap
  ? IpcRequestMap[T]
  : never;
