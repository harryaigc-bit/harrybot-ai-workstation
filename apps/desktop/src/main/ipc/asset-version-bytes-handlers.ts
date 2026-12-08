import {
  AssetVersionContentService,
  AssetVersionReadBudget,
  assetVersionBytesSessionExpired,
  type AssetVersionContentReader,
  type AssetVersionReadLimits,
} from '@hairuibo/asset-core';
import type { AssetContentFileSystem } from '@hairuibo/database';
import {
  ASSET_VERSION_BYTES_CHANNELS as C,
  type AssetVersionBytesReadResponse,
} from '@hairuibo/ipc-contracts';
import { id } from './request-schema';
import {
  createProjectScopedRegistrar,
  defaultProjectScopedDeps,
  type ProjectScopedDeps,
} from './project-scoped-ipc';
import { registerProjectCloseHook } from './project-close-hooks';
export interface AssetVersionBytesHandlerOptions {
  readonly budget?: AssetVersionReadBudget;
  readonly contentReader?: AssetVersionContentReader;
  readonly fileSystem?: AssetContentFileSystem;
  readonly limits?: AssetVersionReadLimits;
  readonly sessionCheckIntervalMs?: number;
}
const DEFAULT_SESSION_CHECK_MS = 20;
export function registerAssetVersionBytesHandlers(
  deps: ProjectScopedDeps = defaultProjectScopedDeps(),
  options: AssetVersionBytesHandlerOptions = {},
): () => void {
  const registrar = createProjectScopedRegistrar(deps);
  const budget = options.budget ?? new AssetVersionReadBudget();
  const inFlight = new Set<AbortController>();
  const checkEveryMs = options.sessionCheckIntervalMs ?? DEFAULT_SESSION_CHECK_MS;
  registrar.handle<{ assetId: string; assetVersionId: string }, AssetVersionBytesReadResponse>(
    C.READ,
    { required: { assetId: id, assetVersionId: id } },
    { write: false },
    async ({ request, db, project }) => {
      const sessionIsCurrent = (): boolean =>
        deps.getActiveProject()?.sessionId === project.sessionId;
      const service = new AssetVersionContentService(db, {
        projectRoot: project.projectRoot,
        budget,
        ...(options.contentReader !== undefined ? { contentReader: options.contentReader } : {}),
        ...(options.fileSystem !== undefined ? { fileSystem: options.fileSystem } : {}),
        ...(options.limits !== undefined ? { limits: options.limits } : {}),
      });
      const controller = new AbortController();
      inFlight.add(controller);
      const abortIfStale = (): void => {
        if (!sessionIsCurrent()) controller.abort(assetVersionBytesSessionExpired());
      };
      const watchdog = setInterval(abortIfStale, checkEveryMs);
      watchdog.unref();
      try {
        const result = await service.readExactVersion(
          {
            projectId: request.projectId,
            assetId: request.assetId,
            assetVersionId: request.assetVersionId,
          },
          { signal: controller.signal },
        );
        if (!sessionIsCurrent()) throw assetVersionBytesSessionExpired();
        return {
          assetId: result.assetId,
          assetVersionId: result.assetVersionId,
          mimeType: result.mimeType,
          sizeBytes: result.sizeBytes,
          hashSha256: result.hashSha256,
          bytes: result.bytes,
        };
      } catch (error) {
        if (!sessionIsCurrent()) throw assetVersionBytesSessionExpired();
        throw error;
      } finally {
        clearInterval(watchdog);
        inFlight.delete(controller);
      }
    },
  );
  const unsubscribeClose = registerProjectCloseHook(() => {
    for (const controller of inFlight) controller.abort(assetVersionBytesSessionExpired());
  });
  return () => {
    unsubscribeClose();
    for (const controller of inFlight) controller.abort(assetVersionBytesSessionExpired());
    registrar.dispose();
  };
}
