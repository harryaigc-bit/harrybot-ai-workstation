/**
 * IPC Response Types
 *
 * Typed response payloads for each IPC channel.
 * All responses are wrapped in a Result type for error handling.
 */

import type { AppVersionInfo } from '@hairuibo/shared-types';

/**
 * What depends on one act / episode (幕 / 集), read-only. The 写作台, the 作品集 and the 角色库 share one
 * work-owned hierarchy; removing a unit removes its scenes, so everything that hangs on them is listed first.
 */
export interface StoryActImpact {
  readonly actId: string;
  readonly title: string;
  readonly sceneCount: number;
  readonly beatCount: number;
  /** 角色库: scene ↔ character appearances (the characters themselves are never removed). */
  readonly castReferenceCount: number;
  /** 剧本: scenes that have script blocks, and how many blocks (script text is never deleted). */
  readonly scriptSceneCount: number;
  readonly scriptBlockCount: number;
  /** 写作台: notes, event links and arc points anchored to the scenes. */
  readonly writingLinkCount: number;
  /** 作品集: production content of this unit (empty when the unit has none or is not in the 作品集). */
  readonly portfolio: {
    readonly inPortfolio: boolean;
    readonly timelineCount: number;
    readonly segmentCount: number;
    readonly bindingCount: number;
    readonly shotCount: number;
    readonly resultCount: number;
  };
  /** True when another library holds content that depends on this unit: the user must confirm first. */
  readonly needsConfirmation: boolean;
}
import type { IpcChannel } from './channels';
import type {
  ProjectCreateWithDialogResponse,
  ProjectListResponse,
  ProjectListWorksResponse,
  ProjectOpenByIdResponse,
  ProjectPickPathResponse,
} from './project-entry';
import type { WorldMapIpcResponseMap } from './world-map';
import type { WorldMapV2IpcResponseMap } from './world-map-v2';
import type { FilmProductionIpcResponseMap } from './film-production';
import type { PromptWorkspaceIpcResponseMap } from './prompt-workspace';
import type { ReferenceLibraryIpcResponseMap } from './reference-library';
import type { PortfolioIpcResponseMap } from './portfolio';
import type { WorkflowIpcResponseMap } from './workflow';
import type { ComfyUiIpcResponseMap } from './comfyui';
import type { ExecutionIpcResponseMap } from './execution';
import type { SettingsIpcResponseMap } from './settings';
import type { ScreenplayIpcResponseMap } from './screenplay';
import type { CharacterRelationIpcResponseMap } from './character-relation';
import type { StoryProfileIpcResponseMap } from './story-profile';
import type { WorkIpcResponseMap } from './work';
import type { WorkEntryIpcResponseMap } from './work-entry';
import type { WritingIpcResponseMap } from './writing';
import type { WorkspaceIpcResponseMap } from './workspace';
import type { AssetVersionBytesIpcResponseMap } from './asset-version-bytes';
import type { LibraryIpcResponseMap } from './library';

// ---- Project Response Types (M03) ----

/** Basic project info returned from lifecycle operations */
export interface ProjectInfoResponse {
  readonly projectId: string;
  readonly name: string;
  readonly type: string;
  readonly projectRoot: string;
}

/** Response from project:create */
export interface ProjectCreateResponse extends ProjectInfoResponse {
  readonly projectDbPath: string;
}

/** Response from project:open */
export interface ProjectOpenResponse extends ProjectInfoResponse {
  readonly projectDbPath: string;
  readonly projectFormatVersion: number;
  readonly sessionId: string;
  readonly readOnly: boolean;
}

/** Response from project:get-current-context */
export interface ProjectContextResponse {
  readonly projectId: string;
  readonly projectRoot: string;
  readonly projectDbPath: string;
  readonly openedAt: string;
  readonly projectFormatVersion: number;
  readonly sessionId: string;
  readonly readOnly: boolean;
}

/** Recent project entry */
export interface RecentProjectEntryResponse {
  readonly projectId: string;
  readonly projectPath: string;
  readonly displayName: string | null;
  readonly lastSeenAt: string;
  readonly lastOpenedAt: string | null;
  readonly lastKnownStatus: string;
}

/** Response from project:list-recent */
export interface ProjectListRecentResponse {
  readonly projects: RecentProjectEntryResponse[];
}

/** Response from project:health-check */
export interface ProjectHealthResponse {
  readonly projectId: string;
  readonly status: string;
  readonly checks: Record<string, string>;
}

/** Response from project:duplicate */
export interface ProjectDuplicateResponse extends ProjectInfoResponse {
  readonly projectDbPath: string;
  readonly durationMs: number;
}

/** Response from project:rebind */
export interface ProjectRebindResponse {
  readonly projectId: string;
  readonly projectRoot: string;
  readonly durationMs: number;
}

/** Response from project:relocate */
export interface ProjectRelocateResponse {
  readonly projectId: string;
  readonly projectRoot: string;
  readonly durationMs: number;
}

/** Response from project:backup */
export interface ProjectBackupResponse {
  readonly backupPath: string;
  readonly size: number;
  readonly durationMs: number;
}

/** Response from project:restore */
export interface ProjectRestoreResponse {
  readonly projectRoot: string;
  readonly projectId: string;
  readonly preRestoreBackupPath?: string;
  readonly durationMs: number;
}

/** Response from project:export */
export interface ProjectExportResponse {
  readonly exportPath: string;
  readonly size: number;
  readonly durationMs: number;
}

/** Response from project:import */
export interface ProjectImportResponse extends ProjectInfoResponse {
  readonly projectDbPath: string;
  readonly originalProjectName: string;
  readonly durationMs: number;
}

// ---- Asset Response Types (M04) ----

