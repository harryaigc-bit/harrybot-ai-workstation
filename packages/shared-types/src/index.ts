export type EntityId = string & { readonly __brand: unique symbol };
export type Brand<T, TBrand extends string> = T & { readonly __brand: TBrand };
export function isCloudProviderHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (host.startsWith('[')) {
    return /^\[[23][0-9a-f]{3}:/.test(host) &&
      !/^\[(?:2002:|2001:(?:0:|:|db8:))/.test(host);
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const [a, b] = host.split('.').map(Number) as [number, number, number, number];
    return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)));
  }
  return host.includes('.') && !/(?:^|\.)(?:localhost|local|internal|home\.arpa)$/.test(host);
}
export { assertDefined } from './assert-defined';
import type { CharacterTagMeta } from './character-tags';
export interface AppVersionInfo {
  readonly version: string;
  readonly electronVersion: string;
  readonly chromeVersion: string;
  readonly nodeVersion: string;
}
export const AI_MODEL_CAPABILITIES = [
  'TEXT_GENERATION',
  'STRUCTURED_OUTPUT',
  'TOOL_CALLING',
  'LONG_CONTEXT',
  'REASONING',
  'VISION_IMAGE',
  'VISION_VIDEO',
  'IMAGE_GENERATION',
  'IMAGE_EDIT',
  'VIDEO_GENERATION',
  'VIDEO_EDIT',
  'AUDIO_GENERATION',
  'SPEECH_SYNTHESIS',
  'SPEECH_RECOGNITION',
  'EMBEDDING',
  'RERANK',
  'STREAMING',
] as const;
export type AIModelCapability = (typeof AI_MODEL_CAPABILITIES)[number];
export const AI_TASK_TYPES = [
  'CHARACTER_NAME',
  'CHARACTER_BIOGRAPHY',
  'CHARACTER_APPEARANCE',
  'CHARACTER_COSTUME',
  'STORY_LOGLINE',
  'STORY_SYNOPSIS',
  'STORY_OUTLINE',
  'SCENE_DESCRIPTION',
  'WORLD_BUILDING',
  'SCREENPLAY_CONTINUE',
  'SCREENPLAY_REWRITE',
  'SCREENPLAY_DIALOGUE_POLISH',
  'SCREENPLAY_EXPAND',
  'SCREENPLAY_SHORTEN',
  'SCREENPLAY_CONFLICT_STRENGTHEN',
  'SCREENPLAY_ACTION_STRENGTHEN',
  'SCREENPLAY_MICRO_EXPRESSION',
  'SCREENPLAY_CUSTOM',
  'PROMPT_GENERATION',
  'IMAGE_CHARACTER_PORTRAIT',
  'IMAGE_CHARACTER_THREE_VIEW',
  'IMAGE_COSTUME',
  'IMAGE_SCENE_CONCEPT',
  'IMAGE_PROP_CONCEPT',
  'IMAGE_EDIT_CHARACTER',
  'IMAGE_ANALYSIS',
  'VIDEO_ANALYSIS',
  'VIDEO_GENERATION',
  'AUDIO_GENERATION',
  'DIALOGUE_ANALYSIS',
] as const;
export type AITaskType = (typeof AI_TASK_TYPES)[number];
export interface AICapabilityGateway {
  readonly name: string;
  readonly capabilities: readonly AIModelCapability[];
  executeTask(taskType: AITaskType, request: AIAnalysisRequest): Promise<AIAnalysisResult>;
}
export interface AIAnalysisRequest {
  readonly requestId: string;
  readonly sourceAssetRef?: string;
  readonly locale?: string;
  readonly projectId?: string;
  readonly entryId?: string;
  readonly data: Readonly<Record<string, unknown>>;
}
export interface AIAnalysisResult {
  readonly warnings: readonly string[];
  readonly providerTraceId: string | null;
  readonly modelProfileId: string | null;
  readonly providerMetadata: string | null;
  readonly data: Readonly<Record<string, unknown>>;
}
export const AI_PROVIDER_MODES = ['CLOUD', 'LOCAL', 'PRIVATE', 'PARTNER', 'CUSTOM'] as const;
export type AIProviderMode = (typeof AI_PROVIDER_MODES)[number];
export function requiresPublicProviderHost(mode: AIProviderMode): boolean {
  return mode !== 'LOCAL' && mode !== 'PRIVATE';
}
export type AIProviderType = string;
export const AI_CREDENTIAL_TYPES = ['API_KEY', 'OAUTH_TOKEN', 'CUSTOM'] as const;
export type AICredentialType = (typeof AI_CREDENTIAL_TYPES)[number];
export const AI_CREDENTIAL_STATUSES = ['PENDING', 'VERIFIED', 'INVALID', 'EXPIRED'] as const;
export type AICredentialStatus = (typeof AI_CREDENTIAL_STATUSES)[number];
export const AI_TASK_CAPABILITY_MAP: Record<AITaskType, readonly AIModelCapability[]> = {
  CHARACTER_NAME: ['TEXT_GENERATION'],
  CHARACTER_BIOGRAPHY: ['TEXT_GENERATION'],
  CHARACTER_APPEARANCE: ['TEXT_GENERATION'],
  CHARACTER_COSTUME: ['TEXT_GENERATION'],
  STORY_LOGLINE: ['TEXT_GENERATION'],
  STORY_SYNOPSIS: ['TEXT_GENERATION'],
  STORY_OUTLINE: ['TEXT_GENERATION'],
  SCENE_DESCRIPTION: ['TEXT_GENERATION'],
  WORLD_BUILDING: ['TEXT_GENERATION'],
  SCREENPLAY_CONTINUE: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
  SCREENPLAY_REWRITE: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
  SCREENPLAY_DIALOGUE_POLISH: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
  SCREENPLAY_EXPAND: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
  SCREENPLAY_SHORTEN: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
  SCREENPLAY_CONFLICT_STRENGTHEN: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
  SCREENPLAY_ACTION_STRENGTHEN: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
  SCREENPLAY_MICRO_EXPRESSION: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
  SCREENPLAY_CUSTOM: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
  PROMPT_GENERATION: ['TEXT_GENERATION'],
  IMAGE_CHARACTER_PORTRAIT: ['IMAGE_GENERATION'],
  IMAGE_CHARACTER_THREE_VIEW: ['IMAGE_GENERATION'],
  IMAGE_COSTUME: ['IMAGE_GENERATION'],
  IMAGE_SCENE_CONCEPT: ['IMAGE_GENERATION'],
  IMAGE_PROP_CONCEPT: ['IMAGE_GENERATION'],
  IMAGE_EDIT_CHARACTER: ['IMAGE_EDIT', 'VISION_IMAGE'],
  IMAGE_ANALYSIS: ['VISION_IMAGE'],
  VIDEO_ANALYSIS: ['VISION_VIDEO'],
  VIDEO_GENERATION: ['VIDEO_GENERATION'],
  AUDIO_GENERATION: ['AUDIO_GENERATION'],
  DIALOGUE_ANALYSIS: ['SPEECH_RECOGNITION', 'TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
} as const;
export interface AIParameterSchemaEntry {
  readonly key: string;
  readonly label: string;
  readonly type: 'number' | 'integer' | 'string' | 'boolean' | 'enum';
  readonly defaultValue?: unknown;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly step?: number;
  readonly enumValues?: readonly string[];
  readonly required?: boolean;
  readonly description?: string;
}
export type AIParameterSchema = readonly AIParameterSchemaEntry[];
export const PROJECT_TYPES = [
  'MOVIE',
  'SHORT_DRAMA',
  'SERIES',
  'COMMERCIAL',
  'MV',
  'CUSTOM',
] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number];
export const PROJECT_AI_ROUTING_MODES = ['MANUAL', 'DEFAULT', 'AUTO_RESERVED'] as const;
export type ProjectAIRoutingMode = (typeof PROJECT_AI_ROUTING_MODES)[number];
export const PROJECT_HEALTH_STATUSES = [
  'AVAILABLE',
  'MISSING',
  'INACCESSIBLE',
  'INVALID',
  'NEEDS_MIGRATION',
  'UNSUPPORTED_NEWER_VERSION',
] as const;
export type ProjectHealthStatus = (typeof PROJECT_HEALTH_STATUSES)[number];
export const PROJECT_ARCHIVE_PURPOSES = ['BACKUP', 'EXPORT'] as const;
export type ProjectArchivePurpose = (typeof PROJECT_ARCHIVE_PURPOSES)[number];
export const PROJECT_BACKUP_TYPES = ['AUTO', 'MANUAL'] as const;
export type ProjectBackupType = (typeof PROJECT_BACKUP_TYPES)[number];
export const PROJECT_BACKUP_REASONS = [
  'PRE_MIGRATION',
  'PRE_RESTORE',
  'MAJOR_PROJECT_STRUCTURE_CHANGE',
] as const;
export type ProjectBackupReason = (typeof PROJECT_BACKUP_REASONS)[number];
export const PROJECT_IMPORT_CONFLICT_POLICIES = [
  'CANCEL',
  'REPLACE_EXISTING',
  'IMPORT_AS_INDEPENDENT_COPY',
] as const;
export type ProjectImportConflictPolicy = (typeof PROJECT_IMPORT_CONFLICT_POLICIES)[number];
export const PROJECT_OPERATION_TYPES = [
  'MIGRATION',
  'RELOCATE',
  'REBIND_COMMIT',
  'DUPLICATE',
  'RESTORE',
  'DELETE',
  'IMPORT',
  'EXPORT',
  'BACKUP_SNAPSHOT',
] as const;
export type ProjectOperationType = (typeof PROJECT_OPERATION_TYPES)[number];
export const PROJECT_DELETE_MODES = ['REMOVE_REGISTRATION', 'DELETE_LOCAL'] as const;
export type ProjectDeleteMode = (typeof PROJECT_DELETE_MODES)[number];
export const PROJECT_MANIFEST_FORMAT = 'hairuibo-project' as const;
export const PROJECT_MANIFEST_FORMAT_VERSION = 1 as const;
export interface ProjectManifest {
  readonly format: typeof PROJECT_MANIFEST_FORMAT;
  readonly formatVersion: number;
  readonly projectId: string;
  readonly projectName: string;
  readonly projectType: string;
  readonly projectFormatVersion: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly appMinVersion?: string;
  readonly appLastOpenedVersion?: string;
  readonly integrity?: Record<string, unknown>;
  readonly metadata?: Record<string, unknown>;
}
export const ASSET_TYPES = [
  'IMAGE',
  'AUDIO',
  'VIDEO',
  'DOCUMENT',
  'REFERENCE',
  'WORKFLOW',
  'OUTPUT',
  'OTHER',
  // Extensible: TEXT, PROMPT, DATA — future milestones may add these
] as const;
export type AssetType = (typeof ASSET_TYPES)[number];
export const ASSET_STATUSES = ['ACTIVE', 'RECYCLED', 'FORCE_DELETED', 'PURGED'] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];
export const ASSET_HEALTH_STATES = [
  'HEALTHY',
  'MISSING',
  'CORRUPT',
  'UNREADABLE',
  'HASH_MISMATCH',
  'UNKNOWN',
] as const;
export type AssetHealthState = (typeof ASSET_HEALTH_STATES)[number];
export const ASSET_VERSION_STATUSES = ['CURRENT', 'PREVIOUS'] as const;
export type AssetVersionStatus = (typeof ASSET_VERSION_STATUSES)[number];
export const ASSET_REFERENCE_ROLES = [
  'PRIMARY',
  'THUMBNAIL',
  'REFERENCE',
  'SOURCE',
  'OUTPUT',
  'ATTACHMENT',
] as const;
export type AssetReferenceRole = (typeof ASSET_REFERENCE_ROLES)[number];
export const ASSET_TAG_NAMESPACES = ['SYSTEM', 'USER', 'AUTO'] as const;
export type AssetTagNamespace = (typeof ASSET_TAG_NAMESPACES)[number];
export const GENERATION_TYPES = [
  'TEXT_EXPORT',
  'IMAGE',
  'IMAGE_EDIT',
  'VIDEO',
  'VIDEO_EDIT',
  'AUDIO',
  'OTHER',
] as const;
export type GenerationType = (typeof GENERATION_TYPES)[number];
export const TEMP_ASSET_RESULT_STATUSES = ['ACTIVE', 'PROMOTED', 'EXPIRED', 'DELETED'] as const;
export type TempAssetResultStatus = (typeof TEMP_ASSET_RESULT_STATUSES)[number];
export const ASSET_LINK_SCOPES = ['GLOBAL_DATABASE', 'IMPORT_SOURCE', 'FUTURE_REMOTE'] as const;
export type AssetLinkScope = (typeof ASSET_LINK_SCOPES)[number];
export const ASSET_LINK_RELATIONSHIP_TYPES = [
  'IMPORTED_FROM',
  'PUBLISHED_TO',
  'BIDIRECTIONAL_LINK',
] as const;
export type AssetLinkRelationshipType = (typeof ASSET_LINK_RELATIONSHIP_TYPES)[number];
export const ASSET_LINK_STATES = [
  'LINKED',
  'UPDATE_AVAILABLE',
  'DISCONNECTED',
  'EXTERNAL_MISSING',
] as const;
export type AssetLinkState = (typeof ASSET_LINK_STATES)[number];
export const ASSET_DUPLICATE_DECISIONS = ['REUSE_EXISTING', 'KEEP_INDEPENDENT_COPY'] as const;
export type AssetDuplicateDecision = (typeof ASSET_DUPLICATE_DECISIONS)[number];
export const ASSET_DELETE_ACTIONS = ['CANCEL', 'UNLINK_THEN_DELETE', 'FORCE_DELETE'] as const;
export type AssetDeleteAction = (typeof ASSET_DELETE_ACTIONS)[number];
export const ASSET_OPERATION_TYPES = [
  'IMPORT_ASSET',
  'REPLACE_ASSET',
  'DELETE_ASSET',
  'PURGE_ASSET',
  'PROMOTE_TEMP',
  'FORK_ASSET',
] as const;
export type AssetOperationType = (typeof ASSET_OPERATION_TYPES)[number];
export const CHARACTER_ARCHIVE_STATUSES = ['ACTIVE', 'ARCHIVED'] as const;
export type CharacterArchiveStatus = (typeof CHARACTER_ARCHIVE_STATUSES)[number];
export type CharacterPlatform = 'MOVIE' | 'SHORT_DRAMA';
export interface CharacterCollection {
  readonly id: string;
  readonly projectId: string;
  readonly name: string;
  readonly sortOrder: number;
  readonly platform?: CharacterPlatform;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface Character {
  readonly id: string;
  readonly projectId: string;
  readonly collectionId: string;
  readonly name: string;
  readonly aliases: string | null;
  readonly roleLabel: string | null;
  readonly identity?: string | null;
  readonly tagMeta?: CharacterTagMeta | null;
  readonly defaultStateId: string;
  readonly archiveStatus: string;
  readonly archivedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface CharacterState {
  readonly id: string;
  readonly projectId: string;
  readonly characterId: string;
  readonly name: string;
  readonly ageLabel: string | null;
  readonly aliasesOverride: string | null;
  readonly birthDateOverride: string | null;
  readonly birthplaceOverride: string | null;
  readonly coreBiographyOverride: string | null;
  readonly corePersonalityOverride: string | null;
  readonly baseSpeechStyleOverride: string | null;
  readonly baseBehaviorHabitsOverride: string | null;
  readonly backgroundStoryOverride: string | null;
  readonly generalNotesOverride: string | null;
  readonly baseRelationshipNotesOverride: string | null;
  readonly baseVoiceReferenceOverride: string | null;
  readonly visualMetadata: string | null;
  readonly metadata: string | null;
  readonly profileFields?: Readonly<Record<string, string>> | null;
  readonly actionLinks?: readonly CharacterActionLink[] | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface CharacterActionLink {
  readonly id: string;
  readonly stateId: string;
  readonly actionId: string;
  readonly name: string;
  readonly category: string | null;
  readonly bodyRegion: string | null;
  readonly promptDescription: string | null;
  readonly createdAt: string;
}
export interface CharacterActionLinkInput {
  readonly actionId: string;
  readonly name: string;
  readonly category?: string | null;
  readonly bodyRegion?: string | null;
  readonly promptDescription?: string | null;
}
export interface CharacterActionLinkPatch {
  readonly add?: readonly CharacterActionLinkInput[];
  readonly remove?: readonly string[];
}
export { CHARACTER_PROFILE_FIELDS, CHARACTER_LOOK_PROFILE_KEYS } from './character-profile-fields';
export type { CharacterProfileFieldKey } from './character-profile-fields';
export const CHARACTER_TIMELINE_EVENT_TYPES = [
  'AGE',
  'LIFE_EVENT',
  'INJURY',
  'TRANSFORMATION',
  'CAREER',
  'RELATIONSHIP',
  'CUSTOM',
] as const;
export type CharacterTimelineEventType = (typeof CHARACTER_TIMELINE_EVENT_TYPES)[number];
export interface CharacterTimelineEvent {
  readonly id: string;
  readonly projectId: string;
  readonly eventType: string;
  readonly title: string;
  readonly description: string | null;
  readonly storyTimeLabel: string | null;
  readonly exactDate: string | null;
  readonly orderIndex: number;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface CharacterTimelineEventParticipant {
  readonly id: string;
  readonly projectId: string;
  readonly eventId: string;
  readonly characterId: string;
  readonly resultingStateId: string | null;
  readonly participantRole: string | null;
  readonly note: string | null;
  readonly metadata: string | null;
  readonly createdAt: string;
}
export const CHARACTER_ASSET_ROLES = [
  'FACE_CLOSEUP',
  'BODY_FRONT',
  'BODY_BACK',
  'BODY_SIDE',
  'THREE_VIEW',
  'COSTUME_REFERENCE',
  'SHOES_REFERENCE',
  'ACCESSORY_REFERENCE',
  'CARRIED_ITEM_REFERENCE',
  'CHARACTER_ITEM',
  'VOICE_REFERENCE',
  'AUDIO_NOTE',
  'GENERAL_REFERENCE_IMAGE',
  'STATE_REFERENCE_VIDEO',
  'OTHER',
] as const;
export type CharacterAssetRole = (typeof CHARACTER_ASSET_ROLES)[number];
export interface CharacterDeleteGuardResult {
  readonly canDelete: boolean;
  readonly references: readonly CharacterDeleteGuardReference[];
}
export interface CharacterDeleteGuardReference {
  readonly sourceType: string;
  readonly sourceId: string;
  readonly description: string;
}
export const CHARACTER_OPERATION_TYPES = [
  'CREATE_CHARACTER',
  'UPDATE_CHARACTER',
  'DELETE_CHARACTER',
  'ARCHIVE_CHARACTER',
  'RESTORE_CHARACTER',
  'COPY_CHARACTER',
  'MOVE_CHARACTER',
  'CREATE_STATE',
  'UPDATE_STATE',
  'DELETE_STATE',
  'COPY_STATE',
  'BIND_ASSET',
  'UNBIND_ASSET',
] as const;
export type CharacterOperationType = (typeof CHARACTER_OPERATION_TYPES)[number];
export interface Story {
  readonly id: string;
  readonly projectId: string;
  readonly title: string;
  readonly logline: string | null;
  readonly synopsis: string | null;
  readonly genre: string | null;
  readonly tone: string | null;
  readonly sortOrder: number;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface StoryAct {
  readonly id: string;
  readonly projectId: string;
  readonly storyId: string;
  readonly title: string | null;
  readonly summary: string | null;
  readonly sortOrder: number;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface StorySequence {
  readonly id: string;
  readonly projectId: string;
  readonly actId: string;
  readonly title: string | null;
  readonly summary: string | null;
  readonly sortOrder: number;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface StoryScene {
  readonly id: string;
  readonly projectId: string;
  readonly sequenceId: string;
  readonly title: string | null;
  readonly location: string | null;
  readonly locationId: string | null;
  readonly timeOfDay: string | null;
  readonly summary: string | null;
  readonly sortOrder: number;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface SceneInfo {
  readonly id: string;
  readonly projectId: string;
  readonly locationId: string | null;
}
export interface StorySceneLookup {
  findSceneForProject(sceneId: string, projectId: string): SceneInfo | null;
}
export interface StoryBeat {
  readonly id: string;
  readonly projectId: string;
  readonly sceneId: string;
  readonly beatType: string;
  readonly content: string | null;
  readonly sortOrder: number;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface SceneCharacterReference {
  readonly id: string;
  readonly projectId: string;
  readonly sceneId: string;
  readonly characterId: string;
  readonly role: string | null;
  readonly note: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export const STORY_BEAT_TYPES = [
  'ACTION',
  'DIALOGUE',
  'PARENTHETICAL',
  'TRANSITION',
  'NOTE',
  'CUSTOM',
] as const;
export type StoryBeatType = (typeof STORY_BEAT_TYPES)[number];
export const SCENE_ASSET_ROLES = [
  'SCENE_BACKGROUND',
  'SCENE_CONCEPT_ART',
  'SCENE_REFERENCE',
  'SCENE_MOOD_BOARD',
  'SCENE_STORYBOARD',
  'SCENE_ATMOSPHERE',
  'OTHER',
] as const;
export type SceneAssetRole = (typeof SCENE_ASSET_ROLES)[number];
export const STORY_OPERATION_TYPES = [
  'CREATE_STORY',
  'UPDATE_STORY',
  'DELETE_STORY',
  'REORDER_STORY',
  'CREATE_ACT',
  'UPDATE_ACT',
  'DELETE_ACT',
  'REORDER_ACT',
  'CREATE_SEQUENCE',
  'UPDATE_SEQUENCE',
  'DELETE_SEQUENCE',
  'REORDER_SEQUENCE',
  'CREATE_SCENE',
  'UPDATE_SCENE',
  'DELETE_SCENE',
  'REORDER_SCENE',
  'CREATE_BEAT',
  'UPDATE_BEAT',
  'DELETE_BEAT',
  'REORDER_BEAT',
  'BIND_SCENE_CHARACTER',
  'UNBIND_SCENE_CHARACTER',
  'BIND_SCENE_ASSET',
  'UNBIND_SCENE_ASSET',
] as const;
export type StoryOperationType = (typeof STORY_OPERATION_TYPES)[number];
export const DATABASE_ENTRY_CATEGORIES = [
  'CHARACTER_ARCHETYPE',
  'EXPRESSION',
  'ACTION',
  'EXPRESSION_ACTION',
  'DIALOGUE',
  'SCENE_TEMPLATE',
  'PROP',
  'LOCATION_TEMPLATE',
  'FACS_UNIT',
  'OTHER',
] as const;
export type DatabaseEntryCategory = (typeof DATABASE_ENTRY_CATEGORIES)[number];
export const DATABASE_ENTRY_SOURCE_IDENTITIES = [
  'OFFICIAL',
  'USER_CREATED',
  'IMPORTED',
  'USER_FORK',
] as const;
export type DatabaseEntrySourceIdentity = (typeof DATABASE_ENTRY_SOURCE_IDENTITIES)[number];
export const DATABASE_ENTRY_UPDATE_STATES = [
  'CURRENT',
  'UPDATE_AVAILABLE',
  'LOCAL_MODIFIED',
  'SOURCE_MISSING',
  'DISCONNECTED',
  'FORKED',
] as const;
export type DatabaseEntryUpdateState = (typeof DATABASE_ENTRY_UPDATE_STATES)[number];
export interface DatabaseEntry {
  readonly id: string;
  readonly entryType: string;
  readonly category: string;
  readonly name: string;
  readonly description: string | null;
  readonly contentJson: string | null;
  readonly sourceIdentity: DatabaseEntrySourceIdentity;
  readonly sourceType: string | null;
  readonly sourceVersion: string | null;
  readonly sourceFingerprint: string | null;
  readonly isBuiltIn: number;
  readonly sortOrder: number;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface DatabaseEntryVersion {
  readonly id: string;
  readonly entryId: string;
  readonly versionNumber: number;
  readonly checksum: string;
  readonly sourceVersion: string | null;
  readonly createdAt: string;
  readonly createdBy: string | null;
  readonly source: string | null;
  readonly metadata: string | null;
}
export interface DatabaseEntryTag {
  readonly id: string;
  readonly entryId: string;
  readonly tag: string;
  readonly namespace: string;
  readonly createdAt: string;
}
export interface FACSUnit {
  readonly id: string;
  readonly auNumber: string;
  readonly name: string;
  readonly description: string | null;
  readonly muscleGroup: string | null;
  readonly laterality: string | null;
  readonly facialRegion: string | null;
  readonly intensityDefinition: string | null;
  readonly combinationRule: string | null;
  readonly conflictIncompatibility: string | null;
  readonly notes: string | null;
  readonly sourceMetadata: string | null;
  readonly contentJson: string | null;
  readonly isBuiltIn: number;
  readonly sortOrder: number;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface FACSExtension {
  readonly id: string;
  readonly baseAuNumber: string | null;
  readonly name: string;
  readonly description: string | null;
  readonly contentJson: string | null;
  readonly isBuiltIn: number;
  readonly sortOrder: number;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface FACSExtensionSet {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly isDefault: number;
  readonly status: string;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
}
export type FACSExtensionItemMode = 'OVERRIDE' | 'CUSTOM';
export interface FACSExtensionItem {
  readonly id: string;
  readonly extensionSetId: string;
  readonly mode: FACSExtensionItemMode;
  readonly baseAuNumber: string | null;
  readonly customAuNumber: string | null;
  readonly name: string | null;
  readonly laterality: string | null;
  readonly facialRegion: string | null;
  readonly intensityDefinition: string | null;
  readonly muscleDescription: string | null;
  readonly visibleDescription: string | null;
  readonly combinationRule: string | null;
  readonly conflictIncompatibility: string | null;
  readonly notes: string | null;
  readonly sourceMetadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export type ResolvedFACSSource = 'canonical' | 'override' | 'custom';
export interface ResolvedFACSUnit {
  readonly auNumber: string;
  readonly name: string;
  readonly description: string | null;
  readonly muscleGroup: string | null;
  readonly laterality: string | null;
  readonly facialRegion: string | null;
  readonly intensityDefinition: string | null;
  readonly combinationRule: string | null;
  readonly conflictIncompatibility: string | null;
  readonly notes: string | null;
  readonly sourceMetadata: string | null;
  readonly contentJson: string | null;
  readonly source: ResolvedFACSSource;
  readonly canonicalId: string | null;
  readonly extensionItemId: string | null;
  readonly extensionSetId: string | null;
}
export interface Expression {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly category: string | null;
  readonly facsCompositionJson: string | null;
  readonly contentJson: string | null;
  readonly isBuiltIn: number;
  readonly sortOrder: number;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly entryId: string | null;
  readonly mode: ExpressionMode;
  readonly extensionSetId: string | null;
  readonly facialRegion: string | null;
  readonly gazeDirection: string | null;
  readonly gazeIntensity: number | null;
  readonly gazeNotes: string | null;
  readonly blinkMode: string | null;
  readonly blinkRate: number | null;
  readonly blinkNotes: string | null;
  readonly lipsState: string | null;
  readonly lipsIntensity: number | null;
  readonly lipsNotes: string | null;
  readonly jawState: string | null;
  readonly jawIntensity: number | null;
  readonly jawNotes: string | null;
  readonly emotionContext: string | null;
  readonly narrativeContext: string | null;
  readonly performanceDescription: string | null;
  readonly promptDescription: string | null;
}
export type ExpressionMode = 'STATIC' | 'DYNAMIC';
export type GazeDirection =
  'FORWARD' | 'LEFT' | 'RIGHT' | 'UP' | 'DOWN' | 'TARGET' | 'AVERTED' | 'CUSTOM';
export type BlinkMode = 'NONE' | 'NORMAL' | 'INCREASED' | 'SUPPRESSED' | 'CUSTOM';
export type LipsState =
  'NEUTRAL' | 'PRESSED' | 'PARTED' | 'PURSED' | 'TREMBLING' | 'SMILING' | 'CUSTOM';
export type JawState = 'RELAXED' | 'TIGHT' | 'DROPPED' | 'SHIFTED' | 'CUSTOM';
export type ExpressionPhaseType = 'ONSET' | 'PEAK' | 'HOLD' | 'RECOVERY';
export type ExpressionAssetRole = 'FACE_REFERENCE' | 'PERFORMANCE_VIDEO' | 'OTHER';
export interface ExpressionAU {
  readonly leftValue?: number;
  readonly rightValue?: number;
  readonly id: string;
  readonly expressionId: string;
  readonly auNumber: string;
  readonly intensity: number;
  readonly lateralityOverride: string | null;
  readonly weight: number | null;
  readonly notes: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface ExpressionPhase {
  readonly id: string;
  readonly expressionId: string;
  readonly phaseType: ExpressionPhaseType;
  readonly orderIndex: number;
  readonly duration: number | null;
  readonly gazeDirectionOverride: string | null;
  readonly gazeIntensityOverride: number | null;
  readonly blinkModeOverride: string | null;
  readonly blinkRateOverride: number | null;
  readonly lipsStateOverride: string | null;
  readonly lipsIntensityOverride: number | null;
  readonly jawStateOverride: string | null;
  readonly jawIntensityOverride: number | null;
  readonly performanceNote: string | null;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface ExpressionPhaseAU {
  readonly leftValue?: number;
  readonly rightValue?: number;
  readonly id: string;
  readonly phaseId: string;
  readonly auNumber: string;
  readonly intensity: number;
  readonly lateralityOverride: string | null;
  readonly weight: number | null;
  readonly notes: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface ExpressionAssetReference {
  readonly id: string;
  readonly expressionId: string;
  readonly assetId: string;
  readonly role: ExpressionAssetRole;
  readonly notes: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface ResolvedAU {
  readonly leftValue?: number;
  readonly rightValue?: number;
  readonly auNumber: string;
  readonly intensity: number;
  readonly laterality: string | null;
  readonly weight: number | null;
  readonly source: 'base' | 'override';
  readonly canonicalName: string | null;
  readonly canonicalMuscleGroup: string | null;
}
export interface ResolvedPhase {
  readonly phaseType: ExpressionPhaseType;
  readonly orderIndex: number;
  readonly duration: number | null;
  readonly auComposition: ResolvedAU[];
  readonly gazeDirection: string | null;
  readonly gazeIntensity: number | null;
  readonly blinkMode: string | null;
  readonly blinkRate: number | null;
  readonly lipsState: string | null;
  readonly lipsIntensity: number | null;
  readonly jawState: string | null;
  readonly jawIntensity: number | null;
  readonly performanceNote: string | null;
}
export interface ResolvedExpressionPerformance {
  readonly expressionId: string;
  readonly mode: ExpressionMode;
  readonly extensionSetId: string | null;
  readonly auComposition: ResolvedAU[];
  readonly phases: ResolvedPhase[];
  readonly gazeDirection: string | null;
  readonly gazeIntensity: number | null;
  readonly gazeNotes: string | null;
  readonly blinkMode: string | null;
  readonly blinkRate: number | null;
  readonly blinkNotes: string | null;
  readonly lipsState: string | null;
  readonly lipsIntensity: number | null;
  readonly lipsNotes: string | null;
  readonly jawState: string | null;
  readonly jawIntensity: number | null;
  readonly jawNotes: string | null;
  readonly emotionContext: string | null;
  readonly narrativeContext: string | null;
  readonly performanceDescription: string | null;
  readonly promptDescription: string | null;
}
export type CharacterExpressionReferenceRole =
  'DEFAULT' | 'EMOTION' | 'PERFORMANCE' | 'SCENE_CONTEXT' | 'CUSTOM';
export type CharacterExpressionReferenceState = 'ACTIVE' | 'MISSING' | 'ARCHIVED' | 'DISCONNECTED';
export interface CharacterExpressionReference {
  readonly id: string;
  readonly characterId: string;
  readonly expressionId: string;
  readonly referenceRole: CharacterExpressionReferenceRole;
  readonly isDefault: number;
  readonly priority: number;
  readonly notes: string | null;
  readonly syncState: CharacterExpressionSyncState;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface ResolvedCharacterExpression {
  readonly referenceId: string;
  readonly characterId: string;
  readonly expressionId: string;
  readonly referenceRole: CharacterExpressionReferenceRole;
  readonly isDefault: boolean;
  readonly priority: number;
  readonly referenceState: CharacterExpressionReferenceState;
  readonly expressionName: string | null;
  readonly resolvedPerformance: ResolvedExpressionPerformance | null;
}
export type CharacterExpressionSyncState =
  'CURRENT' | 'UPDATE_AVAILABLE' | 'SOURCE_MISSING' | 'ARCHIVED' | 'DISCONNECTED';
export interface CharacterExpressionSnapshot {
  readonly id: string;
  readonly referenceId: string;
  readonly characterId: string;
  readonly expressionId: string;
  readonly sourceVersionId: string | null;
  readonly sourceChecksum: string;
  readonly snapshotChecksum: string;
  readonly snapshotPayload: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface CharacterExpressionReferenceWithSync {
  readonly reference: CharacterExpressionReference;
  readonly syncState: CharacterExpressionSyncState;
  readonly snapshotId: string | null;
  readonly sourceVersionId: string | null;
  readonly sourceChecksum: string | null;
  readonly availableSourceChecksum: string | null;
}
export type ActionMode = 'SINGLE' | 'SEQUENCE';
export const ACTION_BODY_PARTS = [
  'HEAD',
  'FACE',
  'NECK',
  'SHOULDER',
  'ARM',
  'HAND',
  'TORSO',
  'WAIST',
  'HIP',
  'LEG',
  'FOOT',
  'FULL_BODY',
  'CUSTOM',
] as const;
export type ActionBodyPart = (typeof ACTION_BODY_PARTS)[number];
export type ActionAssetRole =
  'ACTION_REFERENCE' | 'POSE_REFERENCE' | 'PERFORMANCE_VIDEO' | 'MOTION_REFERENCE' | 'OTHER';
export interface Action {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly category: string | null;
  readonly bodyRegion: string | null;
  readonly contentJson: string | null;
  readonly isBuiltIn: number;
  readonly sortOrder: number;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly entryId: string | null;
  readonly mode: ActionMode;
  readonly bodyParts: readonly ActionBodyPart[];
  readonly emotionContext: string | null;
  readonly promptDescription: string | null;
}
export interface ActionAssetReference {
  readonly id: string;
  readonly actionId: string;
  readonly assetId: string;
  readonly role: ActionAssetRole;
  readonly notes: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export type ActionTimelineUnit = 'MILLISECONDS';
export interface ActionSequence {
  readonly id: string;
  readonly actionId: string;
  readonly duration: number;
  readonly timelineUnit: ActionTimelineUnit;
  readonly description: string | null;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export type ActionParticipantRole = string;
export interface ActionParticipantSlot {
  readonly id: string;
  readonly sequenceId: string;
  readonly slotId: string;
  readonly label: string;
  readonly role: ActionParticipantRole;
  readonly description: string | null;
  readonly orderIndex: number;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface ActionParticipantTrack {
  readonly id: string;
  readonly sequenceId: string;
  readonly slotId: string;
  readonly name: string | null;
  readonly description: string | null;
  readonly orderIndex: number;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export type ActionPhaseType = string;
export interface ActionPhase {
  readonly id: string;
  readonly sequenceId: string;
  readonly name: string;
  readonly description: string | null;
  readonly orderIndex: number;
  readonly startTime: number;
  readonly endTime: number;
  readonly phaseType: ActionPhaseType | null;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface ActionTrackPhase {
  readonly id: string;
  readonly trackId: string;
  readonly phaseId: string;
  readonly actionDescription: string | null;
  readonly pose: string | null;
  readonly movement: string | null;
  readonly intensity: number | null;
  readonly notes: string | null;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface ActionPhaseAssetRange {
  readonly id: string;
  readonly phaseId: string;
  readonly assetReferenceId: string;
  readonly sourceStartTime: number;
  readonly sourceEndTime: number;
  readonly notes: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface TwoParticipantSequenceDTO {
  readonly sequence: ActionSequence;
  readonly participantA: ActionParticipantSlot;
  readonly participantB: ActionParticipantSlot;
  readonly trackA: ActionParticipantTrack;
  readonly trackB: ActionParticipantTrack;
  readonly phases: readonly ActionPhase[];
  readonly trackPhases: readonly ActionTrackPhase[];
}
export interface SequenceTimelineDTO {
  readonly sequence: ActionSequence;
  readonly participants: readonly ActionParticipantSlot[];
  readonly tracks: readonly ActionParticipantTrack[];
  readonly phases: readonly ActionPhase[];
  readonly trackPhases: readonly ActionTrackPhase[];
  readonly videoRanges: readonly ActionPhaseAssetRange[];
  readonly interactions: readonly ActionInteractionPoint[];
}
export const ACTION_INTERACTION_TYPES = [
  'STRIKE',
  'BLOCK',
  'GRAB',
  'RELEASE',
  'EVADE',
  'THROW',
  'PUSH',
  'PULL',
  'CONTACT',
  'CUSTOM',
] as const;
export type ActionInteractionType = (typeof ACTION_INTERACTION_TYPES)[number];
export interface ActionInteractionPoint {
  readonly id: string;
  readonly sequenceId: string;
  readonly sourceSlotId: string;
  readonly targetSlotId: string;
  readonly interactionType: ActionInteractionType;
  readonly time: number;
  readonly targetBodyPart: ActionBodyPart | null;
  readonly distance: number | null;
  readonly facing: string | null;
  readonly relativePosition: string | null;
  readonly notes: string | null;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export const EXPRESSION_ACTION_RELATION_TYPES = [
  'ACCOMPANIMENT',
  'SEQUENCE',
  'TRIGGER',
  'OVERRIDE',
  'CUSTOM',
] as const;
export type ExpressionActionRelationType = (typeof EXPRESSION_ACTION_RELATION_TYPES)[number];
export const EXPRESSION_ACTION_PHASE_ALIGNMENTS = [
  'SYNC',
  'OFFSET',
  'INDEPENDENT',
  'NONE',
] as const;
export type ExpressionActionPhaseAlignment = (typeof EXPRESSION_ACTION_PHASE_ALIGNMENTS)[number];
export interface ExpressionAction {
  readonly id: string;
  readonly entryId: string;
  readonly expressionId: string;
  readonly actionId: string;
  readonly relationType: ExpressionActionRelationType;
  readonly intensity: number;
  readonly phaseAlignment: ExpressionActionPhaseAlignment;
  readonly phaseOffsetMs: number | null;
  readonly emotionContext: string | null;
  readonly performanceNotes: string | null;
  readonly promptDescription: string | null;
  readonly sortOrder: number;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
}
export interface ExpressionActionContext {
  readonly relation: ExpressionAction;
  readonly expression: Expression;
  readonly action: Action;
}
export const DIALOGUE_SOURCE_TYPES = ['MANUAL', 'IMPORTED', 'TEMPLATE', 'CUSTOM'] as const;
export type DialogueSourceType = (typeof DIALOGUE_SOURCE_TYPES)[number];
export interface DialogueParticipantSlot {
  readonly id: string;
  readonly dialogueCaseId: string;
  readonly slotId: string;
  readonly label: string;
  readonly role: string;
  readonly description: string | null;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface DialogueCase {
  readonly id: string;
  readonly entryId: string;
  readonly sourceType: string | null;
  readonly sceneContext: string | null;
  readonly dramaticGoal: string | null;
  readonly conflict: string | null;
  readonly overallRhythm: string | null;
  readonly emotionalArc: string | null;
  readonly dialogueStrategy: string | null;
  readonly performanceAnalysis: string | null;
  readonly promptAnalysis: string | null;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface DialogueTurn {
  readonly id: string;
  readonly dialogueCaseId: string;
  readonly index: number;
  readonly speakerSlotId: string;
  readonly text: string;
  readonly speechSpeed: number | null;
  readonly pause: number | null;
  readonly emphasis: string | null;
  readonly tone: string | null;
  readonly subtext: string | null;
  readonly intention: string | null;
  readonly responseToTurnId: string | null;
  readonly actionRef: string | null;
  readonly expressionRef: string | null;
  readonly gaze: string | null;
  readonly breath: string | null;
  readonly performanceNote: string | null;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface DialogueTimelineDTO {
  readonly dialogueCase: DialogueCase;
  readonly participantSlots: readonly DialogueParticipantSlot[];
  readonly turns: readonly DialogueTurn[];
}
export interface GlobalSceneTemplate {
  readonly id: string;
  readonly entryId: string | null;
  readonly name: string;
  readonly description: string | null;
  readonly locationHint: string | null;
  readonly timeOfDay: string | null;
  readonly sceneStructureJson: string | null;
  readonly architecture: string | null;
  readonly spatialStructureJson: string | null;
  readonly baseEnvironmentJson: string | null;
  readonly visualTraitsJson: string | null;
  readonly isBuiltIn: number;
  readonly sortOrder: number;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface TemplateSpatialAnchor {
  readonly id: string;
  readonly templateId: string;
  readonly type: string;
  readonly name: string;
  readonly positionX: number | null;
  readonly positionY: number | null;
  readonly positionZ: number | null;
  readonly facingYaw: number | null;
  readonly facingPitch: number | null;
  readonly facingRoll: number | null;
  readonly dimensionsWidth: number | null;
  readonly dimensionsHeight: number | null;
  readonly dimensionsDepth: number | null;
  readonly fixed: number;
  readonly assetRef: string | null;
  readonly description: string | null;
  readonly sortOrder: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface TemplateBlockingPreset {
  readonly id: string;
  readonly templateId: string;
  readonly name: string;
  readonly description: string | null;
  readonly isDefault: number;
  readonly sortOrder: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface TemplateParticipantSlot {
  readonly id: string;
  readonly presetId: string;
  readonly slotId: string;
  readonly label: string;
  readonly role: string | null;
  readonly sortOrder: number;
}
export interface TemplateActorMark {
  readonly id: string;
  readonly presetId: string;
  readonly slotId: string;
  readonly kind: string;
  readonly positionX: number | null;
  readonly positionY: number | null;
  readonly positionZ: number | null;
  readonly facingYaw: number | null;
  readonly facingPitch: number | null;
  readonly facingRoll: number | null;
  readonly hold: string | null;
  readonly time: number | null;
  readonly notes: string | null;
  readonly sortOrder: number;
}
export interface TemplateMovementPath {
  readonly id: string;
  readonly presetId: string;
  readonly slotId: string;
  readonly orderedPointsJson: string;
  readonly direction: string | null;
  readonly startTime: number | null;
  readonly endTime: number | null;
  readonly speed: number | null;
  readonly notes: string | null;
  readonly sortOrder: number;
}
export interface TemplateActionAxis {
  readonly id: string;
  readonly presetId: string;
  readonly startX: number;
  readonly startY: number;
  readonly startZ: number | null;
  readonly endX: number;
  readonly endY: number;
  readonly endZ: number | null;
  readonly notes: string | null;
  readonly sortOrder: number;
}
export interface TemplateCameraSetup {
  readonly id: string;
  readonly presetId: string;
  readonly cameraSlot: string;
  readonly positionX: number | null;
  readonly positionY: number | null;
  readonly positionZ: number | null;
  readonly facingYaw: number | null;
  readonly facingPitch: number | null;
  readonly facingRoll: number | null;
  readonly targetPositionJson: string | null;
  readonly shotSize: string | null;
  readonly lensRef: string | null;
  readonly movement: string | null;
  readonly notes: string | null;
  readonly sortOrder: number;
}
export interface TemplateInteractionPoint {
  readonly id: string;
  readonly presetId: string;
  readonly positionX: number | null;
  readonly positionY: number | null;
  readonly positionZ: number | null;
  readonly participantSlotIdsJson: string;
  readonly type: string | null;
  readonly notes: string | null;
  readonly sortOrder: number;
}
export interface TemplateImpactPoint {
  readonly id: string;
  readonly presetId: string;
  readonly positionX: number | null;
  readonly positionY: number | null;
  readonly positionZ: number | null;
  readonly participantSlotIdsJson: string;
  readonly type: string | null;
  readonly notes: string | null;
  readonly sortOrder: number;
}
export interface SceneTemplateSummary {
  readonly id: string;
  readonly entryId: string | null;
  readonly name: string;
  readonly description: string | null;
  readonly architecture: string | null;
  readonly anchorCount: number;
  readonly blockingPresetCount: number;
  readonly isBuiltIn: number;
  readonly sortOrder: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface SceneTemplateDetail {
  readonly template: GlobalSceneTemplate;
  readonly anchors: readonly TemplateSpatialAnchor[];
  readonly blockingPresets: readonly TemplateBlockingPreset[];
  readonly participantSlots: readonly TemplateParticipantSlot[];
  readonly actorMarks: readonly TemplateActorMark[];
  readonly movementPaths: readonly TemplateMovementPath[];
  readonly actionAxes: readonly TemplateActionAxis[];
  readonly cameraSetups: readonly TemplateCameraSetup[];
  readonly interactionPoints: readonly TemplateInteractionPoint[];
  readonly impactPoints: readonly TemplateImpactPoint[];
  readonly assetRefs: readonly DatabaseEntryAssetRef[];
}
export const DATABASE_LINK_STATES = [
  'LINKED',
  'UPDATE_AVAILABLE',
  'DISCONNECTED',
  'SOURCE_MISSING',
  'LOCAL_FORK',
] as const;
export type DatabaseLinkState = (typeof DATABASE_LINK_STATES)[number];
export const DATABASE_ENTRY_BINDING_STATES = [
  'CURRENT',
  'UPDATE_AVAILABLE',
  'LOCAL_MODIFIED',
  'SOURCE_MISSING',
  'DISCONNECTED',
  'FORKED',
] as const;
export type DatabaseEntryBindingState = (typeof DATABASE_ENTRY_BINDING_STATES)[number];
export const DATABASE_ENTRY_BINDING_RELATIONSHIPS = ['REFERENCE', 'COPY', 'FORK'] as const;
export type DatabaseEntryBindingRelationship =
  (typeof DATABASE_ENTRY_BINDING_RELATIONSHIPS)[number];
export interface DatabaseEntryBinding {
  readonly id: string;
  readonly projectId: string;
  readonly sourceEntryId: string;
  readonly sourceVersionId: string | null;
  readonly sourceChecksum: string | null;
  readonly localEntryId: string | null;
  readonly localVersionId: string | null;
  readonly bindingState: DatabaseEntryBindingState;
  readonly relationshipType: DatabaseEntryBindingRelationship;
  readonly lastSyncedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface DatabaseEntryBindingDetail extends DatabaseEntryBinding {
  readonly sourceEntryName: string | null;
  readonly sourceEntryCategory: string | null;
  readonly sourceEntryFingerprint: string | null;
  readonly workScope?: WorkScopeRef;
  readonly status?: BindingStatus;
}
export interface DatabaseEntryBindingSnapshot {
  readonly id: string;
  readonly linkId: string;
  readonly sourceEntryId: string;
  readonly sourceVersionId: string | null;
  readonly sourceChecksum: string | null;
  readonly snapshotChecksum: string | null;
  readonly snapshotPayload: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export const WORK_SCOPE_TYPES = ['PROJECT'] as const;
export type WorkScopeType = (typeof WORK_SCOPE_TYPES)[number];
export interface WorkScopeRef {
  readonly scopeType: WorkScopeType;
  readonly scopeId: string;
}
export const BINDING_STATUSES = [
  'CURRENT',
  'UPDATE_AVAILABLE',
  'SOURCE_MISSING',
  'DISCONNECTED',
  'LOCAL_FORK',
] as const;
export type BindingStatus = (typeof BINDING_STATUSES)[number];
export function toBindingStatus(state: DatabaseEntryBindingState): BindingStatus {
  switch (state) {
    case 'CURRENT':
    case 'UPDATE_AVAILABLE':
    case 'SOURCE_MISSING':
    case 'DISCONNECTED':
      return state;
    case 'LOCAL_MODIFIED':
    case 'FORKED':
      return 'LOCAL_FORK';
    default:
      return 'DISCONNECTED';
  }
}
export interface WorkScopeBinding {
  readonly binding: DatabaseEntryBinding;
  readonly workScope: WorkScopeRef;
  readonly status: BindingStatus;
}
export function createProjectScopeRef(projectId: string): WorkScopeRef {
  return { scopeType: 'PROJECT', scopeId: projectId };
}
export function isValidWorkScopeRef(ref: WorkScopeRef): boolean {
  return (
    WORK_SCOPE_TYPES.includes(ref.scopeType) &&
    typeof ref.scopeId === 'string' &&
    ref.scopeId.length > 0
  );
}
export const LOCATION_TYPES = ['INTERIOR', 'EXTERIOR', 'MIXED', 'UNDEFINED'] as const;
export type LocationType = string;
export const INDOOR_OUTDOOR_TYPES = ['INDOOR', 'OUTDOOR', 'BOTH', 'UNDEFINED'] as const;
export type IndoorOutdoorType = string;
export interface LocationDimensions {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
}
export interface LocationScaleMetadata {
  readonly approximateArea?: number;
  readonly capacity?: number;
  readonly floors?: number;
}
export interface LocationVisualTrait {
  readonly category: string;
  readonly value: string;
  readonly priority?: number;
}
export interface LocationBaseEnvironment {
  readonly architecturalStyle?: string;
  readonly permanentFixtures?: readonly string[];
  readonly structuralMaterials?: readonly string[];
  readonly defaultAmbientLevel?: string;
  readonly permanentAtmosphere?: readonly string[];
  readonly customProperties?: Record<string, unknown>;
}
export interface CoverAssetRef {
  readonly assetId: string | null;
  readonly assetVersionId?: string | null;
}
export const LOCATION_ARCHIVE_STATUSES = ['ACTIVE', 'ARCHIVED'] as const;
export type LocationArchiveStatus = (typeof LOCATION_ARCHIVE_STATUSES)[number];
export interface Location {
  readonly id: string;
  readonly projectId: string;
  readonly name: string;
  readonly type: LocationType;
  readonly indoorOutdoor: IndoorOutdoorType;
  readonly description: string | null;
  readonly architectureSummary: string | null;
  readonly dimensions: LocationDimensions | null;
  readonly scaleMetadata: LocationScaleMetadata | null;
  readonly visualTraits: readonly LocationVisualTrait[];
  readonly baseEnvironment: LocationBaseEnvironment | null;
  readonly coverAssetRef: CoverAssetRef | null;
  readonly archiveStatus: LocationArchiveStatus;
  readonly archivedAt: string | null;
  readonly sortOrder: number;
  readonly spatialAreaId: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface CreateLocationInput {
  readonly projectId: string;
  readonly name: string;
  readonly type?: LocationType;
  readonly indoorOutdoor?: IndoorOutdoorType;
  readonly description?: string | null;
  readonly architectureSummary?: string | null;
  readonly dimensions?: LocationDimensions | null;
  readonly scaleMetadata?: LocationScaleMetadata | null;
  readonly visualTraits?: readonly LocationVisualTrait[];
  readonly baseEnvironment?: LocationBaseEnvironment | null;
  readonly coverAssetRef?: CoverAssetRef | null;
  readonly sortOrder?: number;
  readonly spatialAreaId?: string | null;
}
export interface UpdateLocationInput {
  readonly name?: string;
  readonly type?: LocationType;
  readonly indoorOutdoor?: IndoorOutdoorType;
  readonly description?: string | null;
  readonly architectureSummary?: string | null;
  readonly dimensions?: LocationDimensions | null;
  readonly scaleMetadata?: LocationScaleMetadata | null;
  readonly visualTraits?: readonly LocationVisualTrait[];
  readonly baseEnvironment?: LocationBaseEnvironment | null;
  readonly coverAssetRef?: CoverAssetRef | null;
  readonly archiveStatus?: LocationArchiveStatus;
  readonly sortOrder?: number;
  readonly spatialAreaId?: string | null;
}
export interface LocationSpatialContext {
  readonly location: Location;
  readonly spatialArea: SpatialArea | null;
  readonly region: Region | null;
  readonly worldMap: WorldMap | null;
}
export interface SceneWeatherState {
  readonly condition: string;
  readonly intensity?: number;
  readonly description?: string;
}
export type SceneLightsState = 'ON' | 'OFF' | 'PARTIAL' | 'EMERGENCY' | string;
export interface SceneHazardState {
  readonly status: string;
  readonly description?: string;
}
export interface SceneEnvironmentState {
  readonly id: string;
  readonly projectId: string;
  readonly sceneId: string;
  readonly locationId: string;
  readonly timeOfDay: string | null;
  readonly weather: SceneWeatherState | null;
  readonly season: string | null;
  readonly rain: SceneHazardState | null;
  readonly snow: SceneHazardState | null;
  readonly fog: SceneHazardState | null;
  readonly smoke: SceneHazardState | null;
  readonly crowdDensity: number | null;
  readonly temporaryDressing: string | null;
  readonly temporaryPropCondition: string | null;
  readonly lightsState: SceneLightsState | null;
  readonly damageState: SceneHazardState | null;
  readonly fireState: SceneHazardState | null;
  readonly floodState: SceneHazardState | null;
  readonly dustState: SceneHazardState | null;
  readonly name: string;
  readonly lighting: string | null;
  readonly atmosphere: string | null;
  readonly environmentDetailsJson: string | null;
  readonly isDefault: number;
  readonly sortOrder: number;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface CreateSceneEnvironmentStateInput {
  readonly projectId: string;
  readonly sceneId: string;
  readonly locationId: string;
  readonly timeOfDay?: string | null;
  readonly weather?: SceneWeatherState | null;
  readonly season?: string | null;
  readonly rain?: SceneHazardState | null;
  readonly snow?: SceneHazardState | null;
  readonly fog?: SceneHazardState | null;
  readonly smoke?: SceneHazardState | null;
  readonly crowdDensity?: number | null;
  readonly temporaryDressing?: string | null;
  readonly temporaryPropCondition?: string | null;
  readonly lightsState?: SceneLightsState | null;
  readonly damageState?: SceneHazardState | null;
  readonly fireState?: SceneHazardState | null;
  readonly floodState?: SceneHazardState | null;
  readonly dustState?: SceneHazardState | null;
  readonly name?: string;
  readonly lighting?: string | null;
  readonly atmosphere?: string | null;
  readonly environmentDetailsJson?: string | null;
  readonly metadata?: string | null;
}
export interface UpdateSceneEnvironmentStateInput {
  readonly locationId?: string;
  readonly timeOfDay?: string | null;
  readonly weather?: SceneWeatherState | null;
  readonly season?: string | null;
  readonly rain?: SceneHazardState | null;
  readonly snow?: SceneHazardState | null;
  readonly fog?: SceneHazardState | null;
  readonly smoke?: SceneHazardState | null;
  readonly crowdDensity?: number | null;
  readonly temporaryDressing?: string | null;
  readonly temporaryPropCondition?: string | null;
  readonly lightsState?: SceneLightsState | null;
  readonly damageState?: SceneHazardState | null;
  readonly fireState?: SceneHazardState | null;
  readonly floodState?: SceneHazardState | null;
  readonly dustState?: SceneHazardState | null;
  readonly name?: string;
  readonly lighting?: string | null;
  readonly atmosphere?: string | null;
  readonly environmentDetailsJson?: string | null;
  readonly metadata?: string | null;
}
export const SPATIAL_ANCHOR_TYPES = [
  'DOOR',
  'WINDOW',
  'STAIRS',
  'TABLE',
  'SEAT',
  'VEHICLE',
  'ENTRANCE',
  'EXIT',
  'PROP',
  'FIXTURE',
  'ZONE',
  'CUSTOM',
] as const;
export type SpatialAnchorType = string;
export interface SpatialPosition {
  readonly x: number;
  readonly y: number;
  readonly z?: number;
}
export interface SpatialOrientation {
  readonly yaw: number;
  readonly pitch?: number;
  readonly roll?: number;
}
export interface SpatialDimensions {
  readonly width: number;
  readonly height?: number;
  readonly depth?: number;
}
export interface SpatialAnchor {
  readonly id: string;
  readonly projectId: string;
  readonly locationId: string;
  readonly type: SpatialAnchorType;
  readonly name: string;
  readonly position: SpatialPosition | null;
  readonly orientation: SpatialOrientation | null;
  readonly dimensions: SpatialDimensions | null;
  readonly fixed: boolean;
  readonly assetRef: string | null;
  readonly description: string | null;
  readonly metadata: string | null;
  readonly deletedAt: string | null;
  readonly sortOrder: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface CreateSpatialAnchorInput {
  readonly projectId: string;
  readonly locationId: string;
  readonly type: SpatialAnchorType;
  readonly name: string;
  readonly position?: SpatialPosition | null;
  readonly orientation?: SpatialOrientation | null;
  readonly dimensions?: SpatialDimensions | null;
  readonly fixed?: boolean;
  readonly assetRef?: string | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}
export interface UpdateSpatialAnchorInput {
  readonly type?: SpatialAnchorType;
  readonly name?: string;
  readonly position?: SpatialPosition | null;
  readonly orientation?: SpatialOrientation | null;
  readonly dimensions?: SpatialDimensions | null;
  readonly fixed?: boolean;
  readonly assetRef?: string | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}
export const BLOCKING_ACTOR_MARK_KINDS = [
  'START',
  'END',
  'INTERMEDIATE',
  'HOLD',
  'CUSTOM',
] as const;
export type BlockingActorMarkKind = (typeof BLOCKING_ACTOR_MARK_KINDS)[number];
export interface BlockingParticipantSlot {
  readonly slotId: string;
  readonly label: string;
  readonly role?: string | null;
  readonly sortOrder: number;
}
export interface BlockingActorMark {
  readonly id: string;
  readonly presetId: string;
  readonly slotId: string;
  readonly kind: BlockingActorMarkKind;
  readonly position: SpatialPosition | null;
  readonly facing: SpatialOrientation | null;
  readonly hold?: string | null;
  readonly time?: number | null;
  readonly notes?: string | null;
  readonly sortOrder: number;
}
export interface BlockingMovementPath {
  readonly id: string;
  readonly presetId: string;
  readonly slotId: string;
  readonly orderedPoints: readonly SpatialPosition[];
  readonly direction?: string | null;
  readonly startTime?: number | null;
  readonly endTime?: number | null;
  readonly speed?: number | null;
  readonly notes?: string | null;
  readonly sortOrder: number;
}
export interface BlockingActionAxis {
  readonly id: string;
  readonly presetId: string;
  readonly start: SpatialPosition;
  readonly end: SpatialPosition;
  readonly notes?: string | null;
  readonly sortOrder: number;
}
export interface BlockingCameraSetup {
  readonly id: string;
  readonly presetId: string;
  readonly cameraSlot: string;
  readonly position: SpatialPosition | null;
  readonly facing: SpatialOrientation | null;
  readonly targetPosition?: SpatialPosition | null;
  readonly shotSize?: string | null;
  readonly lensRef?: string | null;
  readonly movement?: string | null;
  readonly notes?: string | null;
  readonly sortOrder: number;
}
export interface BlockingInteractionPoint {
  readonly id: string;
  readonly presetId: string;
  readonly position: SpatialPosition | null;
  readonly participantSlotIds: readonly string[];
  readonly type?: string | null;
  readonly notes?: string | null;
  readonly sortOrder: number;
}
export interface BlockingImpactPoint {
  readonly id: string;
  readonly presetId: string;
  readonly position: SpatialPosition | null;
  readonly participantSlotIds: readonly string[];
  readonly type?: string | null;
  readonly notes?: string | null;
  readonly sortOrder: number;
}
export interface BlockingPreset {
  readonly id: string;
  readonly projectId: string;
  readonly locationId: string;
  readonly name: string;
  readonly description: string | null;
  readonly participantSlots: readonly BlockingParticipantSlot[];
  readonly actorMarks: readonly BlockingActorMark[];
  readonly movementPaths: readonly BlockingMovementPath[];
  readonly actionAxes: readonly BlockingActionAxis[];
  readonly cameraSetups: readonly BlockingCameraSetup[];
  readonly interactionPoints: readonly BlockingInteractionPoint[];
  readonly impactPoints: readonly BlockingImpactPoint[];
  readonly previewData: Record<string, unknown> | null;
  readonly metadata: Record<string, unknown> | null;
  readonly isDefault: boolean;
  readonly sortOrder: number;
  readonly deletedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface CreateBlockingPresetInput {
  readonly projectId: string;
  readonly locationId: string;
  readonly name: string;
  readonly description?: string | null;
  readonly participantSlots?: readonly BlockingParticipantSlot[];
  readonly actorMarks?: readonly BlockingActorMark[];
  readonly movementPaths?: readonly BlockingMovementPath[];
  readonly actionAxes?: readonly BlockingActionAxis[];
  readonly cameraSetups?: readonly BlockingCameraSetup[];
  readonly interactionPoints?: readonly BlockingInteractionPoint[];
  readonly impactPoints?: readonly BlockingImpactPoint[];
  readonly previewData?: Record<string, unknown> | null;
  readonly metadata?: Record<string, unknown> | null;
  readonly isDefault?: boolean;
  readonly sortOrder?: number;
}
export interface UpdateBlockingPresetInput {
  readonly name?: string;
  readonly description?: string | null;
  readonly participantSlots?: readonly BlockingParticipantSlot[];
  readonly actorMarks?: readonly BlockingActorMark[];
  readonly movementPaths?: readonly BlockingMovementPath[];
  readonly actionAxes?: readonly BlockingActionAxis[];
  readonly cameraSetups?: readonly BlockingCameraSetup[];
  readonly interactionPoints?: readonly BlockingInteractionPoint[];
  readonly impactPoints?: readonly BlockingImpactPoint[];
  readonly previewData?: Record<string, unknown> | null;
  readonly metadata?: Record<string, unknown> | null;
  readonly isDefault?: boolean;
  readonly sortOrder?: number;
}
export interface LocationContext {
  readonly locationId: string | null;
  readonly projectId: string;
  readonly boundSceneCount: number;
  readonly hasActiveAssetReferences: boolean;
}
export interface LocationDeleteGuardResult {
  readonly canDelete: boolean;
  readonly references: readonly LocationDeleteGuardReference[];
}
export interface LocationDeleteGuardReference {
  readonly sourceType: string;
  readonly sourceId: string;
  readonly description: string;
}
export const LOCATION_ASSET_ROLES = [
  'LOCATION_PLAN',
  'LOCATION_CONCEPT_ART',
  'LOCATION_REFERENCE',
  'LOCATION_PHOTO',
  'LOCATION_ATMOSPHERE',
  'OTHER',
] as const;
export type LocationAssetRole = (typeof LOCATION_ASSET_ROLES)[number];
export const LOCATION_OPERATION_TYPES = [
  'CREATE_LOCATION',
  'UPDATE_LOCATION',
  'DELETE_LOCATION',
  'ARCHIVE_LOCATION',
  'RESTORE_LOCATION',
  'REORDER_LOCATION',
  'CREATE_ENVIRONMENT_STATE',
  'UPDATE_ENVIRONMENT_STATE',
  'DELETE_ENVIRONMENT_STATE',
  'CREATE_SPATIAL_ANCHOR',
  'UPDATE_SPATIAL_ANCHOR',
  'DELETE_SPATIAL_ANCHOR',
  'CREATE_BLOCKING_PRESET',
  'UPDATE_BLOCKING_PRESET',
  'DELETE_BLOCKING_PRESET',
  'BIND_LOCATION_ASSET',
  'UNBIND_LOCATION_ASSET',
  'BIND_SCENE_LOCATION',
  'UNBIND_SCENE_LOCATION',
] as const;
export type LocationOperationType = (typeof LOCATION_OPERATION_TYPES)[number];
export const DATABASE_ENTRY_OPERATION_TYPES = [
  'CREATE_DATABASE_ENTRY',
  'UPDATE_DATABASE_ENTRY',
  'DELETE_DATABASE_ENTRY',
  'CREATE_FACS_UNIT',
  'UPDATE_FACS_UNIT',
  'DELETE_FACS_UNIT',
  'CREATE_EXPRESSION',
  'UPDATE_EXPRESSION',
  'DELETE_EXPRESSION',
  'CREATE_ACTION',
  'UPDATE_ACTION',
  'DELETE_ACTION',
  'IMPORT_GLOBAL_TO_PROJECT',
  'COPY_PROJECT_TO_GLOBAL',
] as const;
export type DatabaseEntryOperationType = (typeof DATABASE_ENTRY_OPERATION_TYPES)[number];
export {
  validateSpatialPosition,
  validateSpatialOrientation,
  validateSpatialDimensions,
  validateSpatialAnchorCreateInput,
  validateSpatialAnchorUpdateInput,
  validateSpatialAnchor,
} from './validator/spatial-anchor-validator';
export type {
  SpatialAnchorValidationError,
  SpatialAnchorValidationResult,
} from './validator/spatial-anchor-validator';
export {
  validateBlockingParticipantSlot,
  validateBlockingActorMark,
  validateBlockingMovementPath,
  validateBlockingActionAxis,
  validateBlockingCameraSetup,
  validateBlockingInteractionPoint,
  validateBlockingImpactPoint,
  validateBlockingPresetCreateInput,
  validateBlockingPresetUpdateInput,
  validateBlockingPreset,
} from './validator/blocking-preset-validator';
export type {
  BlockingPresetValidationError,
  BlockingPresetValidationResult,
} from './validator/blocking-preset-validator';
export {
  validateExtent,
  isValidCoordSystem,
  isValidWorldMapStatus,
  isValidRegionType,
  isValidSpatialAreaType,
  isValidSpatialRelationDirection,
  validateSpatialPositionForArea,
  validateWorldMapCreateInput,
  validateWorldMapUpdateInput,
  validateRegionCreateInput,
  validateRegionUpdateInput,
  validateSpatialAreaCreateInput,
  validateSpatialAreaUpdateInput,
  validateSpatialRelationCreateInput,
  validateSpatialRelationUpdateInput,
  isValidMapUnit,
  validateMapScale,
  isValidTransportMode,
  isValidPassability,
  isValidMapImportSourceType,
  validateMapImportSource,
  isValidMapExportFormat,
  validateMapExportManifest,
  validateCalibrationInput,
  isValidTerrainEditRegionType,
  isValidTerrainSemanticType,
  isValidWaterType,
  isValidVegetationCategory,
  isValidInfrastructureType,
  isValidTerrainEditOperationType,
  validateElevationMapping,
  validateTerrainEditRegionExtent,
  validateCreateTerrainEditRegionInput,
  validateCreateTerrainEditOperationInput,
  validateCreateTerrainRegionSemanticsInput,
} from './validator/world-map-validator';
export type {
  WorldMapValidationError,
  WorldMapValidationResult,
} from './validator/world-map-validator';
export interface SceneTemplateCopyProvenance {
  readonly sourceScope: 'GLOBAL';
  readonly sourceEntryId: string;
  readonly sourceTemplateId: string;
  readonly sourceVersion: string | null;
  readonly sourceFingerprint: string | null;
  readonly copiedAt: string;
  readonly copyMode: 'COPY_ONCE';
}
export interface SceneTemplateCopyIdMap {
  readonly locationIdMap: Readonly<Record<string, string>>;
  readonly anchorIdMap: Readonly<Record<string, string>>;
  readonly presetIdMap: Readonly<Record<string, string>>;
}
export interface SceneTemplateCopyResult {
  readonly locationId: string;
  readonly provenance: SceneTemplateCopyProvenance;
  readonly idMap: SceneTemplateCopyIdMap;
  readonly anchorCount: number;
  readonly presetCount: number;
  readonly referenceAssetCount?: number;
  readonly unresolvedReferenceAssetCount?: number;
}
export interface ProjectLocationSaveProvenance {
  readonly sourceScope: 'PROJECT';
  readonly sourceProjectId: string;
  readonly sourceLocationId: string;
  readonly sourceLocationName: string;
  readonly savedAt: string;
  readonly saveMode: 'COPY_ONCE';
}
export interface ProjectLocationSaveIdMap {
  readonly entryId: string;
  readonly templateId: string;
  readonly anchorIdMap: Readonly<Record<string, string>>;
  readonly presetIdMap: Readonly<Record<string, string>>;
}
export interface ProjectLocationSaveSelectedAsset {
  readonly assetRef: string;
  readonly label?: string;
}
export interface ProjectLocationSaveInput {
  readonly projectId: string;
  readonly locationId: string;
  readonly name?: string;
  readonly description?: string;
  readonly category?: string;
  readonly selectedTags?: readonly string[];
  readonly selectedAssets?: readonly ProjectLocationSaveSelectedAsset[];
}
export interface ProjectLocationSaveResult {
  readonly entryId: string;
  readonly templateId: string;
  readonly provenance: ProjectLocationSaveProvenance;
  readonly idMap: ProjectLocationSaveIdMap;
  readonly anchorCount: number;
  readonly presetCount: number;
  readonly tagCount: number;
  readonly assetCount: number;
}
export interface DatabaseEntryAssetRef {
  readonly id: string;
  readonly entryId: string;
  readonly assetEntryId: string;
  readonly relationshipType: string;
  readonly label: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export const WORLD_MAP_COORD_SYSTEMS = ['LOGICAL_2D'] as const;
export type WorldMapCoordSystem = (typeof WORLD_MAP_COORD_SYSTEMS)[number];
export const WORLD_MAP_STATUSES = ['DRAFT', 'ACTIVE', 'ARCHIVED'] as const;
export type WorldMapStatus = (typeof WORLD_MAP_STATUSES)[number];
export interface WorldMapExtent {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}
export interface WorldMap {
  readonly id: string;
  readonly projectId: string;
  readonly name: string;
  readonly coordSystem: WorldMapCoordSystem;
  readonly status: WorldMapStatus;
  readonly extent: WorldMapExtent | null;
  readonly scale: MapScale | null;
  readonly description: string | null;
  readonly metadata: string | null;
  readonly sortOrder: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
}
export interface CreateWorldMapInput {
  readonly projectId: string;
  readonly name: string;
  readonly coordSystem?: WorldMapCoordSystem;
  readonly status?: WorldMapStatus;
  readonly extent?: WorldMapExtent | null;
  readonly scale?: MapScale | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}
export interface UpdateWorldMapInput {
  readonly name?: string;
  readonly coordSystem?: WorldMapCoordSystem;
  readonly status?: WorldMapStatus;
  readonly extent?: WorldMapExtent | null;
  readonly scale?: MapScale | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}
export const REGION_TYPES = [
  'DISTRICT',
  'NEIGHBORHOOD',
  'CAMPUS',
  'ZONE',
  'DISTRICT_GROUP',
  'CUSTOM',
] as const;
export type RegionType = (typeof REGION_TYPES)[number];
export interface Region {
  readonly id: string;
  readonly projectId: string;
  readonly worldMapId: string;
  readonly name: string;
  readonly type: RegionType;
  readonly extent: WorldMapExtent | null;
  readonly description: string | null;
  readonly metadata: string | null;
  readonly sortOrder: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
}
export interface CreateRegionInput {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly name: string;
  readonly type?: RegionType;
  readonly extent?: WorldMapExtent | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}
export interface UpdateRegionInput {
  readonly name?: string;
  readonly type?: RegionType;
  readonly extent?: WorldMapExtent | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}
export const SPATIAL_AREA_TYPES = [
  'BUILDING',
  'ROOM',
  'FLOOR',
  'OUTDOOR_SPACE',
  'LANDMARK',
  'INTERSECTION',
  'PATHWAY',
  'WATER_BODY',
  'VEGETATION',
  'CUSTOM',
] as const;
export type SpatialAreaType = (typeof SPATIAL_AREA_TYPES)[number];
export interface SpatialArea {
  readonly id: string;
  readonly projectId: string;
  readonly regionId: string;
  readonly worldMapId: string;
  readonly name: string;
  readonly type: SpatialAreaType;
  readonly position: SpatialPosition | null;
  readonly extent: WorldMapExtent | null;
  readonly description: string | null;
  readonly metadata: string | null;
  readonly sortOrder: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
}
export interface CreateSpatialAreaInput {
  readonly projectId: string;
  readonly regionId: string;
  readonly worldMapId: string;
  readonly name: string;
  readonly type?: SpatialAreaType;
  readonly position?: SpatialPosition | null;
  readonly extent?: WorldMapExtent | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}
export interface UpdateSpatialAreaInput {
  readonly name?: string;
  readonly type?: SpatialAreaType;
  readonly position?: SpatialPosition | null;
  readonly extent?: WorldMapExtent | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}
export const SPATIAL_RELATION_DIRECTIONS = [
  'NORTH',
  'SOUTH',
  'EAST',
  'WEST',
  'NORTH_EAST',
  'NORTH_WEST',
  'SOUTH_EAST',
  'SOUTH_WEST',
  'ADJACENT',
  'CONTAINS',
  'CONTAINED_BY',
  'OVERLAPS',
  'CONNECTS',
  'CUSTOM',
] as const;
export type SpatialRelationDirection = (typeof SPATIAL_RELATION_DIRECTIONS)[number];
export interface SpatialRelation {
  readonly id: string;
  readonly projectId: string;
  readonly worldMapId: string;
  readonly sourceAreaId: string;
  readonly targetAreaId: string;
  readonly direction: SpatialRelationDirection;
  readonly distance: number | null;
  readonly label: string | null;
  readonly description: string | null;
  readonly metadata: string | null;
  readonly sortOrder: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
}
export interface CreateSpatialRelationInput {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly sourceAreaId: string;
  readonly targetAreaId: string;
  readonly direction: SpatialRelationDirection;
  readonly distance?: number | null;
  readonly label?: string | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}
export interface UpdateSpatialRelationInput {
  readonly direction?: SpatialRelationDirection;
  readonly distance?: number | null;
  readonly label?: string | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}
export type TerrainId = string;
export type MapFeatureId = string;
export type PlaceId = string;
export type RouteId = string;
export type WaypointId = string;
export const MAP_UNITS = ['METER', 'KILOMETER', 'FOOT', 'YARD', 'MILE', 'CUSTOM'] as const;
export type MapUnit = (typeof MAP_UNITS)[number];
export interface MapScale {
  readonly metersPerUnit: number;
  readonly unit: MapUnit;
  readonly label: string | null;
}
export interface CalibrationInput {
  readonly pointA: SpatialPosition;
  readonly pointB: SpatialPosition;
  readonly actualDistance: number;
  readonly unit: MapUnit;
  readonly label?: string | null;
}
export interface CalibrationResult {
  readonly scale: MapScale;
  readonly logicalDistance: number;
  readonly actualDistanceMeters: number;
}
export const TRANSPORT_MODES = [
  'WALK',
  'HORSE',
  'CAR',
  'TRAIN',
  'FLIGHT',
  'SHIP',
  'CUSTOM',
] as const;
export type TransportMode = (typeof TRANSPORT_MODES)[number];
export const PASSABILITIES = [
  'PASSABLE',
  'IMPASSABLE',
  'RESTRICTED',
  'SEASONAL',
  'CUSTOM',
] as const;
export type Passability = (typeof PASSABILITIES)[number];
export const MAP_IMPORT_SOURCE_TYPES = ['FILE_2D', 'MANUAL', 'API', 'CUSTOM'] as const;
export type MapImportSourceType = (typeof MAP_IMPORT_SOURCE_TYPES)[number];
export interface MapImportSource {
  readonly sourceType: MapImportSourceType;
  readonly format: string | null;
  readonly label: string | null;
}
export const MAP_EXPORT_FORMATS = ['JSON', 'CUSTOM'] as const;
export type MapExportFormat = (typeof MAP_EXPORT_FORMATS)[number];
export interface MapExportManifest {
  readonly schemaVersion: string;
  readonly worldMapId: string;
  readonly exportedAt: string;
  readonly format: MapExportFormat;
  readonly metadata: string | null;
}
export const TERRAIN_EDIT_REGION_TYPES = ['ZONE', 'AREA', 'STRIP', 'POINT', 'CUSTOM'] as const;
export type TerrainEditRegionType = (typeof TERRAIN_EDIT_REGION_TYPES)[number];
export const TERRAIN_SEMANTIC_TYPES = [
  'GROUND',
  'MOUNTAIN',
  'VALLEY',
  'RIVERBED',
  'FOREST',
  'URBAN',
  'ROAD_LIKE',
  'CUSTOM',
] as const;
export type TerrainSemanticType = (typeof TERRAIN_SEMANTIC_TYPES)[number];
export const WATER_TYPES = ['LAKE', 'RIVER', 'POND', 'OCEAN', 'POOL', 'CUSTOM'] as const;
export type WaterType = (typeof WATER_TYPES)[number];
export const VEGETATION_CATEGORIES = [
  'GRASSLAND',
  'SHRUBLAND',
  'FOREST',
  'WETLAND',
  'CROPLAND',
  'CUSTOM',
] as const;
export type VegetationCategory = (typeof VEGETATION_CATEGORIES)[number];
export const INFRASTRUCTURE_TYPES = [
  'ROAD',
  'PATH',
  'BRIDGE',
  'TUNNEL',
  'WALL',
  'FOUNDATION',
  'CUSTOM',
] as const;
export type InfrastructureType = (typeof INFRASTRUCTURE_TYPES)[number];
export const TERRAIN_EDIT_OPERATION_TYPES = [
  'ELEVATION_OFFSET',
  'SET_ELEVATION',
  'FLATTEN',
  'SLOPE',
] as const;
export type TerrainEditOperationType = (typeof TERRAIN_EDIT_OPERATION_TYPES)[number];
export interface ElevationMapping {
  readonly minElevationMeters: number;
  readonly maxElevationMeters: number;
  readonly heightmapMinValue: number;
  readonly heightmapMaxValue: number;
}
export interface TerrainEditRegionExtent {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}
export interface TerrainEditRegion {
  readonly id: string;
  readonly projectId: string;
  readonly terrainId: string;
  readonly name: string;
  readonly type: TerrainEditRegionType;
  readonly extent: TerrainEditRegionExtent | null;
  readonly description: string | null;
  readonly metadata: string | null;
  readonly sortOrder: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
}
export interface CreateTerrainEditRegionInput {
  readonly projectId: string;
  readonly terrainId: string;
  readonly name: string;
  readonly type?: TerrainEditRegionType;
  readonly extent?: TerrainEditRegionExtent | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}
export interface UpdateTerrainEditRegionInput {
  readonly name?: string;
  readonly type?: TerrainEditRegionType;
  readonly extent?: TerrainEditRegionExtent | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}
export interface ElevationOffsetParameters {
  readonly deltaMeters: number;
}
export interface SetElevationParameters {
  readonly elevationMeters: number;
}
export interface FlattenParameters {
  readonly targetElevationMeters: number;
  readonly falloffMeters?: number;
}
export interface SlopeParameters {
  readonly startElevationMeters: number;
  readonly endElevationMeters: number;
  readonly directionDegrees: number;
}
export type TerrainEditOperationParameters =
  ElevationOffsetParameters | SetElevationParameters | FlattenParameters | SlopeParameters;
export interface TerrainEditOperation {
  readonly id: string;
  readonly projectId: string;
  readonly terrainId: string;
  readonly regionId: string | null;
  readonly operationType: TerrainEditOperationType;
  readonly parametersJson: string;
  readonly sortOrder: number;
  readonly enabled: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
}
export interface CreateTerrainEditOperationInput {
  readonly projectId: string;
  readonly terrainId: string;
  readonly regionId: string | null;
  readonly operationType: TerrainEditOperationType;
  readonly parametersJson: string;
  readonly sortOrder?: number;
  readonly enabled?: boolean;
}
export interface UpdateTerrainEditOperationInput {
  readonly regionId?: string | null;
  readonly operationType?: TerrainEditOperationType;
  readonly parametersJson?: string;
  readonly sortOrder?: number;
  readonly enabled?: boolean;
}
export interface TerrainRegionSemantics {
  readonly id: string;
  readonly projectId: string;
  readonly terrainId: string;
  readonly regionId: string;
  readonly waterType: WaterType | null;
  readonly waterSurfaceElevationMeters: number | null;
  readonly waterMetadata: string | null;
  readonly vegetationCategory: VegetationCategory | null;
  readonly vegetationDensity: number | null;
  readonly vegetationMetadata: string | null;
  readonly infrastructureType: InfrastructureType | null;
  readonly infrastructureMetadata: string | null;
  readonly passability: Passability | null;
  readonly semanticType: TerrainSemanticType | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export interface CreateTerrainRegionSemanticsInput {
  readonly projectId: string;
  readonly terrainId: string;
  readonly regionId: string;
  readonly waterType?: WaterType | null;
  readonly waterSurfaceElevationMeters?: number | null;
  readonly waterMetadata?: string | null;
  readonly vegetationCategory?: VegetationCategory | null;
  readonly vegetationDensity?: number | null;
  readonly vegetationMetadata?: string | null;
  readonly infrastructureType?: InfrastructureType | null;
  readonly infrastructureMetadata?: string | null;
  readonly passability?: Passability | null;
  readonly semanticType?: TerrainSemanticType | null;
}
export interface UpdateTerrainRegionSemanticsInput {
  readonly waterType?: WaterType | null;
  readonly waterSurfaceElevationMeters?: number | null;
  readonly waterMetadata?: string | null;
  readonly vegetationCategory?: VegetationCategory | null;
  readonly vegetationDensity?: number | null;
  readonly vegetationMetadata?: string | null;
  readonly infrastructureType?: InfrastructureType | null;
  readonly infrastructureMetadata?: string | null;
  readonly passability?: Passability | null;
  readonly semanticType?: TerrainSemanticType | null;
}
export const PLACE_TYPES = [
  'ROAD',
  'BRIDGE',
  'MOUNTAIN',
  'RIVER',
  'LAKE',
  'FOREST',
  'BUILDING_ENTRANCE',
  'VIEWPOINT',
  'CUSTOM',
] as const;
export type PlaceType = (typeof PLACE_TYPES)[number];
export const LOCATION_PROVENANCES = ['MANUAL', 'COPIED', 'IMPORTED'] as const;
export type LocationProvenance = (typeof LOCATION_PROVENANCES)[number];
export interface Place {
  readonly id: string;
  readonly projectId: string;
  readonly worldMapId: string;
  readonly regionId: string | null;
  readonly name: string;
  readonly type: PlaceType;
  readonly description: string | null;
  readonly position: SpatialPosition | null;
  readonly locationId: string | null;
  readonly locationProvenance: LocationProvenance | null;
  readonly terrainId: string | null;
  readonly terrainRegionId: string | null;
  readonly metadata: string | null;
  readonly sortOrder: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
}
export interface CreatePlaceInput {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly regionId?: string | null;
  readonly name: string;
  readonly type?: PlaceType;
  readonly description?: string | null;
  readonly position?: SpatialPosition | null;
  readonly locationId?: string | null;
  readonly locationProvenance?: LocationProvenance | null;
  readonly terrainId?: string | null;
  readonly terrainRegionId?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}
export interface UpdatePlaceInput {
  readonly name?: string;
  readonly type?: PlaceType;
  readonly description?: string | null;
  readonly position?: SpatialPosition | null;
  readonly locationId?: string | null;
  readonly locationProvenance?: LocationProvenance | null;
  readonly regionId?: string | null;
  readonly terrainId?: string | null;
  readonly terrainRegionId?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}
export type PlaceSortField = 'name' | 'type' | 'sortOrder' | 'createdAt';
export type PlaceSortDirection = 'asc' | 'desc';
export type PlaceMatchKind = 'exact' | 'prefix' | 'substring' | 'description' | 'filter';
export interface PlaceSearchInput {
  readonly projectId: string;
  readonly worldMapId?: string;
  readonly query?: string;
  readonly types?: readonly PlaceType[];
  readonly regionId?: string;
  readonly locationId?: string;
  readonly terrainId?: string;
  readonly terrainRegionId?: string;
  readonly limit?: number;
  readonly offset?: number;
  readonly sortField?: PlaceSortField;
  readonly sortDirection?: PlaceSortDirection;
}
export interface PlaceSearchResultItem {
  readonly placeId: string;
  readonly projectId: string;
  readonly worldMapId: string;
  readonly name: string;
  readonly type: PlaceType;
  readonly description: string | null;
  readonly regionId: string | null;
  readonly locationId: string | null;
  readonly terrainId: string | null;
  readonly terrainRegionId: string | null;
  readonly sortOrder: number;
  readonly createdAt: string;
  readonly matchKind: PlaceMatchKind;
}
export interface PlaceSearchResult {
  readonly items: readonly PlaceSearchResultItem[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
}
export * from './route';
export {
  ROUTE_MIN_WAYPOINTS,
  ROUTE_MAX_WAYPOINTS,
  isValidRouteType,
  validateRoutePosition,
  validateWaypointInput,
  validateUpdateWaypointInput,
  validateCreateHandDrawnRouteInput,
  validatePlanAutoRouteInput,
  validateUpdateRouteInput,
} from './validator/route-validator';
export * from './transport';
export {
  isValidTransportSpeed,
  validateSetTransportSpeedInput,
} from './validator/transport-validator';
export * from './map-edit';
export * from './map-package';
export * from './place-copy';
export * from './world-map-app';
export * from './world-map-integration';
export * from './spatial-object';
export interface ExpressionLibraryFields {
  readonly facialRegion?: string | null;
  readonly tags?: readonly { readonly tag: string; readonly namespace: string }[];
  readonly references?: readonly {
    readonly assetId: string;
    readonly role: ExpressionAssetRole;
    readonly notes: string | null;
  }[];
}
export * from './world-map-v2';
export * from './world-map-v2-storage';
export * from './world-map-v2-scene';
export * from './world-map-v2-generation';
export {
  characterLookScenes,
  withCharacterLookScenes,
  characterLookNotes,
  withCharacterLookNotes,
} from './character-looks';
export type { CharacterLookScene } from './character-looks';
export {
  characterBehaviors,
  characterBehaviorDisplayName,
  readableCharacterBehavior,
  summarizeBehaviorProfile,
  characterBehaviorProfileFields,
  withCharacterBehaviors,
  composeBehaviorVideoPrompt,
  matchCharacterBehaviorsInText,
  expandPromptWithCharacterBehaviors,
  parseChronologicalAge,
  orderCharacterStatesChronologically,
  collectCharacterBehaviors,
  resolveBehaviorBoundStateIds,
  isBehaviorActiveForContext,
  resolveEffectiveBehaviorsForState,
  describeBehaviorLookBinding,
} from './character-behaviors';
export type {
  CharacterBehaviorKind,
  CharacterBehaviorSceneAnchor,
  CharacterBehaviorLookBinding,
  CharacterBehaviorBeat,
  CharacterBehaviorSource,
  CharacterBehavior,
  CharacterBehaviorMatch,
  CharacterBehaviorExpansionInput,
  CharacterBehaviorStateSummary,
  CharacterBehaviorScriptSceneSummary,
  CharacterBehaviorTimelineEventSummary,
  CharacterBehaviorTimelineContext,
  OrderedCharacterStateEntry,
} from './character-behaviors';
export * from './character-tags';
export * from './gemini-exchange';
export {
  sanitizeCompiledPromptText,
  type SanitizeCompiledPromptTextOptions,
} from './sanitize-compiled-prompt';
export * from './character-ip';
