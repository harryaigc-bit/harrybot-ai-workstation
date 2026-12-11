export { PortfolioProductionRepository } from './production-repository';
export type {
  PersistedPortfolioProduction,
  PortfolioPreparedCommit,
} from './production-repository';
export { PortfolioProductionService } from './production-service';
export { normalizeLongTimelineSegments } from './timeline-duration-limit';
export {
  PortfolioStructureSync,
  divisionContent,
  hasDivisionContent,
  mergeStructure,
} from './structure-sync';
export type { ActRef } from './structure-sync';
export { PortfolioWorkspaceRepository } from './workspace-repository';
export type { PersistedPortfolioWorkspace } from './workspace-repository';
export type { PortfolioViewportBounds } from './workspace-restoration';
export { PortfolioDraftRepository } from './draft-repository';
export type { PersistedPortfolioDraft } from './draft-repository';
export { PortfolioPromptBindingService } from './prompt-binding-service';
export { bindPortfolioPrompt } from './prompt-binding-mutations';
export type { PortfolioPromptBindOptions } from './prompt-binding-mutations';
export type { PortfolioPromptView, PortfolioPromptBindingView } from './prompt-binding-view';
export { PortfolioCharacterBindingService } from './character-binding-service';
export { appendPortfolioCharacterBinding } from './character-binding-mutations';
export type {
  PortfolioCharacterOptions,
  PortfolioCharacterPatch,
  PortfolioCharacterView,
} from './character-binding-service';
export { PortfolioShotService } from './shot-service';
export { appendPortfolioShot } from './shot-mutations';
export type { PortfolioShotPatch, PortfolioShotView } from './shot-service';
export { PortfolioCoverageService, hashCoverageSetupSpec } from './coverage-service';
export type {
  CoverageSetupInput,
  CoverageBeatInput,
  CoverageSheetApplyInput,
  ShotPromptBatchBindingInput,
} from './coverage-service';
export { PortfolioDirectorService } from './director-service';
export type { PortfolioDirectorRevision } from './director-revision-repository';
export { PortfolioGenerationService } from './generation-service';
export type {
  PortfolioGenerationPlan,
  PortfolioGenerationTarget,
} from './generation-plan-repository';
export { PortfolioExecutionService } from './execution-service';
export type { PortfolioExecutionValidation, PortfolioExecutionView } from './execution-service';
export { PortfolioVideoService } from './video-service';
export type { PortfolioVideoInput, PortfolioVideoView } from './video-service';
export { WorkLinkService, WORK_CATEGORIES, WORK_TITLE_MAX } from './work-link-service';
export {
  planEmptyPortfolioSegments,
  selectPortfolioFillTargets,
  assignPortfolioClips,
  mapClipsToPortfolioTargets,
  portfolioSegmentIsEmpty,
} from './prompt-fill-layout';
export {
  H3_MAX_SEGMENT_SECONDS,
  planH3SegmentDurations,
  alignSceneTimelineInState,
  ensureSceneSegmentsForFill,
  removeSegmentInState,
  clearSceneSegmentsInState,
  applyPlannedEntitiesToSegment,
} from './scene-duration-plan';
export type { AlignSceneDurationOptions, PlannedSegmentEntities } from './scene-duration-plan';
export {
  MAX_SCENE_SNAPSHOTS_PER_DIVISION,
  captureSceneSnapshotInState,
  overwriteSceneSegmentsInState,
  restoreSceneSnapshotInState,
  deleteSceneSnapshotInState,
} from './scene-snapshots';
export { PortfolioPromptFillService } from './prompt-fill-service';
export {
  resolveSceneFillTargets,
  bindPromptVersionToSegment,
} from './prompt-fill-coordination';
export type { PromptFillMode, SceneFillGroupBase } from './prompt-fill-coordination';
export {
  WorkEntryService,
  WORK_ENTRY_LIBRARIES,
  WORK_ENTRY_LIMITS,
  normalizeWorkName,
} from './work-entry-service';
export type {
  BoundWork,
  WorkEntry,
  WorkEntryInput,
  WorkEntryLibrary,
  WorkEntryListQuery,
  WorkEntryListResult,
} from './work-entry-service';
export type {
  WorkView,
  WorkCategory,
  OrphanWork,
  OrphanRepairResult,
  WorkDeleteAssessment,
} from './work-link-service';
export {
  resolveCharacterStateForSegmentPure,
  bucketCharacterStateRefsPure,
  extractAssetMatchTokens,
  extractActivePromptCharacterText,
  parseWorkEntryReferenceContext,
  deriveWorkEntryVariantLabel,
  selectWorkEntryStateAssets,
  matchSegmentSceneAndPropAssetsPure,
  isCharacterSheetArtifactName,
  findMatchingScriptScene,
} from './segment-material-matching';
export type {
  SegmentStateCandidate,
  SegmentBehaviorCueInput,
  ResolvedCharacterStateSelection,
  StateReferenceItem,
  CharacterStateMaterialBuckets,
  WorkEntryReferenceStateContext,
  SceneMaterialAssetVariant,
  MatchedMaterialVariant,
  SceneMaterialLocationItem,
  SceneMaterialWorkEntryItem,
  SceneMaterialResearchNoteItem,
  SceneMaterialAssetTagItem,
  SceneMaterialProjectAssetItem,
  MatchSegmentSceneAndPropAssetsInput,
  MatchedMaterialEntry,
  SegmentSceneAndPropAssetMatch,
} from './segment-material-matching';
export {
  filterActiveProjectAssets,
  listCharacterStateAssetIds,
  listNonTurnaroundCharacterAssetIds,
  resolveCharacterStateForSegment,
  resolveCharacterStateForScene,
  resolveCharacterStateMaterials,
  resolveCharacterStateAssetIds,
  loadSceneMaterialCatalog,
  resolveSegmentSceneAndPropAssets,
  resolveSceneFallbackAssetIds,
} from './segment-material-resolver';
export type { ResolveCharacterStateOptions, SceneMaterialCatalog } from './segment-material-resolver';
