/**
 * Model Asset IPC Handler (F01 Head Preview)
 *
 * hairuibo:asset:read-model — Renderer submits only an Asset ID. Main resolves the Asset
 * inside the current project session (the same ProjectSessionService instance used by the
 * Project handlers), then reads the model through the contained file reader.
 */

import { app } from 'electron';
import { join } from 'node:path';
import { AssetService } from '@hairuibo/asset-core';
import { ASSET_CHANNELS, CF01_PRODUCTION_ASSET_ID } from '@hairuibo/ipc-contracts';
import { readProductionHead } from './production-head';
import type { AssetReadModelResponse } from '@hairuibo/ipc-contracts';
import type { ProjectSessionService } from '@hairuibo/project-core';
import { readModelFiles } from './model-asset-reader';
import { guardedIpcMain } from './legacy-ipc-boundary';

const ASSET_ID_PATTERN = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

function readAssetId(request: unknown): string | null {
  if (typeof request !== 'object' || request === null || !('assetId' in request)) {
    return null;
  }
  const { assetId } = request;
  return typeof assetId === 'string' && ASSET_ID_PATTERN.test(assetId) ? assetId : null;
}

/**
 * Resolve and read a model Asset of the current project.
 * Any lookup failure is reported as `missing-asset` without leaking paths or DB details.
 */
export async function readModelAsset(
  session: ProjectSessionService,
  request: unknown,
): Promise<AssetReadModelResponse> {
  if (
    typeof request === 'object' &&
    request !== null &&
    'assetId' in request &&
    request.assetId === CF01_PRODUCTION_ASSET_ID
  ) {
    return readProductionHead(join(app.getAppPath(), 'resources', 'facs-head'));
  }
  const assetId = readAssetId(request);
  if (assetId === null) {
    return { status: 'missing-asset' };
  }
  const context = session.getCurrentContext();
  if (!context) {
    return { status: 'missing-asset' };
  }
  let storagePath: string;
  try {
    // AssetService.get is scoped by projectId: assets of other projects are not found.
    const asset = new AssetService(session.getDb()).get(context.projectId, assetId);
    if (asset.lifecycleState !== 'ACTIVE' || asset.deletedAt !== null) {
      return { status: 'missing-asset' };
    }
    storagePath = asset.storagePath;
  } catch {
    return { status: 'missing-asset' };
  }
  const result = await readModelFiles(storagePath, context.projectRoot);
  // The project may have been closed or switched while files were being read.
  if (session.getCurrentContext()?.sessionId !== context.sessionId) {
    return { status: 'missing-asset' };
  }
  return result;
}

export function registerModelAssetHandler(session: ProjectSessionService): void {
  // G-01b: only the application's own window may ask, and a named project must be the open one.
  guardedIpcMain.handle(ASSET_CHANNELS.READ_MODEL, (_event, request: unknown) =>
    readModelAsset(session, request),
  );
}
