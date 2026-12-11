export {
  DATABASE_SCOPES,
  DATABASE_FILE_NAMES,
  getDatabaseFileName,
  isDatabaseFileName,
} from './contexts/database-scope';
export type { DatabaseScope } from './contexts/database-scope';
export { DatabaseContext, DEFAULT_PRAGMAS, CONNECTION_STATES } from './contexts/database-context';
export type { DatabaseConfig, ConnectionState } from './contexts/database-context';
export {
  DatabaseClient,
  instrumentPreparedStatementCache,
  isNativeModuleMismatch,
} from './clients/database-client';
export type { DatabaseClientOptions } from './clients/database-client';
export { DatabaseClientFactory } from './clients/database-client-factory';
export type { DatabaseClientFactoryConfig } from './clients/database-client-factory';
export type {
  MigrationDefinition,
  MigrationRecord,
  MigrationResult,
  MigrationError,
} from './migrations/migration-types';
export { MigrationRunner } from './migrations/migration-runner';
export type { MigrationRunnerOptions } from './migrations/migration-runner';
export { getMigrationsForScope, getAllBuiltinMigrations } from './migrations/builtin-migrations';
export { remapSeriesBibleRowIds } from './migrations/m21-work-series-bible-migration';
export { ensurePerformanceIndexes } from './migrations/performance-indexes';
export { RepositoryBase } from './repositories/repository-base';
export type { BaseEntity, FindManyOptions, FindManyResult } from './repositories/repository-base';
export { generateUuid, isValidUuid } from './repositories/uuid';
export { nowIso, toIso, fromIso, isValidIso } from './repositories/timestamp';
export { LocationRepository } from './repositories/location-repository';
export type {
  LocationRow,
  FindByProjectOptions,
  FindByProjectResult,
} from './repositories/location-repository';
export { SceneEnvironmentStateRepository } from './repositories/scene-environment-state-repository';
export type { SceneEnvironmentStateRow } from './repositories/scene-environment-state-repository';
export { RegisteredProjectRepository } from './registry/registered-project-repository';
export type {
  RegisteredProject,
  CreateRegisteredProjectInput,
  UpdateRegisteredProjectInput,
} from './registry/registered-project-repository';
export { AppSettingRepository } from './registry/app-setting-repository';
export type {
  AppSettingRow,
  SettingValueType,
  SettingKey,
  DuplicateFilePolicy,
} from './registry/app-setting-repository';
export { SETTING_KEYS, DUPLICATE_FILE_POLICIES } from './registry/app-setting-repository';
export { AIProviderProfileRepository } from './registry/ai-provider-profile-repository';
export type {
  AIProviderProfile,
  CreateAIProviderProfileInput,
  UpdateAIProviderProfileInput,
} from './registry/ai-provider-profile-repository';
export { AIModelProfileRepository } from './registry/ai-model-profile-repository';
export type {
  AIModelProfile,
  CreateAIModelProfileInput,
  UpdateAIModelProfileInput,
} from './registry/ai-model-profile-repository';
export { CredentialReferenceRepository } from './registry/credential-reference-repository';
export type {
  CredentialReference,
  CreateCredentialReferenceInput,
  UpdateCredentialReferenceInput,
} from './registry/credential-reference-repository';
export { PathService } from './services/path-service';
export type {
  PathValidationResult,
  PathValidationOptions,
  NestingCheckResult,
} from './services/path-service';
export { Sha256Service } from './services/sha256-service';
export type { HashResult, FileHashOptions } from './services/sha256-service';
export { BackupService } from './services/backup-service';
export type {
  BackupType,
  WALBackupMode,
  BackupMetadata,
  BackupCreateOptions,
  BackupRestoreOptions,
  RetentionPolicy,
  BackupInfo,
} from './services/backup-service';
export { SignatureService } from './services/signature-service';
export type {
  KeyPair,
  SignatureResult,
  VerificationResult,
  KeyPairOptions,
  SignOptions,
  VerifyOptions,
  KeyStorageOptions,
} from './services/signature-service';
export { DuplicateService } from './services/duplicate-service';
export type {
  DuplicatePolicy,
  DuplicateAction,
  DuplicateRecord,
  DuplicateHandleResult,
  DuplicateDetectOptions,
  BatchScanOptions,
  BatchScanResult,
} from './services/duplicate-service';
export { PathMigrationService } from './services/path-migration-service';
export type {
  MigrationState,
  MigrationProgress,
  MigrationOptions,
  PathMigrationResult,
} from './services/path-migration-service';
export { ProjectGuardService } from './services/project-guard-service';
export type {
  RiskLevel,
  OperationCategory,
  GuardDecision,
  RiskAssessment,
  OperationContext,
  AcknowledgementRecord,
  ProjectGuardOptions,
} from './services/project-guard-service';
export { InstallRestoreService } from './services/install-restore-service';
export type {
  InstallState,
  InstallProgress,
  InstallOptions,
  InstallResult,
  RestoreOptions,
  RestoreResult,
} from './services/install-restore-service';
export { ArchiveService } from './services/archive-service';
export type {
  ArchiveManifest,
  ManifestEntry,
  ArchiveCreateOptions,
  ArchiveExtractOptions,
} from './services/archive-service';
export { LocationService } from './services/location-service';
export { SceneEnvironmentStateService } from './services/scene-environment-state-service';
export type { SceneEnvironmentStateServiceDeps } from './services/scene-environment-state-service';
export { SpatialAnchorRepository } from './repositories/spatial-anchor-repository';
export type { SpatialAnchorRow } from './repositories/spatial-anchor-repository';
export { SpatialAnchorService } from './services/spatial-anchor-service';
export type {
  SpatialAnchorServiceDeps,
  AssetExistenceChecker,
} from './services/spatial-anchor-service';
export { BlockingPresetRepository } from './repositories/blocking-preset-repository';
export type { BlockingPresetRow } from './repositories/blocking-preset-repository';
export { BlockingPresetService } from './services/blocking-preset-service';
export type {
  BlockingPresetServiceDeps,
  BlockingPresetSummary,
} from './services/blocking-preset-service';
export { WorldMapRepository } from './repositories/world-map-repository';
export type {
  WorldMapRow,
  FindWorldMapsByProjectOptions,
  FindWorldMapsByProjectResult,
} from './repositories/world-map-repository';
export { RegionRepository } from './repositories/region-repository';
export type { RegionRow } from './repositories/region-repository';
export { SpatialAreaRepository } from './repositories/spatial-area-repository';
export type { SpatialAreaRow } from './repositories/spatial-area-repository';
export { SpatialRelationRepository } from './repositories/spatial-relation-repository';
export type { SpatialRelationRow } from './repositories/spatial-relation-repository';
export { WorldMapService } from './services/world-map-service';
export { WorldMap3DImportService } from './services/world-map-3d-import-service';
export type {
  WorldMap3DSourceBinding,
  InspectMap3DSourceOptions,
  BindMap3DSourceOptions,
  Map3DB07HandoffPackage,
  WorldMap3DImportServiceOptions,
} from './services/world-map-3d-import-service';
export {
  StoragePathAssetContentReader,
  ASSET_CONTENT_READ_CHUNK_BYTES,
  NODE_ASSET_CONTENT_FILE_SYSTEM,
  isPathInside,
} from './services/map-3d-asset-content-reader';
export type {
  AssetContentLocation,
  AssetContentReader,
  StoragePathAssetContentReaderOptions,
  AssetContentFileSystem,
  AssetContentBoundedReadOptions,
  AssetContentReadHandle,
} from './services/map-3d-asset-content-reader';
export { RegionService } from './services/region-service';
export type { RegionServiceDeps } from './services/region-service';
export { SpatialAreaService } from './services/spatial-area-service';
export type { SpatialAreaServiceDeps } from './services/spatial-area-service';
export { SpatialRelationService } from './services/spatial-relation-service';
export type { SpatialRelationServiceDeps } from './services/spatial-relation-service';
export { LocationSpatialService } from './services/location-spatial-service';
export type { LocationSpatialServiceDeps } from './services/location-spatial-service';
export { TerrainRepository } from './repositories/terrain-repository';
export type { TerrainRow } from './repositories/terrain-repository';
export { TerrainSourceRepository } from './repositories/terrain-source-repository';
export type {
  TerrainSourceRow,
  CreateTerrainSourceInput,
} from './repositories/terrain-source-repository';
export { TerrainEditRegionRepository } from './repositories/terrain-edit-region-repository';
export type {
  TerrainEditRegionRow,
  CreateTerrainEditRegionInput,
  UpdateTerrainEditRegionInput,
} from './repositories/terrain-edit-region-repository';
export { TerrainEditOperationRepository } from './repositories/terrain-edit-operation-repository';
export type {
  TerrainEditOperationRow,
  CreateTerrainEditOperationInput,
  UpdateTerrainEditOperationInput,
} from './repositories/terrain-edit-operation-repository';
export { TerrainRegionSemanticsRepository } from './repositories/terrain-region-semantics-repository';
export type {
  TerrainRegionSemanticsRow,
  CreateTerrainRegionSemanticsInput,
  UpdateTerrainRegionSemanticsInput,
} from './repositories/terrain-region-semantics-repository';
export { TerrainEditingService } from './services/terrain-editing-service';
export { PlaceRepository } from './repositories/place-repository';
export type { PlaceRow } from './repositories/place-repository';
export { RouteRepository } from './repositories/route-repository';
export type {
  RouteRow,
  CreateRouteRowInput,
  UpdateRouteRowInput,
} from './repositories/route-repository';
export { WaypointRepository } from './repositories/waypoint-repository';
export type {
  WaypointRow,
  CreateWaypointRowInput,
  UpdateWaypointRowInput,
} from './repositories/waypoint-repository';
export { RouteService } from './services/route-service';
export { TransportSpeedProfileRepository } from './repositories/transport-speed-profile-repository';
export type {
  TransportSpeedProfileRow,
  UpsertTransportSpeedRowInput,
} from './repositories/transport-speed-profile-repository';
export { PlaceService } from './services/place-service';
export { MapEditCommandFactory } from './services/map-edit-commands';
export { PACKAGE_ASSET_MAX_BYTES_PER_DEPENDENCY } from './services/world-map-package-asset-port';
export type {
  AssetVersionBytesRequest,
  PackageAssetBytesReader,
  PackageAssetImportItem,
  PackageAssetImporter,
  PackageAssetPort,
  PreparedPackageAsset,
  RegisteredPackageAsset,
} from './services/world-map-package-asset-port';
export { WorldMapAppService, exportFileNameHint } from './services/world-map-app-service';
export type {
  WorldMapAppServiceOptions,
  WorldMapPackageCheck,
} from './services/world-map-app-service';
export { TerrainVersionRepository } from './repositories/terrain-version-repository';
export type {
  TerrainVersionRow,
  TerrainVersionSourceRow,
  CreateTerrainVersionInput,
  CreateTerrainVersionSourceInput,
} from './repositories/terrain-version-repository';
export { TerrainVersionSnapshotRepository } from './repositories/terrain-version-snapshot-repository';
export type {
  StoredSamplingRecipe,
  InsertPlacementSnapshotInput,
  InsertSamplingRecipeInput,
  VersionRecordPresence,
} from './repositories/terrain-version-snapshot-repository';
export {
  SamplingRecipeError,
  applyElevationMapping,
  buildSamplingRecipe,
  canonicalSamplingRecipeJson,
  computePlacementSnapshotHash,
  computeSamplingParametersId,
  computeSamplingRecipeId,
  heightmapRawRange,
  placementToSnapshotValues,
  remapSamplingRecipeSource,
  samplingRecipeBuilderLayout,
  samplingRecipeVertex,
  snapshotValuesToPlacement,
  validateSamplingRecipe,
} from './services/terrain-historical-records';
export type {
  PinnedHeightmapSource,
  PlacementSnapshotValues,
  RecipeIssue,
} from './services/terrain-historical-records';
export { WorldMapWorkLinkRepository } from './repositories/world-map-work-link-repository';
export type { WorldMapWorkLinkRow } from './repositories/world-map-work-link-repository';
export { WorldMapIntegrationService } from './services/world-map-integration-service';
export type {
  WorldMapIntegrationServiceOptions,
  ValidateTerrainOptions,
} from './services/world-map-integration-service';
export {
  TERRAIN_SOURCE_PIN_OPERATION,
  planTerrainSourcePins,
  applyTerrainSourcePins,
  terrainSourceFingerprint,
} from './services/terrain-source-pinning';
export type { TerrainSourcePinPlan } from './services/terrain-source-pinning';
export {
  WorkspaceStateService,
  WRITING_WORKSPACE_TABS,
  validateWritingWorkspaceState,
} from './services/workspace-state-service';
export type {
  WritingWorkspaceState,
  WritingWorkspacePatch,
  WritingWorkspaceView,
  WritingWorkspaceTab,
} from './services/workspace-state-service';
export {
  AiProviderSettingsService,
  AI_CONNECTION_STATUSES,
  AI_CONNECTION_LABELS,
  PROMPT_PROTOCOL_PROVIDER_TYPES,
  validateProviderBaseUrl,
  normalizePromptApiBaseUrl,
  normalizeCompatibleApiBaseUrl,
  credentialHandleFor,
} from './services/ai-provider-settings-service';
export type {
  AiSettingsPurpose,
  AiConnectionStatus,
  CredentialVault,
  CredentialStatusView,
  ModelSettingsView,
  ProviderSettingsView,
  SaveVideoProviderInput,
  SavePromptApiInput,
  SaveModelInput,
  ConnectionTestContext,
  ConnectionTestResult,
} from './services/ai-provider-settings-service';
export {
  SceneDpLockRepository,
  SCENE_DP_LOCK_ASPECT_RATIOS,
  resolveAspectRatioDimensions,
} from './repositories/scene-dp-lock-repository';
export type {
  SceneDpLockDofStyle,
  SceneDpLockAspectRatio,
  SceneDpLockRow,
  UpsertSceneDpLockInput,
  CopySceneDpLockOptions,
} from './repositories/scene-dp-lock-repository';
export { DailiesTakeRepository } from './repositories/dailies-take-repository';
export type {
  DailiesTakeScope,
  DailiesTakeSourceKind,
  DailiesIssueMarkerSeverity,
  DailiesIssueMarkerCategory,
  DailiesIssueMarker,
  DailiesTakeRow,
  CreateDailiesTakeInput,
  UpdateDailiesReviewInput,
  LegacyVideoClipInput,
  ImportLegacyClipsResult,
} from './repositories/dailies-take-repository';
export { AssemblyCutRepository } from './repositories/assembly-cut-repository';
export type {
  AssemblyTrackId,
  AssemblyTransitionKind,
  AssemblyFrameRate,
  AssemblyDiPreset,
  AssemblyCutRow,
  AssemblyClipRow,
  AssemblyCutWithClips,
  CreateAssemblyCutInput,
  UpdateAssemblyCutInput,
  ReplaceAssemblyClipInput,
} from './repositories/assembly-cut-repository';
