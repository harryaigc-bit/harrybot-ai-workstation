import type { ProjectEntrySummary } from '@hairuibo/ipc-contracts';
import { describeIpcError } from './ipc-error';
import type { LastWorkspace } from './shell-preferences';
export interface RestoreApi {
  listProjects(request: { limit: number }): Promise<{ projects: readonly ProjectEntrySummary[] }>;
  openProjectById(request: { projectId: string; readOnly?: boolean }): Promise<unknown>;
}
export interface Recovery {
  readonly name: string | null;
  readonly message: string;
  readonly empty: boolean;
}
export interface SkippedWork {
  readonly name: string | null;
  readonly message: string;
}
export type RestoreOutcome =
  | {
      readonly kind: 'restored';
      readonly projectId: string;
      readonly readOnly: boolean;
      readonly skipped: readonly SkippedWork[];
    }
  | { readonly kind: 'already-open' }
  | { readonly kind: 'recovery'; readonly recovery: Recovery };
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
        message: '没有找到可用的本地数据。首次启动时本地数据库未能初始化，请重新启动应用。',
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
        message: entry.availabilityMessage ?? '无法读取本地数据。',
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
      if (skipped.length >= 2 && skipped[skipped.length - 2]?.message === message) break;
    }
  }
  const first = skipped[0];
  return {
    kind: 'recovery',
    recovery: {
      name: last.name,
      message: first?.message ?? '无法读取本地数据。',
      empty: false,
    },
  };
}
