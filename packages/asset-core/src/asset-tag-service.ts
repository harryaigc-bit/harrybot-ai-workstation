/**
 * Asset Tag Service
 *
 * Business logic for asset tag management.
 * List, add, and remove tags on assets.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, ASSET_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import { AssetTagRepository } from './asset-tag-repository';
import { AssetRepository } from './asset-repository';
import type { AssetTag } from './types';

// ---- Tag Info (IPC-aligned) ----

export interface AssetTagInfo {
  readonly tagId: string;
  readonly namespace: string;
  readonly name: string;
  readonly createdAt: string;
}

// ---- Asset Tag Service ----

export class AssetTagService {
  private readonly assetRepo: AssetRepository;
  private readonly tagRepo: AssetTagRepository;
  private readonly logger?: ILogger;

  constructor(db: Database.Database, logger?: ILogger) {
    this.assetRepo = new AssetRepository(db);
    this.tagRepo = new AssetTagRepository(db);
    this.logger = logger;
  }

  /**
   * List all tags for an asset.
   */
  list(projectId: string, assetId: string): AssetTagInfo[] {
    const asset = this.assetRepo.findByIdAndProject(assetId, projectId);
    if (!asset) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_NOT_FOUND,
        `Asset not found: ${assetId} in project ${projectId}`,
      );
    }

    const tags = this.tagRepo.findByAssetId(assetId);
    return tags.map((tag: AssetTag) => this.mapTagInfo(tag));
  }

  /**
   * Add a tag to an asset.
   * Validates tag namespace/name format.
   */
  add(projectId: string, assetId: string, namespace: string, name: string): string {
    const asset = this.assetRepo.findByIdAndProject(assetId, projectId);
    if (!asset) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_NOT_FOUND,
        `Asset not found: ${assetId} in project ${projectId}`,
      );
    }

    // Validate tag format
    this.validateTag(namespace, name);

    // Check for duplicate tag
    const existing = this.tagRepo.findByAssetId(assetId);
    const duplicate = existing.find((t: AssetTag) => t.namespace === namespace && t.name === name);
    if (duplicate) {
      return duplicate.id;
    }

    const tag = this.tagRepo.create({
      assetId,
      namespace,
      name,
    });

    this.logger?.info('Asset tag added', { assetId, namespace, name, tagId: tag.id });
    return tag.id;
  }

  /**
   * Remove a tag from an asset.
   */
  remove(projectId: string, tagId: string): boolean {
    const tag = this.tagRepo.findById(tagId);
    if (!tag) {
      return false;
    }

    // Verify the tag belongs to an asset in this project
    const asset = this.assetRepo.findById(tag.assetId);
    if (!asset || asset.projectId !== projectId) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_PROJECT_MISMATCH,
        `Tag ${tagId} does not belong to project ${projectId}`,
      );
    }

    const removed = this.tagRepo.deleteById(tagId);
    this.logger?.info('Asset tag removed', { tagId, removed });
    return removed;
  }

  // ---- Helpers ----

  private validateTag(namespace: string, name: string): void {
    const nsPattern = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;
    const namePattern = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;

    if (!nsPattern.test(namespace)) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_TAG_INVALID,
        `Invalid tag namespace: "${namespace}". Must start with a letter, alphanumeric/dash/underscore, max 64 chars.`,
      );
    }

    if (!namePattern.test(name)) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_TAG_INVALID,
        `Invalid tag name: "${name}". Must start with alphanumeric, alphanumeric/dot/dash/underscore, max 128 chars.`,
      );
    }
  }

  private mapTagInfo(tag: AssetTag): AssetTagInfo {
    return {
      tagId: tag.id,
      namespace: tag.namespace,
      name: tag.name,
      createdAt: tag.createdAt,
    };
  }
}
