/**
 * @hairuibo/asset-core
 *
 * Asset Engine for Harrybot AI Workstation.
 * Import, version, reference, health, lifecycle management.
 */

// Types
export type {
  Asset,
  CreateAssetInput,
  UpdateAssetInput,
  AssetVersion,
  CreateAssetVersionInput,
  AssetReference,
  CreateAssetReferenceInput,
  AssetTag,
  CreateAssetTagInput,
  GenerationProvenance,
  CreateGenerationProvenanceInput,
  TemporaryAssetResult,
  CreateTemporaryAssetResultInput,
  UpdateTemporaryAssetResultInput,
  ExternalAssetLink,
  CreateExternalAssetLinkInput,
  UpdateExternalAssetLinkInput,
  AssetListFilter,
  AssetQueryResult,
} from './types';

// Repositories
export { AssetRepository } from './asset-repository';
export { AssetVersionRepository } from './asset-version-repository';
export { AssetReferenceRepository } from './asset-reference-repository';
export { AssetTagRepository } from './asset-tag-repository';
export { GenerationProvenanceRepository } from './generation-provenance-repository';
export { TemporaryAssetResultRepository } from './temporary-asset-result-repository';
export { ExternalAssetLinkRepository } from './external-asset-link-repository';

// Services
export { AssetService } from './asset-service';
export type {
  AssetInfoResponse,
  AssetGetResult,
  AssetListResult,
  AssetImportResult,
  AssetReplaceResult,
  AssetRestoreVersionResult,
  AssetRecycleResult,
  AssetForkResult,
} from './asset-service';

// Pre-M14 CR-01: exact AssetVersion byte retrieval (main process only)
// CR-04 B14: asset seam of the portable World Map package
export { createAssetPackagePort } from './asset-package-port';
export type { AssetPackagePortOptions } from './asset-package-port';
export {
  AssetVersionContentService,
  AssetVersionReadBudget,
  ASSET_VERSION_BYTES_LIMITS,
  sessionExpired as assetVersionBytesSessionExpired,
} from './asset-version-content-service';
export type {
  AssetVersionBytesRequest,
  AssetVersionBytesResult,
  AssetVersionContentReader,
  AssetVersionContentServiceOptions,
  AssetVersionReadLimits,
} from './asset-version-content-service';

export { AssetHealthService } from './asset-health-service';
export type { AssetHealthCheckDetail, AssetGetHealthResult } from './asset-health-service';

export { AssetReferenceService } from './asset-reference-service';
export type { AssetReferenceInfo } from './asset-reference-service';

export { AssetTagService } from './asset-tag-service';
export type { AssetTagInfo } from './asset-tag-service';

export { TemporaryAssetService } from './temporary-asset-service';

// Pre-M14 G-05: real file import pipeline (main process only)
export { AssetImportService, ASSET_DUPLICATE_DECISIONS } from './asset-import-service';
export type {
  AssetDuplicateDecision,
  AssetImportOptions,
  AssetImportOutcome,
  AssetImportServiceOptions,
  AssetReplaceOutcome,
  AssetSourceDependency,
  AssetSourceDependencyReport,
  AssetSummary,
  StagedAssetFile,
  StoredFileInfo,
} from './asset-import-service';
export {
  ASSET_MEDIA_TYPES,
  fileExtension,
  resolveAssetMediaType,
  matchesMediaSignature,
  readImageDimensions,
} from './asset-media-types';
export type { AssetMediaType } from './asset-media-types';
export { ASSET_OBJECTS_DIR, ASSET_STAGING_DIR, NODE_INGEST_FILE_SYSTEM } from './asset-file-ingest';
export type { AssetIngestFileSystem } from './asset-file-ingest';
export type {
  TemporaryAssetCreateInfo,
  TemporaryAssetPromoteResult,
  TemporaryAssetCleanupResult,
} from './temporary-asset-service';

export { GenerationProvenanceService } from './generation-provenance-service';
export type { AssetProvenanceInfo } from './generation-provenance-service';

export { ExternalAssetLinkService } from './external-asset-link-service';
export type { AssetLinkInfo } from './external-asset-link-service';

// ---- Project Lifecycle Contributors (M04-24~28) ----
export {
  AssetCloneContributor,
  AssetBackupContributor,
  AssetRestoreContributor,
  AssetExportContributor,
  AssetImportContributor,
  registerAssetContributors,
  verifyAssetHealthAfterRelocate,
  verifyAssetPreDelete,
  verifyForeignKeyIntegrity,
} from './asset-project-lifecycle-contributor';
export type { AssetInventoryManifest, IdRemapMap } from './asset-project-lifecycle-contributor';

// ---- A22 SpatialAnchor AssetExistenceChecker Adapter ----
export { M04AssetExistenceChecker } from './m04-asset-existence-checker';
