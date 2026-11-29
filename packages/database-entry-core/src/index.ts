/**
 * @hairuibo/database-entry-core
 *
 * Global Database Entry domain for Hairuibo AI Workstation.
 * DatabaseEntry, Tags, FACS Unit/Extension, Expression, Action/ActionSequence,
 * DialogueCase/Turn, GlobalSceneTemplate — all in GLOBAL scope (database.db).
 */

// Types (re-export from shared-types)
export type {
  DatabaseEntry,
  DatabaseEntryTag,
  FACSUnit,
  FACSExtension,
  Expression,
  Action,
  ActionSequence,
  DialogueCase,
  DialogueTurn,
  GlobalSceneTemplate,
  DatabaseEntryCategory,
  DATABASE_LINK_STATES,
  DatabaseEntrySourceIdentity,
  DatabaseEntryUpdateState,
  DatabaseEntryVersion,
  DatabaseEntryBindingState,
  DatabaseEntryBindingRelationship,
  DatabaseEntryBinding,
  DatabaseEntryBindingDetail,
  DatabaseEntryBindingSnapshot,
  // M08-A31: WorkScope Binding Contract types
  WorkScopeType,
  WorkScopeRef,
  BindingStatus,
  WorkScopeBinding,
  // M08-A10: FACS Extension Set types
  FACSExtensionSet,
  FACSExtensionItem,
  FACSExtensionItemMode,
  ResolvedFACSSource,
  ResolvedFACSUnit,
  // M08-A11: Expression Domain types
  ExpressionMode,
  GazeDirection,
  BlinkMode,
  LipsState,
  JawState,
  ExpressionPhaseType,
  ExpressionAssetRole,
  ExpressionAU,
  ExpressionPhase,
  ExpressionPhaseAU,
  ExpressionAssetReference,
  ResolvedAU,
  ResolvedPhase,
  ResolvedExpressionPerformance,
  // M08-A12: Character Expression Sync types
  CharacterExpressionReference,
  CharacterExpressionReferenceRole,
  CharacterExpressionReferenceState,
  ResolvedCharacterExpression,
  // M08-A12 P0: Snapshot & Sync types
  CharacterExpressionSyncState,
  CharacterExpressionSnapshot,
  CharacterExpressionReferenceWithSync,
  // M08-A13: Action Core types
  ActionMode,
  ActionBodyPart,
  ACTION_BODY_PARTS,
  ActionAssetRole,
  ActionAssetReference,
  // M08-A14: Action Sequence Domain types
  ActionTimelineUnit,
  ActionParticipantRole,
  ActionPhaseType,
  ActionParticipantSlot,
  ActionParticipantTrack,
  ActionPhase,
  ActionTrackPhase,
  ActionPhaseAssetRange,
  TwoParticipantSequenceDTO,
  SequenceTimelineDTO,
  // M08-A16: Dialogue Case/Turn types
  DialogueSourceType,
  DIALOGUE_SOURCE_TYPES,
  DialogueParticipantSlot,
  DialogueTimelineDTO,
  // M08-A26: Scene Template Copy types
  SceneTemplateCopyProvenance,
  SceneTemplateCopyIdMap,
  SceneTemplateCopyResult,
  // M08-Supplement: Expression-Action Library types
  ExpressionAction,
  ExpressionActionContext,
  ExpressionActionRelationType,
  ExpressionActionPhaseAlignment,
  EXPRESSION_ACTION_RELATION_TYPES,
  EXPRESSION_ACTION_PHASE_ALIGNMENTS,
} from '@hairuibo/shared-types';

