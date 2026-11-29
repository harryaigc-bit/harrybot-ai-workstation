/**
 * Direct entry (M14 startup correction): when the application starts with no project open, reopen
 * the workspace that was used last, through the ordinary project channels (so the main process
 * still validates, opens and registers it, and the renderer never sees a path).
 *
 * Which workspace was last is the project registry's own order (most recently used first). A damaged or
 * unavailable last workspace must not lock the user out of the workstation: the next works of the registry
 * are tried in order and the first one that really opens is used — never silently: the works that were skipped
 * are returned with their real reasons, so the shell says which work could not be opened and which one is
 * open instead. Nothing is claimed as restored unless the service confirmed it, nothing is deleted or
 * rewritten, and when no work opens at all the answer is a recovery state with the real reason.
 */
import type { ProjectEntrySummary } from '@hairuibo/ipc-contracts';
import { describeIpcError } from './ipc-error';
import type { LastWorkspace } from './shell-preferences';

export interface RestoreApi {
  listProjects(request: { limit: number }): Promise<{ projects: readonly ProjectEntrySummary[] }>;
  openProjectById(request: { projectId: string; readOnly?: boolean }): Promise<unknown>;
}

export interface Recovery {
  /** The workspace that could not be restored (null when no workspace exists at all). */
  readonly name: string | null;
  readonly message: string;
  /** True when the registry lists no workspace at all. */
  readonly empty: boolean;
}

/** A work that was tried at start-up and could not be opened, with the real reason. */
export interface SkippedWork {
  readonly name: string | null;
  readonly message: string;
}

export type RestoreOutcome =
  | {
      readonly kind: 'restored';
      readonly projectId: string;
      readonly readOnly: boolean;
      /** Works tried before this one (newest first) that could not be opened. */
      readonly skipped: readonly SkippedWork[];
    }
  | { readonly kind: 'already-open' }
  | { readonly kind: 'recovery'; readonly recovery: Recovery };

/** How many works are tried at most (a failure of the whole database layer would fail them all alike). */
const MAX_CANDIDATES = 5;

export async function restoreWorkspace(
  api: RestoreApi,
  remembered: LastWorkspace | null,
): Promise<RestoreOutcome> {
  let entries: readonly ProjectEntrySummary[];
  try {
    entries = (await api.listProjects({ limit: 200 })).projects;
  } catch (error) {
    return {
      kind: 'recovery',
      recovery: { name: null, message: describeIpcError(error), empty: false },
    };
  }
  const last = entries[0];
  if (!last) {
    return {
      kind: 'recovery',
      recovery: {
        name: null,
        message: '没有找到可用的工作区。首次启动时默认工作区未能创建，请重新启动应用。',
        empty: true,
      },
    };
  }
  if (last.isCurrent) return { kind: 'already-open' };
  const skipped: SkippedWork[] = [];
  for (const entry of entries.slice(0, MAX_CANDIDATES)) {
    if (entry.isCurrent) return { kind: 'already-open' };
    if (entry.availability !== 'AVAILABLE') {
      skipped.push({
        name: entry.name,
        message: entry.availabilityMessage ?? '无法读取这个工作区的数据。',
      });
      continue;
    }
    const readOnly = remembered?.projectId === entry.projectId && remembered.readOnly;
    try {
      await api.openProjectById({ projectId: entry.projectId, readOnly });
      return { kind: 'restored', projectId: entry.projectId, readOnly, skipped };
    } catch (error) {
      const message = describeIpcError(error);
      skipped.push({ name: entry.name, message });
      // the same answer for two works in a row is a failure of the database layer, not of one work
      if (skipped.length >= 2 && skipped[skipped.length - 2]?.message === message) break;
    }
  }
  const first = skipped[0];
  return {
    kind: 'recovery',
    recovery: {
      name: last.name,
      message: first?.message ?? '无法读取这个工作区的数据。',
      empty: false,
    },
  };
}
