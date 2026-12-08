import type Database from 'better-sqlite3';
import { HairuiboError, ASSET_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import { AssetRepository } from './asset-repository';
import { ExternalAssetLinkRepository } from './external-asset-link-repository';
import type { ExternalAssetLink } from './types';
export interface AssetLinkInfo {
  readonly linkId: string;
  readonly localAssetId: string;
  readonly externalScope: string;
  readonly externalEntityType: string;
  readonly externalEntityId: string;
  readonly relationshipType: string;
  readonly linkState: string;
  readonly lastSyncedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}
export class ExternalAssetLinkService {
  private readonly assetRepo: AssetRepository;
  private readonly linkRepo: ExternalAssetLinkRepository;
  private readonly logger?: ILogger;
  constructor(db: Database.Database, logger?: ILogger) {
    this.assetRepo = new AssetRepository(db);
    this.linkRepo = new ExternalAssetLinkRepository(db);
    this.logger = logger;
  }
  create(
    projectId: string,
    localAssetId: string,
    externalScope: string,
    externalEntityType: string,
    externalEntityId: string,
    relationshipType: string,
  ): string {
    const asset = this.assetRepo.findByIdAndProject(localAssetId, projectId);
    if (!asset) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_NOT_FOUND,
        `Asset not found: ${localAssetId} in project ${projectId}`,
      );
    }
    const link = this.linkRepo.create({
      projectId,
      localAssetId,
      externalScope,
      externalEntityType,
      externalEntityId,
      relationshipType,
    });
    this.logger?.info('External asset link created', {
      linkId: link.id,
      localAssetId,
      externalScope,
      externalEntityId,
    });
    return link.id;
  }
  update(
    projectId: string,
    linkId: string,
    linkState?: string,
    lastSyncedLocalHash?: string,
    lastSyncedExternalHash?: string,
  ): { linkId: string; linkState: string } {
    const link = this.linkRepo.findById(linkId);
    if (!link) {
      throw new HairuiboError(ASSET_ERROR_CODES.ASSET_LINK_NOT_FOUND, `Link not found: ${linkId}`);
    }
    if (link.projectId !== projectId) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_PROJECT_MISMATCH,
        `Link ${linkId} does not belong to project ${projectId}`,
      );
    }
    if (linkState) {
      this.validateLinkStateTransition(link.linkState, linkState);
    }
    const now = new Date().toISOString();
    const updated = this.linkRepo.update(linkId, {
      linkState,
      lastSyncedLocalHash: lastSyncedLocalHash ?? null,
      lastSyncedExternalHash: lastSyncedExternalHash ?? null,
      lastSyncedAt: linkState || lastSyncedLocalHash || lastSyncedExternalHash ? now : undefined,
    });
    if (!updated) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_LINK_NOT_FOUND,
        `Link not found after update: ${linkId}`,
      );
    }
    this.logger?.info('External asset link updated', { linkId, linkState: updated.linkState });
    return { linkId, linkState: updated.linkState };
  }
  disconnect(projectId: string, linkId: string): boolean {
    const link = this.linkRepo.findById(linkId);
    if (!link) {
      return false;
    }
    if (link.projectId !== projectId) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_PROJECT_MISMATCH,
        `Link ${linkId} does not belong to project ${projectId}`,
      );
    }
    if (link.linkState === 'DISCONNECTED') {
      return true;
    }
    const updated = this.linkRepo.update(linkId, { linkState: 'DISCONNECTED' });
    if (!updated) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_LINK_DISCONNECTED,
        `Failed to disconnect link: ${linkId}`,
      );
    }
    this.logger?.info('External asset link disconnected', { linkId });
    return true;
  }
  list(
    projectId: string,
    localAssetId?: string,
    externalScope?: string,
  ): { links: AssetLinkInfo[]; total: number } {
    if (localAssetId) {
      const asset = this.assetRepo.findByIdAndProject(localAssetId, projectId);
      if (!asset) {
        throw new HairuiboError(
          ASSET_ERROR_CODES.ASSET_NOT_FOUND,
          `Asset not found: ${localAssetId} in project ${projectId}`,
        );
      }
      const result = this.linkRepo.findByLocalAssetId(localAssetId);
      let links = result.records;
      if (externalScope) {
        links = links.filter((l) => l.externalScope === externalScope);
      }
      return {
        links: links.map((l) => this.mapLinkInfo(l)),
        total: links.length,
      };
    }
    if (externalScope) {
      const result = this.linkRepo.findByScope(externalScope, projectId);
      return {
        links: result.records.map((l) => this.mapLinkInfo(l)),
        total: result.total,
      };
    }
    return { links: [], total: 0 };
  }
  private validateLinkStateTransition(current: string, target: string): void {
    const validStates = ['LINKED', 'SYNCING', 'SYNCED', 'CONFLICT', 'DISCONNECTED', 'ERROR'];
    if (!validStates.includes(target)) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_INVALID_STATE,
        `Invalid link state: ${target}. Valid states: ${validStates.join(', ')}`,
      );
    }
    if (current === 'DISCONNECTED' && target !== 'DISCONNECTED') {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_LINK_DISCONNECTED,
        `Cannot transition from DISCONNECTED to ${target}. Create a new link instead.`,
      );
    }
  }
  private mapLinkInfo(link: ExternalAssetLink): AssetLinkInfo {
    return {
      linkId: link.id,
      localAssetId: link.localAssetId,
      externalScope: link.externalScope,
      externalEntityType: link.externalEntityType,
      externalEntityId: link.externalEntityId,
      relationshipType: link.relationshipType,
      linkState: link.linkState,
      lastSyncedAt: link.lastSyncedAt,
      createdAt: link.createdAt,
      updatedAt: link.updatedAt,
    };
  }
}
