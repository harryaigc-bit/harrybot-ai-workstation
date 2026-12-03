/**
 * Asset Reference Service
 *
 * Business logic for asset reference management.
 * Attach, detach, and list references between assets and domain targets.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, ASSET_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import { AssetRepository } from './asset-repository';
import { AssetReferenceRepository } from './asset-reference-repository';
import type { AssetReference } from './types';

// ---- Reference Info (IPC-aligned) ----

export interface AssetReferenceInfo {
  readonly referenceId: string;
  readonly assetId: string;
  readonly domainType: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly role: string;
  readonly context?: string | null;
}

// ---- Asset Reference Service ----

export class AssetReferenceService {
  private readonly assetRepo: AssetRepository;
  private readonly refRepo: AssetReferenceRepository;
  private readonly logger?: ILogger;

  constructor(db: Database.Database, logger?: ILogger) {
    this.assetRepo = new AssetRepository(db);
    this.refRepo = new AssetReferenceRepository(db);
    this.logger = logger;
  }

  /**
   * List references with optional filters.
   */
  list(
    projectId: string,
    assetId?: string,
    targetType?: string,
    targetId?: string,
    role?: string,
  ): { references: AssetReferenceInfo[]; total: number } {
    if (assetId) {
      // Verify asset belongs to project
      const asset = this.assetRepo.findByIdAndProject(assetId, projectId);
      if (!asset) {
        throw new HairuiboError(
          ASSET_ERROR_CODES.ASSET_NOT_FOUND,
          `Asset not found: ${assetId} in project ${projectId}`,
        );
      }
      const result = this.refRepo.findByAssetId(assetId);
      let refs = result.records;
      // Apply additional filters
      if (targetType) refs = refs.filter((r) => r.targetType === targetType);
      if (targetId) refs = refs.filter((r) => r.targetId === targetId);
      if (role) refs = refs.filter((r) => r.role === role);
      return {
        references: refs.map((r) => this.mapRefInfo(r)),
        total: refs.length,
      };
    }

    if (targetType && targetId) {
      const result = this.refRepo.findByTarget(targetType, targetId, projectId);
      let refs = result.records;
      if (role) refs = refs.filter((r) => r.role === role);
      return {
        references: refs.map((r) => this.mapRefInfo(r)),
        total: refs.length,
      };
    }

    if (role) {
      const result = this.refRepo.findByRole(role, projectId);
      return {
        references: result.records.map((r) => this.mapRefInfo(r)),
        total: result.total,
      };
    }

    // No specific filter - return empty (caller should provide at least one filter)
    return { references: [], total: 0 };
  }

  /**
   * Attach a reference: link an asset to a domain target.
   */
  attach(
    projectId: string,
    assetId: string,
    domainType: string,
    targetType: string,
    targetId: string,
    role: string,
    context?: Record<string, unknown>,
  ): AssetReferenceInfo {
    const asset = this.assetRepo.findByIdAndProject(assetId, projectId);
    if (!asset) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_NOT_FOUND,
        `Asset not found: ${assetId} in project ${projectId}`,
      );
    }

    // Prevent cross-project references
    if (asset.projectId !== projectId) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_REFERENCE_CROSS_PROJECT,
        `Cannot attach reference: asset ${assetId} belongs to project ${asset.projectId}, not ${projectId}`,
      );
    }

    const ref = this.refRepo.create({
      projectId,
      assetId,
      domainType,
      targetType,
      targetId,
      role,
      context: context ? JSON.stringify(context) : undefined,
    });

    this.logger?.info('Asset reference attached', {
      assetId,
      targetType,
      targetId,
      role,
      referenceId: ref.id,
    });

    return this.mapRefInfo(ref);
  }

  /**
   * Detach a reference by ID.
   */
  detach(projectId: string, referenceId: string): boolean {
    const ref = this.refRepo.findById(referenceId);
    if (!ref) {
      return false;
    }

    // Verify reference belongs to project
    if (ref.projectId !== projectId) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_REFERENCE_CROSS_PROJECT,
        `Reference ${referenceId} does not belong to project ${projectId}`,
      );
    }

    const detached = this.refRepo.deleteById(referenceId);
    this.logger?.info('Asset reference detached', { referenceId, detached });
    return detached;
  }

  // ---- Helpers ----

  private mapRefInfo(ref: AssetReference): AssetReferenceInfo {
    return {
      referenceId: ref.id,
      assetId: ref.assetId,
      domainType: ref.domainType,
      targetType: ref.targetType,
      targetId: ref.targetId,
      role: ref.role,
      ...(ref.context !== null ? { context: ref.context } : {}),
    };
  }
}
