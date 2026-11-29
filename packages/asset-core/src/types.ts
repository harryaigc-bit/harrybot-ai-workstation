/**
 * Asset Engine Entity Types (M04)
 *
 * Domain types for the Asset Engine.
 * These types represent the core entities stored in project.db.
 */

// ---- Asset ----

export interface Asset {
  readonly id: string;
  readonly projectId: string;
  readonly type: string;
  readonly name: string;
  readonly description: string | null;
  readonly mimeType: string;
  readonly storagePath: string;
  readonly sizeBytes: number;
  readonly hashSha256: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly durationMs: number | null;
  readonly metadata: string | null;
  readonly lifecycleState: string;
  readonly healthState: string;
  readonly currentVersionId: string | null;
  readonly previousVersionId: string | null;
  readonly recycledAt: string | null;
  readonly purgeAfter: string | null;
  readonly deletedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CreateAssetInput {
  readonly projectId: string;
  readonly type: string;
  readonly name: string;
  readonly description?: string;
  readonly mimeType: string;
  readonly storagePath: string;
  readonly sizeBytes: number;
  readonly hashSha256: string;
  readonly width?: number;
  readonly height?: number;
  readonly durationMs?: number;
  readonly metadata?: string;
  readonly lifecycleState?: string;
  readonly healthState?: string;
}

export interface UpdateAssetInput {
  readonly name?: string;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly lifecycleState?: string;
  readonly healthState?: string;
  readonly storagePath?: string;
  readonly hashSha256?: string;
  readonly sizeBytes?: number;
  readonly mimeType?: string;
  readonly width?: number | null;
  readonly height?: number | null;
  readonly durationMs?: number | null;
  readonly currentVersionId?: string | null;
  readonly previousVersionId?: string | null;
  readonly recycledAt?: string | null;
  readonly purgeAfter?: string | null;
  readonly deletedAt?: string | null;
}

// ---- Asset Version ----

export interface AssetVersion {
  readonly id: string;
  readonly assetId: string;
  readonly versionNumber: number;
  readonly storagePath: string;
  readonly hashSha256: string;
  readonly sizeBytes: number;
  readonly mimeType: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly durationMs: number | null;
  readonly createdByOperation: string;
  readonly metadataSnapshot: string | null;
  readonly createdAt: string;
}

export interface CreateAssetVersionInput {
  readonly assetId: string;
  readonly versionNumber: number;
  readonly storagePath: string;
  readonly hashSha256: string;
  readonly sizeBytes: number;
  readonly mimeType: string;
  readonly width?: number;
  readonly height?: number;
  readonly durationMs?: number;
  readonly createdByOperation: string;
  readonly metadataSnapshot?: string;
}

// ---- Asset Reference ----

export interface AssetReference {
  readonly id: string;
  readonly projectId: string;
  readonly assetId: string;
  readonly domainType: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly role: string;
  readonly context: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CreateAssetReferenceInput {
  readonly projectId: string;
  readonly assetId: string;
  readonly domainType: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly role: string;
  readonly context?: string;
}

// ---- Asset Tag ----

export interface AssetTag {
  readonly id: string;
  readonly assetId: string;
  readonly namespace: string;
  readonly name: string;
  readonly createdAt: string;
}

export interface CreateAssetTagInput {
  readonly assetId: string;
  readonly namespace: string;
  readonly name: string;
}

// ---- Generation Provenance ----

export interface GenerationProvenance {
  readonly id: string;
  readonly assetId: string;
  readonly projectId: string;
  readonly providerId: string | null;
  readonly modelProfileId: string | null;
  readonly generationTaskId: string | null;
  readonly generationType: string;
  readonly prompt: string | null;
  readonly negativePrompt: string | null;
  readonly seed: number | null;
  readonly parameters: string | null;
  readonly sourceProjectId: string | null;
  readonly sourceStoryId: string | null;
  readonly sourceSceneId: string | null;
  readonly sourceCharacterId: string | null;
  readonly sourceShotId: string | null;
  readonly sourceAssetIds: string | null;
  readonly providerRequestId: string | null;
  readonly createdAt: string;
}

export interface CreateGenerationProvenanceInput {
  readonly assetId: string;
  readonly projectId: string;
  readonly providerId?: string;
  readonly modelProfileId?: string;
  readonly generationTaskId?: string;
  readonly generationType: string;
  readonly prompt?: string;
  readonly negativePrompt?: string;
  readonly seed?: number;
  readonly parameters?: string;
  readonly sourceProjectId?: string;
  readonly sourceStoryId?: string;
  readonly sourceSceneId?: string;
  readonly sourceCharacterId?: string;
  readonly sourceShotId?: string;
  readonly sourceAssetIds?: string;
  readonly providerRequestId?: string;
}

// ---- Temporary Asset Result ----

export interface TemporaryAssetResult {
  readonly id: string;
  readonly projectId: string;
  readonly tempPath: string;
  readonly type: string;
  readonly mime: string | null;
  readonly size: number | null;
  readonly hash: string | null;
  readonly generationProvenanceDraft: string | null;
  readonly status: string;
  readonly promotedAssetId: string | null;
  readonly expiresAt: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CreateTemporaryAssetResultInput {
  readonly projectId: string;
  readonly tempPath: string;
  readonly type: string;
  readonly mime?: string;
  readonly size?: number;
  readonly hash?: string;
  readonly generationProvenanceDraft?: string;
  readonly expiresAt: string;
}

export interface UpdateTemporaryAssetResultInput {
  readonly status?: string;
  readonly promotedAssetId?: string | null;
}

// ---- External Asset Link ----

export interface ExternalAssetLink {
  readonly id: string;
  readonly projectId: string;
  readonly localAssetId: string;
  readonly externalScope: string;
  readonly externalEntityType: string;
  readonly externalEntityId: string;
  readonly externalVersionId: string | null;
  readonly relationshipType: string;
  readonly linkState: string;
  readonly lastSyncedLocalHash: string | null;
  readonly lastSyncedExternalHash: string | null;
  readonly lastSyncedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CreateExternalAssetLinkInput {
  readonly projectId: string;
  readonly localAssetId: string;
  readonly externalScope: string;
  readonly externalEntityType: string;
  readonly externalEntityId: string;
  readonly externalVersionId?: string;
  readonly relationshipType: string;
}

export interface UpdateExternalAssetLinkInput {
  readonly linkState?: string;
  readonly lastSyncedLocalHash?: string | null;
  readonly lastSyncedExternalHash?: string | null;
  readonly lastSyncedAt?: string | null;
}

// ---- Asset List Filter ----

export interface AssetListFilter {
  readonly type?: string;
  readonly lifecycleState?: string;
  readonly healthState?: string;
  readonly tag?: string;
  readonly nameContains?: string;
  readonly hashSha256?: string;
}

// ---- Asset Query Result ----

export interface AssetQueryResult<T> {
  readonly records: readonly T[];
  readonly total: number;
}
