import { mkdir, mkdtemp } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { DraftPageDiskStore } from './draft-page-store';
import { DRAFT_PAGE_BYTES, type DraftPageScope, type DraftPageWrite } from './draft-page-types';

export const scope: DraftPageScope = {
  projectId: '00000000-0000-4000-8000-000000000001',
  worldMapId: '00000000-0000-4000-8000-000000000002',
  documentId: '00000000-0000-4000-8000-000000000003',
  sessionEpoch: '00000000-0000-4000-8000-000000000004',
};
export async function fixture(): Promise<{ root: string; store: DraftPageDiskStore }> {
  const directory = resolve('../../.tmp/safety/draft-pages');
  await mkdir(directory, { recursive: true });
  const root = await mkdtemp(join(directory, 'store-'));
  return { root, store: new DraftPageDiskStore(root, scope) };
}
export function page(value = 1, id = '0:0', expectedVersion: number | null = null): DraftPageWrite {
  return { id, bytes: new Uint8Array(DRAFT_PAGE_BYTES).fill(value), expectedVersion };
}
