/**
 * Screenplay Engine (M07)
 *
 * Public API barrel export.
 * Only exports types and repositories — no internal implementation details.
 */

// ---- Types ----
export type {
  ScriptDocumentType,
  ScriptDocumentStatus,
  ScriptBlockType,
  ScriptReferenceEntityType,
  ScriptVersionReason,
  ScriptDocument,
  ScriptBlock,
  ScriptReference,
  ScriptVersion,
  CreateScriptDocumentInput,
  UpdateScriptDocumentInput,
  CreateScriptBlockInput,
  UpdateScriptBlockInput,
  CreateScriptReferenceInput,
  UpdateScriptReferenceInput,
  CreateScriptVersionInput,
} from './types';

export {
  SCRIPT_DOCUMENT_TYPES,
  SCRIPT_DOCUMENT_STATUSES,
  SCRIPT_BLOCK_TYPES,
  SCRIPT_REFERENCE_ENTITY_TYPES,
  SCRIPT_VERSION_REASONS,
} from './types';

// ---- Repositories ----
export { ScriptDocumentRepository } from './script-document-repository';
export { ScriptBlockRepository } from './script-block-repository';
export { ScriptReferenceRepository } from './script-reference-repository';
export { ScriptVersionRepository } from './script-version-repository';

// ---- Editor Core (M07-05 / M07-06) ----
export { createScreenplayEditor } from './editor/screenplay-editor';
export { SCREENPLAY_SCHEMA_VERSION } from './editor/screenplay-schema';

// Node types re-exported for external use
export {
  SceneHeadingNode,
  ActionNode,
  CharacterNode,
  DialogueNode,
  ParentheticalNode,
  TransitionNode,
  ShotNode,
  NoteNode,
} from './editor/nodes';

// ---- Codec Layer (M07-08) ----
export {
  ScreenplayDocumentCodec,
  screenplayDocumentCodec,
  SCRIPT_SERIALIZATION_FAILED,
  SCRIPT_DESERIALIZATION_FAILED,
} from './editor/codec/screenplay-document-codec';
export type { CodecResult } from './editor/codec/screenplay-document-codec';

export {
  ProseMirrorScriptAdapter,
  prosemirrorScriptAdapter,
} from './editor/codec/prosemirror-script-adapter';
export type { AdapterResult } from './editor/codec/prosemirror-script-adapter';

export {
  ScriptTransactionMapper,
  scriptTransactionMapper,
} from './editor/codec/script-transaction-mapper';
export type {
  AffectedBlockChange,
  TransactionMappingResult,
  ScriptTransactionResult,
  BlockOperation,
} from './editor/codec/script-transaction-mapper';

// ---- Services (M07-09 ~ M07-12) ----
export { SceneBindingService } from './scene-binding-service';
export type { BindResult, UnbindResult, SceneBindingSummary } from './scene-binding-service';

export { ScriptService } from './script-service';
export type { ScriptDocumentWithBlocks, ScriptDocumentFull } from './script-service';

export { StoryScriptSyncService } from './story-script-sync-service';
export type {
  SyncActionType,
  SyncAction,
  SyncEvaluation,
  SyncResult,
  SyncActionResult,
} from './story-script-sync-service';

export { SceneNavigatorService } from './scene-navigator-service';
export type {
  BindingState,
  SceneNavigatorItem,
  SceneNavigatorResult,
} from './scene-navigator-service';

// ---- Reference Engine (M07-13) ----
export { ScriptReferenceEngine } from './reference-engine';
export type {
  ReferenceResolver,
  ReferenceCandidate,
  EntityPreview,
  ReferenceValidationResult,
} from './reference-engine';

// ---- Location Reference Service (M08-A29) ----
export { LocationReferenceService } from './location-reference-service';
export type {
  LocationReferenceValidationResult,
  LocationPreview,
  LocationSearchCandidate,
} from './location-reference-service';

// ---- Search/Replace Service (M07-14) ----
export { SearchReplaceService } from './search-replace-service';
export type {
  SearchOptions,
  SearchResult,
  ReplaceOptions,
  SearchScope,
} from './search-replace-service';

// ---- Metrics Service (M07-15) ----
export { ScriptMetricsService } from './script-metrics-service';
export type { ScriptMetrics, SceneMetrics } from './script-metrics-service';

// ---- Autosave Service (M07-16) ----
export { AutosaveService, AUTOSAVE_STATES } from './autosave-service';
export type {
  AutosaveState,
  AutosaveConfig,
  AutosaveSaveTarget,
  AutosaveStateChangeCallback,
} from './autosave-service';

// ---- Version Service (M07-17) ----
export { ScriptVersionService } from './script-version-service';
export type { VersionCodec, RestoreResult, VersionInfo } from './script-version-service';

// ---- Import/Export Service (M07-18) ----
export { ScriptImportExportService } from './script-import-export';
export type {
  ImportExportFormat,
  ImportWarningSeverity,
  ImportWarning,
  UnboundSceneInfo,
  ImportReport,
  ImportResult,
  ImportAdapter,
  ExportAdapter,
  ImportOptions,
} from './script-import-export';

export { JsonImportAdapter, JsonExportAdapter } from './json-import-adapter';
export { FountainImportAdapter, FountainExportAdapter } from './fountain-import-adapter';
export { PlainTextImportAdapter, PlainTextExportAdapter } from './plain-text-import-adapter';

// ---- AI Layer (M07-19 ~ M07-21) ----
export type {
  AIEditProposal,
  AIEditProposalOperation,
  AIEditProposalStatus,
  AIWritingRequest,
  AIWritingResult,
  AIEditProposalApplyResult,
  AIEditProposalValidateResult,
  SelectionRange,
} from './types';

export { AI_EDIT_PROPOSAL_OPERATIONS, AI_EDIT_PROPOSAL_STATUSES } from './types';

export { AIWritingService } from './ai-writing-service';
export type {
  AICapabilityGateway,
  AIModelCapability,
  ScreenplayAIGenerationContext,
  ScreenplayAIGenerationResult,
  MockScreenplayAIGateway,
} from './ai-writing-service';

export { AIEditProposalService } from './ai-edit-proposal';

// ---- Lifecycle Contributors (M07-22) ----
export {
  ScriptCloneContributor,
  ScriptBackupContributor,
  ScriptRestoreContributor,
  ScriptExportContributor,
  ScriptImportContributor,
  registerScreenplayContributors,
  verifyScriptForeignKeyIntegrity,
} from './script-project-lifecycle-contributor';
export type {
  ScriptInventoryManifestV2,
  ScriptIdRemapMap,
} from './script-project-lifecycle-contributor';