// Types (local input/search/version types)
export type {
  CreateDatabaseEntryInput,
  UpdateDatabaseEntryInput,
  DatabaseEntryListFilter,
  DatabaseEntrySearchQuery,
  DatabaseEntrySearchResult,
  DatabaseEntryVersionInfo,
  DatabaseEntryCompareResult,
  DatabaseEntryFieldDifference,
  DatabaseEntryFieldChangeType,
  CreateDatabaseEntryVersionInput,
  DatabaseEntryForkInput,
  DatabaseEntryForkResult,
  DatabaseEntryDeleteGuardResult,
  CreateDatabaseEntryTagInput,
  CreateDatabaseEntryAssetRefInput,
  CreateFACSUnitInput,
  UpdateFACSUnitInput,
  CreateFACSExtensionInput,
  UpdateFACSExtensionInput,
  CreateExpressionInput,
  UpdateExpressionInput,
  // M08-A11: Expression Domain input types
  CreateExpressionAUInput,
  UpdateExpressionAUInput,
  CreateExpressionPhaseInput,
  UpdateExpressionPhaseInput,
  CreateExpressionPhaseAUInput,
  UpdateExpressionPhaseAUInput,
  CreateExpressionAssetReferenceInput,
  UpdateExpressionAssetReferenceInput,
  // M08-A12: Character Expression Sync input types
  CreateCharacterExpressionReferenceInput,
  UpdateCharacterExpressionReferenceInput,
  // M08-A12 P0: Snapshot input type
  CreateCharacterExpressionSnapshotInput,
  CreateActionInput,
  UpdateActionInput,
  // M08-A13: Action Core input types
  CreateActionAssetReferenceInput,
  UpdateActionAssetReferenceInput,
  // M08-A14: Action Sequence Domain input types
  CreateActionSequenceInput,
  UpdateActionSequenceInput,
  CreateActionParticipantSlotInput,
  UpdateActionParticipantSlotInput,
  CreateActionParticipantTrackInput,
  UpdateActionParticipantTrackInput,
  CreateActionPhaseInput,
  UpdateActionPhaseInput,
  CreateActionTrackPhaseInput,
  UpdateActionTrackPhaseInput,
  CreateActionPhaseAssetRangeInput,
  UpdateActionPhaseAssetRangeInput,
  CreateDialogueCaseInput,
  UpdateDialogueCaseInput,
  CreateDialogueTurnInput,
  UpdateDialogueTurnInput,
  // M08-A16: Dialogue Participant Slot input types
  CreateDialogueParticipantSlotInput,
  UpdateDialogueParticipantSlotInput,
  CreateGlobalSceneTemplateInput,
  UpdateGlobalSceneTemplateInput,
  // M08-A25: Template sub-table input types
  CreateTemplateSpatialAnchorInput,
  UpdateTemplateSpatialAnchorInput,
  CreateTemplateBlockingPresetInput,
  UpdateTemplateBlockingPresetInput,
  CreateTemplateParticipantSlotInput,
  UpdateTemplateParticipantSlotInput,
  CreateTemplateActorMarkInput,
  UpdateTemplateActorMarkInput,
  CreateTemplateMovementPathInput,
  UpdateTemplateMovementPathInput,
  CreateTemplateActionAxisInput,
  UpdateTemplateActionAxisInput,
  CreateTemplateCameraSetupInput,
  UpdateTemplateCameraSetupInput,
  CreateTemplateInteractionPointInput,
  UpdateTemplateInteractionPointInput,
  CreateTemplateImpactPointInput,
  UpdateTemplateImpactPointInput,
  // M08-Supplement: Expression-Action Library input types
  CreateExpressionActionInput,
  UpdateExpressionActionInput,
  CreateExpressionActionWithEntryInput,
} from './types';

// Repositories
export { DatabaseEntryRepository } from './database-entry-repository';
export { DatabaseEntryVersionRepository } from './database-entry-version-repository';
export { DatabaseEntryTagRepository } from './database-entry-tag-repository';
export { DatabaseEntryAssetRefRepository } from './database-entry-asset-ref-repository';
export { FACSUnitRepository } from './facs-unit-repository';
export { FACSExtensionRepository } from './facs-extension-repository';
export { ExpressionRepository } from './expression-repository';
export { ActionRepository } from './action-repository';
export { DialogueCaseRepository } from './dialogue-case-repository';
export { DialogueTurnRepository } from './dialogue-turn-repository';
export { DialogueParticipantSlotRepository } from './dialogue-participant-slot-repository';
export { GlobalSceneTemplateRepository } from './global-scene-template-repository';
export { SceneTemplateDomainPayloadContributor } from './scene-template-domain-payload-contributor';
export { TemplateSpatialAnchorRepository } from './template-spatial-anchor-repository';
export { TemplateBlockingPresetRepository } from './template-blocking-preset-repository';
export { TemplateParticipantSlotRepository } from './template-participant-slot-repository';
export { TemplateActorMarkRepository } from './template-actor-mark-repository';
export { TemplateMovementPathRepository } from './template-movement-path-repository';
export { TemplateActionAxisRepository } from './template-action-axis-repository';
export { TemplateCameraSetupRepository } from './template-camera-setup-repository';
export { TemplateInteractionPointRepository } from './template-interaction-point-repository';
export { TemplateImpactPointRepository } from './template-impact-point-repository';

