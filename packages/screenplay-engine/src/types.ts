/**
 * Screenplay Engine Entity Types (M07)
 *
 * Domain types for the Screenplay Engine.
 * These types represent the core entities stored in project.db.
 *
 * Hierarchy: ScriptDocument → ScriptBlock (ordered)
 * Cross-references: ScriptBlock ↔ ScriptReference (entity links)
 * Versioning: ScriptDocument → ScriptVersion (snapshots)
 *
 * CRITICAL RULES:
 * - ScriptDocument.storyId is a soft reference to M06 t_story.id (validated at service layer)
 * - ScriptBlock.sceneId is a soft reference to M06 t_story_scene.id (validated at service layer)
 * - ScriptReference.entityId is a soft reference (validated at service layer)
 * - All timestamps use ISO 8601 format
 * - All IDs are UUID v4
 * - NO React, Tiptap, or UI library dependencies
 * - NO ProseMirror commands, UI selection, AI requests, or Story sync decisions
 */

// ============================================================================
// Enums
// ============================================================================

/**
 * Script document type.
 *
 * MAIN: Primary screenplay for a story (one per story, enforced by UNIQUE constraint)
 * ALTERNATE_DRAFT: Alternative version of the main screenplay
 * REVISION_DRAFT: Revision draft with tracked changes
 * EPISODE_SCRIPT: Script for an episodic story
 * CUSTOM: User-defined document type
 */
export const SCRIPT_DOCUMENT_TYPES = [
  'MAIN',
  'ALTERNATE_DRAFT',
  'REVISION_DRAFT',
  'EPISODE_SCRIPT',
  'CUSTOM',
] as const;

/** Script document type */
export type ScriptDocumentType = (typeof SCRIPT_DOCUMENT_TYPES)[number];

/**
 * Script document status.
 *
 * ACTIVE: Normal operational state
 * ARCHIVED: Archived (hidden from default lists)
 * DELETED: Soft-deleted (pending purge)
 */
export const SCRIPT_DOCUMENT_STATUSES = ['ACTIVE', 'ARCHIVED', 'DELETED'] as const;

/** Script document status */
export type ScriptDocumentStatus = (typeof SCRIPT_DOCUMENT_STATUSES)[number];

/**
 * Script block type — corresponds to screenplay formatting elements.
 *
 * SCENE_HEADING: Scene heading (INT./EXT., location, time)
 * ACTION: Action/description line
 * CHARACTER: Character name before dialogue
 * DIALOGUE: Character dialogue text
 * PARENTHETICAL: Parenthetical direction within dialogue
 * TRANSITION: Scene transition (CUT TO, DISSOLVE TO, etc.)
 * SHOT: Shot direction (CLOSE UP, WIDE, etc.)
 * NOTE: Writer/production note
 */
export const SCRIPT_BLOCK_TYPES = [
  'SCENE_HEADING',
  'ACTION',
  'CHARACTER',
  'DIALOGUE',
  'PARENTHETICAL',
  'TRANSITION',
  'SHOT',
  'NOTE',
] as const;

/** Script block type */
export type ScriptBlockType = (typeof SCRIPT_BLOCK_TYPES)[number];

/**
 * Script reference entity type — what kind of entity a reference points to.
 *
 * CHARACTER: Reference to a M05 Character
 * LOCATION: Reference to a location/setting
 * ASSET: Reference to a M04 Asset
 * PROP: Reference to a prop/prop element
 * SCENE: Reference to a M06 StoryScene
 */
export const SCRIPT_REFERENCE_ENTITY_TYPES = [
  'CHARACTER',
  'LOCATION',
  'ASSET',
  'PROP',
  'SCENE',
] as const;

/** Script reference entity type */
export type ScriptReferenceEntityType = (typeof SCRIPT_REFERENCE_ENTITY_TYPES)[number];

/**
 * Script version reason — why a version checkpoint was created.
 *
 * MANUAL: User-initiated save
 * AUTOSAVE_CHECKPOINT: Automatic checkpoint
 * BEFORE_AI_EDIT: Before AI-assisted edit
 * BEFORE_RESTORE: Before restoring a previous version
 * IMPORT: Imported from external source
 * MIGRATION: Created during data migration
 */
