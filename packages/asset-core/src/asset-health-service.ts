import { existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { openSync, closeSync, readSync } from 'node:fs';
import { projectAssetFile } from './asset-file-ingest';
import { dirname, resolve } from 'node:path';
import type Database from 'better-sqlite3';
import { HairuiboError, ASSET_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import { AssetRepository } from './asset-repository';
export interface AssetHealthCheckDetail {
  readonly check: string;
  readonly status: string;
  readonly message?: string;
}
export interface AssetGetHealthResult {
  readonly assetId: string;
  readonly healthState: string;
  readonly checks: AssetHealthCheckDetail[];
}
export class AssetHealthService {
  private readonly assetRepo: AssetRepository;
  private readonly logger?: ILogger;
  private readonly projectRoot: string | null;
  constructor(db: Database.Database, logger?: ILogger, options: { projectRoot?: string } = {}) {
    this.assetRepo = new AssetRepository(db);
    this.logger = logger;
    this.projectRoot = options.projectRoot !== undefined ? resolve(options.projectRoot) : db.name && db.name !== ':memory:' ? dirname(resolve(db.name)) : null;
  }
  private filePath(storagePath: string): string | null {
    try {
      return this.projectRoot ? projectAssetFile(this.projectRoot, storagePath) : null;
    } catch {
      return null;
    }
  }
  getHealth(projectId: string, assetId: string, deepVerify = false): AssetGetHealthResult {
    const asset = this.assetRepo.findByIdAndProject(assetId, projectId);
    if (!asset) {
      throw new HairuiboError(
        ASSET_ERROR_CODES.ASSET_NOT_FOUND,
        `Asset not found: ${assetId} in project ${projectId}`,
      );
    }
    const checks: AssetHealthCheckDetail[] = [];
    let overallState = 'HEALTHY';
    checks.push({ check: 'DB_RECORD', status: 'OK' });
    const filePath = this.filePath(asset.storagePath);
    if (!filePath || !existsSync(filePath)) {
      checks.push({ check: 'FILE_EXISTS', status: 'ERROR', message: 'Storage file not found' });
      overallState = 'MISSING';
    } else {
      checks.push({ check: 'FILE_EXISTS', status: 'OK' });
      try {
        const stat = statSync(filePath);
        if (stat.size !== asset.sizeBytes) {
          checks.push({
            check: 'FILE_SIZE',
            status: 'WARN',
            message: `Size mismatch: expected ${asset.sizeBytes}, got ${stat.size}`,
          });
          if (overallState === 'HEALTHY') overallState = 'DEGRADED';
        } else {
          checks.push({ check: 'FILE_SIZE', status: 'OK' });
        }
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        checks.push({ check: 'FILE_SIZE', status: 'ERROR', message: msg });
        if (overallState === 'HEALTHY') overallState = 'DEGRADED';
      }
      if (deepVerify) {
        try {
          const hash = this.computeFileHash(filePath);
          if (hash !== asset.hashSha256) {
            checks.push({
              check: 'FILE_HASH',
              status: 'ERROR',
              message: 'Hash mismatch - file may be corrupted',
            });
            overallState = 'CORRUPT';
          } else {
            checks.push({ check: 'FILE_HASH', status: 'OK' });
          }
        } catch (error: unknown) {
          const msg = error instanceof Error ? error.message : String(error);
          checks.push({ check: 'FILE_HASH', status: 'ERROR', message: msg });
          if (overallState === 'HEALTHY') overallState = 'DEGRADED';
        }
      }
    }
    if (asset.currentVersionId) {
      checks.push({ check: 'VERSION_CONSISTENCY', status: 'OK', message: 'Has current version' });
    } else {
      checks.push({
        check: 'VERSION_CONSISTENCY',
        status: 'WARN',
        message: 'No current version',
      });
      if (overallState === 'HEALTHY') overallState = 'DEGRADED';
    }
    const refCount = this.assetRepo.countActiveReferences(assetId);
    checks.push({
      check: 'REFERENCE_INTEGRITY',
      status: 'OK',
      message: `${refCount} active reference(s)`,
    });
    if (asset.healthState !== overallState) {
      try {
        this.assetRepo.update(assetId, { healthState: overallState });
      } catch {
        this.logger?.warn('Failed to update asset health state', { assetId, overallState });
      }
    }
    return {
      assetId,
      healthState: overallState,
      checks,
    };
  }
  private computeFileHash(filePath: string): string {
    const descriptor = openSync(filePath, 'r');
    try {
      const buffer = Buffer.allocUnsafe(128 * 1024);
      const hash = createHash('sha256');
      let count;
      while ((count = readSync(descriptor, buffer, 0, buffer.length, null)) > 0) {
        hash.update(buffer.subarray(0, count));
      }
      return hash.digest('hex');
    } finally {
      closeSync(descriptor);
    }
  }
}