// Service
export { DatabaseEntryService } from './database-entry-service';
export {
  DatabaseEntryAssetService,
  EXTERNAL_ENTITY_TYPE_DATABASE_ENTRY,
  EXTERNAL_SCOPE_GLOBAL_DATABASE,
} from './database-entry-asset-service';

// Binding (M08-A08)
export {
  DatabaseEntryBindingRepository,
  BINDING_EXTERNAL_SCOPE,
  BINDING_EXTERNAL_ENTITY_TYPE,
} from './database-entry-binding-repository';
export type {
  CreateBindingInput,
  UpdateBindingInput,
  BindingQueryResult,
} from './database-entry-binding-repository';
export { DatabaseEntryBindingSnapshotRepository } from './database-entry-binding-snapshot-repository';
export type {
  CreateSnapshotInput,
  UpdateSnapshotInput,
} from './database-entry-binding-snapshot-repository';
export { DatabaseBindingService } from './database-binding-service';

// Domain Payload Contributor (M08-A16 Architecture Fix)
export type { DomainPayload, DomainPayloadContributor } from './domain-payload-contributor';
export { DomainPayloadContributorRegistry } from './domain-payload-contributor-registry';
export { ActionDomainPayloadContributor } from './action-domain-payload-contributor';
export { DialogueDomainPayloadContributor } from './dialogue-domain-payload-contributor';

// FACS Standard (M08-A09)
export {
  FACSStandardService,
  FACSLATERALITY_VALUES,
  FACSFACIAL_REGION_VALUES,
} from './facs-standard-service';
export type { FACSLaterality, FACSFacialRegion } from './facs-standard-service';

// Canonical FACS production data infrastructure (no verified dataset yet)
export {
  CANONICAL_FACS_CODE_PATTERN,
  CANONICAL_FACS_SCHEMA_NAME,
  CANONICAL_FACS_ROW_METADATA_SCHEMA,
  CANONICAL_FACS_STANDARD,
  CANONICAL_FACS_REFERENCE_EDITION,
  CANONICAL_FACS_VERIFICATION_STATUSES,
  CANONICAL_FACS_PACKAGE_CLASSIFICATIONS,
} from './canonical-facs/canonical-facs-types';
export type {
  CanonicalFACSDataPackage,
  CanonicalFACSUnitDefinition,
  CanonicalFACSProvenance,
  CanonicalFACSVerificationStatus,
  CanonicalFACSPackageClassification,
  CanonicalFACSRowSourceMetadata,
  CanonicalFACSConflict,
  CanonicalFACSConflictKind,
  CanonicalFACSValidationIssue,
  CanonicalFACSValidationResult,
  CanonicalFACSSeedAction,
  CanonicalFACSSeedResult,
  CanonicalFACSInstalledStatus,
} from './canonical-facs/canonical-facs-types';
export {
  validateCanonicalFacsPackage,
  validateCanonicalFacsDatabase,
  readInstalledCanonicalFacsVersion,
  parseCanonicalRowSourceMetadata,
} from './canonical-facs/canonical-facs-validator';
export {
  seedCanonicalFacsPackage,
  readCanonicalFacsStatus,
} from './canonical-facs/canonical-facs-seed';
export type { SeedCanonicalFacsOptions } from './canonical-facs/canonical-facs-seed';
export { initializeGlobalDatabase } from './canonical-facs/global-database-initializer';
export type {
  GlobalDatabaseInitResult,
  GlobalDatabaseInitOptions,
  CanonicalFacsInitStatus,
} from './canonical-facs/global-database-initializer';
export {
  CF01_CANONICAL_FACS_CONTROL_DATASET,
  CF01_FACS_SHARED_CORE_MORPH_CONTRACT,
  FACS_2002_SOURCE_DOCUMENTS,
  FACS_2002_OFFICIAL_INVENTORY,
  PRODUCTION_CANONICAL_FACS_PACKAGE,
} from './canonical-facs/production-dataset';
export type {
  CF01CanonicalFACSControlDataset,
  OfficialFACSEyeClosureMapping,
  OfficialFACSCoreEyeMorphId,
  OfficialFACSEyeClosureTargetId,
  OfficialFACSSharedCoreMorphContract,
  OfficialFACSInventoryItem,
  OfficialFACSSourceDocument,
  OfficialFACSSourcePage,
} from './canonical-facs/production-dataset';
export {
  deriveOfficialFACSShapeKeyNames,
  validateOfficialFACSMorphImplementationContract,
  validateOfficialFACS2002Dataset,
} from './canonical-facs/official-dataset-validator';
export type {
  OfficialFACSValidationIssue,
  OfficialFACSValidationResult,
} from './canonical-facs/official-dataset-validator';
export {
  CANONICAL_FACS_CONTROL_SIDES,
  CANONICAL_FACS_CONTROL_REGIONS,
  CANONICAL_FACS_CONTROL_CLASSES,
  CANONICAL_FACS_INTENSITY_CONTRACT,
  CANONICAL_FACS_MORPH_WEIGHT_CONTRACT,
  CANONICAL_FACS_BASIS_SHAPE_KEY,
  CANONICAL_FACS_CORRECTIVE_PREFIX,
  CANONICAL_FACS_CONTROL_ID_PATTERN,
  deriveCanonicalFACSControlId,
  deriveProjectControlId,
  getCanonicalFACSControlShapeKeyName,
  getCanonicalFACSControlMorphTargetName,
  getCorrectiveShapeKeyName,
} from './canonical-facs/canonical-facs-control-contract';
export { validateCanonicalFACSControlCatalog } from './canonical-facs/canonical-facs-control-validator';
export type {
  CanonicalFACSControlSide,
  CanonicalFACSControlRegion,
  CanonicalFACSControlClass,
  CanonicalFACSControlSource,
  CanonicalFACSControlRecord,
  CanonicalFACSControlValidationIssue,
  CanonicalFACSControlValidationResult,
} from './canonical-facs/canonical-facs-control-contract';