export const SCRIPT_VERSION_REASONS = [
  'MANUAL',
  'AUTOSAVE_CHECKPOINT',
  'BEFORE_AI_EDIT',
  'BEFORE_RESTORE',
  'IMPORT',
  'MIGRATION',
] as const;

/** Script version reason */
export type ScriptVersionReason = (typeof SCRIPT_VERSION_REASONS)[number];

// ============================================================================
// Entity Types (DTOs)
// ============================================================================

/**
 * ScriptDocument: a screenplay document within a project.
 *
 * Each ScriptDocument is associated with one M06 Story (soft ref via storyId).
 * One MAIN document per story is enforced by UNIQUE(project_id, story_id, document_type).
 * current_version_id points to the latest ScriptVersion checkpoint (nullable).
 */
export interface ScriptDocument {
  readonly id: string;
  readonly projectId: string;
  readonly storyId: string;
  readonly title: string;
  readonly documentType: ScriptDocumentType;
  readonly schemaVersion: number;
  readonly contentVersion: number;
  readonly status: ScriptDocumentStatus;
  readonly currentVersionId: string | null;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * ScriptBlock: an ordered content block within a ScriptDocument.
 *
 * Blocks are the fundamental content unit — each represents a screenplay element
 * (scene heading, action, dialogue, etc.). Ordered by `index` within document.
 * sceneId is a soft reference to M06 t_story_scene.id (validated at service layer).
 * attrs_json stores Tiptap-style attributes (blockId, sceneId, characterId, sceneNumber, etc.).
 * marks_json stores inline formatting marks (bold, italic, etc.).
 * metadata_json stores additional metadata.
 */
export interface ScriptBlock {
  readonly id: string;
  readonly documentId: string;
  readonly sceneId: string | null;
  readonly index: number;
  readonly type: ScriptBlockType;
  readonly text: string;
  readonly attrsJson: string | null;
  readonly marksJson: string | null;
  readonly metadataJson: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * ScriptReference: a cross-reference from a block to a domain entity.
 *
 * Links a specific text range within a ScriptBlock to an entity
 * (Character, Location, Asset, Prop, Scene).
 * entityId is a soft reference validated at service layer.
 * start_offset/end_offset define the text range within block.text.
 */
export interface ScriptReference {
  readonly id: string;
  readonly documentId: string;
  readonly blockId: string | null;
  readonly entityType: ScriptReferenceEntityType;
  readonly entityId: string;
  readonly startOffset: number | null;
  readonly endOffset: number | null;
  readonly displayText: string | null;
  readonly metadataJson: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * ScriptVersion: a checkpoint/snapshot of a ScriptDocument.
 *
 * snapshot contains the serialized JSON of all blocks at the time of checkpoint.
 * checksum is SHA256 of snapshot for integrity verification.
 * version_number is auto-incremented per document.
 */
export interface ScriptVersion {
  readonly id: string;
  readonly documentId: string;
  readonly versionNumber: number;
  readonly label: string | null;
  readonly snapshot: string;
  readonly checksum: string;
  readonly reason: ScriptVersionReason;
  readonly createdAt: string;
}

// ============================================================================
// Input Types
// ============================================================================

/** Input for creating a ScriptDocument */
export interface CreateScriptDocumentInput {
  readonly projectId: string;
  readonly storyId: string;
  readonly title: string;
  readonly documentType?: ScriptDocumentType;
  readonly schemaVersion?: number;
  readonly contentVersion?: number;
  readonly status?: ScriptDocumentStatus;
  readonly metadata?: string;
}

/** Input for updating a ScriptDocument */
export interface UpdateScriptDocumentInput {
  readonly title?: string;
  readonly documentType?: ScriptDocumentType;
  readonly schemaVersion?: number;
  readonly contentVersion?: number;
  readonly status?: ScriptDocumentStatus;
  readonly currentVersionId?: string | null;
  readonly metadata?: string | null;
}

/** Input for creating a ScriptBlock */
export interface CreateScriptBlockInput {
  readonly documentId: string;
  readonly sceneId?: string;
  readonly index: number;
  readonly type: ScriptBlockType;
  readonly text?: string;
  readonly attrsJson?: string;
  readonly marksJson?: string;
  readonly metadataJson?: string;
}

/** Input for updating a ScriptBlock */
export interface UpdateScriptBlockInput {
  readonly sceneId?: string | null;
  readonly index?: number;
  readonly type?: ScriptBlockType;
  readonly text?: string;
  readonly attrsJson?: string | null;
  readonly marksJson?: string | null;
  readonly metadataJson?: string | null;
}

/** Input for creating/upserting a ScriptReference */
export interface CreateScriptReferenceInput {
  readonly documentId: string;
  readonly blockId?: string;
  readonly entityType: ScriptReferenceEntityType;
  readonly entityId: string;
  readonly startOffset?: number;
  readonly endOffset?: number;
  readonly displayText?: string;
  readonly metadataJson?: string;
}

/** Input for updating a ScriptReference */
export interface UpdateScriptReferenceInput {
  readonly blockId?: string | null;
  readonly startOffset?: number | null;
  readonly endOffset?: number | null;
  readonly displayText?: string | null;
  readonly metadataJson?: string | null;
}

/** Input for creating a ScriptVersion checkpoint */
export interface CreateScriptVersionInput {
  readonly documentId: string;
  readonly versionNumber?: number;
  readonly label?: string;
  readonly snapshot: string;
  readonly checksum: string;
  readonly reason?: ScriptVersionReason;
}

// ============================================================================
// AI Layer Types (M07-19 ~ M07-21)
// ============================================================================
//
// Provider-neutral AI types for screenplay AI operations.
//
// CRITICAL RULES:
// - NO AI provider SDK dependencies
// - NO API keys, credentials, or provider-specific request objects
// - NO real local file paths
// - NO hardcoded provider modelId
// - AI never directly writes DB — all changes go through AIEditProposal → apply

// ---- AI Edit Proposal Operation ----

/**
 * Operation type for an AI edit proposal.
 *
 * REPLACE: Replace the selected text/blocks with proposed content
 * INSERT: Insert new content at the specified position
 * DELETE: Delete the specified content
 * RESTRUCTURE: Restructure multiple blocks (reorder, merge, split)
 */
export const AI_EDIT_PROPOSAL_OPERATIONS = ['REPLACE', 'INSERT', 'DELETE', 'RESTRUCTURE'] as const;

/** AI edit proposal operation type */
export type AIEditProposalOperation = (typeof AI_EDIT_PROPOSAL_OPERATIONS)[number];

// ---- AI Edit Proposal (M07-21) ----

/**
 * AI Edit Proposal — the core contract for all AI-assisted screenplay edits.
 *
 * All AI output must form an AIEditProposal before applying to the database.
 * AI never directly writes Script DB — apply goes through AIEditProposalService.
 *
 * SESSION-ONLY PERSISTENCE: AIEditProposal instances are stored in-memory only.
 * They are NEVER persisted to the database or filesystem.
 */
export interface AIEditProposal {
  /** Unique proposal identifier */
  readonly id: string;
  /** Request that generated this proposal */
  readonly requestId: string;
  /** Project this proposal belongs to */
  readonly projectId: string;
  /** Document this proposal targets */
  readonly documentId: string;
  /** Scene this proposal targets (nullable for document-wide operations) */
  readonly sceneId: string | null;
  /** AI task type that generated this proposal */
  readonly taskType: string;
  /** Operation type */
  readonly operation: AIEditProposalOperation;
  /** Original text before AI edit */
  readonly originalText: string;
  /** Checksum of original text for staleness detection */
  readonly originalChecksum: string;
  /** Proposed text from AI */
  readonly proposedText: string;
  /** Proposed blocks (for structured output, nullable for plain text) */
  readonly proposedBlocks: readonly ScriptBlock[] | null;
  /** IDs of blocks affected by this proposal */
  readonly affectedBlockIds: readonly string[];
  /** Warnings from AI generation */
  readonly warnings: readonly string[];
  /** Provider trace ID for debugging (nullable) */
  readonly providerTraceId: string | null;
  /** Model profile ID used (nullable) */
  readonly modelProfileId: string | null;
  /** Provider metadata (sanitized, no secrets) (nullable) */
  readonly providerMetadata: string | null;
  /** ISO 8601 timestamp when proposal was created */
  readonly createdAt: string;
}

// ---- AI Edit Proposal Status ----

/**
 * Status of an AI edit proposal.
 *
 * PENDING: Awaiting user decision
 * APPLIED: Applied to the document
 * REJECTED: Rejected by user
 * STALE: Original content has changed since proposal was created
 */
export const AI_EDIT_PROPOSAL_STATUSES = ['PENDING', 'APPLIED', 'REJECTED', 'STALE'] as const;

/** AI edit proposal status */
export type AIEditProposalStatus = (typeof AI_EDIT_PROPOSAL_STATUSES)[number];

// ---- Selection Range ----

/**
 * Text selection range within a document.
 * Used to specify what text the AI operation targets.
 */
export interface SelectionRange {
  /** Start block ID */
  readonly startBlockId: string;
  /** Start offset within the start block (character position) */
  readonly startOffset: number;
  /** End block ID */
  readonly endBlockId: string;
  /** End offset within the end block (character position) */
  readonly endOffset: number;
}

// ---- AI Writing Request (M07-20) ----

/**
 * Request for an AI writing operation on a screenplay document.
 *
 * This is the input to AIWritingService methods.
 * Contains all context needed for AI generation.
 */
export interface AIWritingRequest {
  /** Unique request identifier */
  readonly requestId: string;
  /** Project ID */
  readonly projectId: string;
  /** Story ID */
  readonly storyId: string;
  /** Scene ID (nullable for document-wide operations) */
  readonly sceneId: string | null;
  /** Document ID */
  readonly documentId: string;
  /** AI task type (e.g., SCREENPLAY_REWRITE, SCREENPLAY_CONTINUE) */
  readonly taskType: string;
  /** Required AI model capabilities */
  readonly requiredCapabilities: readonly string[];
  /** Preferred model profile ID (nullable = use default) */
  readonly preferredModelProfileId: string | null;
  /** IDs of blocks selected for the operation */
  readonly selectedBlockIds: readonly string[];
  /** Text selection range (nullable for block-level operations) */
  readonly selectionRange: SelectionRange | null;
  /** Original text content of the selection */
  readonly originalText: string;
  /** Checksum of original text for staleness detection */
  readonly originalChecksum: string;
  /** Scene context summary (for AI understanding) */
  readonly sceneContext: string;
  /** Character references in the scene */
  readonly characterRefs: readonly string[];
  /** Location references in the scene */
  readonly locationRefs: readonly string[];
  /** Asset references in the scene */
  readonly assetRefs: readonly string[];
  /** User instruction (nullable for standard operations) */
  readonly instruction: string | null;
  /** AI generation parameters (temperature, etc.) */
  readonly parameters: Readonly<Record<string, unknown>>;
  /** Additional metadata */
  readonly metadata: Readonly<Record<string, unknown>>;
}

// ---- AI Writing Result (M07-20) ----

/**
 * Result of an AI writing operation.
 *
 * Contains the generated proposal and any warnings.
 */
export interface AIWritingResult {
  /** The generated edit proposal */
  readonly proposal: AIEditProposal;
  /** Warnings from the AI generation process */
  readonly warnings: readonly string[];
  /** Request ID that produced this result */
  readonly requestId: string;
  /** Provider trace ID for debugging */
  readonly providerTraceId: string | null;
}

// ---- AI Edit Proposal Apply Result ----

/**
 * Result of applying an AI edit proposal.
 */
export interface AIEditProposalApplyResult {
  /** The applied proposal */
  readonly proposal: AIEditProposal;
  /** IDs of blocks that were modified */
  readonly modifiedBlockIds: readonly string[];
  /** New content version of the document after apply */
  readonly newContentVersion: number;
}

// ---- AI Edit Proposal Validate Result ----

/**
 * Result of validating an AI edit proposal.
 */
export interface AIEditProposalValidateResult {
  /** Whether the proposal is valid */
  readonly valid: boolean;
  /** Validation error messages (empty if valid) */
  readonly errors: readonly string[];
  /** Validation warning messages */
  readonly warnings: readonly string[];
}
