export const SCRIPT_DOCUMENT_TYPES = [
  'MAIN',
  'ALTERNATE_DRAFT',
  'REVISION_DRAFT',
  'EPISODE_SCRIPT',
  'CUSTOM',
] as const;
export type ScriptDocumentType = (typeof SCRIPT_DOCUMENT_TYPES)[number];
export const SCRIPT_DOCUMENT_STATUSES = ['ACTIVE', 'ARCHIVED', 'DELETED'] as const;
export type ScriptDocumentStatus = (typeof SCRIPT_DOCUMENT_STATUSES)[number];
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
export type ScriptBlockType = (typeof SCRIPT_BLOCK_TYPES)[number];
export const SCRIPT_REFERENCE_ENTITY_TYPES = [
  'CHARACTER',
  'LOCATION',
  'ASSET',
  'PROP',
  'SCENE',
] as const;
export type ScriptReferenceEntityType = (typeof SCRIPT_REFERENCE_ENTITY_TYPES)[number];
export const SCRIPT_VERSION_REASONS = [
  'MANUAL',
  'AUTOSAVE_CHECKPOINT',
  'BEFORE_AI_EDIT',
  'BEFORE_RESTORE',
  'IMPORT',
  'MIGRATION',
] as const;
export type ScriptVersionReason = (typeof SCRIPT_VERSION_REASONS)[number];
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
export interface UpdateScriptDocumentInput {
  readonly title?: string;
  readonly documentType?: ScriptDocumentType;
  readonly schemaVersion?: number;
  readonly contentVersion?: number;
  readonly status?: ScriptDocumentStatus;
  readonly currentVersionId?: string | null;
  readonly metadata?: string | null;
}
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
export interface UpdateScriptBlockInput {
  readonly sceneId?: string | null;
  readonly index?: number;
  readonly type?: ScriptBlockType;
  readonly text?: string;
  readonly attrsJson?: string | null;
  readonly marksJson?: string | null;
  readonly metadataJson?: string | null;
}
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
export interface UpdateScriptReferenceInput {
  readonly blockId?: string | null;
  readonly startOffset?: number | null;
  readonly endOffset?: number | null;
  readonly displayText?: string | null;
  readonly metadataJson?: string | null;
}
export interface CreateScriptVersionInput {
  readonly documentId: string;
  readonly versionNumber?: number;
  readonly label?: string;
  readonly snapshot: string;
  readonly checksum: string;
  readonly reason?: ScriptVersionReason;
}
export const AI_EDIT_PROPOSAL_OPERATIONS = ['REPLACE', 'INSERT', 'DELETE', 'RESTRUCTURE'] as const;
export type AIEditProposalOperation = (typeof AI_EDIT_PROPOSAL_OPERATIONS)[number];
export interface AIEditProposal {
  readonly id: string;
  readonly requestId: string;
  readonly projectId: string;
  readonly documentId: string;
  readonly sceneId: string | null;
  readonly taskType: string;
  readonly operation: AIEditProposalOperation;
  readonly originalText: string;
  readonly originalChecksum: string;
  readonly proposedText: string;
  readonly proposedBlocks: readonly ScriptBlock[] | null;
  readonly affectedBlockIds: readonly string[];
  readonly warnings: readonly string[];
  readonly providerTraceId: string | null;
  readonly modelProfileId: string | null;
  readonly providerMetadata: string | null;
  readonly createdAt: string;
}
export const AI_EDIT_PROPOSAL_STATUSES = ['PENDING', 'APPLIED', 'REJECTED', 'STALE'] as const;
export type AIEditProposalStatus = (typeof AI_EDIT_PROPOSAL_STATUSES)[number];
export interface SelectionRange {
  readonly startBlockId: string;
  readonly startOffset: number;
  readonly endBlockId: string;
  readonly endOffset: number;
}
export interface AIWritingRequest {
  readonly requestId: string;
  readonly projectId: string;
  readonly storyId: string;
  readonly sceneId: string | null;
  readonly documentId: string;
  readonly taskType: string;
  readonly requiredCapabilities: readonly string[];
  readonly preferredModelProfileId: string | null;
  readonly selectedBlockIds: readonly string[];
  readonly selectionRange: SelectionRange | null;
  readonly originalText: string;
  readonly originalChecksum: string;
  readonly sceneContext: string;
  readonly characterRefs: readonly string[];
  readonly locationRefs: readonly string[];
  readonly assetRefs: readonly string[];
  readonly instruction: string | null;
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly metadata: Readonly<Record<string, unknown>>;
}
export interface AIWritingResult {
  readonly proposal: AIEditProposal;
  readonly warnings: readonly string[];
  readonly requestId: string;
  readonly providerTraceId: string | null;
}
export interface AIEditProposalApplyResult {
  readonly proposal: AIEditProposal;
  readonly modifiedBlockIds: readonly string[];
  readonly newContentVersion: number;
}
export interface AIEditProposalValidateResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}