/** Basic asset info returned from asset operations */
export interface AssetInfoResponse {
  readonly assetId: string;
  readonly projectId: string;
  readonly type: string;
  readonly name: string;
  readonly lifecycleState: string;
  readonly healthState: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Response from asset:get */
export interface AssetGetResponse extends AssetInfoResponse {
  readonly description: string | null;
  readonly mimeType: string;
  readonly storagePath: string;
  readonly sizeBytes: number;
  readonly hashSha256: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly durationMs: number | null;
  readonly metadata: Record<string, unknown> | null;
  readonly currentVersionId: string | null;
  readonly previousVersionId: string | null;
  readonly deletedAt: string | null;
  readonly purgeAfter: string | null;
}

/** Response from asset:list */
export interface AssetListResponse {
  readonly assets: AssetInfoResponse[];
  readonly total: number;
}

/** Response from asset:update */
export interface AssetUpdateResponse extends AssetInfoResponse {}

/** Duplicate check result returned during asset:import */
export interface AssetDuplicateInfo {
  readonly existingAssetId: string;
  readonly existingAssetName: string;
  readonly hashSha256: string;
}

/** Response from asset:import */
/** One external reference of a 3D source and whether it exists beside the source file. */
export interface AssetSourceDependencyInfo {
  readonly kind: string;
  readonly uri: string;
  readonly status: 'EMBEDDED' | 'PRESENT' | 'MISSING' | 'UNSAFE';
}

/** The verified project-owned copy (project-relative path only, never an external path). */
export interface AssetStoredFileInfo {
  readonly storagePath: string;
  readonly versionId: string;
  readonly versionNumber: number;
  readonly sizeBytes: number;
  readonly hashSha256: string;
  readonly mimeType: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly originalName: string;
  readonly dependencyReport: {
    readonly completeness:
      'SELF_CONTAINED' | 'HAS_EXTERNAL_DEPENDENCIES' | 'NOT_INSPECTED' | 'NOT_APPLICABLE';
    readonly dependencies: readonly AssetSourceDependencyInfo[];
  };
}

/** Response from asset:import */
export type AssetImportResponse =
  | { readonly status: 'CANCELLED' }
  | {
      readonly status: 'DUPLICATE_DECISION_REQUIRED';
      readonly stagingId: string;
      readonly duplicateInfo: AssetDuplicateInfo;
      readonly originalName: string;
      readonly sizeBytes: number;
    }
  | ({ readonly status: 'IMPORTED' | 'REPLACED_DUPLICATE' } & AssetInfoResponse & {
        readonly storedFile: AssetStoredFileInfo;
      })
  | ({ readonly status: 'SKIPPED_DUPLICATE' } & AssetInfoResponse);

/** Response from asset:replace */
export type AssetReplaceResponse =
  | { readonly status: 'CANCELLED' }
  | ({ readonly status: 'REPLACED' } & AssetInfoResponse & {
        readonly previousVersionId: string | null;
        readonly storedFile: AssetStoredFileInfo;
      })
  | ({ readonly status: 'UNCHANGED' } & AssetInfoResponse);

/** Response from asset:restore-version */
export interface AssetRestoreVersionResponse extends AssetInfoResponse {
  readonly currentVersionId: string;
  readonly previousVersionId: string | null;
  readonly durationMs: number;
}

/** Health check detail for a single aspect */
export interface AssetHealthCheckDetail {
  readonly check: string;
  readonly status: string;
  readonly message?: string;
}

/** Response from asset:get-health */
export interface AssetGetHealthResponse {
  readonly assetId: string;
  readonly healthState: string;
  readonly checks: AssetHealthCheckDetail[];
}

/** Response from asset:relink */
export type AssetRelinkResponse =
  { readonly status: 'CANCELLED' } | ({ readonly status: 'RELINKED' } & AssetInfoResponse);

/** Reference info for delete guard check */
export interface AssetReferenceInfo {
  readonly referenceId: string;
  readonly assetId?: string;
  readonly domainType: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly role: string;
  readonly context?: string | null;
}

/** Response from asset:recycle (may include reference guard info) */
export interface AssetRecycleResponse {
  readonly assetId: string;
  readonly recycled: boolean;
  readonly referenceCount: number;
  readonly references: AssetReferenceInfo[];
  readonly allowedActions: string[];
}

/** Response from asset:restore-from-recycle */
export interface AssetRestoreFromRecycleResponse extends AssetInfoResponse {
  readonly durationMs: number;
}

/** Response from asset:force-delete */
export interface AssetForceDeleteResponse {
  readonly assetId: string;
  readonly forceDeleted: boolean;
  readonly tombstonedReferences: number;
}

/** Response from asset:purge */
export interface AssetPurgeResponse {
  readonly assetId: string;
  readonly purged: boolean;
}

/** Response from asset:fork */
export interface AssetForkResponse extends AssetInfoResponse {
  readonly movedReferenceCount: number;
  readonly durationMs: number;
}

/** Response from asset:list-references */
export interface AssetListReferencesResponse {
  readonly references: AssetReferenceInfo[];
  readonly total: number;
}

/** Response from asset:attach-reference */
export interface AssetAttachReferenceResponse {
  readonly referenceId: string;
  readonly assetId: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly role: string;
}

/** Response from asset:detach-reference */
export interface AssetDetachReferenceResponse {
  readonly referenceId: string;
  readonly detached: boolean;
}

/** Tag info */
export interface AssetTagInfo {
  readonly tagId: string;
  readonly namespace: string;
  readonly name: string;
  readonly createdAt: string;
}

/** Response from asset:list-tags */
export interface AssetListTagsResponse {
  readonly tags: AssetTagInfo[];
}

/** Response from asset:add-tag */
export interface AssetAddTagResponse {
  readonly tagId: string;
}

/** Response from asset:remove-tag */
export interface AssetRemoveTagResponse {
  readonly removed: boolean;
}

/** Response from asset:create-temporary */
export interface AssetCreateTemporaryResponse {
  readonly tempResultId: string;
  readonly projectId: string;
  readonly status: string;
  readonly expiresAt: string;
}

/** Response from asset:promote-temporary */
export interface AssetPromoteTemporaryResponse extends AssetInfoResponse {
  readonly tempResultId: string;
  readonly storedFile: AssetStoredFileInfo;
}

/** Response from asset:cleanup-expired */
export interface AssetCleanupExpiredResponse {
  readonly cleanedCount: number;
  readonly purgedCount: number;
}

/** Provenance info */
export interface AssetProvenanceInfo {
  readonly provenanceId: string;
  readonly assetId: string;
  readonly providerId: string | null;
  readonly modelProfileId: string | null;
  readonly generationType: string;
  readonly prompt: string | null;
  readonly negativePrompt: string | null;
  readonly seed: number | null;
  readonly parameters: Record<string, unknown> | null;
  readonly sourceAssetIds: string[];
  readonly createdAt: string;
}

/** Response from asset:get-provenance */
export interface AssetGetProvenanceResponse {
  readonly provenance: AssetProvenanceInfo | null;
}

/** Link info */
export interface AssetLinkInfo {
  readonly linkId: string;
  readonly localAssetId: string;
  readonly externalScope: string;
  readonly externalEntityType: string;
  readonly externalEntityId: string;
  readonly relationshipType: string;
  readonly linkState: string;
  readonly lastSyncedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Response from asset:create-link */
export interface AssetCreateLinkResponse {
  readonly linkId: string;
}

/** Response from asset:update-link */
export interface AssetUpdateLinkResponse {
  readonly linkId: string;
  readonly linkState: string;
}

/** Response from asset:disconnect-link */
export interface AssetDisconnectLinkResponse {
  readonly linkId: string;
  readonly disconnected: boolean;
}

/** Response from asset:list-links */
export interface AssetListLinksResponse {
  readonly links: AssetLinkInfo[];
  readonly total: number;
}

// ---- Character Response Types (M05) ----

import type {
  CharacterCollection,
  Character,
  CharacterState,
  CharacterTimelineEvent,
  CharacterTimelineEventParticipant,
  CharacterDeleteGuardResult,
} from '@hairuibo/shared-types';

/** Response from character:collection-list */
export interface CharacterCollectionListResponse {
  readonly collections: CharacterCollection[];
}

/** Response from character:collection-get */
export interface CharacterCollectionGetResponse {
  readonly collection: CharacterCollection;
}

/** Response from character:collection-create */
export interface CharacterCollectionCreateResponse {
  readonly collection: CharacterCollection;
}

/** Response from character:collection-update */
export interface CharacterCollectionUpdateResponse {
  readonly collection: CharacterCollection;
}

/** Response from character:collection-delete */
export interface CharacterCollectionDeleteResponse {
  readonly deleted: boolean;
}

/** Response from character:list / list-by-project / list-archived / search */
export interface CharacterListResponse {
  readonly characters: Character[];
  readonly total: number;
}

/** Response from character:get */
export interface CharacterGetResponse {
  readonly character: Character;
}

/** Character with its states */
export interface CharacterWithStates {
  readonly character: Character;
  readonly states: CharacterState[];
}

/** Response from character:get-with-states */
export interface CharacterGetWithStatesResponse {
  readonly character: Character;
  readonly states: CharacterState[];
}

/** Response from character:create */
export interface CharacterCreateResponse {
  readonly character: Character;
  readonly defaultState: CharacterState;
}

/** Response from character:update */
export interface CharacterUpdateResponse {
  readonly character: Character;
}

/** Response from character:rename */
export interface CharacterRenameResponse {
  readonly character: Character;
}

/** Response from character:move */
export interface CharacterMoveResponse {
  readonly character: Character;
}

/** Response from character:archive / character:restore */
export interface CharacterArchiveResponse {
  readonly character: Character;
}

/** Response from character:copy */
export interface CharacterCopyResponse {
  readonly character: Character;
  readonly states: CharacterState[];
  readonly defaultStateId: string;
}

/** Response from character:delete-guard */
export interface CharacterDeleteGuardResponse {
  readonly result: CharacterDeleteGuardResult;
}

/** Response from character:delete */
export interface CharacterDeleteResponse {
  readonly deleted: boolean;
}

/** Response from character:state-list */
export interface CharacterStateListResponse {
  readonly states: CharacterState[];
}

/** Response from character:state-get */
export interface CharacterStateGetResponse {
  readonly state: CharacterState;
}

/** Response from character:state-create */
export interface CharacterStateCreateResponse {
  readonly state: CharacterState;
}

/** Response from character:state-update */
export interface CharacterStateUpdateResponse {
  readonly state: CharacterState;
}

/** Response from character:state-copy */
export interface CharacterStateCopyResponse {
  readonly state: CharacterState;
}

export interface CharacterLookReuseOption {
  readonly source: 'work' | 'ip';
  readonly stateId: string;
  readonly stateName: string;
  readonly characterName: string;
  readonly workTitle: string;
  readonly preview: string;
}

export interface CharacterIpSyncAppearanceResponse {
  readonly updatedFields: readonly string[];
  readonly copiedAssetCount: number;
  readonly targetStateId: string;
}

export interface CharacterIpCopyLookAcrossWorksResponse {
  readonly createdStates: readonly {
    readonly characterId: string;
    readonly stateId: string;
    readonly stateName: string;
  }[];
}

export interface CharacterIpCrossProjectAppearanceItem {
  readonly projectId: string;
  readonly projectName: string;
  readonly projectPath: string;
  readonly workTitle: string;
  readonly collectionId: string;
  readonly characterId: string;
  readonly characterName: string;
  readonly roleLabel: string | null;
  readonly stateCount: number;
  readonly statesSummary: readonly string[];
  readonly isCurrentProject: boolean;
}

export interface CharacterIpCrossProjectAppearancesResponse {
  readonly appearances: readonly CharacterIpCrossProjectAppearanceItem[];
}

/** Response from character:state-set-default */
export interface CharacterStateSetDefaultResponse {
  readonly character: Character;
}

/** Response from character:state-delete-guard */
export interface CharacterStateDeleteGuardResponse {
  readonly result: CharacterDeleteGuardResult;
}

/** Response from character:state-delete */
export interface CharacterStateDeleteResponse {
  readonly deleted: boolean;
}

/** Resolved effective profile (base + override merged) */
export interface CharacterEffectiveProfile {
  readonly appearanceNotes?: string;
  readonly characterId: string;
  readonly stateId: string;
  readonly characterName: string;
  readonly stateName: string;
  readonly ageLabel: string | null;
  readonly aliases: string | null;
  readonly birthDate: string | null;
  readonly birthplace: string | null;
  readonly coreBiography: string | null;
  readonly corePersonality: string | null;
  readonly baseSpeechStyle: string | null;
  readonly baseBehaviorHabits: string | null;
  readonly backgroundStory: string | null;
  readonly generalNotes: string | null;
  readonly baseRelationshipNotes: string | null;
  readonly baseVoiceReference: string | null;
  readonly visualMetadata: string | null;
  /** M14 C-1 extended profile fields that are set; null when none. */
  readonly profileFields: Readonly<Record<string, string>> | null;
}

/** Response from character:effective-profile */
export interface CharacterEffectiveProfileResponse {
  readonly profile: CharacterEffectiveProfile;
}

/** Resolved asset for a Character State */
export interface CharacterResolvedAsset {
  readonly assetId: string | null;
  readonly referenceId: string | null;
  readonly role: string;
  readonly stateId: string;
}

/** Response from character:resolve-portrait / resolve-face-closeup / resolve-voice */
export interface CharacterResolveAssetResponse {
  readonly resolved: CharacterResolvedAsset;
}

/** Response from character:timeline-list */
export interface CharacterTimelineListResponse {
  readonly events: CharacterTimelineEvent[];
  readonly total: number;
}

/** Response from character:timeline-get */
export interface CharacterTimelineGetResponse {
  readonly event: CharacterTimelineEvent;
  readonly participants: CharacterTimelineEventParticipant[];
}

/** Response from character:timeline-create */
export interface CharacterTimelineCreateResponse {
  readonly event: CharacterTimelineEvent;
}

/** Response from character:timeline-update */
export interface CharacterTimelineUpdateResponse {
  readonly event: CharacterTimelineEvent;
}

/** Response from character:timeline-delete */
export interface CharacterTimelineDeleteResponse {
  readonly deleted: boolean;
}

/** Response from character:timeline-add-participant */
export interface CharacterTimelineAddParticipantResponse {
  readonly participant: CharacterTimelineEventParticipant;
}

/** Response from character:timeline-remove-participant */
export interface CharacterTimelineRemoveParticipantResponse {
  readonly removed: boolean;
}

/** Response from character:timeline-reorder */
export interface CharacterTimelineReorderResponse {
  readonly event: CharacterTimelineEvent;
}

/** Response from character:query-character-references */
export interface CharacterQueryReferencesResponse {
  readonly references: AssetReferenceInfo[];
  readonly total: number;
}

/** Response from character:query-state-references */
export interface CharacterStateQueryReferencesResponse {
  readonly references: AssetReferenceInfo[];
  readonly total: number;
}

/** AI Proposal info (no provider is wired; see CharacterAIProposalService, G-12) */
export interface CharacterAIProposalInfo {
  readonly proposalId: string;
  readonly proposalType: string;
  readonly characterId: string | null;
  readonly status: string;
  readonly suggestions: Record<string, unknown>;
  readonly createdAt: string;
}

/** Response from character:ai-proposal-request */
export interface CharacterAIProposalRequestResponse {
  readonly proposal: CharacterAIProposalInfo;
}

/** Response from character:ai-proposal-apply */
export interface CharacterAIProposalApplyResponse {
  readonly applied: boolean;
  readonly result: Record<string, unknown> | null;
}

/** Response from character:ai-proposal-reject */
export interface CharacterAIProposalRejectResponse {
  readonly rejected: boolean;
}

// ---- Story Response Types (M06) ----

import type {
  Story,
  StoryAct,
  StorySequence,
  StoryScene,
  StoryBeat,
  SceneCharacterReference,
} from '@hairuibo/shared-types';

/** A single reference that blocks Story deletion */
export interface StoryDeleteGuardReference {
  readonly sourceType: string;
  readonly sourceId: string;
  readonly description: string;
}

/** Result of checking whether a Story can be safely deleted */
export interface StoryDeleteGuardResult {
  readonly canDelete: boolean;
  readonly references: readonly StoryDeleteGuardReference[];
}

/** Response from story:story-list */
export interface StoryListResponse {
  readonly stories: Story[];
  readonly total: number;
}

/** Response from story:story-get */
export type StoryGetResponse = Story;

/** Response from story:story-delete-guard */
export type StoryDeleteGuardResponse = StoryDeleteGuardResult;

/** Response from story:act-list */
export interface StoryActListResponse {
  readonly acts: StoryAct[];
  readonly total: number;
}

/** Response from story:act-get */
export type StoryActGetResponse = StoryAct;

/** Response from story:sequence-list */
export interface StorySequenceListResponse {
  readonly sequences: StorySequence[];
  readonly total: number;
}

/** Response from story:sequence-get */
export type StorySequenceGetResponse = StorySequence;

/** Response from story:scene-list */
export interface StorySceneListResponse {
  readonly scenes: StoryScene[];
  readonly total: number;
}

/** Response from story:scene-get */
export type StorySceneGetResponse = StoryScene;

/** Response from story:beat-list */
export interface StoryBeatListResponse {
  readonly beats: StoryBeat[];
  readonly total: number;
}

/** Response from story:beat-get */
export type StoryBeatGetResponse = StoryBeat;

/** Response from story:scene-character-list */
export interface StorySceneCharacterListResponse {
  readonly references: SceneCharacterReference[];
  readonly total: number;
}

/** Response from story:scene-character-add / scene-character-update */
export type StorySceneCharacterRefGetResponse = SceneCharacterReference;

/** Response from story:scene-asset-list */
export interface StorySceneAssetListResponse {
  readonly references: AssetReferenceInfo[];
}

/** Response from story:scene-asset-bind */
export type StorySceneAssetBindResponse = AssetReferenceInfo;

// ---- Database Entry Response Types (M08-A) ----

import type {
  DatabaseEntry,
  DatabaseEntryTag,
  DatabaseEntryVersion,
  DatabaseEntryBinding,
  FACSUnit,
  FACSExtension,
  FACSExtensionSet,
  FACSExtensionItem,
  Expression,
  ExpressionAU,
  ExpressionPhase,
  ExpressionPhaseAU,
  ExpressionAssetReference,
  CharacterExpressionReference,
  CharacterExpressionReferenceWithSync,
  CharacterExpressionSnapshot,
  CharacterExpressionSyncState,
  ExpressionAction,
  ExpressionActionContext,
  Action,
  ActionAssetReference,
  ActionSequence,
  ActionParticipantSlot,
  ActionParticipantTrack,
  ActionPhase,
  ActionTrackPhase,
  ActionPhaseAssetRange,
  ActionInteractionPoint,
  DialogueCase,
  DialogueParticipantSlot,
  DialogueTurn,
  DialogueTimelineDTO,
  GlobalSceneTemplate,
} from '@hairuibo/shared-types';

// Database Entry CRUD
export interface DbEntryListResponse {
  readonly entries: readonly DatabaseEntry[];
  readonly total: number;
}

export type DbEntryGetResponse = DatabaseEntry;
export type DbEntryGetByNameResponse = DatabaseEntry | null;
export type DbEntryCreateResponse = DatabaseEntry;
export type DbEntryUpdateResponse = DatabaseEntry;
export type DbEntryDeleteResponse = void;

export interface DbEntrySearchResponse {
  readonly entries: readonly DatabaseEntry[];
  readonly total: number;
}

export interface DbEntryCompareResponse {
  readonly sourceEntry: DatabaseEntry;
  readonly targetEntry: DatabaseEntry;
  readonly isIdentical: boolean;
  readonly differences: readonly {
    readonly field: string;
    readonly sourceValue: unknown;
    readonly targetValue: unknown;
    readonly changeType: string;
  }[];
}

// Database Entry Tag
export type DbEntryListTagsResponse = readonly DatabaseEntryTag[];
export type DbEntryAddTagResponse = DatabaseEntryTag;
export type DbEntryRemoveTagResponse = void;
export type DbEntryReplaceTagsResponse = readonly DatabaseEntryTag[];

// FACS Unit
export type FacsUnitListResponse = readonly FACSUnit[];
export type FacsUnitGetResponse = FACSUnit;
export type FacsUnitGetByAuNumberResponse = FACSUnit | null;
export type FacsUnitCreateResponse = FACSUnit;
export type FacsUnitUpdateResponse = FACSUnit;
export type FacsUnitDeleteResponse = void;

// FACS Extension
export type FacsExtensionListResponse = readonly FACSExtension[];
export type FacsExtensionGetResponse = FACSExtension;
export type FacsExtensionCreateResponse = FACSExtension;
export type FacsExtensionUpdateResponse = FACSExtension;
export type FacsExtensionDeleteResponse = void;

// Expression
export type ExpressionListResponse = readonly Expression[];
export type ExpressionGetResponse = Expression;
export type ExpressionCreateResponse = Expression;
export type ExpressionUpdateResponse = Expression;
export type ExpressionDeleteResponse = void;

// FACS Extension Set
export type FacsExtensionSetListResponse = readonly FACSExtensionSet[];
export type FacsExtensionSetListActiveResponse = readonly FACSExtensionSet[];
export type FacsExtensionSetGetResponse = FACSExtensionSet;
export type FacsExtensionSetGetDefaultResponse = FACSExtensionSet | null;
export type FacsExtensionSetCreateResponse = FACSExtensionSet;
export type FacsExtensionSetRenameResponse = FACSExtensionSet;
export type FacsExtensionSetUpdateResponse = FACSExtensionSet;
export type FacsExtensionSetArchiveResponse = FACSExtensionSet;
export type FacsExtensionSetSetDefaultResponse = FACSExtensionSet;
export type FacsExtensionSetGetReferenceCountResponse = number;
export type FacsExtensionSetDeleteGuardResponse = {
  readonly canDelete: boolean;
  readonly reason?: string;
};
export type FacsExtensionSetDeleteResponse = void;

// FACS Extension Item
export type FacsExtensionItemListResponse = readonly FACSExtensionItem[];
export type FacsExtensionItemGetOverrideItemsResponse = readonly FACSExtensionItem[];
export type FacsExtensionItemGetCustomItemsResponse = readonly FACSExtensionItem[];
export type FacsExtensionItemGetOverrideByAuResponse = FACSExtensionItem | null;
export type FacsExtensionItemCreateResponse = FACSExtensionItem;
export type FacsExtensionItemUpdateResponse = FACSExtensionItem;
export type FacsExtensionItemDeleteResponse = void;

// Expression AU
export type ExpressionAuGetCompositionResponse = readonly ExpressionAU[];
export type ExpressionAuSetCompositionResponse = readonly ExpressionAU[];
export type ExpressionAuAddResponse = ExpressionAU;
export type ExpressionAuUpdateResponse = ExpressionAU;
export type ExpressionAuRemoveResponse = void;

// Expression Phase
export type ExpressionPhaseGetResponse = readonly ExpressionPhase[];
export type ExpressionPhaseSetResponse = readonly ExpressionPhase[];
export type ExpressionPhaseAddResponse = ExpressionPhase;
export type ExpressionPhaseUpdateResponse = ExpressionPhase;
export type ExpressionPhaseRemoveResponse = void;

// Expression Phase AU
export type ExpressionPhaseAuGetResponse = readonly ExpressionPhaseAU[];
export type ExpressionPhaseAuSetResponse = readonly ExpressionPhaseAU[];
export type ExpressionPhaseAuAddResponse = ExpressionPhaseAU;
export type ExpressionPhaseAuUpdateResponse = ExpressionPhaseAU;
export type ExpressionPhaseAuRemoveResponse = void;

// Expression Asset Reference
export type ExpressionAssetRefListResponse = readonly ExpressionAssetReference[];
export type ExpressionAssetRefListByRoleResponse = readonly ExpressionAssetReference[];
export type ExpressionAssetRefAddResponse = ExpressionAssetReference;
export type ExpressionAssetRefUpdateResponse = ExpressionAssetReference;
export type ExpressionAssetRefRemoveResponse = void;

// Character Expression Reference
export type CharacterExpressionListResponse = readonly CharacterExpressionReference[];
export type CharacterExpressionListByRoleResponse = readonly CharacterExpressionReference[];
export type CharacterExpressionGetDefaultResponse = CharacterExpressionReference | null;
export type CharacterExpressionGetReferenceResponse = CharacterExpressionReference | null;
export type CharacterExpressionBindResponse = CharacterExpressionReference;
export type CharacterExpressionUnbindResponse = void;
export type CharacterExpressionSetDefaultResponse = CharacterExpressionReference;
export type CharacterExpressionUpdateReferenceResponse = CharacterExpressionReference;
export type CharacterExpressionValidateResponse = {
  readonly valid: boolean;
  readonly reason?: string;
};
export type CharacterExpressionCountByExpressionResponse = number;
export type CharacterExpressionCountByCharacterResponse = number;
export type CharacterExpressionListReferencingResponse =
  readonly CharacterExpressionReferenceWithSync[];
export type CharacterExpressionRefreshSyncResponse = CharacterExpressionSyncState;
export type CharacterExpressionGetSnapshotResponse = CharacterExpressionSnapshot | null;
export type CharacterExpressionGetCharacterSnapshotsResponse =
  readonly CharacterExpressionSnapshot[];

// ExpressionAction
export type ExpressionActionListResponse = readonly ExpressionAction[];
export type ExpressionActionGetResponse = ExpressionAction | null;
export type ExpressionActionGetByEntryResponse = ExpressionAction | null;
export type ExpressionActionCreateResponse = ExpressionAction;
export type ExpressionActionCreateWithEntryResponse = ExpressionAction;
export type ExpressionActionUpdateResponse = ExpressionAction;
export type ExpressionActionDeleteResponse = void;
export type ExpressionActionFindByExpressionResponse = readonly ExpressionAction[];
export type ExpressionActionFindByActionResponse = readonly ExpressionAction[];
export type ExpressionActionFindByRelationTypeResponse = readonly ExpressionAction[];
export type ExpressionActionCountResponse = number;
export type ExpressionActionGetContextResponse = ExpressionActionContext | null;
export type ExpressionActionResolveByExpressionResponse = readonly ExpressionActionContext[];
export type ExpressionActionResolveByActionResponse = readonly ExpressionActionContext[];
export type ExpressionActionIsExpressionReferencedResponse = boolean;
export type ExpressionActionIsActionReferencedResponse = boolean;

// Action
export type ActionListResponse = readonly Action[];
export type ActionGetResponse = Action;
export type ActionCreateResponse = Action;
export type ActionUpdateResponse = Action;
export type ActionDeleteResponse = void;
export type ActionArchiveResponse = Action;
export type ActionFindByModeResponse = readonly Action[];
export type ActionFindByBodyPartResponse = readonly Action[];
export type ActionGetBodyPartsResponse = readonly string[];
export type ActionAssetRefAddResponse = ActionAssetReference;
export type ActionAssetRefRemoveResponse = void;
export type ActionAssetRefListResponse = readonly ActionAssetReference[];

// Action Sequence
export type ActionSequenceListResponse = readonly ActionSequence[];
export type ActionSequenceGetResponse = ActionSequence | null;
export type ActionSequenceGetByActionIdResponse = ActionSequence | null;
export type ActionSequenceHasDataResponse = boolean;
export type ActionSequenceCreateResponse = ActionSequence;
export type ActionSequenceUpdateResponse = ActionSequence;
export type ActionSequenceDeleteResponse = void;

// Action Participant
export interface ActionParticipantAddResponse {
  readonly slot: ActionParticipantSlot;
  readonly track: ActionParticipantTrack;
}
export type ActionParticipantUpdateResponse = ActionParticipantSlot;
export type ActionParticipantUpdateTrackResponse = ActionParticipantTrack;
export type ActionParticipantRemoveResponse = void;
export type ActionParticipantListResponse = readonly ActionParticipantSlot[];
export type ActionParticipantListTracksResponse = readonly ActionParticipantTrack[];

// Action Phase
export type ActionPhaseCreateResponse = ActionPhase;
export type ActionPhaseUpdateResponse = ActionPhase;
export type ActionPhaseRemoveResponse = void;
export type ActionPhaseListResponse = readonly ActionPhase[];
export type ActionPhaseListByTimeResponse = readonly ActionPhase[];

// Action Track Phase
export type ActionTrackPhaseSetResponse = ActionTrackPhase;
export type ActionTrackPhaseGetResponse = ActionTrackPhase | null;
export type ActionTrackPhaseListResponse = readonly ActionTrackPhase[];

// Action Phase Video Range
export type ActionPhaseVideoRangeAddResponse = ActionPhaseAssetRange;
export type ActionPhaseVideoRangeUpdateResponse = ActionPhaseAssetRange;
export type ActionPhaseVideoRangeRemoveResponse = void;
export type ActionPhaseVideoRangeListResponse = readonly ActionPhaseAssetRange[];

// Action Interaction
export type ActionInteractionCreateResponse = ActionInteractionPoint;
export type ActionInteractionGetResponse = ActionInteractionPoint | null;
export type ActionInteractionListResponse = readonly ActionInteractionPoint[];
export type ActionInteractionUpdateResponse = ActionInteractionPoint;
export type ActionInteractionDeleteResponse = void;
export type ActionInteractionCountResponse = number;

// Dialogue Case
export type DialogueCaseListResponse = readonly DialogueCase[];
export type DialogueCaseGetResponse = DialogueCase | null;
export type DialogueCaseGetByEntryIdResponse = DialogueCase | null;
export type DialogueCaseCreateResponse = DialogueCase;
export type DialogueCaseUpdateResponse = DialogueCase;
export type DialogueCaseDeleteResponse = void;

// Dialogue Participant Slot
export type DialogueParticipantSlotAddResponse = DialogueParticipantSlot;
export type DialogueParticipantSlotGetResponse = DialogueParticipantSlot | null;
export type DialogueParticipantSlotListResponse = readonly DialogueParticipantSlot[];
export type DialogueParticipantSlotUpdateResponse = DialogueParticipantSlot;
export type DialogueParticipantSlotRemoveResponse = void;

// Dialogue Turn
export type DialogueTurnListResponse = readonly DialogueTurn[];
export type DialogueTurnGetResponse = DialogueTurn | null;
export type DialogueTurnCreateResponse = DialogueTurn;
export type DialogueTurnUpdateResponse = DialogueTurn;
export type DialogueTurnDeleteResponse = void;
export type DialogueTurnCountResponse = number;
export type DialogueTurnReorderResponse = void;

// Dialogue Timeline
export type DialogueGetTimelineResponse = DialogueTimelineDTO;

// ---- Location Domain Response Types (M08-A) ----

// Location CRUD
export type LocationListResponse = { readonly records: readonly unknown[]; readonly total: number };
export type LocationGetResponse = unknown;
export type LocationCreateResponse = unknown;
export type LocationUpdateResponse = unknown;
export type LocationDeleteGuardResponse = {
  readonly canDelete: boolean;
  readonly references: readonly {
    readonly sourceType: string;
    readonly sourceId: string;
    readonly description: string;
  }[];
};
export type LocationDeleteResponse = void;
export type LocationSearchResponse = {
  readonly records: readonly unknown[];
  readonly total: number;
};

// Scene Environment State
export type EnvironmentStateListResponse = readonly unknown[];
export type EnvironmentStateGetResponse = unknown;
export type EnvironmentStateCreateResponse = unknown;
export type EnvironmentStateUpdateResponse = unknown;
export type EnvironmentStateSetDefaultResponse = unknown;
export type EnvironmentStateDeleteResponse = void;

// Spatial Anchor
export type SpatialAnchorListResponse = readonly unknown[];
export type SpatialAnchorGetResponse = unknown;
export type SpatialAnchorCreateResponse = unknown;
export type SpatialAnchorUpdateResponse = unknown;
export type SpatialAnchorDeleteResponse = void;

// Blocking Preset
export type BlockingPresetListResponse = readonly unknown[];
export type BlockingPresetGetResponse = unknown;
export type BlockingPresetCreateResponse = unknown;
export type BlockingPresetUpdateResponse = unknown;
export type BlockingPresetSetDefaultResponse = unknown;
export type BlockingPresetDeleteResponse = void;

// Location Context / Detail
export type LocationGetContextResponse = unknown | null;
export type LocationGetDetailResponse = unknown | null;

// Scene Location Binding
export type SceneLocationBindResponse = unknown;
export type SceneLocationUnbindResponse = void;
export type SceneLocationGetBindingResponse = {
  readonly sceneId: string;
  readonly locationId: string | null;
} | null;

// Location Asset Binding
export type LocationAssetListResponse = readonly unknown[];
export type LocationAssetBindResponse = unknown;
export type LocationAssetUnbindResponse = void;

// Location Global↔Project Binding
export type LocationGlobalBindResponse = {
  readonly globalEntryId: string;
  readonly projectId: string;
  readonly bound: boolean;
};
export type LocationGlobalUnbindResponse = {
  readonly globalEntryId: string;
  readonly projectId: string;
  readonly unbound: boolean;
};
export type LocationGlobalCopyToProjectResponse = unknown;
export type LocationGlobalCopyToGlobalResponse = {
  readonly entry: unknown;
  readonly versionId: string;
};
export type LocationGlobalListLinksResponse = readonly unknown[];

// Global Scene Template
export type GlobalSceneTemplateListResponse = readonly GlobalSceneTemplate[];
export type GlobalSceneTemplateGetResponse = GlobalSceneTemplate;
export type GlobalSceneTemplateCreateResponse = GlobalSceneTemplate;
export type GlobalSceneTemplateUpdateResponse = GlobalSceneTemplate;
export type GlobalSceneTemplateDeleteResponse = void;
export type GlobalSceneTemplateCopyToProjectResponse = GlobalSceneTemplate;

// Global↔Project Binding
export interface DbEntryBindToProjectResponse {
  readonly entryId: string;
  readonly projectId: string;
  readonly bound: boolean;
}

export interface DbEntryUnbindFromProjectResponse {
  readonly entryId: string;
  readonly projectId: string;
  readonly unbound: boolean;
}

export interface DbEntryListBindingsResponse {
  readonly entryId: string;
  readonly projectIds: readonly string[];
}

export interface DbEntryCheckUpdatesResponse {
  readonly entryId: string;
  readonly versionMismatch: boolean;
  readonly fingerprintMismatch: boolean;
}

// Version/Source/Compare (M08-A07)
export type DbEntryGetVersionInfoResponse = DatabaseEntryVersion | null;

export interface DbEntryGetVersionsResponse {
  readonly versions: readonly DatabaseEntryVersion[];
  readonly total: number;
}

export type DbEntryGetLatestVersionResponse = DatabaseEntryVersion | null;

export type DbEntryCreateVersionSnapshotResponse = DatabaseEntryVersion;

export interface DbEntryGetUpdateStateResponse {
  readonly entryId: string;
  readonly state: string;
  readonly latestVersionNumber: number | null;
  readonly currentChecksum: string | null;
  readonly latestChecksum: string | null;
}

export interface DbEntryForkResponse {
  readonly entry: DatabaseEntry;
  readonly versionId: string;
}

export interface DbEntryDeleteGuardResponse {
  readonly entryId: string;
  readonly canDelete: boolean;
  readonly canArchive: boolean;
  readonly reasons: readonly string[];
  readonly bindingCount: number;
  readonly versionCount: number;
}

// Global↔Project Binding (M08-A08)
export interface DbEntryCopyToProjectResponse {
  readonly binding: DatabaseEntryBinding;
  readonly copiedEntry: DatabaseEntry;
}

export type DbEntryGetBindingStateResponse = DatabaseEntryBinding;

export type DbEntryRefreshBindingStateResponse = DatabaseEntryBinding;

export interface DbEntryCompareBindingResponse {
  readonly binding: DatabaseEntryBinding;
  readonly sourceEntry: DatabaseEntry;
  readonly targetEntry: DatabaseEntry | null;
  readonly isIdentical: boolean;
  readonly differences: readonly {
    readonly field: string;
    readonly changeType: string;
    readonly sourceValue: unknown;
    readonly targetValue: unknown;
  }[];
}

export interface DbEntryForkBindingResponse {
  readonly forkedEntry: DatabaseEntry;
  readonly forkedVersionId: string;
  readonly originalBinding: DatabaseEntryBinding;
}

export interface DbEntryUpdateFromSourceResponse {
  readonly binding: DatabaseEntryBinding;
  readonly updatedEntry: DatabaseEntry;
}

export interface DbEntrySaveAsGlobalResponse {
  readonly entry: DatabaseEntry;
  readonly versionId: string;
}

// ---- WorkScope Binding Response Types (M08-A31) ----

export interface WorkScopeBindResponse {
  readonly binding: DatabaseEntryBinding;
  readonly workScope: { readonly scopeType: string; readonly scopeId: string };
  readonly status: string;
  readonly snapshot: unknown;
}

export type WorkScopeUnbindResponse = boolean;

export type WorkScopeCopyResponse = WorkScopeBindResponse;

export type WorkScopeGetBindingResponse = WorkScopeBindResponse | null;

export type WorkScopeRefreshBindingResponse = WorkScopeBindResponse;

export interface WorkScopeCompareBindingResponse {
  readonly isIdentical: boolean;
  readonly differences: readonly {
    readonly field: string;
    readonly changeType: string;
    readonly sourceValue: unknown;
    readonly targetValue: unknown;
  }[];
}

export type WorkScopeForkBindingResponse = WorkScopeBindResponse;

export type WorkScopeUpdateFromSourceResponse = WorkScopeBindResponse;

export interface WorkScopeListBindingsResponse {
  readonly records: readonly WorkScopeBindResponse[];
  readonly total: number;
}

export interface WorkScopeGetBindingWithSourceResponse {
  readonly binding: DatabaseEntryBinding;
  readonly workScope: { readonly scopeType: string; readonly scopeId: string };
  readonly status: string;
  readonly sourceEntry: DatabaseEntry | null;
  readonly assetRefs: readonly unknown[];
  readonly snapshot: unknown;
}

export interface WorkScopeGetEntryWithAssetRefsResponse {
  readonly entry: DatabaseEntry;
  readonly assetRefs: readonly unknown[];
}

export type WorkScopeCountActiveBindingsResponse = number;

// ---- Explicit Sync Response Types (M08-A32 PART-1) ----

export interface SyncResolveStatusResponse {
  readonly sourceEntryId: string;
  readonly workScope: { readonly scopeType: string; readonly scopeId: string };
  readonly status: string;
  readonly needsDecision: boolean;
  readonly availableDecisions: readonly string[];
}

export type SyncCompareResponse = WorkScopeCompareBindingResponse;

export interface SyncExecuteDecisionResponse {
  readonly binding: DatabaseEntryBinding;
  readonly workScope: { readonly scopeType: string; readonly scopeId: string };
  readonly status: string;
  readonly snapshot: unknown;
  readonly decision: string;
}

export interface SyncHandleSourceMissingResponse {
  readonly sourceEntryId: string;
  readonly workScope: { readonly scopeType: string; readonly scopeId: string };
  readonly status: 'SOURCE_MISSING';
  readonly snapshot: unknown;
  readonly snapshotEntry: DatabaseEntry | null;
}

export type SyncBatchResolveStatusResponse = SyncResolveStatusResponse[];

// ---- Database Import Response Types (M08-A32 PART-2) ----

export interface ImportFromArchiveResponse {
  readonly success: boolean;
  readonly totalProcessed: number;
  readonly added: number;
  readonly updated: number;
  readonly skipped: number;
  readonly forked: number;
  readonly durationMs: number;
  readonly backupPath: string | null;
}

export type ImportFromStagingResponse = ImportFromArchiveResponse;

export interface ImportSelectiveUpdateResponse {
  readonly success: boolean;
  readonly updated: readonly string[];
  readonly skipped: readonly string[];
  readonly failed: readonly string[];
  readonly durationMs: number;
}

export interface ImportCheckSchemaCompatibilityResponse {
  readonly compatible: boolean;
  readonly packageSchemaVersion: string;
  readonly globalSchemaVersion: string;
  readonly requiredMigrations: readonly string[];
  readonly error?: string;
}

export interface ImportGenerateConflictPlanResponse {
  readonly totalEntries: number;
  readonly conflicts: readonly unknown[];
  readonly additions: readonly unknown[];
  readonly unchanged: readonly string[];
  readonly hasUnresolvedConflicts: boolean;
}

export type ImportVerifyIntegrityResponse = void;

// ---- Delete Guard Response Types (M08-A33) ----

export interface DeleteGuardCheckResponse {
  readonly targetId: string;
  readonly targetType: string;
  readonly canDelete: boolean;
  readonly canArchive: boolean;
  readonly ownedChildren: readonly {
    readonly sourceType: string;
    readonly sourceId: string;
    readonly description: string;
    readonly category: string;
    readonly canAutoCleanup: boolean;
  }[];
  readonly externalConsumers: readonly {
    readonly sourceType: string;
    readonly sourceId: string;
    readonly description: string;
    readonly category: string;
    readonly canAutoCleanup: boolean;
  }[];
  readonly reasons: readonly string[];
}

export type DeleteGuardCheckEntryResponse = DeleteGuardCheckResponse;
export type DeleteGuardCheckExpressionResponse = DeleteGuardCheckResponse;
export type DeleteGuardCheckActionResponse = DeleteGuardCheckResponse;
export type DeleteGuardCheckFacsExtensionSetResponse = DeleteGuardCheckResponse;
export type DeleteGuardCheckDialogueCaseResponse = DeleteGuardCheckResponse;
export type DeleteGuardCheckSceneTemplateResponse = DeleteGuardCheckResponse;

export interface DeleteGuardGetReferenceGraphResponse {
  readonly targetType: string;
  readonly ownedChildren: readonly {
    readonly childType: string;
    readonly description: string;
    readonly canAutoCleanup: boolean;
  }[];
  readonly externalConsumers: readonly {
    readonly consumerType: string;
    readonly description: string;
    readonly checkMethod: string;
  }[];
}

// ---- Response Type Map ----

/** Map from IPC channel to its response type */
export interface IpcResponseMap
  extends
    WorldMapIpcResponseMap,
    WorldMapV2IpcResponseMap,
    FilmProductionIpcResponseMap,
    PromptWorkspaceIpcResponseMap,
    ReferenceLibraryIpcResponseMap,
    PortfolioIpcResponseMap,
    WorkflowIpcResponseMap,
    ComfyUiIpcResponseMap,
    ExecutionIpcResponseMap,
    SettingsIpcResponseMap,
    ScreenplayIpcResponseMap,
    CharacterRelationIpcResponseMap,
    StoryProfileIpcResponseMap,
    WorkIpcResponseMap,
    WorkEntryIpcResponseMap,
    WritingIpcResponseMap,
    WorkspaceIpcResponseMap,
    AssetVersionBytesIpcResponseMap,
    LibraryIpcResponseMap {
  'hairuibo:app:get-version': AppVersionInfo;

  // Project lifecycle
  'hairuibo:project:create': ProjectCreateResponse;
  'hairuibo:project:open': ProjectOpenResponse;
  'hairuibo:project:close': void;
  'hairuibo:project:switch': ProjectOpenResponse;
  'hairuibo:project:rename': ProjectInfoResponse;
  'hairuibo:project:archive': ProjectInfoResponse;
  'hairuibo:project:unarchive': ProjectInfoResponse;
  'hairuibo:project:delete': { readonly success: boolean };

  // Project session
  'hairuibo:project:get-current-context': ProjectContextResponse | null;
  'hairuibo:project:get-current-project-id': string | null;

  // Project registry
  'hairuibo:project:list-recent': ProjectListRecentResponse;
  'hairuibo:project:resolve-root': string | null;
  'hairuibo:project:remove-registration': { readonly success: boolean };
  'hairuibo:project:batch-health-check': ProjectHealthResponse[];

  // Project health
  'hairuibo:project:health-check': ProjectHealthResponse;

  // Project operations
  'hairuibo:project:duplicate': ProjectDuplicateResponse;
  'hairuibo:project:rebind': ProjectRebindResponse;
  'hairuibo:project:relocate': ProjectRelocateResponse;

  // Project backup & restore
  'hairuibo:project:backup': ProjectBackupResponse;
  'hairuibo:project:restore': ProjectRestoreResponse;

  // Project export & import
  'hairuibo:project:export': ProjectExportResponse;
  'hairuibo:project:import': ProjectImportResponse;

  // Secure project entry (Pre-M14 G-02)
  'hairuibo:project:create-with-dialog': ProjectCreateWithDialogResponse;
  'hairuibo:project:list': ProjectListResponse;
  'hairuibo:project:list-works': ProjectListWorksResponse;
  'hairuibo:project:open-by-id': ProjectOpenByIdResponse;
  'hairuibo:project:pick-path': ProjectPickPathResponse;
  // FACS Authoring (AUTHORING-A)
  'hairuibo:dbentry:expression-authoring-load': import('./expression-authoring').ExpressionAuthoringResponseMap['hairuibo:dbentry:expression-authoring-load'];
  'hairuibo:dbentry:expression-authoring-save': import('./expression-authoring').ExpressionAuthoringResponseMap['hairuibo:dbentry:expression-authoring-save'];

  // FACS Knowledge (IMPLEMENT-E)
  'hairuibo:facsknowledge:get-status': import('./facs-knowledge').FacsKnowledgeResponseMap['hairuibo:facsknowledge:get-status'];
  'hairuibo:facsknowledge:search': import('./facs-knowledge').FacsKnowledgeResponseMap['hairuibo:facsknowledge:search'];
  'hairuibo:facsknowledge:get-facial-knowledge': import('./facs-knowledge').FacsKnowledgeResponseMap['hairuibo:facsknowledge:get-facial-knowledge'];
  'hairuibo:facsknowledge:get-anatomy': import('./facs-knowledge').FacsKnowledgeResponseMap['hairuibo:facsknowledge:get-anatomy'];
  'hairuibo:facsknowledge:get-builtin-expression': import('./facs-knowledge').FacsKnowledgeResponseMap['hairuibo:facsknowledge:get-builtin-expression'];
  'hairuibo:facsknowledge:list-builtin-expressions': import('./facs-knowledge').FacsKnowledgeResponseMap['hairuibo:facsknowledge:list-builtin-expressions'];
  'hairuibo:facsknowledge:get-performance-profile': import('./facs-knowledge').FacsKnowledgeResponseMap['hairuibo:facsknowledge:get-performance-profile'];
  'hairuibo:facsknowledge:resolve-performance': import('./facs-knowledge').FacsKnowledgeResponseMap['hairuibo:facsknowledge:resolve-performance'];
  'hairuibo:facsknowledge:get-runtime-capability': import('./facs-knowledge').FacsKnowledgeResponseMap['hairuibo:facsknowledge:get-runtime-capability'];
  'hairuibo:facsknowledge:get-provenance-summary': import('./facs-knowledge').FacsKnowledgeResponseMap['hairuibo:facsknowledge:get-provenance-summary'];

  // Asset CRUD
  'hairuibo:asset:get': AssetGetResponse;
  'hairuibo:asset:read-model': import('./model-asset').AssetReadModelResponse;
  'hairuibo:asset:list': AssetListResponse;
  'hairuibo:asset:update': AssetUpdateResponse;

  // Asset import & replace
  'hairuibo:asset:import': AssetImportResponse;
  'hairuibo:asset:replace': AssetReplaceResponse;

  // Asset version
  'hairuibo:asset:restore-version': AssetRestoreVersionResponse;

  // Asset health & repair
  'hairuibo:asset:get-health': AssetGetHealthResponse;
  'hairuibo:asset:relink': AssetRelinkResponse;

  // Asset delete & recycle
  'hairuibo:asset:recycle': AssetRecycleResponse;
  'hairuibo:asset:restore-from-recycle': AssetRestoreFromRecycleResponse;
  'hairuibo:asset:force-delete': AssetForceDeleteResponse;
  'hairuibo:asset:purge': AssetPurgeResponse;

  // Asset fork
  'hairuibo:asset:fork': AssetForkResponse;

  // Asset reference
  'hairuibo:asset:list-references': AssetListReferencesResponse;
  'hairuibo:asset:attach-reference': AssetAttachReferenceResponse;
  'hairuibo:asset:detach-reference': AssetDetachReferenceResponse;

  // Asset tag
  'hairuibo:asset:list-tags': AssetListTagsResponse;
  'hairuibo:asset:add-tag': AssetAddTagResponse;
  'hairuibo:asset:remove-tag': AssetRemoveTagResponse;

  // Asset temporary
  'hairuibo:asset:create-temporary': AssetCreateTemporaryResponse;
  'hairuibo:asset:promote-temporary': AssetPromoteTemporaryResponse;
  'hairuibo:asset:cleanup-expired': AssetCleanupExpiredResponse;

  // Asset provenance
  'hairuibo:asset:get-provenance': AssetGetProvenanceResponse;

  // Asset link
  'hairuibo:asset:create-link': AssetCreateLinkResponse;
  'hairuibo:asset:update-link': AssetUpdateLinkResponse;
  'hairuibo:asset:disconnect-link': AssetDisconnectLinkResponse;
  'hairuibo:asset:list-links': AssetListLinksResponse;

  // Character Collection
  'hairuibo:character:collection-list': CharacterCollectionListResponse;
  'hairuibo:character:collection-get': CharacterCollectionGetResponse;
  'hairuibo:character:collection-create': CharacterCollectionCreateResponse;
  'hairuibo:character:collection-update': CharacterCollectionUpdateResponse;
  'hairuibo:character:collection-delete': CharacterCollectionDeleteResponse;

  // Character CRUD + lifecycle
  'hairuibo:character:list': CharacterListResponse;
  'hairuibo:character:list-by-project': CharacterListResponse;
  'hairuibo:character:get': CharacterGetResponse;
  'hairuibo:character:get-with-states': CharacterGetWithStatesResponse;
  'hairuibo:character:create': CharacterCreateResponse;
  'hairuibo:character:update': CharacterUpdateResponse;
  'hairuibo:character:rename': CharacterRenameResponse;
  'hairuibo:character:move': CharacterMoveResponse;
  'hairuibo:character:archive': CharacterArchiveResponse;
  'hairuibo:character:restore': CharacterArchiveResponse;
  'hairuibo:character:copy': CharacterCopyResponse;
  'hairuibo:character:ip-transfer': { copies: readonly { characterId: string; name: string; collectionId: string }[] };
  'hairuibo:character:ip-sync-appearance': CharacterIpSyncAppearanceResponse;
  'hairuibo:character:ip-copy-look-across-works': CharacterIpCopyLookAcrossWorksResponse;
  'hairuibo:character:ip-cross-project-appearances': CharacterIpCrossProjectAppearancesResponse;
  'hairuibo:character:look-reuse-options': { options: readonly CharacterLookReuseOption[] };
  'hairuibo:character:look-reuse': CharacterStateCopyResponse;
  'hairuibo:character:delete-guard': CharacterDeleteGuardResponse;
  'hairuibo:character:delete': CharacterDeleteResponse;
  'hairuibo:character:search': CharacterListResponse;
  'hairuibo:character:list-archived': CharacterListResponse;

  // Character State
  'hairuibo:character:state-list': CharacterStateListResponse;
  'hairuibo:character:state-get': CharacterStateGetResponse;
  'hairuibo:character:state-create': CharacterStateCreateResponse;
  'hairuibo:character:state-update': CharacterStateUpdateResponse;
  'hairuibo:character:state-copy': CharacterStateCopyResponse;
  'hairuibo:character:state-set-default': CharacterStateSetDefaultResponse;
  'hairuibo:character:state-delete-guard': CharacterStateDeleteGuardResponse;
  'hairuibo:character:state-delete': CharacterStateDeleteResponse;
  'hairuibo:character:effective-profile': CharacterEffectiveProfileResponse;

  // Character Portrait / Voice
  'hairuibo:character:resolve-portrait': CharacterResolveAssetResponse;
  'hairuibo:character:resolve-face-closeup': CharacterResolveAssetResponse;
  'hairuibo:character:resolve-voice': CharacterResolveAssetResponse;

  // Character Timeline
  'hairuibo:character:timeline-list': CharacterTimelineListResponse;
  'hairuibo:character:timeline-get': CharacterTimelineGetResponse;
  'hairuibo:character:timeline-create': CharacterTimelineCreateResponse;
  'hairuibo:character:timeline-update': CharacterTimelineUpdateResponse;
  'hairuibo:character:timeline-delete': CharacterTimelineDeleteResponse;
  'hairuibo:character:timeline-add-participant': CharacterTimelineAddParticipantResponse;
  'hairuibo:character:timeline-remove-participant': CharacterTimelineRemoveParticipantResponse;
  'hairuibo:character:timeline-reorder': CharacterTimelineReorderResponse;

  // Character Asset binding
  'hairuibo:character:query-character-references': CharacterQueryReferencesResponse;
  'hairuibo:character:query-state-references': CharacterStateQueryReferencesResponse;

  // Character AI Proposal
  'hairuibo:character:ai-proposal-request': CharacterAIProposalRequestResponse;
  'hairuibo:character:ai-proposal-apply': CharacterAIProposalApplyResponse;
  'hairuibo:character:ai-proposal-reject': CharacterAIProposalRejectResponse;

  // Story CRUD
  'hairuibo:story:story-list': StoryListResponse;
  'hairuibo:story:story-get': StoryGetResponse;
  'hairuibo:story:story-create': StoryGetResponse;
  'hairuibo:story:story-update': StoryGetResponse;
  'hairuibo:story:story-delete': void;
  'hairuibo:story:story-delete-guard': StoryDeleteGuardResponse;

  // Story Act CRUD
  'hairuibo:story:act-list': StoryActListResponse;
  'hairuibo:story:act-get': StoryActGetResponse;
  'hairuibo:story:act-create': StoryActGetResponse;
  'hairuibo:story:act-update': StoryActGetResponse;
  'hairuibo:story:act-delete': void;
  'hairuibo:story:act-impact': StoryActImpact;

  // Story Sequence CRUD
  'hairuibo:story:sequence-list': StorySequenceListResponse;
  'hairuibo:story:sequence-get': StorySequenceGetResponse;
  'hairuibo:story:sequence-create': StorySequenceGetResponse;
  'hairuibo:story:sequence-update': StorySequenceGetResponse;
  'hairuibo:story:sequence-delete': void;

  // Story Scene CRUD
  'hairuibo:story:scene-list': StorySceneListResponse;
  'hairuibo:story:scene-get': StorySceneGetResponse;
  'hairuibo:story:scene-create': StorySceneGetResponse;
  'hairuibo:story:scene-update': StorySceneGetResponse;
  'hairuibo:story:scene-delete': void;

  // Story Beat CRUD
  'hairuibo:story:beat-list': StoryBeatListResponse;
  'hairuibo:story:beat-get': StoryBeatGetResponse;
  'hairuibo:story:beat-create': StoryBeatGetResponse;
  'hairuibo:story:beat-update': StoryBeatGetResponse;
  'hairuibo:story:beat-delete': void;

  // Scene Character Reference
  'hairuibo:story:scene-character-list': StorySceneCharacterListResponse;
  'hairuibo:story:scene-character-add': StorySceneCharacterRefGetResponse;
  'hairuibo:story:scene-character-update': StorySceneCharacterRefGetResponse;
  'hairuibo:story:scene-character-remove': void;

  // Scene Asset Binding
  'hairuibo:story:scene-asset-list': StorySceneAssetListResponse;
  'hairuibo:story:scene-asset-bind': StorySceneAssetBindResponse;
  'hairuibo:story:scene-asset-unbind': void;

  // Database Entry CRUD
  'hairuibo:dbentry:list': DbEntryListResponse;
  'hairuibo:dbentry:get': DbEntryGetResponse;
  'hairuibo:dbentry:get-by-name': DbEntryGetByNameResponse;
  'hairuibo:dbentry:create': DbEntryCreateResponse;
  'hairuibo:dbentry:update': DbEntryUpdateResponse;
  'hairuibo:dbentry:delete': DbEntryDeleteResponse;
  'hairuibo:dbentry:search': DbEntrySearchResponse;
  'hairuibo:dbentry:compare': DbEntryCompareResponse;

  // Database Entry Tag
  'hairuibo:dbentry:list-tags': DbEntryListTagsResponse;
  'hairuibo:dbentry:add-tag': DbEntryAddTagResponse;
  'hairuibo:dbentry:remove-tag': DbEntryRemoveTagResponse;
  'hairuibo:dbentry:replace-tags': DbEntryReplaceTagsResponse;

  // FACS Unit
  'hairuibo:dbentry:facs-unit-list': FacsUnitListResponse;
  'hairuibo:dbentry:facs-unit-get': FacsUnitGetResponse;
  'hairuibo:dbentry:facs-unit-get-by-au-number': FacsUnitGetByAuNumberResponse;
  'hairuibo:dbentry:facs-unit-create': FacsUnitCreateResponse;
  'hairuibo:dbentry:facs-unit-update': FacsUnitUpdateResponse;
  'hairuibo:dbentry:facs-unit-delete': FacsUnitDeleteResponse;

  // FACS Extension
  'hairuibo:dbentry:facs-extension-list': FacsExtensionListResponse;
  'hairuibo:dbentry:facs-extension-get': FacsExtensionGetResponse;
  'hairuibo:dbentry:facs-extension-create': FacsExtensionCreateResponse;
  'hairuibo:dbentry:facs-extension-update': FacsExtensionUpdateResponse;
  'hairuibo:dbentry:facs-extension-delete': FacsExtensionDeleteResponse;

  // Expression
  'hairuibo:dbentry:expression-list': ExpressionListResponse;
  'hairuibo:dbentry:expression-get': ExpressionGetResponse;
  'hairuibo:dbentry:expression-create': ExpressionCreateResponse;
  'hairuibo:dbentry:expression-update': ExpressionUpdateResponse;
  'hairuibo:dbentry:expression-delete': ExpressionDeleteResponse;

  // FACS Extension Set
  'hairuibo:dbentry:facs-extension-set-list': FacsExtensionSetListResponse;
  'hairuibo:dbentry:facs-extension-set-list-active': FacsExtensionSetListActiveResponse;
  'hairuibo:dbentry:facs-extension-set-get': FacsExtensionSetGetResponse;
  'hairuibo:dbentry:facs-extension-set-get-default': FacsExtensionSetGetDefaultResponse;
  'hairuibo:dbentry:facs-extension-set-create': FacsExtensionSetCreateResponse;
  'hairuibo:dbentry:facs-extension-set-rename': FacsExtensionSetRenameResponse;
  'hairuibo:dbentry:facs-extension-set-update': FacsExtensionSetUpdateResponse;
  'hairuibo:dbentry:facs-extension-set-archive': FacsExtensionSetArchiveResponse;
  'hairuibo:dbentry:facs-extension-set-set-default': FacsExtensionSetSetDefaultResponse;
  'hairuibo:dbentry:facs-extension-set-get-reference-count': FacsExtensionSetGetReferenceCountResponse;
  'hairuibo:dbentry:facs-extension-set-delete-guard': FacsExtensionSetDeleteGuardResponse;
  'hairuibo:dbentry:facs-extension-set-delete': FacsExtensionSetDeleteResponse;

  // FACS Extension Item
  'hairuibo:dbentry:facs-extension-item-list': FacsExtensionItemListResponse;
  'hairuibo:dbentry:facs-extension-item-get-override-items': FacsExtensionItemGetOverrideItemsResponse;
  'hairuibo:dbentry:facs-extension-item-get-custom-items': FacsExtensionItemGetCustomItemsResponse;
  'hairuibo:dbentry:facs-extension-item-get-override-by-au': FacsExtensionItemGetOverrideByAuResponse;
  'hairuibo:dbentry:facs-extension-item-create': FacsExtensionItemCreateResponse;
  'hairuibo:dbentry:facs-extension-item-update': FacsExtensionItemUpdateResponse;
  'hairuibo:dbentry:facs-extension-item-delete': FacsExtensionItemDeleteResponse;

  // Expression AU
  'hairuibo:dbentry:expression-au-get-composition': ExpressionAuGetCompositionResponse;
  'hairuibo:dbentry:expression-au-set-composition': ExpressionAuSetCompositionResponse;
  'hairuibo:dbentry:expression-au-add': ExpressionAuAddResponse;
  'hairuibo:dbentry:expression-au-update': ExpressionAuUpdateResponse;
  'hairuibo:dbentry:expression-au-remove': ExpressionAuRemoveResponse;

  // Expression Phase
  'hairuibo:dbentry:expression-phase-get': ExpressionPhaseGetResponse;
  'hairuibo:dbentry:expression-phase-set': ExpressionPhaseSetResponse;
  'hairuibo:dbentry:expression-phase-add': ExpressionPhaseAddResponse;
  'hairuibo:dbentry:expression-phase-update': ExpressionPhaseUpdateResponse;
  'hairuibo:dbentry:expression-phase-remove': ExpressionPhaseRemoveResponse;

  // Expression Phase AU
  'hairuibo:dbentry:expression-phase-au-get': ExpressionPhaseAuGetResponse;
  'hairuibo:dbentry:expression-phase-au-set': ExpressionPhaseAuSetResponse;
  'hairuibo:dbentry:expression-phase-au-add': ExpressionPhaseAuAddResponse;
  'hairuibo:dbentry:expression-phase-au-update': ExpressionPhaseAuUpdateResponse;
  'hairuibo:dbentry:expression-phase-au-remove': ExpressionPhaseAuRemoveResponse;

  // Expression Asset Reference
  'hairuibo:dbentry:expression-asset-ref-list': ExpressionAssetRefListResponse;
  'hairuibo:dbentry:expression-asset-ref-list-by-role': ExpressionAssetRefListByRoleResponse;
  'hairuibo:dbentry:expression-asset-ref-add': ExpressionAssetRefAddResponse;
  'hairuibo:dbentry:expression-asset-ref-update': ExpressionAssetRefUpdateResponse;
  'hairuibo:dbentry:expression-asset-ref-remove': ExpressionAssetRefRemoveResponse;

  // Character Expression Reference
  'hairuibo:dbentry:character-expression-list': CharacterExpressionListResponse;
  'hairuibo:dbentry:character-expression-list-by-role': CharacterExpressionListByRoleResponse;
  'hairuibo:dbentry:character-expression-get-default': CharacterExpressionGetDefaultResponse;
  'hairuibo:dbentry:character-expression-get-reference': CharacterExpressionGetReferenceResponse;
  'hairuibo:dbentry:character-expression-bind': CharacterExpressionBindResponse;
  'hairuibo:dbentry:character-expression-unbind': CharacterExpressionUnbindResponse;
  'hairuibo:dbentry:character-expression-set-default': CharacterExpressionSetDefaultResponse;
  'hairuibo:dbentry:character-expression-update-reference': CharacterExpressionUpdateReferenceResponse;
  'hairuibo:dbentry:character-expression-validate': CharacterExpressionValidateResponse;
  'hairuibo:dbentry:character-expression-count-by-expression': CharacterExpressionCountByExpressionResponse;
  'hairuibo:dbentry:character-expression-count-by-character': CharacterExpressionCountByCharacterResponse;
  'hairuibo:dbentry:character-expression-list-referencing': CharacterExpressionListReferencingResponse;
  'hairuibo:dbentry:character-expression-refresh-sync': CharacterExpressionRefreshSyncResponse;
  'hairuibo:dbentry:character-expression-get-snapshot': CharacterExpressionGetSnapshotResponse;
  'hairuibo:dbentry:character-expression-get-character-snapshots': CharacterExpressionGetCharacterSnapshotsResponse;

  // ExpressionAction
  'hairuibo:dbentry:expression-action-list': ExpressionActionListResponse;
  'hairuibo:dbentry:expression-action-get': ExpressionActionGetResponse;
  'hairuibo:dbentry:expression-action-get-by-entry': ExpressionActionGetByEntryResponse;
  'hairuibo:dbentry:expression-action-create': ExpressionActionCreateResponse;
  'hairuibo:dbentry:expression-action-create-with-entry': ExpressionActionCreateWithEntryResponse;
  'hairuibo:dbentry:expression-action-update': ExpressionActionUpdateResponse;
  'hairuibo:dbentry:expression-action-delete': ExpressionActionDeleteResponse;
  'hairuibo:dbentry:expression-action-find-by-expression': ExpressionActionFindByExpressionResponse;
  'hairuibo:dbentry:expression-action-find-by-action': ExpressionActionFindByActionResponse;
  'hairuibo:dbentry:expression-action-find-by-relation-type': ExpressionActionFindByRelationTypeResponse;
  'hairuibo:dbentry:expression-action-count': ExpressionActionCountResponse;
  'hairuibo:dbentry:expression-action-get-context': ExpressionActionGetContextResponse;
  'hairuibo:dbentry:expression-action-resolve-by-expression': ExpressionActionResolveByExpressionResponse;
  'hairuibo:dbentry:expression-action-resolve-by-action': ExpressionActionResolveByActionResponse;
  'hairuibo:dbentry:expression-action-is-expression-referenced': ExpressionActionIsExpressionReferencedResponse;
  'hairuibo:dbentry:expression-action-is-action-referenced': ExpressionActionIsActionReferencedResponse;

  // Action
  'hairuibo:dbentry:action-list': ActionListResponse;
  'hairuibo:dbentry:action-get': ActionGetResponse;
  'hairuibo:dbentry:action-create': ActionCreateResponse;
  'hairuibo:dbentry:action-update': ActionUpdateResponse;
  'hairuibo:dbentry:action-delete': ActionDeleteResponse;
  'hairuibo:dbentry:action-archive': ActionArchiveResponse;
  'hairuibo:dbentry:action-find-by-mode': ActionFindByModeResponse;
  'hairuibo:dbentry:action-find-by-body-part': ActionFindByBodyPartResponse;
  'hairuibo:dbentry:action-get-body-parts': ActionGetBodyPartsResponse;
  'hairuibo:dbentry:action-asset-ref-add': ActionAssetRefAddResponse;
  'hairuibo:dbentry:action-asset-ref-remove': ActionAssetRefRemoveResponse;
  'hairuibo:dbentry:action-asset-ref-list': ActionAssetRefListResponse;

  // Action Sequence
  'hairuibo:dbentry:action-sequence-list': ActionSequenceListResponse;
  'hairuibo:dbentry:action-sequence-get': ActionSequenceGetResponse;
  'hairuibo:dbentry:action-sequence-get-by-action-id': ActionSequenceGetByActionIdResponse;
  'hairuibo:dbentry:action-sequence-has-data': ActionSequenceHasDataResponse;
  'hairuibo:dbentry:action-sequence-create': ActionSequenceCreateResponse;
  'hairuibo:dbentry:action-sequence-update': ActionSequenceUpdateResponse;
  'hairuibo:dbentry:action-sequence-delete': ActionSequenceDeleteResponse;

  // Action Participant
  'hairuibo:dbentry:action-participant-add': ActionParticipantAddResponse;
  'hairuibo:dbentry:action-participant-update': ActionParticipantUpdateResponse;
  'hairuibo:dbentry:action-participant-update-track': ActionParticipantUpdateTrackResponse;
  'hairuibo:dbentry:action-participant-remove': ActionParticipantRemoveResponse;
  'hairuibo:dbentry:action-participant-list': ActionParticipantListResponse;
  'hairuibo:dbentry:action-participant-list-tracks': ActionParticipantListTracksResponse;

  // Action Phase
  'hairuibo:dbentry:action-phase-create': ActionPhaseCreateResponse;
  'hairuibo:dbentry:action-phase-update': ActionPhaseUpdateResponse;
  'hairuibo:dbentry:action-phase-remove': ActionPhaseRemoveResponse;
  'hairuibo:dbentry:action-phase-list': ActionPhaseListResponse;
  'hairuibo:dbentry:action-phase-list-by-time': ActionPhaseListByTimeResponse;

  // Action Track Phase
  'hairuibo:dbentry:action-track-phase-set': ActionTrackPhaseSetResponse;
  'hairuibo:dbentry:action-track-phase-get': ActionTrackPhaseGetResponse;
  'hairuibo:dbentry:action-track-phase-list': ActionTrackPhaseListResponse;

  // Action Phase Video Range
  'hairuibo:dbentry:action-phase-video-range-add': ActionPhaseVideoRangeAddResponse;
  'hairuibo:dbentry:action-phase-video-range-update': ActionPhaseVideoRangeUpdateResponse;
  'hairuibo:dbentry:action-phase-video-range-remove': ActionPhaseVideoRangeRemoveResponse;
  'hairuibo:dbentry:action-phase-video-range-list': ActionPhaseVideoRangeListResponse;

  // Action Interaction
  'hairuibo:dbentry:action-interaction-create': ActionInteractionCreateResponse;
  'hairuibo:dbentry:action-interaction-get': ActionInteractionGetResponse;
  'hairuibo:dbentry:action-interaction-list': ActionInteractionListResponse;
  'hairuibo:dbentry:action-interaction-update': ActionInteractionUpdateResponse;
  'hairuibo:dbentry:action-interaction-delete': ActionInteractionDeleteResponse;
  'hairuibo:dbentry:action-interaction-count': ActionInteractionCountResponse;

  // Dialogue Case
  'hairuibo:dbentry:dialogue-case-list': DialogueCaseListResponse;
  'hairuibo:dbentry:dialogue-case-get': DialogueCaseGetResponse;
  'hairuibo:dbentry:dialogue-case-get-by-entry-id': DialogueCaseGetByEntryIdResponse;
  'hairuibo:dbentry:dialogue-case-create': DialogueCaseCreateResponse;
  'hairuibo:dbentry:dialogue-case-update': DialogueCaseUpdateResponse;
  'hairuibo:dbentry:dialogue-case-delete': DialogueCaseDeleteResponse;

  // Dialogue Participant Slot
  'hairuibo:dbentry:dialogue-participant-slot-add': DialogueParticipantSlotAddResponse;
  'hairuibo:dbentry:dialogue-participant-slot-get': DialogueParticipantSlotGetResponse;
  'hairuibo:dbentry:dialogue-participant-slot-list': DialogueParticipantSlotListResponse;
  'hairuibo:dbentry:dialogue-participant-slot-update': DialogueParticipantSlotUpdateResponse;
  'hairuibo:dbentry:dialogue-participant-slot-remove': DialogueParticipantSlotRemoveResponse;

  // Dialogue Turn
  'hairuibo:dbentry:dialogue-turn-list': DialogueTurnListResponse;
  'hairuibo:dbentry:dialogue-turn-get': DialogueTurnGetResponse;
  'hairuibo:dbentry:dialogue-turn-create': DialogueTurnCreateResponse;
  'hairuibo:dbentry:dialogue-turn-update': DialogueTurnUpdateResponse;
  'hairuibo:dbentry:dialogue-turn-delete': DialogueTurnDeleteResponse;
  'hairuibo:dbentry:dialogue-turn-count': DialogueTurnCountResponse;
  'hairuibo:dbentry:dialogue-turn-reorder': DialogueTurnReorderResponse;

  // Dialogue Timeline
  'hairuibo:dbentry:dialogue-get-timeline': DialogueGetTimelineResponse;

  // Location CRUD
  'hairuibo:location:list': LocationListResponse;
  'hairuibo:location:get': LocationGetResponse;
  'hairuibo:location:create': LocationCreateResponse;
  'hairuibo:location:update': LocationUpdateResponse;
  'hairuibo:location:delete-guard': LocationDeleteGuardResponse;
  'hairuibo:location:delete': LocationDeleteResponse;
  'hairuibo:location:search': LocationSearchResponse;

  // Scene Environment State
  'hairuibo:location:environment-state-list': EnvironmentStateListResponse;
  'hairuibo:location:environment-state-get': EnvironmentStateGetResponse;
  'hairuibo:location:environment-state-create': EnvironmentStateCreateResponse;
  'hairuibo:location:environment-state-update': EnvironmentStateUpdateResponse;
  'hairuibo:location:environment-state-set-default': EnvironmentStateSetDefaultResponse;
  'hairuibo:location:environment-state-delete': EnvironmentStateDeleteResponse;

  // Spatial Anchor
  'hairuibo:location:spatial-anchor-list': SpatialAnchorListResponse;
  'hairuibo:location:spatial-anchor-get': SpatialAnchorGetResponse;
  'hairuibo:location:spatial-anchor-create': SpatialAnchorCreateResponse;
  'hairuibo:location:spatial-anchor-update': SpatialAnchorUpdateResponse;
  'hairuibo:location:spatial-anchor-delete': SpatialAnchorDeleteResponse;

  // Blocking Preset
  'hairuibo:location:blocking-preset-list': BlockingPresetListResponse;
  'hairuibo:location:blocking-preset-get': BlockingPresetGetResponse;
  'hairuibo:location:blocking-preset-create': BlockingPresetCreateResponse;
  'hairuibo:location:blocking-preset-update': BlockingPresetUpdateResponse;
  'hairuibo:location:blocking-preset-set-default': BlockingPresetSetDefaultResponse;
  'hairuibo:location:blocking-preset-delete': BlockingPresetDeleteResponse;

  // Location Context / Detail
  'hairuibo:location:get-context': LocationGetContextResponse;
  'hairuibo:location:get-detail': LocationGetDetailResponse;

  // Scene Location Binding
  'hairuibo:location:scene-bind': SceneLocationBindResponse;
  'hairuibo:location:scene-unbind': SceneLocationUnbindResponse;
  'hairuibo:location:scene-get-binding': SceneLocationGetBindingResponse;

  // Location Asset Binding
  'hairuibo:location:asset-list': LocationAssetListResponse;
  'hairuibo:location:asset-bind': LocationAssetBindResponse;
  'hairuibo:location:asset-unbind': LocationAssetUnbindResponse;

  // Location Global↔Project Binding
  'hairuibo:location:global-bind': LocationGlobalBindResponse;
  'hairuibo:location:global-unbind': LocationGlobalUnbindResponse;
  'hairuibo:location:global-copy-to-project': LocationGlobalCopyToProjectResponse;
  'hairuibo:location:global-copy-to-global': LocationGlobalCopyToGlobalResponse;
  'hairuibo:location:global-list-links': LocationGlobalListLinksResponse;

  // Global Scene Template
  'hairuibo:dbentry:scene-template-list': GlobalSceneTemplateListResponse;
  'hairuibo:dbentry:scene-template-get': GlobalSceneTemplateGetResponse;
  'hairuibo:dbentry:scene-template-create': GlobalSceneTemplateCreateResponse;
  'hairuibo:dbentry:scene-template-update': GlobalSceneTemplateUpdateResponse;
  'hairuibo:dbentry:scene-template-delete': GlobalSceneTemplateDeleteResponse;
  'hairuibo:dbentry:scene-template-copy-to-project': GlobalSceneTemplateCopyToProjectResponse;

  // Global↔Project Binding
  'hairuibo:dbentry:bind-to-project': DbEntryBindToProjectResponse;
  'hairuibo:dbentry:unbind-from-project': DbEntryUnbindFromProjectResponse;
  'hairuibo:dbentry:list-bindings': DbEntryListBindingsResponse;
  'hairuibo:dbentry:check-updates': DbEntryCheckUpdatesResponse;

  // Version/Source/Compare (M08-A07)
  'hairuibo:dbentry:get-version-info': DbEntryGetVersionInfoResponse;
  'hairuibo:dbentry:get-versions': DbEntryGetVersionsResponse;
  'hairuibo:dbentry:get-latest-version': DbEntryGetLatestVersionResponse;
  'hairuibo:dbentry:create-version-snapshot': DbEntryCreateVersionSnapshotResponse;
  'hairuibo:dbentry:get-update-state': DbEntryGetUpdateStateResponse;
  'hairuibo:dbentry:fork': DbEntryForkResponse;
  'hairuibo:dbentry:delete-guard': DbEntryDeleteGuardResponse;

  // Global↔Project Binding (M08-A08)
  'hairuibo:dbentry:copy-to-project': DbEntryCopyToProjectResponse;
  'hairuibo:dbentry:get-binding-state': DbEntryGetBindingStateResponse;
  'hairuibo:dbentry:refresh-binding-state': DbEntryRefreshBindingStateResponse;
  'hairuibo:dbentry:compare-binding': DbEntryCompareBindingResponse;
  'hairuibo:dbentry:fork-binding': DbEntryForkBindingResponse;
  'hairuibo:dbentry:update-from-source': DbEntryUpdateFromSourceResponse;
  'hairuibo:dbentry:save-as-global': DbEntrySaveAsGlobalResponse;

  // WorkScope Binding (M08-A31)
  'hairuibo:dbentry:workscope-bind': WorkScopeBindResponse;
  'hairuibo:dbentry:workscope-unbind': WorkScopeUnbindResponse;
  'hairuibo:dbentry:workscope-copy': WorkScopeCopyResponse;
  'hairuibo:dbentry:workscope-get-binding': WorkScopeGetBindingResponse;
  'hairuibo:dbentry:workscope-refresh-binding': WorkScopeRefreshBindingResponse;
  'hairuibo:dbentry:workscope-compare-binding': WorkScopeCompareBindingResponse;
  'hairuibo:dbentry:workscope-fork-binding': WorkScopeForkBindingResponse;
  'hairuibo:dbentry:workscope-update-from-source': WorkScopeUpdateFromSourceResponse;
  'hairuibo:dbentry:workscope-list-bindings': WorkScopeListBindingsResponse;
  'hairuibo:dbentry:workscope-get-binding-with-source': WorkScopeGetBindingWithSourceResponse;
  'hairuibo:dbentry:workscope-get-entry-with-asset-refs': WorkScopeGetEntryWithAssetRefsResponse;
  'hairuibo:dbentry:workscope-count-active-bindings': WorkScopeCountActiveBindingsResponse;

  // Explicit Sync (M08-A32 PART-1)
  'hairuibo:dbentry:sync-resolve-status': SyncResolveStatusResponse;
  'hairuibo:dbentry:sync-compare': SyncCompareResponse;
  'hairuibo:dbentry:sync-execute-decision': SyncExecuteDecisionResponse;
  'hairuibo:dbentry:sync-handle-source-missing': SyncHandleSourceMissingResponse;
  'hairuibo:dbentry:sync-batch-resolve-status': SyncBatchResolveStatusResponse;

  // Database Import (M08-A32 PART-2)
  'hairuibo:dbentry:import-from-archive': ImportFromArchiveResponse;
  'hairuibo:dbentry:import-from-staging': ImportFromStagingResponse;
  'hairuibo:dbentry:import-selective-update': ImportSelectiveUpdateResponse;
  'hairuibo:dbentry:import-check-schema-compatibility': ImportCheckSchemaCompatibilityResponse;
  'hairuibo:dbentry:import-generate-conflict-plan': ImportGenerateConflictPlanResponse;
  'hairuibo:dbentry:import-verify-integrity': ImportVerifyIntegrityResponse;

  // Delete Guard (M08-A33)
  'hairuibo:dbentry:delete-guard-check-entry': DeleteGuardCheckEntryResponse;
  'hairuibo:dbentry:delete-guard-check-expression': DeleteGuardCheckExpressionResponse;
  'hairuibo:dbentry:delete-guard-check-action': DeleteGuardCheckActionResponse;
  'hairuibo:dbentry:delete-guard-check-facs-extension-set': DeleteGuardCheckFacsExtensionSetResponse;
  'hairuibo:dbentry:delete-guard-check-dialogue-case': DeleteGuardCheckDialogueCaseResponse;
  'hairuibo:dbentry:delete-guard-check-scene-template': DeleteGuardCheckSceneTemplateResponse;
  'hairuibo:dbentry:delete-guard-get-reference-graph': DeleteGuardGetReferenceGraphResponse;
}

/** Extract response type for a given channel */
export type IpcResponse<T extends IpcChannel> = T extends keyof IpcResponseMap
  ? IpcResponseMap[T]
  : never;