// FACS Extension Set (M08-A10)
export type {
  CreateFACSExtensionSetInput,
  UpdateFACSExtensionSetInput,
  CreateFACSExtensionItemInput,
  UpdateFACSExtensionItemInput,
} from './types';
export { FACSExtensionSetRepository } from './facs-extension-set-repository';
export { FACSExtensionItemRepository } from './facs-extension-item-repository';
export { FACSExtensionService } from './facs-extension-service';
export { FACSResolverService } from './facs-resolver-service';

// Expression Domain (M08-A11)
export { ExpressionAURepository } from './expression-au-repository';
export { ExpressionPhaseRepository } from './expression-phase-repository';
export { ExpressionPhaseAURepository } from './expression-phase-au-repository';
export { ExpressionAssetReferenceRepository } from './expression-asset-reference-repository';
export { ExpressionService } from './expression-service';
export { ExpressionAuthoringService } from './expression-authoring-service';
export type {
  AuthoringAu,
  AuthoringContent,
  AuthoringPerformance,
  AuthoringPhase,
  AuthoringRecord,
} from './expression-authoring-service';
export { ExpressionResolverService } from './expression-resolver-service';

// Character Expression Sync (M08-A12)
export { CharacterExpressionReferenceRepository } from './character-expression-reference-repository';
export { CharacterExpressionSnapshotRepository } from './character-expression-snapshot-repository';
export { CharacterExpressionService } from './character-expression-service';
export { CharacterExpressionResolverService } from './character-expression-resolver-service';

// Action Core (M08-A13)
export { ActionAssetReferenceRepository } from './action-asset-reference-repository';
export { ActionService, VALID_ACTION_MODES, VALID_ACTION_BODY_PARTS } from './action-service';

// Action Sequence Domain (M08-A14)
export { ActionSequenceRepository } from './action-sequence-repository';
export { ActionParticipantSlotRepository } from './action-participant-slot-repository';
export { ActionParticipantTrackRepository } from './action-participant-track-repository';
export { ActionPhaseRepository } from './action-phase-repository';
export { ActionTrackPhaseRepository } from './action-track-phase-repository';
export { ActionPhaseAssetRangeRepository } from './action-phase-asset-range-repository';
export { ActionSequenceService } from './action-sequence-service';
export { ActionInteractionService } from './action-interaction-service';

// Expression-Action Library (M08-Supplement)
export { ExpressionActionRepository } from './expression-action-repository';
export { ExpressionActionService } from './expression-action-service';
export { ExpressionActionDomainPayloadContributor } from './expression-action-domain-payload-contributor';
export { ExpressionDomainPayloadContributor } from './expression-domain-payload-contributor';
// M08-A16: Dialogue Case Service
export { DialogueCaseService } from './dialogue-case-service';

