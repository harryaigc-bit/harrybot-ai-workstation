/**
 * @hairuibo/database - Main Entry Point
 *
 * Database foundation for Harrybot AI Workstation.
 * Three-scope SQLite architecture: AppRegistry / Global / Project.
 */

// Contexts - Database scope definitions and connection management
export {
  DATABASE_SCOPES,
  DATABASE_FILE_NAMES,
  getDatabaseFileName,
  isDatabaseFileName,
} from './contexts/database-scope';
export type { DatabaseScope } from './contexts/database-scope';
export { DatabaseContext, DEFAULT_PRAGMAS, CONNECTION_STATES } from './contexts/database-context';
export type { DatabaseConfig, ConnectionState } from './contexts/database-context';

// Clients - better-sqlite3 wrapper and factory
export { DatabaseClient, isNativeModuleMismatch } from './clients/database-client';
export type { DatabaseClientOptions } from './clients/database-client';
export { DatabaseClientFactory } from './clients/database-client-factory';
export type { DatabaseClientFactoryConfig } from './clients/database-client-factory';

// Migrations - Runtime-safe migration system
export type {
  MigrationDefinition,
  MigrationRecord,
  MigrationResult,
  MigrationError,
} from './migrations/migration-types';
export { MigrationRunner } from './migrations/migration-runner';
export type { MigrationRunnerOptions } from './migrations/migration-runner';
export { getMigrationsForScope, getAllBuiltinMigrations } from './migrations/builtin-migrations';

// Repositories - Base repository with CRUD/soft-delete/transaction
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

// Registry - AppRegistry repositories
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

// Registry - AI Provider / Model / Credential (M02 Foundation)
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

// Services - Path validation, hashing, archive, backup, signature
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

// M08-B01: World Spatial Data Foundation — Repositories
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

// M08-B01: World Spatial Data Foundation — Services
export { WorldMapService } from './services/world-map-service';

// M08-B04: Coordinate/Scale — Services
export { WorldMapScaleService } from './services/world-map-scale-service';

// M08-B05: 2D Map Import — Services
export { WorldMap2DImportService } from './services/world-map-2d-import-service';
export type {
  WorldMapAssetBinding,
  BindBackgroundOptions,
  AddReferenceOptions,
} from './services/world-map-2d-import-service';

// M08-B06: 3D / Heightmap Import Adapters — Services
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

// M08-B02: Location Spatial Integration — Services
export { LocationSpatialService } from './services/location-spatial-service';
export type { LocationSpatialServiceDeps } from './services/location-spatial-service';

// M08-B07: Terrain Normalization — Repositories
export { TerrainRepository } from './repositories/terrain-repository';
export type { TerrainRow } from './repositories/terrain-repository';
export { TerrainSourceRepository } from './repositories/terrain-source-repository';
export type {
  TerrainSourceRow,
  CreateTerrainSourceInput,
} from './repositories/terrain-source-repository';

// M08-B07: Terrain Normalization — Services
export { TerrainNormalizationService } from './services/terrain-normalization-service';

// M08-B08: Terrain Editing — Repositories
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

// M08-B08: Terrain Editing — Services
export { TerrainEditingService } from './services/terrain-editing-service';

// M08-B09: Place — Repositories
export { PlaceRepository } from './repositories/place-repository';
export type { PlaceRow } from './repositories/place-repository';

// M08-B10: Place Search — Services
export { PlaceSearchService } from './services/place-search-service';

// M08-B11: Route / Waypoint — Repositories + Services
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

// M08-B12: Transport Speed Profile / ETA — Repositories + Services
export { TransportSpeedProfileRepository } from './repositories/transport-speed-profile-repository';
export type {
  TransportSpeedProfileRow,
  UpsertTransportSpeedRowInput,
} from './repositories/transport-speed-profile-repository';
export { TransportSpeedProfileService } from './services/transport-speed-profile-service';
export { RouteEtaService } from './services/route-eta-service';

// M08-B13: Place Service + Map Edit Session — Services
export { PlaceService } from './services/place-service';
export { MapEditCommandFactory } from './services/map-edit-commands';
export { MapEditService } from './services/map-edit-service';

// M08-B14: World Map Import / Export — Services
export { WorldMapExportService } from './services/world-map-export-service';
export type { WorldMapExportServiceOptions } from './services/world-map-export-service';
export {
  WorldMapImportService,
  MAP_PACKAGE_MAX_BYTES,
  MAP_IMPORT_MAX_STAGED,
} from './services/world-map-import-service';
export type { WorldMapImportServiceOptions } from './services/world-map-import-service';
// CR-04 B14: asset seam of the portable package services (bytes export / import)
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

// M08-B16: World Map application facade
export { WorldMapAppService, exportFileNameHint } from './services/world-map-app-service';
export type {
  WorldMapAppServiceOptions,
  WorldMapPackageCheck,
} from './services/world-map-app-service';

// Pre-M14: World Map integration reservation — terrain versions, pinned sources, work links
export { TerrainVersionRepository } from './repositories/terrain-version-repository';
export type {
  TerrainVersionRow,
  TerrainVersionSourceRow,
  CreateTerrainVersionInput,
  CreateTerrainVersionSourceInput,
} from './repositories/terrain-version-repository';
// Pre-M14 CR-02a: immutable SamplingRecipe and Placement snapshot children of a TerrainVersion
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
export { WorldMapSpatialService } from './services/world-map-spatial-service';
export type { SaveSpatialSceneInput } from './services/world-map-spatial-service';
export { WorldMapTerrainSourceService } from './services/world-map-terrain-source-service';
export type { WorldMapTerrainSourceServiceOptions } from './services/world-map-terrain-source-service';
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
export type {
  RenormalizeTerrainOptions,
  TerrainWithSources,
} from './services/terrain-normalization-service';

// Pre-M14 DEC-03: device-local Writing Desk workspace state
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

// Pre-M14 G-03: AI provider / model / credential settings (existing M02 tables)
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

// M18: Film Coverage, Scene DP Lock & Dailies Take Log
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

// M20: Four-Track Assembly Cut & DI Preset Repository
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
