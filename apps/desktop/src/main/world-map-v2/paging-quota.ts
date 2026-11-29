import { readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  assertDirectory,
  isMissing,
} from '../../../../../packages/database/src/world-map-v2/draft-page-files';
import type { DraftPageScope } from '../../../../../packages/database/src/world-map-v2/draft-page-types';

/** Persisted draft count bounds disk use across application restarts: 8 ×64 MiB. */
export async function assertPagingQuota(root: string, scope: DraftPageScope): Promise<void> {
  const target = resolve(
    root,
    scope.projectId,
    scope.worldMapId,
    scope.documentId,
    scope.sessionEpoch,
  );
  const roots = new Set<string>();
  let directories = 0;
  async function walk(directory: string, depth: number): Promise<void> {
    if (++directories > 33) throw new Error('PAGING_DIRECTORY_QUOTA');
    await assertDirectory(directory);
    if (depth === 4) {
      roots.add(directory);
      return;
    }
    const entries = await readdir(directory, { withFileTypes: true });
    if (entries.length > 8) throw new Error('PAGING_PERSISTED_SESSION_QUOTA');
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink() || !/^[a-f0-9-]{36}$/i.test(entry.name))
        throw new Error('UNSAFE_PAGING_ROOT');
      await walk(join(directory, entry.name), depth + 1);
    }
  }
  try {
    await walk(resolve(root), 0);
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  if (!roots.has(target) && roots.size >= 8) throw new Error('PAGING_PERSISTED_SESSION_QUOTA');
}
