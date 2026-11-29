import type Database from 'better-sqlite3';
import { Buffer } from 'node:buffer';
import { AssetRepository, AssetVersionRepository } from '@hairuibo/asset-core';
import { createHash } from 'node:crypto';
import { closeSync, openSync, readSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';

function gap(): never {
  throw new HairuiboError(
    PORTFOLIO_ERROR_CODES.PORTFOLIO_SOURCE_GAP,
    'Video asset Version or local file is unavailable.',
  );
}
/** Resolve the exact asset Version, never silently substitute the latest version or another file. */
export function readPortfolioVideoSource(
  db: Database.Database,
  root: string,
  projectId: string,
  assetId: string,
  versionId: string,
): { durationSeconds: number; fingerprint: string } {
  const asset = new AssetRepository(db).findByIdAndProject(assetId, projectId);
  const version = new AssetVersionRepository(db).findById(versionId);
  if (
    !asset ||
    asset.lifecycleState !== 'ACTIVE' ||
    asset.deletedAt ||
    asset.type !== 'VIDEO' ||
    !version ||
    version.assetId !== asset.id ||
    !version.mimeType.startsWith('video/') ||
    !version.durationMs ||
    !Number.isFinite(version.durationMs) ||
    version.durationMs <= 0
  )
    gap();
  try {
    const realRoot = realpathSync(root);
    const file = realpathSync(resolve(realRoot, version.storagePath));
    const local = relative(realRoot, file);
    if (!local || local === '..' || local.startsWith('..' + sep) || isAbsolute(local)) gap();
    const stat = statSync(file);
    if (!stat.isFile() || stat.size !== version.sizeBytes) gap();
    const hash = createHash('sha256');
    const chunk = Buffer.allocUnsafe(1024 * 1024);
    const fd = openSync(file, 'r');
    try {
      let count: number;
      while ((count = readSync(fd, chunk, 0, chunk.length, null)) > 0)
        hash.update(chunk.subarray(0, count));
    } finally {
      closeSync(fd);
    }
    if (hash.digest('hex') !== version.hashSha256) gap();
  } catch (error) {
    if (error instanceof HairuiboError) throw error;
    gap();
  }
  return { durationSeconds: version.durationMs / 1000, fingerprint: version.hashSha256 };
}
