/**
 * Temporary Asset Service
 *
 * Business logic for temporary asset result management.
 * Create, promote, and cleanup expired temporary assets.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, ASSET_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import { AssetRepository } from './asset-repository';
import { AssetVersionRepository } from './asset-version-repository';
import { TemporaryAssetResultRepository } from './temporary-asset-result-repository';
import { GenerationProvenanceRepository } from './generation-provenance-repository';

// ---- Result Types (IPC-aligned) ----

export interface TemporaryAssetCreateInfo {
  readonly tempResultId: string;
  readonly projectId: string;
  readonly status: string;
  readonly expiresAt: string;
}

export interface TemporaryAssetPromoteResult {
  readonly assetId: string;
  readonly projectId: string;
  readonly type: string;
  readonly name: string;
  readonly lifecycleState: string;
  readonly healthState: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly tempResultId: string;
  readonly durationMs: number;
}

export interface TemporaryAssetCleanupResult {
  readonly cleanedCount: number;
  readonly purgedCount: number;
}

// ---- Default Expiry ----

const DEFAULT_TEMP_EXPIRY_HOURS = 24;

// ---- Temporary Asset Service ----

export class TemporaryAssetService {
  private readonly assetRepo: AssetRepository;
  private readonly versionRepo: AssetVersionRepository;
  private readonly tempRepo: TemporaryAssetResultRepository;
  private readonly provenanceRepo: GenerationProvenanceRepository;
  private readonly logger?: ILogger;

  constructor(db: Database.Database, logger?: ILogger) {
    this.assetRepo = new AssetRepository(db);
    this.versionRepo = new AssetVersionRepository(db);
    this.tempRepo = new TemporaryAssetResultRepository(db);
    this.provenanceRepo = new GenerationProvenanceRepository(db);
    this.logger = logger;
  }

  /**
   * Create a temporary asset result.
   * Stores metadata about a generated asset before it's promoted to a formal asset.
   */
  create(
    projectId: string,
    tempPath: string,
    type: string,
    mime?: string,
    expiresAt?: string,
    provenanceDraft?: Record<string, unknown>,
  ): TemporaryAssetCreateInfo {
    const expiry = expiresAt ?? this.defaultExpiry();

    const temp = this.tempRepo.create({
      projectId,
      tempPath,
      type,
      mime,
      generationProvenanceDraft: provenanceDraft ? JSON.stringify(provenanceDraft) : undefined,
      expiresAt: expiry,
    });

    this.logger?.info('Temporary asset created', {
      tempResultId: temp.id,
      projectId,
      type,
      expiresAt: expiry,
    });

    return {
      tempResultId: temp.id,
      projectId: temp.projectId,
      status: temp.status,
      expiresAt: temp.expiresAt,
    };
  }

  /**
   * Promote a temporary asset result to a formal asset.
   *
   * This creates a formal Asset record from the temporary result.
   * The temporary result is marked as PROMOTED.
   *
   * NOTE: File system operations (copying temp file to asset storage) are
   * the responsibility of the IPC handler layer, not this service.
   * This service only handles the database records.
   *
   * @param projectId - Project ID
   * @param tempResultId - Temporary result ID to promote
   * @param name - Asset name
   * @param storagePath - Final storage path (set by handler after file copy)
   * @param sizeBytes - File size in bytes
   * @param hashSha256 - SHA-256 hash of the file
   * @param mimeType - MIME type
   * @param description - Optional description
   * @param width - Optional width
   * @param height - Optional height
   * @param durationMs - Optional duration
   * @param provenance - Optional provenance data
   */
  promote(
    projectId: string,
    tempResultId: string,
    name: string,
    storagePath: string,
    sizeBytes: number,
    hashSha256: string,
    mimeType: string,
    description?: string,
    width?: number,
    height?: number,
    durationMs?: number,
    provenance?: {
      providerId?: string;
      modelProfileId?: string;
      generationType: string;
      prompt?: string;
      negativePrompt?: string;
      seed?: number;
      parameters?: Record<string, unknown>;
      sourceAssetIds?: string[];
    },
  ): TemporaryAssetPromoteResult {
    const startTime = Date.now();

    const temp = this.tempRepo.findByIdAndProject(tempResultId, projectId);
    if (!temp) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.TEMP_ASSET_NOT_FOUND,
        `Temporary asset result not found: ${tempResultId} in project ${projectId}`,
      );
    }

    if (temp.status !== 'ACTIVE') {
      throw new HairuiboError(
        ASSET_ERROR_CODES.TEMP_ASSET_PROMOTION_FAILED,
        `Cannot promote temporary asset with status: ${temp.status}`,
        { tempResultId, status: temp.status },
      );
    }

    if (temp.promotedAssetId) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.TEMP_ASSET_PROMOTION_FAILED,
        `Temporary asset already promoted to asset: ${temp.promotedAssetId}`,
        { tempResultId, promotedAssetId: temp.promotedAssetId },
      );
    }

    const asset = this.assetRepo.transaction(() => {
      // Create the formal asset
      const asset = this.assetRepo.create({
        projectId,
        type: temp.type,
        name,
        description,
        mimeType,
        storagePath,
        sizeBytes,
        hashSha256,
        width,
        height,
        durationMs,
        lifecycleState: 'ACTIVE',
        healthState: 'UNKNOWN',
      });

      const version = this.versionRepo.createInitial(asset, 'PROMOTE');
      this.assetRepo.update(asset.id, { currentVersionId: version.id });

      // Create provenance if provided
      if (provenance) {
        this.provenanceRepo.create({
          assetId: asset.id,
          projectId,
          providerId: provenance.providerId,
          modelProfileId: provenance.modelProfileId,
          generationType: provenance.generationType,
          prompt: provenance.prompt,
          negativePrompt: provenance.negativePrompt,
          seed: provenance.seed,
          parameters: provenance.parameters ? JSON.stringify(provenance.parameters) : undefined,
          sourceAssetIds: provenance.sourceAssetIds
            ? JSON.stringify(provenance.sourceAssetIds)
            : undefined,
        });
      }

      // Mark temporary result as PROMOTED
      this.tempRepo.update(tempResultId, {
        status: 'PROMOTED',
        promotedAssetId: asset.id,
      });

      return asset;
    });

    const elapsedMs = Date.now() - startTime;

    this.logger?.info('Temporary asset promoted', {
      tempResultId,
      assetId: asset.id,
      projectId,
      durationMs: elapsedMs,
    });

    return {
      assetId: asset.id,
      projectId: asset.projectId,
      type: asset.type,
      name: asset.name,
      lifecycleState: asset.lifecycleState,
      healthState: asset.healthState,
      createdAt: asset.createdAt,
      updatedAt: asset.updatedAt,
      tempResultId,
      durationMs: elapsedMs,
    };
  }

  /**
   * Cleanup expired temporary asset results.
   * Marks expired results as EXPIRED and deletes them.
   */
  cleanupExpired(projectId: string): TemporaryAssetCleanupResult {
    const expired = this.tempRepo.listExpired(projectId);

    let cleanedCount = 0;
    let purgedCount = 0;

    for (const temp of expired) {
      // Mark as EXPIRED first
      this.tempRepo.update(temp.id, { status: 'EXPIRED' });
      cleanedCount++;

      // Then delete the record
      const deleted = this.tempRepo.deleteById(temp.id);
      if (deleted) {
        purgedCount++;
      }
    }

    this.logger?.info('Expired temporary assets cleaned up', {
      projectId,
      cleanedCount,
      purgedCount,
    });

    return { cleanedCount, purgedCount };
  }

  // ---- Helpers ----

  private defaultExpiry(): string {
    const expiry = new Date();
    expiry.setHours(expiry.getHours() + DEFAULT_TEMP_EXPIRY_HOURS);
    return expiry.toISOString();
  }
}
