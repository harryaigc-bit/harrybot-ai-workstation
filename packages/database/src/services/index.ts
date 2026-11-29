/**
 * Services - Database layer services
 */

export { PathService } from './path-service';
export type {
  PathValidationResult,
  PathValidationOptions,
  NestingCheckResult,
} from './path-service';

export { Sha256Service } from './sha256-service';
export type { HashResult, FileHashOptions } from './sha256-service';

export { BackupService } from './backup-service';
export type {
  BackupType,
  BackupMetadata,
  BackupCreateOptions,
  BackupRestoreOptions,
  RetentionPolicy,
  BackupInfo,
} from './backup-service';

export { SignatureService } from './signature-service';
export type {
  KeyPair,
  SignatureResult,
  VerificationResult,
  KeyPairOptions,
  SignOptions,
  VerifyOptions,
  KeyStorageOptions,
} from './signature-service';

export { DuplicateService } from './duplicate-service';
export type {
  DuplicatePolicy,
  DuplicateAction,
  DuplicateRecord,
  DuplicateHandleResult,
  DuplicateDetectOptions,
  BatchScanOptions,
  BatchScanResult,
} from './duplicate-service';

export { PathMigrationService } from './path-migration-service';
export type {
  MigrationState,
  MigrationProgress,
  MigrationOptions,
  PathMigrationResult,
} from './path-migration-service';

export { ProjectGuardService } from './project-guard-service';
export type {
  RiskLevel,
  OperationCategory,
  GuardDecision,
  RiskAssessment,
  OperationContext,
  AcknowledgementRecord,
  ProjectGuardOptions,
} from './project-guard-service';

export { InstallRestoreService } from './install-restore-service';
export type {
  InstallState,
  InstallProgress,
  InstallOptions,
  InstallResult,
  RestoreOptions,
  RestoreResult,
} from './install-restore-service';

export { ArchiveService } from './archive-service';
export type {
  ArchiveManifest,
  ManifestEntry,
  ArchiveCreateOptions,
  ArchiveExtractOptions,
} from './archive-service';

export { LocationService } from './location-service';

export { SceneEnvironmentStateService } from './scene-environment-state-service';
export type { SceneEnvironmentStateServiceDeps } from './scene-environment-state-service';

export { SpatialAnchorService } from './spatial-anchor-service';
export type { SpatialAnchorServiceDeps } from './spatial-anchor-service';

export { BlockingPresetService } from './blocking-preset-service';
export type { BlockingPresetServiceDeps, BlockingPresetSummary } from './blocking-preset-service';

// M08-B01: World Spatial Data Foundation
export { WorldMapService } from './world-map-service';

export { RegionService } from './region-service';
export type { RegionServiceDeps } from './region-service';

export { SpatialAreaService } from './spatial-area-service';
export type { SpatialAreaServiceDeps } from './spatial-area-service';

export { SpatialRelationService } from './spatial-relation-service';
export type { SpatialRelationServiceDeps } from './spatial-relation-service';

// M08-B02: Location Spatial Integration
export { LocationSpatialService } from './location-spatial-service';
export type { LocationSpatialServiceDeps } from './location-spatial-service';

// M08-B07: Terrain Normalization
export { TerrainNormalizationService } from './terrain-normalization-service';

// M08-B08: Terrain Editing
export { TerrainEditingService } from './terrain-editing-service';

// M08-B10: Place Search
export { PlaceSearchService } from './place-search-service';

// M08-B11: Route / Waypoint
export { RouteService } from './route-service';

// M08-B12: Transport Speed Profile / ETA
export { TransportSpeedProfileService } from './transport-speed-profile-service';
export { RouteEtaService } from './route-eta-service';

// M08-B13: Place Service + Map Edit Session (Autosave / Undo / Redo)
export { PlaceService } from './place-service';
export { MapEditCommandFactory } from './map-edit-commands';
export { MapEditService } from './map-edit-service';

// M08-B14: World Map Import / Export
export { WorldMapExportService } from './world-map-export-service';
export type { WorldMapExportServiceOptions } from './world-map-export-service';
export {
  WorldMapImportService,
  MAP_PACKAGE_MAX_BYTES,
  MAP_IMPORT_MAX_STAGED,
} from './world-map-import-service';
export type { WorldMapImportServiceOptions } from './world-map-import-service';

// M08-B16: World Map application facade (behind the IPC layer)
export { WorldMapAppService, exportFileNameHint } from './world-map-app-service';

// Pre-M14: World Map integration reservation
export { WorldMapIntegrationService } from './world-map-integration-service';
export { WorldMapTerrainSourceService } from './world-map-terrain-source-service';
export type { WorldMapTerrainSourceServiceOptions } from './world-map-terrain-source-service';
export type {
  WorldMapIntegrationServiceOptions,
  ValidateTerrainOptions,
} from './world-map-integration-service';
export {
  TERRAIN_SOURCE_PIN_OPERATION,
  planTerrainSourcePins,
  applyTerrainSourcePins,
  terrainSourceFingerprint,
} from './terrain-source-pinning';
export type { TerrainSourcePinPlan } from './terrain-source-pinning';
export type { WorldMapAppServiceOptions } from './world-map-app-service';
