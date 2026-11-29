/**
 * Exact AssetVersion byte retrieval IPC handler — Pre-M14 CR-01.
 *
 * One read-only channel (ASSET_VERSION_BYTES_CHANNELS.READ). Sender, open-Project and
 * project-id checks plus the exact request schema (projectId + assetId + assetVersionId, any
 * other field refused) come from the shared project-scoped registrar. A read-only Project may
 * call it.
 *
 * Session binding: the request is tied to the project SESSION that was open when it arrived.
 * If that session ends while the read runs — the project is closed, or another project/session
 * becomes current — the read is aborted between chunks and, whatever happened, the result is
 * discarded and ASSET_VERSION_BYTES_SESSION_EXPIRED is returned instead. The session is
 * re-checked right before the bytes are handed back.
 *
 * Limits (64 MiB per file, 2 concurrent reads, 128 MiB in flight) live in asset-core and are
 * shared by every request of this registration; the request cannot carry or raise them.
 */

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
  /** Shared read budget (default: a new one per registration). */
  readonly budget?: AssetVersionReadBudget;
  /** Content reader (tests); default: the project-root-bounded StoragePath reader. */
  readonly contentReader?: AssetVersionContentReader;
  /** File-system seam of the default reader (tests inject races). */
  readonly fileSystem?: AssetContentFileSystem;
  /** Lowered limits (tests only; production wiring never passes this). */
  readonly limits?: AssetVersionReadLimits;
  /** How often a pending read re-checks its project session (ms). */
  readonly sessionCheckIntervalMs?: number;
}

const DEFAULT_SESSION_CHECK_MS = 20;

/** Register the retrieval channel. Returns a disposer (tests, shutdown). */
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
        // Revalidate the session identity before delivering an asynchronous result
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
        // A stale session wins over any other failure: nothing about the project leaks
        if (!sessionIsCurrent()) throw assetVersionBytesSessionExpired();
        throw error;
      } finally {
        clearInterval(watchdog);
        inFlight.delete(controller);
      }
    },
  );

  // Closing the project aborts pending reads at once (the watchdog covers switching).
  const unsubscribeClose = registerProjectCloseHook(() => {
    for (const controller of inFlight) controller.abort(assetVersionBytesSessionExpired());
  });

  return () => {
    unsubscribeClose();
    for (const controller of inFlight) controller.abort(assetVersionBytesSessionExpired());
    registrar.dispose();
  };
}
