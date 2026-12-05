/**
 * @hairuibo/shared-types
 *
 * Cross-process shared types for Harrybot AI Workstation.
 * This package contains types used by both Main process, Preload, and Renderer.
 * Zero external dependencies.
 */

// ---- Entity ID Types ----

/** UUID string type for all domain entities */
export type EntityId = string & { readonly __brand: unique symbol };

/** Brand helper: create a branded type from a base type */
export type Brand<T, TBrand extends string> = T & { readonly __brand: TBrand };

// ---- Runtime Guard Helpers ----

/** Classify a normalized URL hostname before accepting a cloud provider setting. */
export function isCloudProviderHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (host.startsWith('[')) {
    // Only ordinary global-unicast IPv6 literals. Exclude transition and documentation prefixes.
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

// ---- App Version Types ----

/** App version info returned via IPC */
export interface AppVersionInfo {
  readonly version: string;
  readonly electronVersion: string;
  readonly chromeVersion: string;
  readonly nodeVersion: string;
}

// ============================================================================
// AI Provider / Model Capability Types (M02 Foundation)
// ============================================================================
//
// These types form the stable contract between:
// - What a user wants to do (AITaskType)
// - What a model can do (AIModelCapability)
//
// CRITICAL: AITaskType ≠ AIModelCapability
// - AITaskType = what the user wants to accomplish (business intent)
// - AIModelCapability = what a model technically supports (technical ability)
// - These MUST NEVER be merged into a single enum.
// ============================================================================

// ---- AI Model Capability ----

/**
 * Technical capabilities that an AI model can provide.
 *
 * These describe what a model CAN DO technically.
 * They are stored in AIModelProfile.capabilities as JSON array.
 *
 * Future extensions are allowed but existing values MUST NOT be removed.
 */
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

/** AI model capability type - what a model can technically do */
export type AIModelCapability = (typeof AI_MODEL_CAPABILITIES)[number];

// ---- AI Task Type ----

/**
 * Business task types that a user wants to accomplish.
 *
 * These describe what the USER WANTS TO DO, not how a model does it.
 * The mapping from AITaskType → required AIModelCapability is done
 * at the service layer, not in the type system.
 *
 * Future extensions are allowed but existing values MUST NOT be removed.
 */
export const AI_TASK_TYPES = [
  // Character-related tasks
  'CHARACTER_NAME',
  'CHARACTER_BIOGRAPHY',
  'CHARACTER_APPEARANCE',
  'CHARACTER_COSTUME',
  // Story-related tasks
  'STORY_LOGLINE',
  'STORY_SYNOPSIS',
  'STORY_OUTLINE',
  // Scene & World
  'SCENE_DESCRIPTION',
  'WORLD_BUILDING',
  // Screenplay tasks
  'SCREENPLAY_CONTINUE',
  'SCREENPLAY_REWRITE',
  'SCREENPLAY_DIALOGUE_POLISH',
  'SCREENPLAY_EXPAND',
  'SCREENPLAY_SHORTEN',
  'SCREENPLAY_CONFLICT_STRENGTHEN',
  'SCREENPLAY_ACTION_STRENGTHEN',
  'SCREENPLAY_MICRO_EXPRESSION',
  'SCREENPLAY_CUSTOM',
  // Prompt
  'PROMPT_GENERATION',
  // Image generation tasks
  'IMAGE_CHARACTER_PORTRAIT',
  'IMAGE_CHARACTER_THREE_VIEW',
  'IMAGE_COSTUME',
  'IMAGE_SCENE_CONCEPT',
  'IMAGE_PROP_CONCEPT',
  'IMAGE_EDIT_CHARACTER',
  // Analysis tasks
  'IMAGE_ANALYSIS',
  'VIDEO_ANALYSIS',
  // Video & Audio generation
  'VIDEO_GENERATION',
  'AUDIO_GENERATION',
  // Dialogue analysis (M08-A17)
  'DIALOGUE_ANALYSIS',
] as const;

/** AI task type - what a user wants to accomplish */
export type AITaskType = (typeof AI_TASK_TYPES)[number];

// ---- AI Capability Gateway (P0: Single Production Gateway) ----

/**
 * AICapabilityGateway — the SINGLE production gateway abstraction for all AI tasks.
 *
 * CRITICAL ARCHITECTURE (P0):
 * - There is exactly ONE production gateway interface: AICapabilityGateway
 * - All domain services (DialogueAnalysis, CharacterAI, StoryAI, etc.) depend on this
 * - Domain services must NOT create their own gateway interfaces
 * - Test code uses mock implementations of this interface
 *
 * The gateway is provider-neutral: it knows about task types and capabilities,
 * but NOT about specific AI providers (OpenAI, MiniMax, etc.).
 * Provider selection is handled by the gateway implementation, not by callers.
 *
 * M08-A17: DialogueAnalysisService depends on AICapabilityGateway,
 * NOT on a separate DialogueAnalysisGateway.
 */
export interface AICapabilityGateway {
  /** Gateway name (for logging and debugging) */
  readonly name: string;
  /** Capabilities this gateway supports */
  readonly capabilities: readonly AIModelCapability[];
  /** Execute an AI task — provider-neutral, task-type-routed */
  executeTask(taskType: AITaskType, request: AIAnalysisRequest): Promise<AIAnalysisResult>;
}

/**
 * Generic AI analysis request — domain-agnostic.
 * Domain-specific data goes in the `data` field.
 */
export interface AIAnalysisRequest {
  /** Request ID (UUID) for tracing */
  readonly requestId: string;
  /** M04 Asset reference (optional — not all tasks need an asset) */
  readonly sourceAssetRef?: string;
  /** BCP 47 locale tag (optional) */
  readonly locale?: string;
  /** Project ID (optional — for project-scoped routing) */
  readonly projectId?: string;
  /** DatabaseEntry ID (optional — for entry-scoped routing) */
  readonly entryId?: string;
  /** Domain-specific request data */
  readonly data: Readonly<Record<string, unknown>>;
}

/**
 * Generic AI analysis result — domain-agnostic.
 * Domain-specific data goes in the `data` field.
 */
export interface AIAnalysisResult {
  /** Warnings from the analysis process (sanitized, no secrets) */
  readonly warnings: readonly string[];
  /** Provider trace ID for debugging (sanitized, no secrets) */
  readonly providerTraceId: string | null;
  /** Model profile ID used */
  readonly modelProfileId: string | null;
  /** Provider metadata (sanitized, no secrets) */
  readonly providerMetadata: string | null;
  /** Domain-specific result data */
  readonly data: Readonly<Record<string, unknown>>;
}

/**
 * How a provider connects to the AI service.
 *
 * CLOUD: Standard cloud API (OpenAI, MiniMax, etc.)
 * LOCAL: Local model (Ollama, LM Studio, etc.)
 * PRIVATE: Private deployment / enterprise endpoint
 * PARTNER: Partner-specific integration
 * CUSTOM: User-defined custom provider
 */
export const AI_PROVIDER_MODES = ['CLOUD', 'LOCAL', 'PRIVATE', 'PARTNER', 'CUSTOM'] as const;

/** AI provider connection mode */
export type AIProviderMode = (typeof AI_PROVIDER_MODES)[number];

/** Intranet endpoints require an explicit private deployment or local model. */
export function requiresPublicProviderHost(mode: AIProviderMode): boolean {
  return mode !== 'LOCAL' && mode !== 'PRIVATE';
}

// ---- AI Provider Type ----

/**
 * Provider type identifier.
 *
 * Not limited to fixed vendor names — allows OPENAI_COMPATIBLE, CUSTOM, PARTNER, etc.
 * Future partner vendors can be added without modifying this type.
 */
export type AIProviderType = string;

// ---- Credential Type ----

/**
 * Types of credentials stored for a provider.
 *
 * The actual secret is NEVER stored in the database.
 * Only a reference handle (credentialRef) is stored.
 */
export const AI_CREDENTIAL_TYPES = ['API_KEY', 'OAUTH_TOKEN', 'CUSTOM'] as const;

/** AI credential type */
export type AICredentialType = (typeof AI_CREDENTIAL_TYPES)[number];

// ---- Credential Status ----

/**
 * Status of a credential reference.
 *
 * PENDING: Credential ref created but not yet verified
 * VERIFIED: Credential verified as working
 * INVALID: Credential failed verification
 * EXPIRED: Credential has expired
 */
export const AI_CREDENTIAL_STATUSES = ['PENDING', 'VERIFIED', 'INVALID', 'EXPIRED'] as const;

/** AI credential reference status */
export type AICredentialStatus = (typeof AI_CREDENTIAL_STATUSES)[number];

// ---- Task → Capability Mapping ----

/**
 * Default mapping from AITaskType to required AIModelCapability.
 *
 * This is the minimum capability a model must have to perform a given task.
 * Service layer uses this to filter eligible models.
 *
 * A task may require multiple capabilities (e.g., IMAGE_EDIT_CHARACTER needs
 * both IMAGE_EDIT and VISION_IMAGE for reference understanding).
 */
export const AI_TASK_CAPABILITY_MAP: Record<AITaskType, readonly AIModelCapability[]> = {
  // Character tasks → TEXT_GENERATION
  CHARACTER_NAME: ['TEXT_GENERATION'],
  CHARACTER_BIOGRAPHY: ['TEXT_GENERATION'],
  CHARACTER_APPEARANCE: ['TEXT_GENERATION'],
  CHARACTER_COSTUME: ['TEXT_GENERATION'],
  // Story tasks → TEXT_GENERATION
  STORY_LOGLINE: ['TEXT_GENERATION'],
  STORY_SYNOPSIS: ['TEXT_GENERATION'],
  STORY_OUTLINE: ['TEXT_GENERATION'],
  // Scene & World → TEXT_GENERATION
  SCENE_DESCRIPTION: ['TEXT_GENERATION'],
  WORLD_BUILDING: ['TEXT_GENERATION'],
  // Screenplay tasks → TEXT_GENERATION + STRUCTURED_OUTPUT
  SCREENPLAY_CONTINUE: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
  SCREENPLAY_REWRITE: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
  SCREENPLAY_DIALOGUE_POLISH: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
  SCREENPLAY_EXPAND: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
  SCREENPLAY_SHORTEN: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
  SCREENPLAY_CONFLICT_STRENGTHEN: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
  SCREENPLAY_ACTION_STRENGTHEN: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
  SCREENPLAY_MICRO_EXPRESSION: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
  SCREENPLAY_CUSTOM: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
  // Prompt → TEXT_GENERATION
  PROMPT_GENERATION: ['TEXT_GENERATION'],
  // Image generation → IMAGE_GENERATION
  IMAGE_CHARACTER_PORTRAIT: ['IMAGE_GENERATION'],
  IMAGE_CHARACTER_THREE_VIEW: ['IMAGE_GENERATION'],
  IMAGE_COSTUME: ['IMAGE_GENERATION'],
  IMAGE_SCENE_CONCEPT: ['IMAGE_GENERATION'],
  IMAGE_PROP_CONCEPT: ['IMAGE_GENERATION'],
  // Image edit → IMAGE_EDIT + VISION_IMAGE (for reference)
  IMAGE_EDIT_CHARACTER: ['IMAGE_EDIT', 'VISION_IMAGE'],
  // Analysis → VISION_IMAGE / VISION_VIDEO
  IMAGE_ANALYSIS: ['VISION_IMAGE'],
  VIDEO_ANALYSIS: ['VISION_VIDEO'],
  // Video & Audio generation
  VIDEO_GENERATION: ['VIDEO_GENERATION'],
  AUDIO_GENERATION: ['AUDIO_GENERATION'],
  // Dialogue analysis (M08-A17) → SPEECH_RECOGNITION + TEXT_GENERATION + STRUCTURED_OUTPUT
  DIALOGUE_ANALYSIS: ['SPEECH_RECOGNITION', 'TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
} as const;

// ---- Parameter Schema Types ----

/**
 * JSON schema describing a single model parameter.
 *
 * UI will dynamically render controls based on this schema.
 * M02 does NOT hardcode vendor-specific parameters.
 */
export interface AIParameterSchemaEntry {
  /** Parameter key name (e.g., 'temperature', 'maxTokens') */
  readonly key: string;
  /** Display label for UI */
  readonly label: string;
  /** Parameter type */
  readonly type: 'number' | 'integer' | 'string' | 'boolean' | 'enum';
  /** Default value */
  readonly defaultValue?: unknown;
  /** Minimum value (for number/integer types) */
  readonly minimum?: number;
  /** Maximum value (for number/integer types) */
  readonly maximum?: number;
  /** Step size (for number/integer types) */
  readonly step?: number;
  /** Allowed enum values (for enum type) */
  readonly enumValues?: readonly string[];
  /** Whether this parameter is required */
  readonly required?: boolean;
  /** Human-readable description */
  readonly description?: string;
}

/**
 * Full parameter schema for a model.
 * Stored as JSON in AIModelProfile.parameterSchema.
 */
export type AIParameterSchema = readonly AIParameterSchemaEntry[];

// ============================================================================
// Project Core Types (M03)
// ============================================================================

// ---- Project Type ----

/**
 * Supported project types in Harrybot AI Workstation.
 *
 * V1 stable contract - existing values MUST NOT be removed.
 * Future types can be appended.
 */
export const PROJECT_TYPES = [
  'MOVIE',
  'SHORT_DRAMA',
  'SERIES',
  'COMMERCIAL',
  'MV',
  'CUSTOM',
] as const;

/** Project type identifier */
export type ProjectType = (typeof PROJECT_TYPES)[number];

// ---- Project AI Routing Mode ----

/**
 * How a project selects its default AI models.
 *
 * MANUAL: User explicitly selects models per category
 * DEFAULT: Use application-wide defaults
 * AUTO_RESERVED: Reserved for future auto-routing (NOT implemented in M03)
 */
export const PROJECT_AI_ROUTING_MODES = ['MANUAL', 'DEFAULT', 'AUTO_RESERVED'] as const;

/** Project AI routing mode */
export type ProjectAIRoutingMode = (typeof PROJECT_AI_ROUTING_MODES)[number];

// ---- Project Health Status ----

/**
 * Health status of a project as determined by ProjectHealthService.
 */
export const PROJECT_HEALTH_STATUSES = [
  'AVAILABLE',
  'MISSING',
  'INACCESSIBLE',
  'INVALID',
  'NEEDS_MIGRATION',
  'UNSUPPORTED_NEWER_VERSION',
] as const;

/** Project health status */
export type ProjectHealthStatus = (typeof PROJECT_HEALTH_STATUSES)[number];

// ---- Project Archive Purpose ----

/**
 * Purpose of an archive (distinguishes backup from export).
 */
export const PROJECT_ARCHIVE_PURPOSES = ['BACKUP', 'EXPORT'] as const;

/** Project archive purpose */
export type ProjectArchivePurpose = (typeof PROJECT_ARCHIVE_PURPOSES)[number];

// ---- Project Backup Type ----

/**
 * Type of project backup.
 */
export const PROJECT_BACKUP_TYPES = ['AUTO', 'MANUAL'] as const;

/** Project backup type */
export type ProjectBackupType = (typeof PROJECT_BACKUP_TYPES)[number];

// ---- Project Backup Reason ----

/**
 * Reason for an automatic project backup.
 */
export const PROJECT_BACKUP_REASONS = [
  'PRE_MIGRATION',
  'PRE_RESTORE',
  'MAJOR_PROJECT_STRUCTURE_CHANGE',
] as const;

/** Project backup reason */
export type ProjectBackupReason = (typeof PROJECT_BACKUP_REASONS)[number];

// ---- Project Import Conflict Policy ----

/**
 * Policy for handling UUID collision during project import.
 */
export const PROJECT_IMPORT_CONFLICT_POLICIES = [
  'CANCEL',
  'REPLACE_EXISTING',
  'IMPORT_AS_INDEPENDENT_COPY',
] as const;

/** Project import conflict policy */
export type ProjectImportConflictPolicy = (typeof PROJECT_IMPORT_CONFLICT_POLICIES)[number];

// ---- Project Operation Type ----

/**
 * Types of high-risk project operations that require locking.
 */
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

/** Project operation type */
export type ProjectOperationType = (typeof PROJECT_OPERATION_TYPES)[number];

// ---- Project Delete Mode ----

/**
 * Mode of project deletion.
 */
export const PROJECT_DELETE_MODES = ['REMOVE_REGISTRATION', 'DELETE_LOCAL'] as const;

/** Project delete mode */
export type ProjectDeleteMode = (typeof PROJECT_DELETE_MODES)[number];

// ---- Project Manifest ----

/**
 * Manifest format identifier.
 * Used to quickly identify a directory as a Hairuibo project.
 */
export const PROJECT_MANIFEST_FORMAT = 'hairuibo-project' as const;

/** Current manifest format version */
export const PROJECT_MANIFEST_FORMAT_VERSION = 1 as const;

/**
 * Project manifest stored at project root as `project.manifest.json`.
 *
 * IMPORTANT: The manifest is NOT the source of truth.
 * Official project data lives in project.db.
 * Manifest serves as:
 * - Quick identification of Hairuibo Project directories
 * - UUID validation for rebind/relocate/import/export
 * - Compatibility check (format version)
 * - Cache for project name/type (refreshed from DB on open)
 *
 * If manifest cache differs from project.db, project.db wins.
 */
export interface ProjectManifest {
  /** Manifest format identifier — always 'hairuibo-project' */
  readonly format: typeof PROJECT_MANIFEST_FORMAT;
  /** Manifest format version — incremented when manifest schema changes */
  readonly formatVersion: number;
  /** Project UUID — stable, never changes after creation */
  readonly projectId: string;
  /** Project name — cache only, DB is source of truth */
  readonly projectName: string;
  /** Project type — cache only, DB is source of truth */
  readonly projectType: string;
  /** Project format version — for package/manifest compatibility, separate from DB migration version */
  readonly projectFormatVersion: number;
  /** ISO 8601 timestamp when project was created */
  readonly createdAt: string;
  /** ISO 8601 timestamp when manifest was last updated */
  readonly updatedAt: string;
  /** Minimum app version required to open this project (optional) */
  readonly appMinVersion?: string;
  /** App version that last opened this project (optional) */
  readonly appLastOpenedVersion?: string;
  /** Integrity info — reserved for future hash/signature (optional) */
  readonly integrity?: Record<string, unknown>;
  /** Non-critical extension metadata (optional) */
  readonly metadata?: Record<string, unknown>;
}

// ============================================================================
// Asset Engine Types (M04)
// ============================================================================

// ---- Asset Type ----

/**
 * Asset type identifiers representing the media/data category of an asset.
 *
 * These describe the "what kind of data" — not the business usage.
 * Business usage is expressed via AssetReference.role, not Asset.type.
 *
 * M04 built-in types. Future business types (PROMPT, DATA) are allowed
 * but must not bloat this into an infinite enum.
 * Specific business roles like FACE_CLOSEUP belong in AssetReference.role.
 */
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

/** Asset type identifier */
export type AssetType = (typeof ASSET_TYPES)[number];

// ---- Asset Lifecycle State ----

/**
 * Lifecycle state of a formal Asset.
 *
 * ACTIVE: Normal operational state
 * RECYCLED: Moved to recycle bin (no active references, user-initiated delete)
 * FORCE_DELETED: Force-deleted while still referenced; tombstone retained
 * PURGED: Permanently deleted; binary removed; may retain minimal audit tombstone
 *
 * IMPORTANT: TemporaryAssetResult uses its own independent status system.
 * These two 30-day mechanisms must NOT share the same state field.
 */
export const ASSET_STATUSES = ['ACTIVE', 'RECYCLED', 'FORCE_DELETED', 'PURGED'] as const;

/** Asset lifecycle state */
export type AssetStatus = (typeof ASSET_STATUSES)[number];

// ---- Asset Health State ----

/**
 * Health state of an Asset's physical file.
 *
 * HEALTHY: File exists, readable, hash matches
 * MISSING: File not found at expected path
 * CORRUPT: File exists but cannot be parsed/decoded
 * UNREADABLE: File exists but permission denied or I/O error
 * HASH_MISMATCH: File exists but SHA256 does not match recorded hash
 * UNKNOWN: Health not yet checked
 *
 * IMPORTANT: Physical file failure ≠ Asset deletion.
 * Asset record and references are preserved even when health is not HEALTHY.
 */
export const ASSET_HEALTH_STATES = [
  'HEALTHY',
  'MISSING',
  'CORRUPT',
  'UNREADABLE',
  'HASH_MISMATCH',
  'UNKNOWN',
] as const;

/** Asset health state */
export type AssetHealthState = (typeof ASSET_HEALTH_STATES)[number];

// ---- Asset Version Status ----

/**
 * Status of an AssetVersion within the two-version model.
 *
 * CURRENT: The active version that all references resolve to
 * PREVIOUS: The immediately prior version, available for restore
 *
 * M04 retains only current + previous. No infinite version history.
 */
export const ASSET_VERSION_STATUSES = ['CURRENT', 'PREVIOUS'] as const;

/** Asset version status */
export type AssetVersionStatus = (typeof ASSET_VERSION_STATUSES)[number];

// ---- Asset Reference Role ----

/**
 * Role describing how an Asset is used by a target entity.
 *
 * M04 built-in roles. Future milestones extend with business-specific roles:
 * - M05: FACE_CLOSEUP, BODY_FRONT, BODY_BACK, THREE_VIEW, COSTUME, PROP, VOICE_REFERENCE
 * - M10: SEGMENT_REFERENCE, SHOT_REFERENCE
 * - M09: PROMPT_SOURCE
 *
 * AssetReference.role uses stable string IDs.
 * M04 only validates built-in roles; future modules validate their own.
 */
export const ASSET_REFERENCE_ROLES = [
  'PRIMARY',
  'THUMBNAIL',
  'REFERENCE',
  'SOURCE',
  'OUTPUT',
  'ATTACHMENT',
] as const;

/** Asset reference role */
export type AssetReferenceRole = (typeof ASSET_REFERENCE_ROLES)[number];

// ---- Asset Tag Namespace ----

/**
 * Namespace for AssetTag entries.
 *
 * SYSTEM: Tags managed by the engine (e.g., auto-detected mime type)
 * USER: Tags created by user explicitly
 * AUTO: Tags generated by automated processes (e.g., AI classification)
 */
export const ASSET_TAG_NAMESPACES = ['SYSTEM', 'USER', 'AUTO'] as const;

/** Asset tag namespace */
export type AssetTagNamespace = (typeof ASSET_TAG_NAMESPACES)[number];

// ---- Generation Type ----

/**
 * Type of generation that produced an Asset.
 *
 * Used in GenerationProvenance to record how the Asset was created.
 * Provider-neutral — no vendor-specific logic.
 */
export const GENERATION_TYPES = [
  'TEXT_EXPORT',
  'IMAGE',
  'IMAGE_EDIT',
  'VIDEO',
  'VIDEO_EDIT',
  'AUDIO',
  'OTHER',
] as const;

/** Generation type */
export type GenerationType = (typeof GENERATION_TYPES)[number];

// ---- Temporary Asset Result Status ----

/**
 * Status of a TemporaryAssetResult.
 *
 * Independent from formal Asset lifecycle states.
 * These two 30-day mechanisms must NOT share the same state field.
 *
 * ACTIVE: Temporary result available for preview/promotion
 * PROMOTED: Successfully promoted to formal Asset
 * EXPIRED: Past expiration date, awaiting cleanup
 * DELETED: Cleaned up (file + record removed or marked)
 */
export const TEMP_ASSET_RESULT_STATUSES = ['ACTIVE', 'PROMOTED', 'EXPIRED', 'DELETED'] as const;

/** Temporary asset result status */
export type TempAssetResultStatus = (typeof TEMP_ASSET_RESULT_STATUSES)[number];

// ---- Asset Link Scope ----

/**
 * External scope that an AssetLink connects to.
 *
 * GLOBAL_DATABASE: Link to M08 Global Database (future)
 * IMPORT_SOURCE: Link to the original external source from which Asset was imported
 * FUTURE_REMOTE: Reserved for future remote/cloud sync
 */
export const ASSET_LINK_SCOPES = ['GLOBAL_DATABASE', 'IMPORT_SOURCE', 'FUTURE_REMOTE'] as const;

/** Asset link scope */
export type AssetLinkScope = (typeof ASSET_LINK_SCOPES)[number];

// ---- Asset Link Relationship Type ----

/**
 * Type of relationship between a local Asset and an external entity.
 *
 * IMPORTED_FROM: Local Asset was imported from external source
 * PUBLISHED_TO: Local Asset has been published to external scope
 * BIDIRECTIONAL_LINK: Two-way sync relationship (future)
 */
export const ASSET_LINK_RELATIONSHIP_TYPES = [
  'IMPORTED_FROM',
  'PUBLISHED_TO',
  'BIDIRECTIONAL_LINK',
] as const;

/** Asset link relationship type */
export type AssetLinkRelationshipType = (typeof ASSET_LINK_RELATIONSHIP_TYPES)[number];

// ---- Asset Link State ----

/**
 * State of an AssetLink connection.
 *
 * LINKED: Connection active and in sync
 * UPDATE_AVAILABLE: External source has a newer version
 * DISCONNECTED: Link broken but local Asset preserved
 * EXTERNAL_MISSING: External entity no longer available
 */
export const ASSET_LINK_STATES = [
  'LINKED',
  'UPDATE_AVAILABLE',
  'DISCONNECTED',
  'EXTERNAL_MISSING',
] as const;

/** Asset link state */
export type AssetLinkState = (typeof ASSET_LINK_STATES)[number];

// ---- Asset Duplicate Decision ----

/**
 * Decision for handling a duplicate Asset (same SHA256 hash).
 *
 * REUSE_EXISTING: Reuse the existing Asset.id; no second copy created
 * KEEP_INDEPENDENT_COPY: Create a new Asset.id with independent lifecycle
 */
export const ASSET_DUPLICATE_DECISIONS = ['REUSE_EXISTING', 'KEEP_INDEPENDENT_COPY'] as const;

/** Asset duplicate decision */
export type AssetDuplicateDecision = (typeof ASSET_DUPLICATE_DECISIONS)[number];

// ---- Asset Delete Action ----

/**
 * Action to take when deleting an Asset that has active references.
 *
 * CANCEL: Abort the delete operation
 * UNLINK_THEN_DELETE: Remove references first, then delete the Asset
 * FORCE_DELETE: Force delete with tombstone preservation for reference history
 */
export const ASSET_DELETE_ACTIONS = ['CANCEL', 'UNLINK_THEN_DELETE', 'FORCE_DELETE'] as const;

/** Asset delete action */
export type AssetDeleteAction = (typeof ASSET_DELETE_ACTIONS)[number];

// ---- Project Operation Type Extension (M04) ----

/**
 * Additional project operation types for Asset Engine locking.
 *
 * These extend the base PROJECT_OPERATION_TYPES from M03.
 */
export const ASSET_OPERATION_TYPES = [
  'IMPORT_ASSET',
  'REPLACE_ASSET',
  'DELETE_ASSET',
  'PURGE_ASSET',
  'PROMOTE_TEMP',
  'FORK_ASSET',
] as const;

/** Asset operation type */
export type AssetOperationType = (typeof ASSET_OPERATION_TYPES)[number];

// ============================================================================
// Character Engine Types (M05)
// ============================================================================

// ---- Character Archive Status ----

/**
 * Archive status of a Character.
 *
 * ACTIVE: Normal operational state
 * ARCHIVED: Archived (hidden from default lists, references still resolvable)
 */
export const CHARACTER_ARCHIVE_STATUSES = ['ACTIVE', 'ARCHIVED'] as const;

/** Character archive status */
export type CharacterArchiveStatus = (typeof CHARACTER_ARCHIVE_STATUSES)[number];

// ---- Character Collection ----

/**
 * CharacterCollection groups Characters within a Project.
 * Every Character belongs to exactly one Collection.
 * New Projects automatically get a default CharacterCollection.
 */
/** The two 角色库 platforms (功能): 电影台 and 短剧台. Their collections and characters are independent. */
export type CharacterPlatform = 'MOVIE' | 'SHORT_DRAMA';

export interface CharacterCollection {
  readonly id: string;
  readonly projectId: string;
  readonly name: string;
  readonly sortOrder: number;
  /**
   * M14 C-2: the platform the collection belongs to (a 作品's category when the collection is bound
   * to one, else the platform it was created under, else the project type's). Present on reads
   * through the Character Engine service.
   */
  readonly platform?: CharacterPlatform;
  readonly createdAt: string;
  readonly updatedAt: string;
}

// ---- Character ----

/**
 * Character: the stable identity of a fictional character.
 *
 * Character.id is a stable UUID — never changes on rename, move, or archive.
 * All references (Timeline, AssetReference, future modules) use Character.id.
 * Character.name is the display name; rename only changes name, not ID.
 *
 * roleLabel is a narrative identity/relationship label (e.g., "男主", "女主母亲"),
 * NOT a structured relationship graph. M10 owns Relationship Graph.
 *
 * defaultStateId points to the default CharacterState for this Character.
 * There is NO domain "currentStateId" — UI/session manages active state view.
 */
export interface Character {
  readonly id: string;
  readonly projectId: string;
  readonly collectionId: string;
  readonly name: string;
  readonly aliases: string | null;
  readonly roleLabel: string | null;
  /** Optional default-state profile identity (e.g., "退伍修表匠"), hydrated on repository reads. */
  readonly identity?: string | null;
  /** Optional structured tag metadata stored inside the default state's metadata JSON. */
  readonly tagMeta?: CharacterTagMeta | null;
  readonly defaultStateId: string;
  readonly archiveStatus: string;
  readonly archivedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

// ---- Character State ----

/**
 * CharacterState: a complete composite story-phase state.
 *
 * One Character can have multiple States (e.g., "18岁·日常", "25岁·婚礼").
 * Each State is a complete snapshot — NO runtime stack/merge of multiple states.
 *
 * State-specific fields override Character base profile when set.
 * "Not set" (null) means inherit from Character base profile.
 * "Explicitly set to empty string" means override to empty.
 */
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
  /**
   * M14 C-1: the extended 角色库 profile fields that are set (性别, 身高, 发色 …), by key; null when
   * none is set (every historical state). Absent on states read before the extension existed.
   */
  readonly profileFields?: Readonly<Record<string, string>> | null;
  /**
   * M14 C-1: the actions of the 数据库 动作库 this state uses (角色库 动作联动). Each link keeps the
   * snapshot taken when it was added; a later change of the library entry never rewrites it.
   * null when none (every historical state).
   */
  readonly actionLinks?: readonly CharacterActionLink[] | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** One 动作联动 of a character state: a used action and its snapshot. */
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

/** What the author sends to add an action link (the snapshot values come from the action library). */
export interface CharacterActionLinkInput {
  readonly actionId: string;
  readonly name: string;
  readonly category?: string | null;
  readonly bodyRegion?: string | null;
  readonly promptDescription?: string | null;
}

/** Patch of a state's action links: add by snapshot, remove by link id. */
export interface CharacterActionLinkPatch {
  readonly add?: readonly CharacterActionLinkInput[];
  readonly remove?: readonly string[];
}

// ---- Character extended profile fields (M14 C-1) ----

/**
 * The approved 角色库 基础资料 fields stored beside the CharacterState (one typed row per state).
 * Shared so the Character Engine, the IPC layer and the 角色库 page agree on keys, labels and limits.
 */
export const CHARACTER_PROFILE_FIELDS = [
  { key: 'gender', label: '性别', maxLength: 100 },
  { key: 'identity', label: '身份', maxLength: 200 },
  { key: 'height', label: '身高', maxLength: 100 },
  { key: 'bodyType', label: '体型', maxLength: 100 },
  { key: 'skinTone', label: '肤色', maxLength: 100 },
  { key: 'hairStyle', label: '发型', maxLength: 200 },
  { key: 'hairColor', label: '发色', maxLength: 100 },
  { key: 'face', label: '面部', maxLength: 500 },
  { key: 'features', label: '五官', maxLength: 500 },
  { key: 'bodyTraits', label: '身体特征', maxLength: 500 },
  { key: 'topWear', label: '上衣', maxLength: 500 },
  { key: 'bottomWear', label: '裤 / 裙', maxLength: 500 },
  { key: 'shoes', label: '鞋', maxLength: 500 },
  { key: 'accessories', label: '饰品', maxLength: 500 },
  { key: 'props', label: '道具', maxLength: 500 },
  { key: 'strengths', label: '优点', maxLength: 500 },
  { key: 'weaknesses', label: '缺点', maxLength: 500 },
  { key: 'fears', label: '恐惧', maxLength: 500 },
  { key: 'desires', label: '欲望', maxLength: 500 },
  { key: 'motives', label: '动机', maxLength: 500 },
  { key: 'speechPace', label: '语速', maxLength: 100 },
  { key: 'catchphrase', label: '口头禅', maxLength: 200 },
  { key: 'voiceTimbre', label: '音色', maxLength: 200 },
  { key: 'emotionActions', label: '情绪动作', maxLength: 500 },
  { key: 'signatureActions', label: '标志性动作', maxLength: 500 },
] as const;

/** Key of an extended profile field. */
export type CharacterProfileFieldKey = (typeof CHARACTER_PROFILE_FIELDS)[number]['key'];

// ---- Character Timeline Event Type ----

/**
 * Types of events in the unified Character timeline.
 *
 * AGE: Age milestone (e.g., "18岁", "25岁左右")
 * LIFE_EVENT: General life event
 * INJURY: Injury or health event
 * TRANSFORMATION: Transformation event (e.g., "变身后")
 * CAREER: Career milestone
 * RELATIONSHIP: Relationship change
 * CUSTOM: User-defined event type
 */
export const CHARACTER_TIMELINE_EVENT_TYPES = [
  'AGE',
  'LIFE_EVENT',
  'INJURY',
  'TRANSFORMATION',
  'CAREER',
  'RELATIONSHIP',
  'CUSTOM',
] as const;

/** Character timeline event type */
export type CharacterTimelineEventType = (typeof CHARACTER_TIMELINE_EVENT_TYPES)[number];

// ---- Character Timeline Event ----

/**
 * Unified Character Timeline Event.
 *
 * Shared by age timeline and event timeline — not two separate tables.
 * An Event can involve multiple Characters via CharacterTimelineEventParticipant.
 */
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

// ---- Character Timeline Event Participant ----

/**
 * Participant in a Character Timeline Event.
 *
 * A single Event can involve multiple Characters.
 * resultingStateId (if set) must belong to participant's Character and same Project.
 * State can exist independently of Timeline; Timeline can have no resultingState.
 */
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

// ---- Character Asset Reference Roles (M05) ----

/**
 * M05-specific AssetReference roles for CharacterState asset binding.
 *
 * These extend the base ASSET_REFERENCE_ROLES from M04.
 * M04 only validates built-in roles; M05 validates its own.
 *
 * Primary roles (typically single active primary per State):
 * - FACE_CLOSEUP, BODY_FRONT, BODY_BACK, BODY_SIDE, THREE_VIEW
 *
 * Multi-reference roles (support multiple references with sort/notes):
 * - COSTUME_REFERENCE, SHOES_REFERENCE, ACCESSORY_REFERENCE,
 *   CARRIED_ITEM_REFERENCE, CHARACTER_ITEM, VOICE_REFERENCE,
 *   AUDIO_NOTE, GENERAL_REFERENCE_IMAGE, STATE_REFERENCE_VIDEO, OTHER
 */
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

/** Character asset reference role */
export type CharacterAssetRole = (typeof CHARACTER_ASSET_ROLES)[number];

// ---- Character Delete Guard Result ----

/**
 * Result of checking whether a Character or State can be deleted.
 *
 * If blocked=true, the entity has active references that prevent deletion.
 * references lists the locations of blocking references.
 */
export interface CharacterDeleteGuardResult {
  readonly canDelete: boolean;
  readonly references: readonly CharacterDeleteGuardReference[];
}

/**
 * A single reference that blocks deletion.
 */
export interface CharacterDeleteGuardReference {
  readonly sourceType: string;
  readonly sourceId: string;
  readonly description: string;
}

// ---- Character Operation Type Extension (M05) ----

/**
 * Additional project operation types for Character Engine locking.
 */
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

/** Character operation type */
export type CharacterOperationType = (typeof CHARACTER_OPERATION_TYPES)[number];

// ============================================================================
// Story Engine Types (M06)
// ============================================================================

// ---- Story ----

/**
 * Story: the top-level narrative entity within a Project.
 *
 * A Project can have multiple Stories (e.g., main story, side stories, alternative endings).
 * Each Story contains a hierarchy of Acts → Sequences → Scenes → Beats.
 */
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

// ---- Story Act ----

/**
 * Act: a major structural division of a Story.
 *
 * Typically Act I (Setup), Act II (Confrontation), Act III (Resolution),
 * but the system does not enforce a specific act count.
 */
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

// ---- Story Sequence ----

/**
 * Sequence: a group of related scenes within an Act.
 *
 * A Sequence represents a narrative beat or sub-arc that spans multiple scenes.
 */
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

// ---- Story Scene ----

/**
 * Scene: a continuous unit of action within a Sequence.
 *
 * A Scene is the primary unit for creative work — it has a location, time,
 * characters, and can have Asset references bound via AssetReferenceService.
 */
export interface StoryScene {
  readonly id: string;
  readonly projectId: string;
  readonly sequenceId: string;
  readonly title: string | null;
  readonly location: string | null;
  readonly locationId: string | null; // A21: FK to t_location (added by m08_location_engine)
  readonly timeOfDay: string | null;
  readonly summary: string | null;
  readonly sortOrder: number;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

// ---- A21 Scene Lookup Port (M08-A21 Architecture Boundary) ----
//
// StorySceneLookup is the stable abstraction that A21 (database/location-core)
// depends on to validate Scene existence and project ownership.
// The concrete adapter lives in story-engine (StorySceneServiceLookupAdapter),
// preserving M06 Story Engine as the sole Scene truth source.
// packages/database must NEVER reference t_story_scene directly.

/** Minimal Scene info needed by A21 validation */
export interface SceneInfo {
  readonly id: string;
  readonly projectId: string;
  readonly locationId: string | null;
}

/** StorySceneLookup - stable port for Scene queries from A21 */
export interface StorySceneLookup {
  findSceneForProject(sceneId: string, projectId: string): SceneInfo | null;
}

// ---- Story Beat ----

/**
 * Beat: the smallest narrative unit within a Scene.
 *
 * A Beat represents a single action, dialogue exchange, or moment.
 * Beats are ordered within their parent Scene.
 */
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

// ---- Scene Character Reference ----

/**
 * SceneCharacterReference: links a Character to a Scene.
 *
 * Records which Characters appear in which Scenes.
 * Uses direct reference (not AssetReference) because Characters are domain entities,
 * not Assets. The Character must exist in the same Project.
 */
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

// ---- Story Beat Type ----

/**
 * Types of beats within a Scene.
 *
 * ACTION: Stage direction or physical action
 * DIALOGUE: Character dialogue
 * PARENTHETICAL: Tone/action direction within dialogue
 * TRANSITION: Scene transition (CUT TO, DISSOLVE TO, etc.)
 * NOTE: Writer's note or comment
 * CUSTOM: User-defined beat type
 */
export const STORY_BEAT_TYPES = [
  'ACTION',
  'DIALOGUE',
  'PARENTHETICAL',
  'TRANSITION',
  'NOTE',
  'CUSTOM',
] as const;

/** Story beat type */
export type StoryBeatType = (typeof STORY_BEAT_TYPES)[number];

// ---- Scene Asset Reference Roles (M06) ----

/**
 * M06-specific AssetReference roles for Scene asset binding.
 *
 * These extend the base ASSET_REFERENCE_ROLES from M04.
 * M06 Scene→Asset binding uses domainType='STORY', targetType='SCENE'.
 */
export const SCENE_ASSET_ROLES = [
  'SCENE_BACKGROUND',
  'SCENE_CONCEPT_ART',
  'SCENE_REFERENCE',
  'SCENE_MOOD_BOARD',
  'SCENE_STORYBOARD',
  'SCENE_ATMOSPHERE',
  'OTHER',
] as const;

/** Scene asset reference role */
export type SceneAssetRole = (typeof SCENE_ASSET_ROLES)[number];

// ---- Story Operation Type Extension (M06) ----

/**
 * Additional project operation types for Story Engine locking.
 */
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

/** Story operation type */
export type StoryOperationType = (typeof STORY_OPERATION_TYPES)[number];

// ============================================================================
// Database Engine Types (M08-A Global)
// ============================================================================

// ---- Database Entry Category ----

/**
 * Category for organizing DatabaseEntry items in the Global Database.
 *
 * Categories form a simple flat grouping — NOT a deep hierarchy.
 * Each Category belongs to the Global scope and is shared across Projects.
 */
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

/** Database entry category identifier */
export type DatabaseEntryCategory = (typeof DATABASE_ENTRY_CATEGORIES)[number];

// ---- Database Entry Source Identity (M08-A07) ----

/**
 * Source Identity: provenance category for a DatabaseEntry.
 *
 * Determines how the entry originated and governs update/fork/delete behavior.
 * - OFFICIAL: shipped with the application, immutable by users
 * - USER_CREATED: created by the user from scratch, no external source
 * - IMPORTED: imported from an external source (file, API, another project)
 * - USER_FORK: forked from an existing entry, independent version chain
 */
export const DATABASE_ENTRY_SOURCE_IDENTITIES = [
  'OFFICIAL',
  'USER_CREATED',
  'IMPORTED',
  'USER_FORK',
] as const;

/** Database entry source identity type */
export type DatabaseEntrySourceIdentity = (typeof DATABASE_ENTRY_SOURCE_IDENTITIES)[number];

// ---- Database Entry Update State (M08-A07) ----

/**
 * Update State: describes the synchronization state of a DatabaseEntry
 * relative to its source.
 *
 * - CURRENT: entry matches its source, no updates available
 * - UPDATE_AVAILABLE: source has a newer version the entry can update to
 * - LOCAL_MODIFIED: user has modified the entry locally since last sync
 * - SOURCE_MISSING: the source the entry was imported from no longer exists
 * - DISCONNECTED: entry has no source tracking info (sourceType/sourceVersion null)
 * - FORKED: entry was forked and now has an independent version chain
 */
export const DATABASE_ENTRY_UPDATE_STATES = [
  'CURRENT',
  'UPDATE_AVAILABLE',
  'LOCAL_MODIFIED',
  'SOURCE_MISSING',
  'DISCONNECTED',
  'FORKED',
] as const;

/** Database entry update state type */
export type DatabaseEntryUpdateState = (typeof DATABASE_ENTRY_UPDATE_STATES)[number];

// ---- Database Entry ----

/**
 * DatabaseEntry: a reusable knowledge item in the Global Database.
 *
 * Lives in Global DB (database.db) — NOT in any Project DB.
 * Projects bind to DatabaseEntry via ExternalAssetLink (M04).
 *
 * Each entry has a category, optional tags, and a JSON content payload
 * whose structure varies by category.
 */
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

// ---- Database Entry Version (M08-A07) ----

/**
 * DatabaseEntryVersion: an immutable snapshot of a DatabaseEntry at a point in time.
 *
 * Each modification creates a new version record; versions are never overwritten.
 * The version chain tracks the full history of an entry's content changes.
 *
 * Lives in Global DB (database.db) — t_database_entry_version table.
 */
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

// ---- Database Entry Tag ----

/**
 * Tag for categorizing DatabaseEntry items.
 *
 * Tags are flat strings (no hierarchy). Multiple tags per entry.
 */
export interface DatabaseEntryTag {
  readonly id: string;
  readonly entryId: string;
  readonly tag: string;
  readonly namespace: string;
  readonly createdAt: string;
}

// ---- FACS (Facial Action Coding System) ----

/**
 * FACS: a standardized facial action unit in the Global Database.
 *
 * Based on Ekman's Facial Action Coding System.
 * Each FACS unit describes a specific facial muscle movement.
 *
 * M08-A09 Canonical FACS Standard:
 * - Canonical FACS (isBuiltIn=1) is READ-ONLY: users cannot override official AU definitions
 * - laterality: which side of the face ("left"|"right"|"bilateral"|"unilateral"|null)
 * - facialRegion: anatomical region ("upper"|"lower"|"midface"|"neck"|null)
 * - intensityDefinition: JSON defining intensity levels (A-E trace notation)
 * - combinationRule: JSON defining combination rules with other AUs
 * - conflictIncompatibility: JSON defining conflicts/incompatibilities with other AUs
 * - notes: Additional scholarly notes
 * - sourceMetadata: FACS manual reference, edition, page, etc.
 */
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

// ---- FACS Extension ----

/**
 * FACS Extension: a project-specific or user-defined extension to FACS.
 *
 * Extends standard FACS units with custom action units.
 * Lives in Global DB.
 */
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

// ---- FACS Extension Set (M08-A10) ----

/**
 * FACSExtensionSet: a named collection of user FACS extensions/overrides.
 *
 * Each Extension Set represents a user-defined professional variant:
 * e.g., "Default Professional", "Realistic Micro-expression", "Animation Exaggerated".
 *
 * Key constraints:
 * - At most one Extension Set can be isDefault=true at a time
 * - Archived sets cannot be default
 * - Extension Sets contain FACSExtensionItems (delta/override layer)
 * - Canonical FACS remains immutable; Extensions only store deltas
 */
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

/** FACS Extension Item mode: OVERRIDE or CUSTOM */
export type FACSExtensionItemMode = 'OVERRIDE' | 'CUSTOM';

/**
 * FACSExtensionItem: a single delta/override entry within an Extension Set.
 *
 * OVERRIDE mode:
 * - baseAuNumber MUST reference an existing Canonical FACS AU
 * - Only overridden fields are stored; non-overridden fields inherit from Canonical
 * - The entire Canonical AU data is NEVER copied — only the delta
 *
 * CUSTOM mode:
 * - baseAuNumber is null
 * - customAuNumber identifies the user-defined AU
 * - It is explicitly NOT a Canonical FACS AU
 */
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

/** Source type for a resolved FACS unit */
export type ResolvedFACSSource = 'canonical' | 'override' | 'custom';

/**
 * ResolvedFACSUnit: runtime merge result of Canonical FACS + Extension override.
 *
 * This is a computed/view object — NOT persisted to the database.
 * For OVERRIDE items: non-overridden fields inherit from Canonical FACS.
 * For CUSTOM items: all fields come from the extension item.
 */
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

// ---- Expression ----

/**
 * Expression: a named facial expression composed of FACS units.
 *
 * Lives in Global DB. An Expression combines one or more FACS units
 * with intensity values to describe a complete facial expression.
 *
 * M08-A11: Enhanced with mode (STATIC/DYNAMIC), extensionSetId,
 * structured gaze/blink/lips/jaw, emotion/narrative context,
 * performance/prompt descriptions.
 */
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
  // M08-A11 fields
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

// ---- Expression Domain (M08-A11) ----

/** Expression mode: STATIC for single stable expression, DYNAMIC for phased performance */
export type ExpressionMode = 'STATIC' | 'DYNAMIC';

/** Gaze direction values */
export type GazeDirection =
  'FORWARD' | 'LEFT' | 'RIGHT' | 'UP' | 'DOWN' | 'TARGET' | 'AVERTED' | 'CUSTOM';

/** Blink mode values */
export type BlinkMode = 'NONE' | 'NORMAL' | 'INCREASED' | 'SUPPRESSED' | 'CUSTOM';

/** Lips state values */
export type LipsState =
  'NEUTRAL' | 'PRESSED' | 'PARTED' | 'PURSED' | 'TREMBLING' | 'SMILING' | 'CUSTOM';

/** Jaw state values */
export type JawState = 'RELAXED' | 'TIGHT' | 'DROPPED' | 'SHIFTED' | 'CUSTOM';

/** Expression phase type — fixed professional order: ONSET → PEAK → HOLD → RECOVERY */
export type ExpressionPhaseType = 'ONSET' | 'PEAK' | 'HOLD' | 'RECOVERY';

/** Asset reference role for Expression */
export type ExpressionAssetRole = 'FACE_REFERENCE' | 'PERFORMANCE_VIDEO' | 'OTHER';

/**
 * ExpressionAU: a single AU entry in an Expression's composition.
 * Intensity is normalized 0.0–1.0.
 */
export interface ExpressionAU {
  /** Both set: independent L/R; absent: legacy intensity/laterality mode. */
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

/**
 * ExpressionPhase: a professional semantic phase of a DYNAMIC expression.
 * Fixed order: ONSET(0) → PEAK(1) → HOLD(2) → RECOVERY(3).
 * Override fields inherit from Expression base when null.
 */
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

/**
 * ExpressionPhaseAU: AU intensity override for a specific phase.
 * Overrides the base Expression AU composition for this phase.
 */
export interface ExpressionPhaseAU {
  /** Both set: independent L/R; absent: legacy intensity/laterality mode. */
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

/**
 * ExpressionAssetReference: link between Expression and M04 Asset.
 * All media goes through Asset Engine — no BLOB, no file path.
 */
export interface ExpressionAssetReference {
  readonly id: string;
  readonly expressionId: string;
  readonly assetId: string;
  readonly role: ExpressionAssetRole;
  readonly notes: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * ResolvedAU: a single AU resolved through FACSResolverService.
 * source='base' means from Expression AU composition,
 * source='override' means from Phase AU override.
 */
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

/**
 * ResolvedPhase: a resolved DYNAMIC expression phase with inherited fields.
 * Null override fields inherit from Expression base.
 */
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

/**
 * ResolvedExpressionPerformance: the fully resolved runtime view of an Expression.
 * Computed by ExpressionResolverService — NEVER persisted.
 */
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

// ---- Character Expression Reference (M08-A12) ----

/** Reference role: how a Character uses an Expression */
export type CharacterExpressionReferenceRole =
  'DEFAULT' | 'EMOTION' | 'PERFORMANCE' | 'SCENE_CONTEXT' | 'CUSTOM';

/** Reference state: lifecycle state of a Character→Expression reference */
export type CharacterExpressionReferenceState = 'ACTIVE' | 'MISSING' | 'ARCHIVED' | 'DISCONNECTED';

/**
 * CharacterExpressionReference: join table linking Character to Expression.
 *
 * Design principles:
 * - Character holds Expression REFERENCE (not copy)
 * - No cross-DB FK — characterId/expressionId are soft references
 * - New binding to archived Expression is rejected
 * - Existing binding to archived Expression remains resolvable
 * - Clone Character copies references (shared Expression, not copied)
 */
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

/**
 * ResolvedCharacterExpression: runtime view of a Character's Expression reference.
 *
 * Computed by CharacterExpressionResolverService — NEVER persisted.
 * Delegates to ExpressionResolverService for Expression resolution.
 */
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

// ---- Character Expression Snapshot & Sync (M08-A12 P0) ----

/** Sync state: whether the Character's snapshot is current with the source Expression */
export type CharacterExpressionSyncState =
  'CURRENT' | 'UPDATE_AVAILABLE' | 'SOURCE_MISSING' | 'ARCHIVED' | 'DISCONNECTED';

/**
 * CharacterExpressionSnapshot: frozen copy of resolved Expression at bind/sync time.
 *
 * Design principles:
 * - Character uses SNAPSHOT data, NOT live Expression
 * - Expression source update does NOT change Character's resolved performance
 * - syncState tracks whether snapshot is current with source
 * - User must explicitly sync to update snapshot
 * - SOURCE_MISSING: snapshot still usable even if source Expression is gone
 */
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

/**
 * CharacterExpressionReferenceWithSync: reference with sync state and snapshot info.
 * Used by listCharactersReferencingExpression() and sync-related queries.
 */
export interface CharacterExpressionReferenceWithSync {
  readonly reference: CharacterExpressionReference;
  readonly syncState: CharacterExpressionSyncState;
  readonly snapshotId: string | null;
  readonly sourceVersionId: string | null;
  readonly sourceChecksum: string | null;
  readonly availableSourceChecksum: string | null;
}

// ---- Action Domain (M08-A13) ----

/**
 * Action mode: SINGLE for a single atomic action, SEQUENCE for a choreographed series.
 *
 * A13 only defines the mode identity. Sequence details (ParticipantSlot,
 * Shared Timeline, ActionPhase) belong to M08-A14.
 */
export type ActionMode = 'SINGLE' | 'SEQUENCE';

/**
 * Body part identifiers for structured bodyParts field.
 *
 * Standard anatomical regions. CUSTOM allows domain-specific extensions.
 * Action may reference multiple bodyParts simultaneously (e.g., draw sword = HAND + ARM + TORSO).
 */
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

/** Body part identifier */
export type ActionBodyPart = (typeof ACTION_BODY_PARTS)[number];

/**
 * Asset reference role for Action.
 *
 * Describes how an Asset is used by an Action.
 * All media goes through M04 Asset Engine — no BLOB, no file path, no base64.
 */
export type ActionAssetRole =
  'ACTION_REFERENCE' | 'POSE_REFERENCE' | 'PERFORMANCE_VIDEO' | 'MOTION_REFERENCE' | 'OTHER';

/**
 * Action: a named physical action or gesture.
 *
 * Lives in Global DB as a DatabaseEntry(ACTION) professional asset.
 * Actions describe body movements, gestures, and physical behaviors
 * that can be referenced by Character, Story, Dialogue, Blocking, Prompt Engine, Shot Engine.
 *
 * M08-A13 enhancements:
 * - entryId: links to DatabaseEntry for version/tag/category integration
 * - mode: SINGLE | SEQUENCE
 * - bodyParts: structured body region set (JSON array of ActionBodyPart)
 * - emotionContext: performance/emotion context (structured string, not closed enum)
 * - promptDescription: model-friendly description for future M09 Prompt Engine
 *
 * HARD CONSTRAINTS:
 * - Global Action does NOT contain Character.id
 * - Action uses DatabaseEntry Version system (no second ActionVersion)
 * - Reference media uses M04 Asset Engine (no SQLite BLOB)
 */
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
  // M08-A13 fields
  readonly entryId: string | null;
  readonly mode: ActionMode;
  readonly bodyParts: readonly ActionBodyPart[]; // Populated from t_action_body_part join table (single source of truth)
  readonly emotionContext: string | null; // structured string / extensible DTO
  readonly promptDescription: string | null; // model-friendly description for M09
}

/**
 * ActionAssetReference: link between Action and M04 Asset.
 * All media goes through Asset Engine — no BLOB, no file path.
 */
export interface ActionAssetReference {
  readonly id: string;
  readonly actionId: string;
  readonly assetId: string;
  readonly role: ActionAssetRole;
  readonly notes: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

// ---- Action Sequence Domain (M08-A14) ----

/**
 * Timeline unit for ActionSequence shared timeline.
 * All times are in milliseconds (non-negative integers).
 */
export type ActionTimelineUnit = 'MILLISECONDS';

/**
 * ActionSequence: formal structured multi-participant action sequence.
 *
 * Lives in Global DB. 1:0..1 with SEQUENCE Action.
 * Contains shared timeline, participant slots, tracks, and phases.
 *
 * HARD CONSTRAINTS:
 * - Only SEQUENCE Action can own an ActionSequence
 * - One Action can have at most one ActionSequence
 * - All participants share the same timeline (startTime/endTime/duration in ms)
 * - duration must be >= 0
 * - Global ActionSequence does NOT contain Character.id
 */
export interface ActionSequence {
  readonly id: string;
  readonly actionId: string; // FK to t_action (SEQUENCE mode only)
  readonly duration: number; // Total sequence duration in ms (>= 0)
  readonly timelineUnit: ActionTimelineUnit;
  readonly description: string | null;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * Participant slot role (extensible string, not closed enum).
 * Examples: ATTACKER, DEFENDER, OBSERVER, ASSIST, CUSTOM
 */
export type ActionParticipantRole = string;

/**
 * ActionParticipantSlot: a named participant position in an ActionSequence.
 *
 * Describes a generic role/slot (e.g., "Attacker", "Defender").
 * Does NOT contain Character.id — that binding happens at Project level.
 *
 * Key constraint: slotId is stable within a sequence (used by A15 Interaction).
 */
export interface ActionParticipantSlot {
  readonly id: string;
  readonly sequenceId: string; // FK to t_action_sequence
  readonly slotId: string; // Stable identity within sequence (e.g., "A", "B", "C")
  readonly label: string; // Display label (e.g., "主动方", "被动方")
  readonly role: ActionParticipantRole; // Role (e.g., "ATTACKER", "DEFENDER")
  readonly description: string | null;
  readonly orderIndex: number;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * ActionParticipantTrack: a track of actions for one participant.
 *
 * Expresses what a participant does on the shared timeline.
 * 1:1 with ParticipantSlot by default (one track per participant).
 */
export interface ActionParticipantTrack {
  readonly id: string;
  readonly sequenceId: string; // FK to t_action_sequence
  readonly slotId: string; // FK to participant slot's slotId
  readonly name: string | null;
  readonly description: string | null;
  readonly orderIndex: number;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * ActionPhase type (extensible string, not closed enum).
 * Examples: PREPARATION, APPROACH, EXECUTION, RETREAT, RECOVERY
 * NOT the same as Expression phase (ONSET/PEAK/HOLD/RECOVERY).
 */
export type ActionPhaseType = string;

/**
 * ActionPhase: a time segment on the shared timeline.
 *
 * Phases are ordered by orderIndex and have startTime/endTime
 * within the sequence's shared timeline.
 *
 * V1 policy: phases must NOT overlap in time.
 */
export interface ActionPhase {
  readonly id: string;
  readonly sequenceId: string; // FK to t_action_sequence
  readonly name: string;
  readonly description: string | null;
  readonly orderIndex: number;
  readonly startTime: number; // ms from sequence start (>= 0)
  readonly endTime: number; // ms from sequence start (>= startTime)
  readonly phaseType: ActionPhaseType | null;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * ActionTrackPhase: per-participant per-phase action data.
 *
 * Describes what a specific participant does during a specific phase.
 * This is the core structured data cell of the sequence.
 */
export interface ActionTrackPhase {
  readonly id: string;
  readonly trackId: string; // FK to t_action_participant_track
  readonly phaseId: string; // FK to t_action_phase
  readonly actionDescription: string | null;
  readonly pose: string | null;
  readonly movement: string | null;
  readonly intensity: number | null; // 0.0-1.0
  readonly notes: string | null;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * ActionPhaseAssetRange: reference video time range for a phase.
 *
 * Links a phase to a source video asset with start/end time.
 * Does NOT copy the video — references via Action's existing Asset reference.
 */
export interface ActionPhaseAssetRange {
  readonly id: string;
  readonly phaseId: string; // FK to t_action_phase
  readonly assetReferenceId: string; // FK to t_action_asset_reference
  readonly sourceStartTime: number; // ms in source video (>= 0)
  readonly sourceEndTime: number; // ms in source video (> sourceStartTime)
  readonly notes: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * TwoParticipantSequenceDTO: V1 presentation adapter for 2-participant UI.
 *
 * This is a VIEW DTO only — it does NOT write back to domain/DB.
 * The backend supports N participants; this DTO optimizes for the common 2-person case.
 */
export interface TwoParticipantSequenceDTO {
  readonly sequence: ActionSequence;
  readonly participantA: ActionParticipantSlot;
  readonly participantB: ActionParticipantSlot;
  readonly trackA: ActionParticipantTrack;
  readonly trackB: ActionParticipantTrack;
  readonly phases: readonly ActionPhase[];
  readonly trackPhases: readonly ActionTrackPhase[];
}

/**
 * SequenceTimelineDTO: full timeline view for an ActionSequence.
 *
 * Contains all participants, tracks, phases, and per-phase track states.
 * Used by UI, Prompt Engine, and Blocking.
 */
export interface SequenceTimelineDTO {
  readonly sequence: ActionSequence;
  readonly participants: readonly ActionParticipantSlot[];
  readonly tracks: readonly ActionParticipantTrack[];
  readonly phases: readonly ActionPhase[];
  readonly trackPhases: readonly ActionTrackPhase[];
  readonly videoRanges: readonly ActionPhaseAssetRange[];
  readonly interactions: readonly ActionInteractionPoint[]; // M08-A15
}

// ---- Action Interaction (M08-A15) ----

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

// ---- Expression-Action Library (M08-Supplement) ----

/**
 * Relation type between an Expression and an Action.
 *
 * ACCOMPANIMENT: expression naturally accompanies the action (e.g., smile + wave)
 * SEQUENCE: expression follows or precedes the action in time (e.g., wince → flinch)
 * TRIGGER: action triggers the expression or vice versa (e.g., slap → wince)
 * OVERRIDE: expression overrides the default expression for the action
 * CUSTOM: domain-specific relation type
 */
export const EXPRESSION_ACTION_RELATION_TYPES = [
  'ACCOMPANIMENT',
  'SEQUENCE',
  'TRIGGER',
  'OVERRIDE',
  'CUSTOM',
] as const;

/** Expression-Action relation type */
export type ExpressionActionRelationType = (typeof EXPRESSION_ACTION_RELATION_TYPES)[number];

/**
 * Phase alignment between Expression and Action.
 *
 * Describes how expression phases align with action phases when both are dynamic.
 * SYNC: expression and action phases are synchronized
 * OFFSET: expression phases are offset from action phases
 * INDEPENDENT: expression and action phases run independently
 * NONE: no phase alignment (one or both are STATIC)
 */
export const EXPRESSION_ACTION_PHASE_ALIGNMENTS = [
  'SYNC',
  'OFFSET',
  'INDEPENDENT',
  'NONE',
] as const;

/** Expression-Action phase alignment type */
export type ExpressionActionPhaseAlignment = (typeof EXPRESSION_ACTION_PHASE_ALIGNMENTS)[number];

/**
 * ExpressionAction: a first-class relation between an Expression and an Action.
 *
 * Lives in Global DB as a DatabaseEntry(EXPRESSION_ACTION).
 * Links expressionId → DatabaseEntry(EXPRESSION) and actionId → DatabaseEntry(ACTION).
 *
 * Design principles:
 * 1. Expression-Action is a FIRST-CLASS Library entry — not a join table
 * 2. Uses DatabaseEntry for version/tag/category/search integration
 * 3. Does NOT duplicate Expression or Action truth — references by stable ID
 * 4. Relation metadata (type, intensity, phase alignment) is owned here
 * 5. ExpressionActionContext DTO resolves full Expression + Action + relation at runtime
 * 6. Compatible with A31 WorkScope Binding (standard DatabaseEntry lifecycle)
 * 7. Delete guard: cannot delete ExpressionAction while referenced by DialogueTurn
 *
 * HARD CONSTRAINTS:
 * - No second Expression/Action truth — only stable ID references
 * - No media stored in SQLite BLOB — use M04 Asset Engine
 * - entryType is always 'EXPRESSION_ACTION'
 * - category is always 'EXPRESSION_ACTION'
 */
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

/**
 * ExpressionActionContext: runtime DTO for resolving Expression-Action pairs.
 *
 * Combines the ExpressionAction relation with the resolved Expression and Action
 * domain payloads. Used by Dialogue, Blocking, Prompt Engine, and Shot Engine.
 *
 * This is a READ-ONLY projection — never persisted directly.
 */
export interface ExpressionActionContext {
  readonly relation: ExpressionAction;
  readonly expression: Expression;
  readonly action: Action;
}

// ---- Dialogue Source Type (M08-A16) ----

/**
 * Provider-neutral source types for DialogueCase.
 * Extensible string contract — not a closed enum.
 * Built-in constants provided for convenience.
 */
export const DIALOGUE_SOURCE_TYPES = ['MANUAL', 'IMPORTED', 'TEMPLATE', 'CUSTOM'] as const;

/** Dialogue source type */
export type DialogueSourceType = (typeof DIALOGUE_SOURCE_TYPES)[number];

// ---- Dialogue Participant Slot (M08-A16) ----

/**
 * DialogueParticipantSlot: a role/identity slot within a DialogueCase.
 *
 * Represents a participant POSITION, not a concrete Character.
 * Example: slot-a = "主谈者", slot-b = "对手", slot-c = "旁观者"
 *
 * HARD CONSTRAINT: No Character.id in Global Dialogue tables.
 */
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

// ---- Dialogue Case (M08-A16) ----

/**
 * DialogueCase: a reusable dialogue asset in the Global Database.
 *
 * Lives as DatabaseEntry(DIALOGUE) — reuses common shell for
 * name, tags, source identity, version, binding.
 * No second DatabaseEntry table or Version engine.
 *
 * Domain payload fields below are Dialogue-specific.
 * Fields already on DatabaseEntry common shell are NOT duplicated here:
 *   - name → DatabaseEntry.name
 *   - description → DatabaseEntry.description
 *   - tags → DatabaseEntryTag
 *   - sourceIdentity/sourceType/sourceVersion → DatabaseEntry
 */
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

// ---- Dialogue Turn (M08-A16) ----

/**
 * DialogueTurn: a single turn within a DialogueCase.
 *
 * Each turn has a speaker (via slotId), text, and performance fields.
 * Turn ordering is by `index` (stable, deterministic).
 * responseToTurnId creates explicit response chains (no implicit index-1).
 *
 * HARD CONSTRAINTS:
 * - speakerSlotId must reference a ParticipantSlot in the same DialogueCase
 * - responseToTurnId must reference a Turn in the same DialogueCase
 * - No self-reference (responseToTurnId != own id)
 * - No circular response graph
 * - actionRef must reference DatabaseEntry(ACTION) type
 * - expressionRef must reference DatabaseEntry(EXPRESSION) type
 */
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

// ---- Dialogue Timeline DTO (M08-A16) ----

/**
 * DialogueTimelineDTO: full dialogue payload for a DialogueCase.
 * Used by A07 checksum and A08 snapshot.
 */
export interface DialogueTimelineDTO {
  readonly dialogueCase: DialogueCase;
  readonly participantSlots: readonly DialogueParticipantSlot[];
  readonly turns: readonly DialogueTurn[];
}

// ---- Global Scene Template (M08-A25) ----

/**
 * GlobalSceneTemplate: a reusable scene template in the Global Database.
 *
 * Provides a starting point for creating new Scenes in Projects.
 * When copied to a Project, it becomes a regular Scene —
 * no ongoing sync with the Global template.
 *
 * M08-A25: Upgraded with entryId (DatabaseEntry root), architecture,
 * spatial structure, base environment, visual traits.
 * Deprecated fields: locationHint, timeOfDay, sceneStructureJson
 * (retained for migration compat, not for new use).
 */
export interface GlobalSceneTemplate {
  readonly id: string;
  readonly entryId: string | null;
  readonly name: string;
  readonly description: string | null;
  /** @deprecated Use architecture + spatialStructureJson */
  readonly locationHint: string | null;
  /** @deprecated Not template scope — belongs to SceneEnvironmentState */
  readonly timeOfDay: string | null;
  /** @deprecated Use architecture + spatialStructureJson */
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

// ---- Template Spatial Anchor (M08-A25) ----

/**
 * TemplateSpatialAnchor: a spatial anchor within a Global Scene Template.
 *
 * Unlike project SpatialAnchor (A22), template anchors:
 * - Have NO projectId, locationId, or sceneId
 * - Are template-owned, reusable across projects
 * - Use stable IDs for cross-reference within the template
 */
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

// ---- Template Blocking Preset (M08-A25) ----

/**
 * TemplateBlockingPreset: a generic blocking preset within a Global Scene Template.
 *
 * "Generic" means: reusable structure, no specific Character.id or Project binding.
 * Participant slots are role-based (P1, P2, HOST, GUEST, etc.).
 */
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

/** Generic participant slot in a template blocking preset. */
export interface TemplateParticipantSlot {
  readonly id: string;
  readonly presetId: string;
  readonly slotId: string;
  readonly label: string;
  readonly role: string | null;
  readonly sortOrder: number;
}

/** Generic actor mark in a template blocking preset. */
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

/** Generic movement path in a template blocking preset. */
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

/** Generic action axis in a template blocking preset. */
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

/** Generic camera setup in a template blocking preset. */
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

/** Generic interaction point in a template blocking preset. */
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

/** Generic impact point in a template blocking preset. */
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

/** Scene Template summary for list/search (avoids loading large payload). */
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

/** Scene Template detail with full payload. */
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
  /** A31: Stable lightweight asset references from t_database_entry_asset_ref (Global DB) */
  readonly assetRefs: readonly DatabaseEntryAssetRef[];
}

// ---- Database Entry Link State Extension (M08) ----

/**
 * Extended link states for DatabaseEntry ↔ Project binding.
 *
 * Extends ASSET_LINK_STATES from M04 with additional states
 * relevant to Global Database → Project synchronization.
 *
 * UPDATE_AVAILABLE: Source DatabaseEntry has been updated
 * SOURCE_MISSING: Source DatabaseEntry no longer exists in Global DB
 * DISCONNECTED: Link broken but local entity preserved
 * LOCAL_FORK: Local entity has diverged from source (no auto-sync)
 */
export const DATABASE_LINK_STATES = [
  'LINKED',
  'UPDATE_AVAILABLE',
  'DISCONNECTED',
  'SOURCE_MISSING',
  'LOCAL_FORK',
] as const;

/** Database entry link state */
export type DatabaseLinkState = (typeof DATABASE_LINK_STATES)[number];

// ---- Database Entry Binding (M08-A08) ----

/**
 * Binding state for a DatabaseEntry Global↔Project relationship.
 *
 * These states track the synchronization status between a Global DatabaseEntry
 * and its binding to a Project. Reuses DatabaseEntryUpdateState values.
 *
 * - CURRENT: binding is in sync, no updates needed
 * - UPDATE_AVAILABLE: Global source has a newer version
 * - LOCAL_MODIFIED: project has modified its local copy
 * - SOURCE_MISSING: Global source entry no longer exists
 * - DISCONNECTED: binding broken, local copy preserved
 * - FORKED: local copy forked, independent lifecycle
 */
export const DATABASE_ENTRY_BINDING_STATES = [
  'CURRENT',
  'UPDATE_AVAILABLE',
  'LOCAL_MODIFIED',
  'SOURCE_MISSING',
  'DISCONNECTED',
  'FORKED',
] as const;

/** Database entry binding state type */
export type DatabaseEntryBindingState = (typeof DATABASE_ENTRY_BINDING_STATES)[number];

/**
 * Relationship type for a DatabaseEntry binding.
 *
 * - REFERENCE: project references the Global entry (no local copy)
 * - COPY: project has a local copy of the Global entry
 * - FORK: project's local copy has been forked (independent)
 */
export const DATABASE_ENTRY_BINDING_RELATIONSHIPS = ['REFERENCE', 'COPY', 'FORK'] as const;

/** Database entry binding relationship type */
export type DatabaseEntryBindingRelationship =
  (typeof DATABASE_ENTRY_BINDING_RELATIONSHIPS)[number];

/**
 * DatabaseEntryBinding: represents a Global↔Project binding relationship.
 *
 * Stored in project.db t_asset_link table with:
 * - external_scope = 'GLOBAL_DATABASE'
 * - external_entity_type = 'DATABASE_ENTRY'
 * - external_entity_id = source_entry_id (Global DatabaseEntry ID)
 *
 * This interface provides a DatabaseEntry-specific view of the binding.
 */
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

/**
 * DatabaseEntryBindingDetail: extended binding info with source entry data.
 *
 * M08-A31: Added workScope field for WorkScope-aware consumers.
 */
export interface DatabaseEntryBindingDetail extends DatabaseEntryBinding {
  readonly sourceEntryName: string | null;
  readonly sourceEntryCategory: string | null;
  readonly sourceEntryFingerprint: string | null;
  /** M08-A31: WorkScope reference for this binding */
  readonly workScope?: WorkScopeRef;
  /** M08-A31: Consumer-facing binding status (mapped from internal bindingState) */
  readonly status?: BindingStatus;
}

/**
 * DatabaseEntryBindingSnapshot: project-local snapshot of a Global DatabaseEntry.
 *
 * Stored in project.db t_database_entry_binding_snapshot table.
 * This is the Project's own production truth — a portable, self-contained
 * copy of the source entry's business data at bind/copy time.
 *
 * Per P0 Architecture Fix:
 * - Project must have its own production truth (no Global DB copies)
 * - SOURCE_MISSING: Project reads snapshot_payload to reconstruct context
 * - Export/Import: snapshots travel with the Project (self-contained)
 * - Global Restore: must NOT modify Project snapshot
 * - source_entry_id is provenance only (not a relational key)
 */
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

// ---- WorkScope Binding Contract (M08-A31) ----

/**
 * WorkScope type: identifies the scope of a binding.
 *
 * V1: Only 'PROJECT' is supported. M10 will add 'WORKSPACE'.
 * This is a sealed set — custom values are NOT valid.
 */
export const WORK_SCOPE_TYPES = ['PROJECT'] as const;

/** WorkScope type — V1 sealed to 'PROJECT', M10 adds 'WORKSPACE' */
export type WorkScopeType = (typeof WORK_SCOPE_TYPES)[number];

/**
 * WorkScopeRef: minimal typed contract identifying which WorkScope a binding belongs to.
 *
 * V1: scopeType='PROJECT', scopeId=Project.id (UUID).
 * M10 will introduce Workspace scope; A31 does NOT create M10 entities.
 *
 * Invariants:
 * - scopeId MUST be a valid UUID for the given scopeType
 * - scopeType is sealed; only 'PROJECT' is valid in V1
 * - WorkScopeRef is immutable after creation
 */
export interface WorkScopeRef {
  readonly scopeType: WorkScopeType;
  readonly scopeId: string;
}

/**
 * BindingStatus: consumer-facing synchronization status for a WorkScope binding.
 *
 * This is a simplified mapping from the internal DatabaseEntryBindingState:
 * - CURRENT         ← CURRENT (in sync)
 * - UPDATE_AVAILABLE ← UPDATE_AVAILABLE (source has newer version)
 * - SOURCE_MISSING  ← SOURCE_MISSING (source entry deleted from Global DB)
 * - DISCONNECTED    ← DISCONNECTED (binding broken, local preserved)
 * - LOCAL_FORK      ← LOCAL_MODIFIED | FORKED (local diverged from source)
 *
 * LOCAL_FORK consolidates LOCAL_MODIFIED and FORKED into a single
 * consumer-facing status: "the project's version has diverged from
 * the Global source and is now independently managed".
 */
export const BINDING_STATUSES = [
  'CURRENT',
  'UPDATE_AVAILABLE',
  'SOURCE_MISSING',
  'DISCONNECTED',
  'LOCAL_FORK',
] as const;

/** Binding status type — consumer-facing, 5-value enum */
export type BindingStatus = (typeof BINDING_STATUSES)[number];

/**
 * Map internal DatabaseEntryBindingState to consumer-facing BindingStatus.
 *
 * LOCAL_MODIFIED and FORKED both map to LOCAL_FORK.
 */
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

/**
 * WorkScopeBinding: the complete WorkScope-aware binding contract.
 *
 * Combines the internal DatabaseEntryBinding with WorkScopeRef and
 * the consumer-facing BindingStatus.
 *
 * This is the primary DTO returned by A31 WorkScope binding methods.
 */
export interface WorkScopeBinding {
  readonly binding: DatabaseEntryBinding;
  readonly workScope: WorkScopeRef;
  readonly status: BindingStatus;
}

/**
 * Create a WorkScopeRef for a Project scope.
 *
 * V1 factory: the only way to create a valid WorkScopeRef.
 * M10 will add createWorkspaceScopeRef().
 */
export function createProjectScopeRef(projectId: string): WorkScopeRef {
  return { scopeType: 'PROJECT', scopeId: projectId };
}

/**
 * Validate a WorkScopeRef.
 *
 * Returns true if scopeType is a known type and scopeId is a non-empty string.
 */
export function isValidWorkScopeRef(ref: WorkScopeRef): boolean {
  return (
    WORK_SCOPE_TYPES.includes(ref.scopeType) &&
    typeof ref.scopeId === 'string' &&
    ref.scopeId.length > 0
  );
}

// ============================================================================
// Location Engine Types (M08-A18: Project Location Schema)
// ============================================================================

// ---- Location Type (A18: Extensible String Contract) ----

/**
 * Built-in LocationType values.
 * A18: Extensible — custom types are valid even if not built-in.
 * See location-core BUILTIN_LOCATION_TYPES for runtime checks.
 */
export const LOCATION_TYPES = ['INTERIOR', 'EXTERIOR', 'MIXED', 'UNDEFINED'] as const;

/**
 * LocationType: extensible string contract for location classification.
 *
 * A18 Schema: NOT locked to fixed enum. Custom types are valid.
 * Use isBuiltInLocationType() from location-core for runtime checks.
 */
export type LocationType = string;

// ---- Indoor/Outdoor Type (A18: Extensible String Contract) ----

/**
 * Built-in IndoorOutdoorType values.
 * A18: Extensible — custom types are valid even if not built-in.
 * Note: BOTH replaces legacy INDOOR_OUTDOOR.
 */
export const INDOOR_OUTDOOR_TYPES = ['INDOOR', 'OUTDOOR', 'BOTH', 'UNDEFINED'] as const;

/**
 * IndoorOutdoorType: extensible string contract for indoor/outdoor classification.
 *
 * A18 Schema: NOT locked to fixed enum. Custom types are valid.
 * Use isBuiltInIndoorOutdoorType() from location-core for runtime checks.
 */
export type IndoorOutdoorType = string;

// ---- Location Dimensions (A18) ----

/**
 * Physical dimensions of a Location.
 * All values must be finite and non-negative (enforced by validator).
 */
export interface LocationDimensions {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
}

// ---- Location Scale Metadata (A18) ----

/**
 * Scale metadata for a Location — approximate, optional.
 * All numeric values must be finite and non-negative when provided.
 */
export interface LocationScaleMetadata {
  readonly approximateArea?: number;
  readonly capacity?: number;
  readonly floors?: number;
}

// ---- Location Visual Trait (A18) ----

/**
 * Structured visual trait for a Location.
 * A18 Constraint: Must be structured (category + value), NOT a single mega-prompt string.
 */
export interface LocationVisualTrait {
  readonly category: string;
  readonly value: string;
  readonly priority?: number;
}

// ---- Location Base Environment (A18) ----

/**
 * Stable baseline environment for a Location.
 * A18 Constraint: Contains ONLY stable properties, NOT transient ones
 * (weather, timeOfDay, season → use SceneEnvironmentState in A21).
 */
export interface LocationBaseEnvironment {
  readonly architecturalStyle?: string;
  readonly permanentFixtures?: readonly string[];
  readonly structuralMaterials?: readonly string[];
  readonly defaultAmbientLevel?: string;
  readonly permanentAtmosphere?: readonly string[];
  readonly customProperties?: Record<string, unknown>;
}

// ---- Cover Asset Reference (A18) ----

/**
 * Reference to a cover image asset via M04 Asset Engine.
 * A18 Constraint: Must use assetId reference, NOT file path/base64/BLOB.
 */
export interface CoverAssetRef {
  readonly assetId: string | null;
  readonly assetVersionId?: string | null;
}

// ---- Location Archive Status (A18) ----

export const LOCATION_ARCHIVE_STATUSES = ['ACTIVE', 'ARCHIVED'] as const;

/** Archive status for soft-delete support */
export type LocationArchiveStatus = (typeof LOCATION_ARCHIVE_STATUSES)[number];

// ---- Location (A18: Complete Schema) ----

/**
 * Location: a named place within a Project where scenes can take place.
 *
 * Lives in Project DB. Each Location belongs to exactly one Project.
 * A Location can be bound to a Global DatabaseEntry via ExternalAssetLink.
 *
 * A18 Schema Contract:
 * - id: Stable identity — NEVER changes on rename
 * - type/indoorOutdoor: Extensible string contract
 * - dimensions: Physical dimensions (finite, non-negative)
 * - scaleMetadata: Approximate scale info
 * - visualTraits: Structured visual characteristics (NOT mega-prompt)
 * - baseEnvironment: Stable baseline only (NOT weather/timeOfDay)
 * - coverAssetRef: M04 Asset Engine reference (NOT file path/base64)
 * - archiveStatus/archivedAt: Soft-delete support
 */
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

// ---- Create/Update Location Input (A18) ----

/** Input for creating a new Location */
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

/** Input for updating an existing Location (partial) */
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

// ---- Location Spatial Context (B02: Location↔SpatialArea binding) ----

/**
 * LocationSpatialContext: full spatial context for a Location.
 *
 * B02: Returned by getLocationSpatialContext() when a Location is bound to a SpatialArea.
 * Includes the full hierarchy chain: Location → SpatialArea → Region → WorldMap.
 * If the Location is not bound to any SpatialArea, all spatial fields are null.
 */
export interface LocationSpatialContext {
  readonly location: Location;
  readonly spatialArea: SpatialArea | null;
  readonly region: Region | null;
  readonly worldMap: WorldMap | null;
}

// ---- Scene Environment State (A21 Upgrade) ----

/** Weather condition descriptor for scene environment */
export interface SceneWeatherState {
  readonly condition: string; // 'CLEAR' | 'CLOUDY' | 'RAIN' | 'SNOW' | 'FOG' | 'STORM' | etc.
  readonly intensity?: number; // 0-1 normalized
  readonly description?: string;
}

/** Lighting state for scene environment */
export type SceneLightsState = 'ON' | 'OFF' | 'PARTIAL' | 'EMERGENCY' | string;

/** Damage/fire/flood/dust state descriptor */
export interface SceneHazardState {
  readonly status: string; // 'NONE' | 'MINOR' | 'MODERATE' | 'SEVERE' | 'DESTROYED'
  readonly description?: string;
}

/**
 * SceneEnvironmentState (A21): environment conditions for a specific Scene at a Location.
 *
 * A21 Key Design:
 * - Scene-centric: one state per (projectId, sceneId) — 1:1 cardinality
 * - sceneId: required FK to t_story_scene, project-consistent
 * - locationId: required FK to t_location, project-consistent
 * - Scene.locationId consistency: if Scene.locationId is set, must match state.locationId
 * - Dynamic state fields (weather, effects, hazards) are Scene-specific, NOT Location structural truth
 *
 * Historical fields (lighting, atmosphere, environmentDetailsJson, isDefault, sortOrder)
 * are kept for backward compatibility but deprecated in favor of A21 structured fields.
 */
export interface SceneEnvironmentState {
  readonly id: string;
  readonly projectId: string;
  readonly sceneId: string;
  readonly locationId: string;
  // ---- A21 Dynamic State Fields ----
  readonly timeOfDay: string | null;
  readonly weather: SceneWeatherState | null;
  readonly season: string | null;
  readonly rain: SceneHazardState | null;
  readonly snow: SceneHazardState | null;
  readonly fog: SceneHazardState | null;
  readonly smoke: SceneHazardState | null;
  readonly crowdDensity: number | null; // 0-1 normalized
  readonly temporaryDressing: string | null; // JSON: structured dressing state
  readonly temporaryPropCondition: string | null; // JSON: structured prop condition
  readonly lightsState: SceneLightsState | null;
  readonly damageState: SceneHazardState | null;
  readonly fireState: SceneHazardState | null;
  readonly floodState: SceneHazardState | null;
  readonly dustState: SceneHazardState | null;
  // ---- Legacy fields (backward compat, deprecated) ----
  readonly name: string;
  readonly lighting: string | null; // deprecated: use lightsState
  readonly atmosphere: string | null; // deprecated: use weather + hazard states
  readonly environmentDetailsJson: string | null; // deprecated: use structured fields
  readonly isDefault: number; // deprecated: A21 uses 1:1 scene cardinality
  readonly sortOrder: number; // deprecated: A21 uses 1:1 scene cardinality
  // ---- Standard ----
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Input for creating a SceneEnvironmentState */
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

/** Input for updating a SceneEnvironmentState (partial) */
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

// ---- Spatial Anchor Type (A22) ----

/**
 * Built-in SpatialAnchorType values (A22).
 *
 * Design: extensible string type, not locked enum.
 * Consumers may define CUSTOM types beyond this list.
 * Validator warns on non-built-in types but does not reject.
 *
 * Coordinate contract: all spatial data uses location-local coordinates,
 * unit = meter, Y-up (if 3D), origin at Location reference point.
 * No GIS/lat-lon - SpatialAnchor is NOT a geo-feature.
 */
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

/**
 * SpatialAnchorType - extensible string type for anchor classification.
 *
 * A22: Replaces legacy anchorType with type for consistency
 * with Location.type and SceneEnvironmentState naming conventions.
 * Built-in values defined in SPATIAL_ANCHOR_TYPES; custom values allowed.
 */
export type SpatialAnchorType = string;

// ---- Spatial Position (A22: Location-local coordinate) ----

/**
 * SpatialPosition - location-local coordinate in meters.
 *
 * Design: x/y required for 2D floor-plan; z optional for 3D elevation.
 * Coordinate system: Y-up, origin at Location reference point.
 * Unit: meter (consistent with Location.dimensions).
 * NOT GIS: no latitude/longitude, no CRS, no projection.
 */
export interface SpatialPosition {
  readonly x: number;
  readonly y: number;
  readonly z?: number;
}

// ---- Spatial Orientation (A22) ----

/**
 * SpatialOrientation - Euler angles in degrees.
 *
 * Design: yaw required (rotation around Y/up axis); pitch/roll optional.
 * Unit: degrees (0-360 for yaw, -90 to +90 for pitch, -180 to +180 for roll).
 * Convention: right-hand rule, yaw=0 faces +X direction.
 */
export interface SpatialOrientation {
  readonly yaw: number;
  readonly pitch?: number;
  readonly roll?: number;
}

// ---- Spatial Dimensions (A22) ----

/**
 * SpatialDimensions - bounding box in meters.
 *
 * Design: width required; height/depth optional for 2D props.
 * Unit: meter (consistent with SpatialPosition and Location.dimensions).
 * All values must be finite and non-negative.
 */
export interface SpatialDimensions {
  readonly width: number;
  readonly height?: number;
  readonly depth?: number;
}

// ---- Spatial Anchor (A22: Full Schema) ----

/**
 * SpatialAnchor - a named, typed reference point within a Location.
 *
 * A22 redesign from legacy anchorType/positionJson to structured type/position.
 *
 * Key design decisions:
 * - type replaces anchorType (consistency with Location.type)
 * - position is structured SpatialPosition (not JSON string)
 * - orientation and dimensions added for 3D placement
 * - fixed flag: true = immovable (wall-mounted, structural)
 * - assetRef links to M04 Asset Engine (not file paths)
 * - deletedAt for soft delete (BaseEntity convention)
 * - Coordinate unit: meter, local space, NOT GIS
 * - SpatialAnchor belongs to Location, NOT to Scene
 */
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

// ---- Create/Update SpatialAnchor Input (A22) ----

/**
 * CreateSpatialAnchorInput - input for creating a new SpatialAnchor.
 *
 * Required: projectId, locationId, type, name.
 * Optional: position, orientation, dimensions, fixed, assetRef, description, metadata, sortOrder.
 * Position/orientation/dimensions default to null if not provided.
 * fixed defaults to false.
 */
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

/**
 * UpdateSpatialAnchorInput - partial input for updating an existing SpatialAnchor.
 *
 * All fields optional. Immutable fields (id, projectId, locationId, createdAt) cannot be updated.
 * Setting position/orientation/dimensions to null clears them.
 */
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

// ---- A23 Blocking Preset Types ----

/**
 * Built-in ActorMark kind values.
 * START: actor's starting position
 * END: actor's ending position
 * INTERMEDIATE: waypoint between start and end
 * HOLD: actor holds position (waiting)
 * CUSTOM: user-defined kind
 */
export const BLOCKING_ACTOR_MARK_KINDS = [
  'START',
  'END',
  'INTERMEDIATE',
  'HOLD',
  'CUSTOM',
] as const;
export type BlockingActorMarkKind = (typeof BLOCKING_ACTOR_MARK_KINDS)[number];

/**
 * BlockingParticipantSlot - a named slot in a BlockingPreset.
 *
 * NOT a Character entity. A slot is a stable identity that can be
 * mapped to a Character at usage time. This allows generic presets
 * to be reused across different casting configurations.
 *
 * Slot identity is stable: deletion/reorder does NOT change slotId.
 * Cross-module references use slotId, never array index.
 */
export interface BlockingParticipantSlot {
  readonly slotId: string;
  readonly label: string;
  readonly role?: string | null;
  readonly sortOrder: number;
}
/**
 * BlockingActorMark - a marked position for a participant in a preset.
 *
 * position uses A22 SpatialPosition (location-local, meters, Y-up).
 * facing uses A22 SpatialOrientation (Euler angles, degrees).
 * slotId references a BlockingParticipantSlot in the same preset.
 */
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

/**
 * BlockingMovementPath - an ordered movement path for a participant.
 *
 * orderedPoints uses SpatialPosition[] (location-local, meters, Y-up).
 * Minimum 2 points required (start + end at minimum).
 * slotId references a BlockingParticipantSlot in the same preset.
 *
 * Time unit: relative seconds from preset start.
 * Speed unit: meters/second (consistent with SpatialPosition meters).
 */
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
/**
 * BlockingActionAxis - a structural action axis in a preset.
 *
 * Defines a directed line between two spatial positions.
 * start/end use A22 SpatialPosition (location-local, meters, Y-up).
 */
export interface BlockingActionAxis {
  readonly id: string;
  readonly presetId: string;
  readonly start: SpatialPosition;
  readonly end: SpatialPosition;
  readonly notes?: string | null;
  readonly sortOrder: number;
}

/**
 * BlockingCameraSetup - a camera position/configuration in a preset.
 *
 * cameraSlot is a stable label (e.g., "K1", "K2", "K3").
 * position uses A22 SpatialPosition (location-local, meters, Y-up).
 * facing uses A22 SpatialOrientation (Euler angles, degrees).
 *
 * This is NOT a Shot entity (M10 domain). It is blocking technical data only.
 * M10 Shot Engine may read this data in the future.
 */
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
/**
 * BlockingInteractionPoint - an interaction point in a preset.
 *
 * position uses A22 SpatialPosition.
 * participantSlotIds reference BlockingParticipantSlots in the same preset.
 */
export interface BlockingInteractionPoint {
  readonly id: string;
  readonly presetId: string;
  readonly position: SpatialPosition | null;
  readonly participantSlotIds: readonly string[];
  readonly type?: string | null;
  readonly notes?: string | null;
  readonly sortOrder: number;
}

/**
 * BlockingImpactPoint - an impact/collision point in a preset.
 *
 * position uses A22 SpatialPosition.
 * participantSlotIds reference BlockingParticipantSlots in the same preset.
 */
export interface BlockingImpactPoint {
  readonly id: string;
  readonly presetId: string;
  readonly position: SpatialPosition | null;
  readonly participantSlotIds: readonly string[];
  readonly type?: string | null;
  readonly notes?: string | null;
  readonly sortOrder: number;
}
/**
 * BlockingPreset - a reusable, structured blocking configuration for a Location.
 *
 * Relationship: Location 1:N BlockingPreset
 * Ownership: BlockingPreset belongs to Location, which belongs to Project.
 * Cross-project access is REJECTED.
 *
 * previewData: structured, serializable render source data only.
 * NOT canvas bitmap, SVG screenshot, PNG, base64, WebGL buffer, or DOM state.
 * A24 must be able to regenerate preview from Blocking structured truth.
 *
 * Time unit: relative seconds from preset start.
 * Speed unit: meters/second (consistent with SpatialPosition meters).
 */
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

// ---- Location Context (A18: lightweight summary for scene binding) ----

/**
 * LocationContext: lightweight summary of a Location for scene context.
 *
 * A18: Simplified context for A28 Scene.locationId binding.
 * Default context is a lightweight summary — NOT full detail.
 * Full detail is retrieved via Location Detail Query.
 */
export interface LocationContext {
  readonly locationId: string | null;
  readonly projectId: string;
  readonly boundSceneCount: number;
  readonly hasActiveAssetReferences: boolean;
}

// ---- Location Delete Guard Result ----

/**
 * Result of checking whether a Location can be deleted.
 *
 * If blocked=true, the entity has active references that prevent deletion.
 * Follows the same pattern as CharacterDeleteGuardResult (M05).
 */
export interface LocationDeleteGuardResult {
  readonly canDelete: boolean;
  readonly references: readonly LocationDeleteGuardReference[];
}

/**
 * A single reference that blocks Location deletion.
 */
export interface LocationDeleteGuardReference {
  readonly sourceType: string;
  readonly sourceId: string;
  readonly description: string;
}

// ---- Location Asset Reference Roles (M08) ----

/**
 * M08-specific AssetReference roles for Location asset binding.
 *
 * These extend the base ASSET_REFERENCE_ROLES from M04.
 * M08 Location→Asset binding uses domainType='LOCATION', targetType='LOCATION'.
 */
export const LOCATION_ASSET_ROLES = [
  'LOCATION_PLAN',
  'LOCATION_CONCEPT_ART',
  'LOCATION_REFERENCE',
  'LOCATION_PHOTO',
  'LOCATION_ATMOSPHERE',
  'OTHER',
] as const;

/** Location asset reference role */
export type LocationAssetRole = (typeof LOCATION_ASSET_ROLES)[number];

// ---- Location Operation Type Extension (M08) ----

/**
 * Additional project operation types for Location Engine locking.
 */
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

/** Location operation type */
export type LocationOperationType = (typeof LOCATION_OPERATION_TYPES)[number];

// ---- Database Entry Operation Type Extension (M08) ----

/**
 * Additional project operation types for Database Engine locking (Global scope).
 */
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

/** Database entry operation type */
export type DatabaseEntryOperationType = (typeof DATABASE_ENTRY_OPERATION_TYPES)[number];

// ---- A22 SpatialAnchor Validator (moved from location-core to break cycle) ----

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

// ---- A23 BlockingPreset Validator ----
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

// ---- B01 WorldMap Validator ----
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
  // B03: World Map Contract Gap Closure validators
  isValidMapUnit,
  validateMapScale,
  isValidTransportMode,
  isValidPassability,
  isValidMapImportSourceType,
  validateMapImportSource,
  isValidMapExportFormat,
  validateMapExportManifest,
  // B04: Coordinate/Scale validators
  validateCalibrationInput,
  // B08: Terrain Editing validators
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

// ============================================================================
// Scene Template Copy Types (M08-A26: Global -> Project Copy)
// ============================================================================

/**
 * SceneTemplateCopyProvenance: tracks the source of a copied Location.  
 *
 * A26 Rule: COPY ONCE - each copy operation produces an independent Project  
 * snapshot. The same GlobalSceneTemplate can be copied multiple times to the  
 * same or different Projects. Each copy gets new UUIDs and is fully independent.  
 * After copy, the Location is independent (no automatic sync with Global).  
 *
 * Storage: t_location.metadata as typed JSON under key 'sceneTemplateCopyProvenance'.  
 * NOT stored in t_asset_link (P0 Architecture Fix: Location is not a t_asset row).  
 *
 * Per P0 Architecture Fix: sourceTemplateId is provenance only,  
 * NOT a relational key. No cross-DB FK.  
 */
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
  /**
   * Template reference assets attached to the new Location: only assets the Project already had
   * linked to the same Global asset entry (nothing is created or copied).
   */
  readonly referenceAssetCount?: number;
  /** Template reference assets the Project does not have linked (not carried, not fabricated). */
  readonly unresolvedReferenceAssetCount?: number;
}

// ============================================================================
// Project Location → Global Template Types (M08-A27: Save as Template)
// ============================================================================

/**
 * ProjectLocationSaveProvenance: tracks the source of a saved Global Template.
 *
 * A27 Rule: COPY ONCE - each save operation produces an independent Global
 * template. The same Project Location can be saved as a template multiple times.
 * Each save gets new UUIDs and is fully independent.
 * After save, the Project Location and Global Template are independent (no sync).
 *
 * Storage: GlobalSceneTemplate.metadata as typed JSON under key 'projectLocationSaveProvenance'.
 *
 * Per §30: A26 provenance is NOT propagated. If the source Location was itself
 * created by A26 (from a Global Template), that A26 provenance is stripped.
 * The new Global Template is a fresh, independent entity.
 *
 * Per §29: No Project ownership data is carried into the Global Template.
 */
export interface ProjectLocationSaveProvenance {
  readonly sourceScope: 'PROJECT';
  readonly sourceProjectId: string;
  readonly sourceLocationId: string;
  readonly sourceLocationName: string;
  readonly savedAt: string;
  readonly saveMode: 'COPY_ONCE';
}

/** ID remapping from Project entities to Global Template entities */
export interface ProjectLocationSaveIdMap {
  readonly entryId: string;
  readonly templateId: string;
  readonly anchorIdMap: Readonly<Record<string, string>>;
  readonly presetIdMap: Readonly<Record<string, string>>;
}

/** Input for selecting which assets to include as reusable references */
export interface ProjectLocationSaveSelectedAsset {
  readonly assetRef: string;
  readonly label?: string;
}

/** Input for save-as-template operation */
export interface ProjectLocationSaveInput {
  readonly projectId: string;
  readonly locationId: string;
  readonly name?: string;
  readonly description?: string;
  readonly category?: string;
  readonly selectedTags?: readonly string[];
  readonly selectedAssets?: readonly ProjectLocationSaveSelectedAsset[];
}

/** Result of save-as-template operation */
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

/**
 * Database Entry Asset Reference (M08-A27 Blocker Fix)
 *
 * Stores the relationship between a DatabaseEntry (e.g., Scene Template)
 * and the DatabaseEntry that represents the original asset in the Global catalog.
 * Stored in t_database_entry_asset_ref (GLOBAL scope).
 *
 * This replaces the previous PUBLISHED_TO t_asset_link write to Project DB,
 * eliminating the cross-DB write inside globalDb.transaction() (§44).
 */
export interface DatabaseEntryAssetRef {
  readonly id: string;
  readonly entryId: string;
  readonly assetEntryId: string;
  readonly relationshipType: string;
  readonly label: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

// ============================================================================
// World Spatial Data Foundation (M08-B01)
// ============================================================================
//
// LOGICAL_2D coordinate system: x (east-west), y (north-south).
// Unit: meters. Origin: world-map-local (0,0).
// 3D extension points reserved (z optional) but NOT computed/rendered.
//
// Hierarchy: WorldMap → Region → SpatialArea
// Relations: SpatialRelation (between SpatialAreas)
//
// BOUNDARY: Domain types ONLY. No IPC, no Renderer, no 3D computation.
// Location-Spatial integration is B02, NOT B01.
// ============================================================================

// ---- World Map (B01: Top-level spatial container) ----

/** WorldMap coordinate system — LOGICAL_2D only */
export const WORLD_MAP_COORD_SYSTEMS = ['LOGICAL_2D'] as const;
export type WorldMapCoordSystem = (typeof WORLD_MAP_COORD_SYSTEMS)[number];

/** WorldMap status */
export const WORLD_MAP_STATUSES = ['DRAFT', 'ACTIVE', 'ARCHIVED'] as const;
export type WorldMapStatus = (typeof WORLD_MAP_STATUSES)[number];

/** WorldMap extent in LOGICAL_2D (meters from origin) */
export interface WorldMapExtent {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** WorldMap — top-level spatial container for a Project */
export interface WorldMap {
  readonly id: string;
  readonly projectId: string;
  readonly name: string;
  readonly coordSystem: WorldMapCoordSystem;
  readonly status: WorldMapStatus;
  readonly extent: WorldMapExtent | null;
  /** B04: Scale/calibration of the map. null = uncalibrated (default for legacy maps). */
  readonly scale: MapScale | null;
  readonly description: string | null;
  readonly metadata: string | null;
  readonly sortOrder: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
}

/** CreateWorldMapInput */
export interface CreateWorldMapInput {
  readonly projectId: string;
  readonly name: string;
  readonly coordSystem?: WorldMapCoordSystem;
  readonly status?: WorldMapStatus;
  readonly extent?: WorldMapExtent | null;
  /** B04: Scale/calibration. Omit or null = uncalibrated. */
  readonly scale?: MapScale | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}

/** UpdateWorldMapInput */
export interface UpdateWorldMapInput {
  readonly name?: string;
  readonly coordSystem?: WorldMapCoordSystem;
  readonly status?: WorldMapStatus;
  readonly extent?: WorldMapExtent | null;
  /** B04: Scale/calibration. Set to null to clear calibration. */
  readonly scale?: MapScale | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}

// ---- Region (B01: Sub-division of WorldMap) ----

/** Region type — extensible string contract */
export const REGION_TYPES = [
  'DISTRICT',
  'NEIGHBORHOOD',
  'CAMPUS',
  'ZONE',
  'DISTRICT_GROUP',
  'CUSTOM',
] as const;
export type RegionType = (typeof REGION_TYPES)[number];

/** Region — sub-division of a WorldMap */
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

/** CreateRegionInput */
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

/** UpdateRegionInput */
export interface UpdateRegionInput {
  readonly name?: string;
  readonly type?: RegionType;
  readonly extent?: WorldMapExtent | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}

// ---- Spatial Area (B01: Named area within a Region) ----

/** SpatialArea type — extensible string contract */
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

/** SpatialArea — a named area within a Region */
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

/** CreateSpatialAreaInput */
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

/** UpdateSpatialAreaInput */
export interface UpdateSpatialAreaInput {
  readonly name?: string;
  readonly type?: SpatialAreaType;
  readonly position?: SpatialPosition | null;
  readonly extent?: WorldMapExtent | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}

// ---- Spatial Relation (B01: Directional relationship between SpatialAreas) ----

/** SpatialRelation direction — LOGICAL_2D directional semantics */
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

/** SpatialRelation — directional relationship between two SpatialAreas */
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

/** CreateSpatialRelationInput */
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

/** UpdateSpatialRelationInput */
export interface UpdateSpatialRelationInput {
  readonly direction?: SpatialRelationDirection;
  readonly distance?: number | null;
  readonly label?: string | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}

// =====================================================================// M08-B03: World Map Contract Gap Closure
//
// Canonical B01 contracts deferred from B01 implementation.
// These are STABLE CONTRACT definitions only — no database, no repository,
// no service, no IPC, no UI, no GIS, no 3D, no terrain engine.
//
// ID Contracts: TerrainId, MapFeatureId, PlaceId, RouteId, WaypointId
//   — Stable ID type aliases following existing string/UUID convention
//   — No corresponding database tables, repositories, or services
//
// MapUnit: Unit system for map measurements (METER base unit)
// MapScale: Scale/calibration contract for B04 consumption
// TransportMode: Transport mode enumeration for future routing
// Passability: Traversal semantics for future route/terrain
// MapImportSource: Import source description contract
// MapExportManifest: Export manifest contract
// ============================================================================

// ---- B03: ID Contracts (stable ID type aliases, string/UUID convention) ----

/** TerrainId — stable ID for Terrain entities (future scope, contract only) */
export type TerrainId = string;

/**
 * MapFeatureId — stable ID for MapFeature entities.
 * B09 unified MapFeature with Place (t_place): a MapFeatureId IS a PlaceId.
 * Resolution contract: MapFeatureResolution (./world-map-integration).
 */
export type MapFeatureId = string;

/** PlaceId — stable ID for Place/POI entities (future scope, contract only) */
export type PlaceId = string;

/** RouteId — stable ID for Route entities (future scope, contract only) */
export type RouteId = string;

/** WaypointId — stable ID for Waypoint entities (future scope, contract only) */
export type WaypointId = string;

// ---- B03: MapUnit (unit system for map measurements) ----

/**
 * MapUnit — unit system for map measurements.
 *
 * Design: METER is the canonical base unit, consistent with SpatialPosition.
 * All coordinate values in LOGICAL_2D are stored in meters.
 * MapUnit enables display/conversion semantics for future UI.
 * GIS units (lat/lon, degrees) are explicitly excluded.
 */
export const MAP_UNITS = ['METER', 'KILOMETER', 'FOOT', 'YARD', 'MILE', 'CUSTOM'] as const;
export type MapUnit = (typeof MAP_UNITS)[number];

// ---- B03: MapScale (scale/calibration contract for B04) ----

/**
 * MapScale — scale and calibration contract for coordinate transformation.
 *
 * Design: metersPerUnit is the canonical conversion factor.
 * A MapScale with unit=METER has metersPerUnit=1.0 (identity).
 * A MapScale with unit=KILOMETER has metersPerUnit=1000.0.
 * metersPerUnit MUST be a positive finite number (> 0).
 *
 * B03: Contract/validation seam ONLY. No A/B calibration algorithm,
 * no scale recalculation transaction, no WorldMap data mutation.
 */
export interface MapScale {
  /** Conversion factor: 1 unit = metersPerUnit meters. Must be > 0, finite. */
  readonly metersPerUnit: number;
  /** The unit this scale refers to */
  readonly unit: MapUnit;
  /** Human-readable label (e.g., "1:1000", "1 km = 1 unit") */
  readonly label: string | null;
}

// ---- B04: Calibration (scale calibration from two reference points) ----

/**
 * CalibrationInput — two reference points for scale calibration.
 *
 * Design: User provides two known points A, B in the map's logical coordinate
 * space and the actual real-world distance between them. The system computes
 * metersPerUnit from this calibration pair.
 *
 * Constraint: pointA and pointB must be distinct (logical distance > 0).
 * Constraint: actualDistance must be > 0.
 * Constraint: unit=CUSTOM requires explicit metersPerUnit (no built-in factor).
 */
export interface CalibrationInput {
  /** Point A in logical coordinates (from the map) */
  readonly pointA: SpatialPosition;
  /** Point B in logical coordinates (from the map) */
  readonly pointB: SpatialPosition;
  /** Actual real-world distance between A and B (in the given unit) */
  readonly actualDistance: number;
  /** Unit for the actualDistance measurement */
  readonly unit: MapUnit;
  /** Optional label for the resulting MapScale */
  readonly label?: string | null;
}

/**
 * CalibrationResult — output of scale calibration computation.
 *
 * Contains the calibrated MapScale and diagnostic values for verification.
 */
export interface CalibrationResult {
  /** The calibrated MapScale */
  readonly scale: MapScale;
  /** Logical distance between A and B (2D, in map coordinate units) */
  readonly logicalDistance: number;
  /** Actual distance in meters (after unit conversion) */
  readonly actualDistanceMeters: number;
}

// ---- B03: TransportMode (transport mode for future routing) ----

/**
 * TransportMode — enumeration of transport modes for routing/navigation.
 *
 * Design: Canonical M08 transport semantics. WALK is the default/base mode.
 * CUSTOM allows project-specific transport modes.
 *
 * B03: Contract/constants/type guard ONLY. No Route Engine, no ETA,
 * no speed profile, no routing algorithm.
 */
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

// ---- B03: Passability (traversal semantics for future route/terrain) ----

/**
 * Passability — traversal semantics for route/terrain consumption.
 *
 * Design: Minimal extensible passability contract.
 * PASSABLE: fully traversable (default)
 * IMPASSABLE: cannot traverse (wall, cliff, barrier)
 * RESTRICTED: traversable with conditions (locked door, permit required)
 * SEASONAL: traversable only at certain times (frozen river, dry season path)
 * CUSTOM: project-specific passability rules
 *
 * B03: Contract ONLY. No Terrain Engine, no pathfinding, no 3D collision.
 */
export const PASSABILITIES = [
  'PASSABLE',
  'IMPASSABLE',
  'RESTRICTED',
  'SEASONAL',
  'CUSTOM',
] as const;
export type Passability = (typeof PASSABILITIES)[number];

// ---- B03: MapImportSource (import source description contract) ----

/**
 * MapImportSourceType — classification of import source origins.
 *
 * FILE_2D: 2D asset file import (floor plan, map image, SVG)
 * MANUAL: Manually created/entered data
 * API: External API integration
 * CUSTOM: Project-specific import source
 *
 * B03: Contract ONLY. No file reading, no asset import pipeline, no 3D formats.
 */
export const MAP_IMPORT_SOURCE_TYPES = ['FILE_2D', 'MANUAL', 'API', 'CUSTOM'] as const;
export type MapImportSourceType = (typeof MAP_IMPORT_SOURCE_TYPES)[number];

/**
 * MapImportSource — stable description of a map data import origin.
 *
 * Design: Describes WHERE map data came from, not HOW to import it.
 * sourceType classifies the origin; format describes the data format;
 * label provides human-readable context.
 *
 * B03: Contract ONLY. No file reading, no import pipeline, no 3D formats,
 * no file path as Map ID.
 */
export interface MapImportSource {
  /** Classification of the import source origin */
  readonly sourceType: MapImportSourceType;
  /** Data format (e.g., "svg", "png", "geojson", "csv") — null for MANUAL */
  readonly format: string | null;
  /** Human-readable label for the import source */
  readonly label: string | null;
}

// ---- B03: MapExportManifest (export manifest contract) ----

/**
 * MapExportFormat — supported export output formats.
 *
 * JSON: Structured JSON export of map data
 * CUSTOM: Project-specific export format
 *
 * B03: Contract ONLY. No actual export, no zip/package, no filesystem.
 */
export const MAP_EXPORT_FORMATS = ['JSON', 'CUSTOM'] as const;
export type MapExportFormat = (typeof MAP_EXPORT_FORMATS)[number];

/**
 * MapExportManifest — stable manifest for map data export.
 *
 * Design: Describes WHAT is being exported and HOW to interpret it.
 * schemaVersion enables future format evolution.
 * worldMapId provides stable map identity.
 * exportedAt provides provenance timestamp.
 * metadata provides extensible context.
 *
 * B03: Contract ONLY. No actual export runtime, no zip/package,
 * no filesystem, no hash/signature pipeline, no import conflict resolution.
 */
export interface MapExportManifest {
  /** Schema version of the export format (e.g., "1.0.0") */
  readonly schemaVersion: string;
  /** Stable identity of the exported WorldMap */
  readonly worldMapId: string;
  /** ISO 8601 timestamp of when the export was generated */
  readonly exportedAt: string;
  /** Export output format */
  readonly format: MapExportFormat;
  /** Extensible metadata/provenance (JSON string or null) */
  readonly metadata: string | null;
}

// ============================================================================
// M08-B08: Terrain Editing
//
// Stable contracts for Terrain Edit Region, Edit Operations, and Semantics.
// B08 builds on B07 Normalized Terrain (immutable base) by adding:
// - Terrain Edit Region: spatial subdivision within a terrain
// - Edit Operations: elevation/flatten/slope edits (declarative, not mesh mutation)
// - Region Semantics: water/vegetation/infrastructure/passability/semantic_type
// - Elevation Mapping: converts heightmap pixel values → real meters
//
// BOUNDARY: Contract/Type ONLY. No database, no repository, no service,
// no IPC, no UI, no 3D, no renderer, no mesh mutation, no Undo/Redo.
// ============================================================================

// ---- B08: Terrain Edit Region Type ----

/**
 * TerrainEditRegionType — classification of terrain edit regions.
 *
 * DESIGN: Minimal V1 set. CUSTOM allows project-specific region types.
 * These are terrain-local spatial subdivisions, NOT B01 WorldMap Regions.
 */
export const TERRAIN_EDIT_REGION_TYPES = ['ZONE', 'AREA', 'STRIP', 'POINT', 'CUSTOM'] as const;
export type TerrainEditRegionType = (typeof TERRAIN_EDIT_REGION_TYPES)[number];

// ---- B08: Terrain Semantic Type ----

/**
 * TerrainSemanticType — classification of terrain surface semantics.
 *
 * DESIGN: Minimal V1 set for B09 consumption. CUSTOM allows extension.
 * Not a comprehensive geographic taxonomy — just stable semantic labels.
 */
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

// ---- B08: Water Type ----

/**
 * WaterType — classification of water features on terrain.
 *
 * DESIGN: Minimal V1. CUSTOM allows project-specific water types.
 * Semantic data only — no fluid simulation, no shader, no renderer.
 */
export const WATER_TYPES = ['LAKE', 'RIVER', 'POND', 'OCEAN', 'POOL', 'CUSTOM'] as const;
export type WaterType = (typeof WATER_TYPES)[number];

// ---- B08: Vegetation Category ----

/**
 * VegetationCategory — classification of vegetation on terrain.
 *
 * DESIGN: Minimal V1. CUSTOM allows project-specific categories.
 * Semantic data only — no tree instances, no GPU instancing, no renderer.
 */
export const VEGETATION_CATEGORIES = [
  'GRASSLAND',
  'SHRUBLAND',
  'FOREST',
  'WETLAND',
  'CROPLAND',
  'CUSTOM',
] as const;
export type VegetationCategory = (typeof VEGETATION_CATEGORIES)[number];

// ---- B08: Infrastructure Type ----

/**
 * InfrastructureType — classification of terrain infrastructure.
 *
 * DESIGN: Minimal V1. CUSTOM allows project-specific types.
 * Semantic data only — no road/path Feature Engine, no Place CRUD (B09).
 */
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

// ---- B08: Terrain Edit Operation Type ----

/**
 * TerrainEditOperationType — types of terrain edit operations.
 *
 * DESIGN: Each operation type has strictly validated parameters.
 * Operations are declarative — they describe WHAT to change, not HOW.
 * B07 base terrain remains immutable; operations overlay on top.
 *
 * ELEVATION_OFFSET: Add/subtract meters from current elevation
 * SET_ELEVATION: Set absolute elevation in meters
 * FLATTEN: Set region to target elevation with optional falloff
 * SLOPE: Create slope between two elevations in a direction
 */
export const TERRAIN_EDIT_OPERATION_TYPES = [
  'ELEVATION_OFFSET',
  'SET_ELEVATION',
  'FLATTEN',
  'SLOPE',
] as const;
export type TerrainEditOperationType = (typeof TERRAIN_EDIT_OPERATION_TYPES)[number];

// ---- B08: Elevation Mapping ----

/**
 * ElevationMapping — converts heightmap pixel values to real meters.
 *
 * DESIGN: Required before any meter-based elevation operation on heightmap terrain.
 * B07 stores raw pixel range (minHeightValue/maxHeightValue 0-65535).
 * B08 requires this mapping to interpret those values as real elevation.
 *
 * Constraint: minElevationMeters < maxElevationMeters
 * Constraint: heightmapMinValue and heightmapMaxValue must match B07 heightmap range
 */
export interface ElevationMapping {
  /** Minimum elevation in meters (maps to heightmapMinValue) */
  readonly minElevationMeters: number;
  /** Maximum elevation in meters (maps to heightmapMaxValue) */
  readonly maxElevationMeters: number;
  /** Minimum raw pixel value from B07 heightmap (e.g., 0 for 8-bit, 0 for 16-bit) */
  readonly heightmapMinValue: number;
  /** Maximum raw pixel value from B07 heightmap (e.g., 255 for 8-bit, 65535 for 16-bit) */
  readonly heightmapMaxValue: number;
}

// ---- B08: Terrain Edit Region Extent ----

/**
 * TerrainEditRegionExtent — 2D extent of a terrain edit region.
 *
 * DESIGN: Uses canonical Y-up meter coordinates from B07 TerrainCanonicalBounds.
 * minX/minY/maxX/maxY define the 2D bounding box on the terrain surface.
 */
export interface TerrainEditRegionExtent {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

// ---- B08: Terrain Edit Region ----

/**
 * TerrainEditRegion — a spatial subdivision within a terrain for editing.
 *
 * DESIGN: Terrain-scoped (projectId + terrainId), NOT WorldMap Region (B01).
 * Each region can have edit operations and semantic layers.
 * extent is in canonical Y-up meters from B07 TerrainCanonicalBounds.
 */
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

/** CreateTerrainEditRegionInput */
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

/** UpdateTerrainEditRegionInput */
export interface UpdateTerrainEditRegionInput {
  readonly name?: string;
  readonly type?: TerrainEditRegionType;
  readonly extent?: TerrainEditRegionExtent | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}

// ---- B08: Terrain Edit Operation Parameters ----

/** Parameters for ELEVATION_OFFSET operation */
export interface ElevationOffsetParameters {
  /** Delta in meters to add (positive) or subtract (negative) from current elevation */
  readonly deltaMeters: number;
}

/** Parameters for SET_ELEVATION operation */
export interface SetElevationParameters {
  /** Absolute target elevation in meters */
  readonly elevationMeters: number;
}

/** Parameters for FLATTEN operation */
export interface FlattenParameters {
  /** Target elevation in meters for the flattened region */
  readonly targetElevationMeters: number;
  /** Optional falloff distance in meters at region boundary (0 = sharp edge) */
  readonly falloffMeters?: number;
}

/** Parameters for SLOPE operation */
export interface SlopeParameters {
  /** Elevation at the start of the slope in meters */
  readonly startElevationMeters: number;
  /** Elevation at the end of the slope in meters */
  readonly endElevationMeters: number;
  /** Direction of the slope in degrees (0 = +X, 90 = +Y, etc.) */
  readonly directionDegrees: number;
}

/** Union of all operation parameter types keyed by operation type */
export type TerrainEditOperationParameters =
  ElevationOffsetParameters | SetElevationParameters | FlattenParameters | SlopeParameters;

// ---- B08: Terrain Edit Operation ----

/**
 * TerrainEditOperation — a declarative terrain edit operation.
 *
 * DESIGN: Represents CURRENT edit state, not undo history or event sourcing.
 * sort_order determines deterministic application order when multiple
 * enabled operations exist for the same region.
 *
 * B07 base terrain (model_json, heightmap_json, canonical_bounds_json)
 * remains IMMUTABLE — operations overlay on top of the base.
 *
 * For model terrain (GLB/GLTF/OBJ): operations are declarative intent,
 * NOT physical mesh vertex modifications.
 * For heightmap terrain: operations require ElevationMapping on t_terrain
 * before meter-based operations (SET_ELEVATION, FLATTEN, SLOPE) are allowed.
 */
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

/** CreateTerrainEditOperationInput */
export interface CreateTerrainEditOperationInput {
  readonly projectId: string;
  readonly terrainId: string;
  readonly regionId: string | null;
  readonly operationType: TerrainEditOperationType;
  readonly parametersJson: string;
  readonly sortOrder?: number;
  readonly enabled?: boolean;
}

/** UpdateTerrainEditOperationInput */
export interface UpdateTerrainEditOperationInput {
  readonly regionId?: string | null;
  readonly operationType?: TerrainEditOperationType;
  readonly parametersJson?: string;
  readonly sortOrder?: number;
  readonly enabled?: boolean;
}

// ---- B08: Terrain Region Semantics ----

/**
 * TerrainRegionSemantics — semantic layers for a terrain edit region.
 *
 * DESIGN: One semantics record per region (1:1). Contains typed semantic
 * facts that B09 can consume for Place/Landmark/Route features.
 *
 * All fields are optional/null — a region may only have passability set,
 * or only vegetation, or any combination.
 */
export interface TerrainRegionSemantics {
  readonly id: string;
  readonly projectId: string;
  readonly terrainId: string;
  readonly regionId: string;
  /** Water semantic data (null = no water semantics for this region) */
  readonly waterType: WaterType | null;
  readonly waterSurfaceElevationMeters: number | null;
  readonly waterMetadata: string | null;
  /** Vegetation semantic data */
  readonly vegetationCategory: VegetationCategory | null;
  readonly vegetationDensity: number | null;
  readonly vegetationMetadata: string | null;
  /** Infrastructure semantic data */
  readonly infrastructureType: InfrastructureType | null;
  readonly infrastructureMetadata: string | null;
  /** Passability — reuses B03 Passability contract */
  readonly passability: Passability | null;
  /** Semantic terrain type */
  readonly semanticType: TerrainSemanticType | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** CreateTerrainRegionSemanticsInput */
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

/** UpdateTerrainRegionSemanticsInput */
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

// ---- B09: Place Type ----

/**
 * PlaceType — classification of Place/MapFeature entities.
 *
 * DESIGN: Minimal V1. Covers B09 required types:
 * - ROAD/BRIDGE: Infrastructure boundaries (references B08 infrastructure semantics)
 * - MOUNTAIN/RIVER/LAKE/FOREST: Natural feature types (references B08 terrain semantics)
 * - BUILDING_ENTRANCE: Building access points (references Location/SpatialArea)
 * - VIEWPOINT: Scenic/observation points
 * - CUSTOM: Project-specific types
 *
 * Extensible: CUSTOM allows project-specific categories.
 * NOT locked: future B10+ may add SETTLEMENT, DISTRICT, etc.
 */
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

// ---- B09: Location Provenance ----

/**
 * LocationProvenance — how a Place's Location reference was established.
 *
 * DESIGN: Explicit provenance prevents implicit coupling.
 * - MANUAL: User explicitly linked this Place to a Location
 * - COPIED: Place was cloned/imported and Location reference was carried over
 * - IMPORTED: Place was imported from external source with Location reference
 *
 * RULE: No automatic bidirectional sync between Place and Location.
 * Location is an independent entity; Place references it, not owns it.
 */
export const LOCATION_PROVENANCES = ['MANUAL', 'COPIED', 'IMPORTED'] as const;
export type LocationProvenance = (typeof LOCATION_PROVENANCES)[number];

// ---- B09: Place (MapFeature / Landmark / POI) ----

/**
 * Place — a named, positioned feature on a WorldMap.
 *
 * DESIGN: Single table for all Place/MapFeature/Landmark/POI entities.
 * B09 scope: Place IS the MapFeature. MapFeatureId/PlaceId unify here.
 *
 * Position: SpatialPosition (location-local meters, Y-up) — stored as JSON.
 * Location relation: optional FK to t_location with explicit provenance.
 * Terrain relation: optional FK to t_terrain / t_terrain_edit_region — read reference only.
 * WorldMap hierarchy: world_map_id (required), region_id (optional).
 *
 * BOUNDARY: No search index, no route/waypoint, no transport/ETA,
 * no renderer/UI, no GIS engine, no autosave/undo.
 */
export interface Place {
  readonly id: string;
  readonly projectId: string;
  readonly worldMapId: string;
  readonly regionId: string | null;
  readonly name: string;
  readonly type: PlaceType;
  readonly description: string | null;
  /** Position on the WorldMap (SpatialPosition, meters, Y-up) */
  readonly position: SpatialPosition | null;
  /** Optional link to Location entity with provenance tracking */
  readonly locationId: string | null;
  readonly locationProvenance: LocationProvenance | null;
  /** Optional terrain reference — read-only, B08 truth */
  readonly terrainId: string | null;
  readonly terrainRegionId: string | null;
  readonly metadata: string | null;
  readonly sortOrder: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
}

/** CreatePlaceInput */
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

/** UpdatePlaceInput */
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

// ---- B10: Place Search ----

/** Sort field for Place search results */
export type PlaceSortField = 'name' | 'type' | 'sortOrder' | 'createdAt';

/** Sort direction for Place search results */
export type PlaceSortDirection = 'asc' | 'desc';

/** Match kind indicating how a search result matched the query */
export type PlaceMatchKind = 'exact' | 'prefix' | 'substring' | 'description' | 'filter';

/**
 * PlaceSearchInput — typed, validated input for Place search.
 *
 * DESIGN: All inputs are validated. No raw SQL, no arbitrary column names.
 * projectId is mandatory for project scope isolation.
 * Empty query + filters = filter/list mode.
 * Empty query + no filters = project-scoped list with pagination.
 */
export interface PlaceSearchInput {
  /** Mandatory: project scope for isolation */
  readonly projectId: string;
  /** Optional: restrict to a specific world map */
  readonly worldMapId?: string;
  /** Optional: text query — searches name and description */
  readonly query?: string;
  /** Optional: filter by one or more place types (OR semantics) */
  readonly types?: readonly PlaceType[];
  /** Optional: filter by region */
  readonly regionId?: string;
  /** Optional: filter by location */
  readonly locationId?: string;
  /** Optional: filter by terrain */
  readonly terrainId?: string;
  /** Optional: filter by terrain region */
  readonly terrainRegionId?: string;
  /** Maximum results to return (default 50, max 200) */
  readonly limit?: number;
  /** Offset for pagination (default 0) */
  readonly offset?: number;
  /** Sort field (default 'name') */
  readonly sortField?: PlaceSortField;
  /** Sort direction (default 'asc') */
  readonly sortDirection?: PlaceSortDirection;
}

/**
 * PlaceSearchResultItem — summary of a matching Place.
 *
 * DESIGN: Returns stable IDs and key fields, not raw DB rows.
 * No full metadata payload, no nested Location/Terrain objects.
 */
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
  /** How this result matched the query */
  readonly matchKind: PlaceMatchKind;
}

/**
 * PlaceSearchResult — paginated search result.
 */
export interface PlaceSearchResult {
  readonly items: readonly PlaceSearchResultItem[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
}

// ============================================================================
// M08-B11: Route / Waypoint (contracts live in ./route, validators in ./validator/route-validator)
// ============================================================================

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

// ============================================================================
// M08-B12: Transport Speed Profile / ETA (contracts in ./transport)
// ============================================================================

export * from './transport';

export {
  isValidTransportSpeed,
  validateSetTransportSpeedInput,
} from './validator/transport-validator';

// ============================================================================
// M08-B13: Map Edit Session (Autosave / Undo / Redo) — contracts in ./map-edit
// ============================================================================

export * from './map-edit';

// ============================================================================
// M08-B14: World Map Import / Export (contracts in ./map-package)
// ============================================================================

export * from './map-package';

// ============================================================================
// M08-B15: Global Location Copy — Place <-> Global template (contracts in ./place-copy)
// ============================================================================

export * from './place-copy';

// ============================================================================
// M08-B16: World Map application contracts (contracts in ./world-map-app)
// ============================================================================

export * from './world-map-app';

// ============================================================================
// Pre-M14: World Map integration reservation (contracts in ./world-map-integration)
// ============================================================================

export * from './world-map-integration';

// CR-07: unified spatial object model (WorldMap creative spatial editing; contracts in ./spatial-object)
export * from './spatial-object';

/** Existing Expression library detail fields; media use Asset IDs, never file paths. */
export interface ExpressionLibraryFields {
  readonly facialRegion?: string | null;
  readonly tags?: readonly { readonly tag: string; readonly namespace: string }[];
  readonly references?: readonly {
    readonly assetId: string;
    readonly role: ExpressionAssetRole;
    readonly notes: string | null;
  }[];
}

// WorldMap V2 Phase 2A: additive in-memory terrain contracts.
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