// Dialogue Analysis (M08-A17)
export type {
  DialogueAnalysisIntent,
  DialogueAnalysisRequest,
  DialogueAnalysisContext,
  DialogueAnalysisParticipantSlotSnapshot,
  DialogueAnalysisTurnSnapshot,
  DialogueAnalysisResult,
  ParticipantCandidate,
  TurnCandidate,
  ResponseRelation,
  DialogueAnalysisProposal,
  DialogueAnalysisProposalStatus,
  DialogueAnalysisApplyResult,
  DialogueAnalysisValidateResult,
} from './dialogue-analysis-types';
export {
  DIALOGUE_ANALYSIS_INTENTS,
  DIALOGUE_ANALYSIS_CAPABILITIES,
  DIALOGUE_ANALYSIS_PROPOSAL_STATUSES,
} from './dialogue-analysis-types';
// A17 Gateway (P0: AICapabilityGateway adapter)
export {
  DIALOGUE_ANALYSIS_TASK_TYPE,
  parseDialogueAnalysisResult,
  MockAICapabilityGateway,
} from './dialogue-analysis-gateway';
/** @deprecated Use AICapabilityGateway from @hairuibo/shared-types */
export type { DialogueAnalysisGateway } from './dialogue-analysis-gateway';
/** @deprecated Use MockAICapabilityGateway */
export { MockDialogueAnalysisGateway } from './dialogue-analysis-gateway';
export { DialogueAnalysisService } from './dialogue-analysis-service';

// Scene Template Copy (M08-A26)
export { SceneTemplateCopyService } from './scene-template-copy-service';
export type { SceneTemplateCopyServiceDeps } from './scene-template-copy-service';

// Project Location → Global Template (M08-A27)
export { ProjectLocationSaveService } from './project-location-save-service';
export type { ProjectLocationSaveServiceDeps } from './project-location-save-service';

// WorkScope Binding Contract (M08-A31)
export type {
  WorkScopeBindInput,
  WorkScopeUnbindInput,
  WorkScopeBindingQuery,
  WorkScopeBindingResult,
  WorkScopeBindingListResult,
  DatabaseEntryWithAssetRefs,
  WorkScopeBindingWithSource,
} from './types';
export { WorkScopeBindingService } from './workscope-binding-service';
export { ExplicitSyncService } from './explicit-sync-service';
export { DatabaseImportService } from './database-import-service';

// A32 Explicit Sync & Database Import types
export type {
  SyncDecision,
  SyncDecisionInput,
  SyncDecisionResult,
  SourceMissingInfo,
  SyncStatusInfo,
  DatabasePackageManifest,
  DatabasePackageEntry,
  DatabasePackageAssetRef,
  SchemaCompatibilityResult,
  ConflictType,
  ConflictResolution,
  ConflictEntry,
  ConflictPlan,
  DatabaseImportOptions,
  DatabaseImportResult,
  SelectiveUpdateInput,
  SelectiveUpdateResult,
} from './types';
export { DATABASE_PACKAGE_FORMAT_VERSION } from './types';
export {
  createProjectScopeRef,
  isValidWorkScopeRef,
  toBindingStatus,
} from './workscope-binding-service';

// A33: Delete Guard (Reference Graph / Delete Guard semantics)
export type {
  ReferenceCategory,
  DeleteGuardTargetType,
  DeleteGuardReference,
  DeleteGuardResult,
  EntityReferenceGraph,
  OwnedChildDefinition,
  ExternalConsumerDefinition,
} from './delete-guard-types';
export { DeleteGuardService } from './delete-guard-service';

// M08-B15: Place <-> Global Location Template copy adapter
export { PlaceLocationCopyService } from './place-location-copy-service';
export type { PlaceLocationCopyServiceDeps } from './place-location-copy-service';

// ---- Pre-M14 G-07: professional library catalog ----
export {
  LIBRARY_KEYS,
  LIBRARY_DEFINITIONS,
  LIBRARY_LIMITS,
  getLibraryDefinition,
  libraryOfEntryType,
} from './library-definitions';
export type {
  LibraryKey,
  LibraryKind,
  LibraryDefinition,
  LibraryFieldDefinition,
  LibraryFieldKind,
} from './library-definitions';
export { LibraryCatalogService } from './library-catalog-service';
export type {
  LibraryOverview,
  LibraryCategoryNode,
  LibraryEntrySummary,
  LibraryEntryDetail,
  LibraryEntryListQuery,
  LibraryRefView,
  LibraryTag,
  CreateLibraryEntryInput,
  UpdateLibraryEntryInput,
} from './library-catalog-service';
