/**
 * Generation Provenance Service
 *
 * Business logic for AI generation provenance tracking.
 * Read-only access to provenance records (created during asset import/promotion).
 */

import type Database from 'better-sqlite3';
import { HairuiboError, ASSET_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import { AssetRepository } from './asset-repository';
import { GenerationProvenanceRepository } from './generation-provenance-repository';
import type { GenerationProvenance } from './types';

// ---- Provenance Info (IPC-aligned) ----

export interface AssetProvenanceInfo {
  readonly provenanceId: string;
  readonly assetId: string;
  readonly providerId: string | null;
  readonly modelProfileId: string | null;
  readonly generationType: string;
  readonly prompt: string | null;
  readonly negativePrompt: string | null;
  readonly seed: number | null;
  readonly parameters: Record<string, unknown> | null;
  readonly sourceAssetIds: string[];
  readonly createdAt: string;
}

// ---- Generation Provenance Service ----

export class GenerationProvenanceService {
  private readonly assetRepo: AssetRepository;
  private readonly provenanceRepo: GenerationProvenanceRepository;
  private readonly logger?: ILogger;

  constructor(db: Database.Database, logger?: ILogger) {
    this.assetRepo = new AssetRepository(db);
    this.provenanceRepo = new GenerationProvenanceRepository(db);
    this.logger = logger;
  }

  /**
   * Get provenance for an asset.
   */
  get(projectId: string, assetId: string): AssetProvenanceInfo | null {
    const asset = this.assetRepo.findByIdAndProject(assetId, projectId);
    if (!asset) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_NOT_FOUND,
        `Asset not found: ${assetId} in project ${projectId}`,
      );
    }

    const provenance = this.provenanceRepo.findByAssetId(assetId);
    if (!provenance) {
      return null;
    }

    return this.mapProvenanceInfo(provenance);
  }

  // ---- Helpers ----

  private mapProvenanceInfo(p: GenerationProvenance): AssetProvenanceInfo {
    let parameters: Record<string, unknown> | null = null;
    if (p.parameters) {
      try {
        parameters = JSON.parse(p.parameters) as Record<string, unknown>;
      } catch {
        this.logger?.warn('Failed to parse provenance parameters JSON', { provenanceId: p.id });
      }
    }

    let sourceAssetIds: string[] = [];
    if (p.sourceAssetIds) {
      try {
        sourceAssetIds = JSON.parse(p.sourceAssetIds) as string[];
      } catch {
        this.logger?.warn('Failed to parse sourceAssetIds JSON', { provenanceId: p.id });
      }
    }

    return {
      provenanceId: p.id,
      assetId: p.assetId,
      providerId: p.providerId,
      modelProfileId: p.modelProfileId,
      generationType: p.generationType,
      prompt: p.prompt,
      negativePrompt: p.negativePrompt,
      seed: p.seed,
      parameters,
      sourceAssetIds,
      createdAt: p.createdAt,
    };
  }
}
