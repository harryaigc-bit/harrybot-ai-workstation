import { afterEach, expect, it, vi } from 'vitest';
import { mkdtemp, readdir, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import AdmZip from 'adm-zip';
vi.mock('./reference-library', () => ({
  IMAGES_DIRECTORY: 'images',
  ReferenceLibraryError: class extends Error { constructor(_code: string, message: string) { super(message); } },
  ReferenceLibrary: { open: () => ({ manifest: { version: '1.0.0' }, verify: async () => ({ ok: true }), close() {} }) },
}));
import { installReferenceLibrary } from './download';
import type { ReferenceLibraryHost } from './host';
const roots: string[] = [];
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }); });
async function fixture(existing = false) {
  const root = await mkdtemp(join(tmpdir(), 'reference-rollback-')); roots.push(root);
  if (existing) await mkdir(join(root, 'reference-library-v1.0.0'));
  const zip = new AdmZip(); zip.addFile('database.db', Buffer.from('db')); zip.addFile('manifest.json', Buffer.from('{}'));
  const bytes = zip.toBuffer(); const hash = createHash('sha256').update(bytes).digest('hex');
  const request = vi.fn(async (url: string) => {
    if (url.endsWith('/git/ref/heads/main')) return Response.json({ object: { sha: 'a'.repeat(40) } });
    if (url.includes('/contents/')) return Response.json([{ type: 'dir', name: 'v1.0.0' }]);
    if (url.endsWith('SHA256SUMS.txt')) return new Response(`${hash} reference-library-v1.0.0-database.zip`);
    return new Response(bytes);
  }) as unknown as typeof fetch;
  const host = { defaultDirectory: join(root, 'reference-library'), status: () => ({ state: 'missing', directory: join(root, 'reference-library'), directorySource: 'default' }), chooseDirectory: () => { throw new Error('disk failure'); } } as unknown as ReferenceLibraryHost;
  return { root, request, host };
}
it('removes a newly renamed version when activation fails', async () => {
  const f = await fixture(); await expect(installReferenceLibrary(f.host, f.request)).rejects.toThrow();
  expect(await readdir(f.root)).toEqual([]);
});
it('preserves a pre-existing version when activation fails', async () => {
  const f = await fixture(true); await expect(installReferenceLibrary(f.host, f.request)).rejects.toThrow();
  expect(await readdir(f.root)).toEqual(['reference-library-v1.0.0']);
});
