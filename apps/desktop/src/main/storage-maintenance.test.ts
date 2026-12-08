import { afterEach, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { measurePath } from './storage-maintenance';
const roots: string[] = [];
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }); });
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'storage-budget-')); roots.push(root);
  await mkdir(join(root, 'nested'));
  await Promise.all(Array.from({ length: 8 }, (_, n) => writeFile(join(root, `${n}.txt`), 'data')));
  await writeFile(join(root, 'nested', 'deep.txt'), 'deep');
  return root;
}
it('stops at the entry budget and marks partial results', async () => {
  const result = await measurePath(await fixture(), { maxEntries: 3 });
  expect(result.fileCount).toBeLessThanOrEqual(3); expect(result.incomplete).toBe(true);
});
it('stops at the depth budget and marks partial results', async () => {
  expect(await measurePath(await fixture(), { maxDepth: 0 })).toMatchObject({ fileCount: 8, incomplete: true });
});
it('stops at the time budget', async () => {
  expect(await measurePath(await fixture(), { maxDurationMs: 0 })).toMatchObject({ fileCount: 0, incomplete: true });
});
it('counts a complete small directory', async () => {
  expect(await measurePath(await fixture())).toMatchObject({ fileCount: 9, sizeBytes: 36, incomplete: false });
});
