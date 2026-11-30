import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { checkReferenceLibraryUpdate, installReferenceLibrary } from './download';
import { ReferenceLibraryHost } from './host';
import { createTestPackage } from './test-package';

let directory: string;
let host: ReferenceLibraryHost;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'reflib-download-test-'));
  host = new ReferenceLibraryHost({ userDataDirectory: directory, environment: {} });
});

afterEach(() => {
  host.dispose();
  rmSync(directory, { recursive: true, force: true });
});

it('rejects incomplete data without setting the reference-library directory', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('short response'));
  await expect(installReferenceLibrary(host, fetcher)).rejects.toThrow('校验失败');
  expect(host.status().state).toBe('missing');
  expect(existsSync(join(directory, 'reference-library.json'))).toBe(false);
  expect(existsSync(join(directory, 'reference-library-v9.0.0'))).toBe(false);
});

it('installs the verified snapshot without writing into another reference-library folder', async () => {
  const archive = new URL(
    '../../../../../data/reference-library/v9.0.0/reference-library-v9.0.0-database.zip',
    import.meta.url,
  );
  const images = join(host.defaultDirectory, 'images');
  mkdirSync(images, { recursive: true });
  const preserved = join(images, 'example.txt');
  writeFileSync(preserved, 'existing asset');
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(Uint8Array.from(readFileSync(archive))));
  await expect(installReferenceLibrary(host, fetcher)).resolves.toMatchObject({
    state: 'ready',
    version: '9.0.0',
    directory: join(directory, 'reference-library-v9.0.0'),
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
  await expect(installReferenceLibrary(host, fetcher)).resolves.toMatchObject({ state: 'ready' });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(readFileSync(preserved, 'utf8')).toBe('existing asset');
});

it('updates a ready older library and keeps its database and images', async () => {
  const old = createTestPackage();
  try {
    const manifest = join(old.directory, 'manifest.json');
    const data = JSON.parse(readFileSync(manifest, 'utf8'));
    writeFileSync(manifest, JSON.stringify({ ...data, version: '8.0.0' }));
    host.chooseDirectory(old.directory);
    const image = join(old.directory, 'images', 'face_refs', 'f1.png');
    const imageBytes = readFileSync(image);
    const sha = '0'.repeat(40);
    const archive = readFileSync(
      new URL(
        '../../../../../data/reference-library/v9.0.0/reference-library-v9.0.0-database.zip',
        import.meta.url,
      ),
    );
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ object: { sha } }))
      .mockResolvedValueOnce(
        Response.json([
          { type: 'dir', name: 'v9.0.0' },
          { type: 'dir', name: 'v8.0.0' },
        ]),
      )
      .mockResolvedValueOnce(
        new Response(
          'fa98fffa026c41c36b3f62b6e355a6fceb7da1ff9c4f6e6990f41a05e5a1090c  reference-library-v9.0.0-database.zip',
        ),
      )
      .mockResolvedValueOnce(new Response(Uint8Array.from(archive)));
    const update = await checkReferenceLibraryUpdate(host.status(), fetcher);
    expect(update).toMatchObject({ version: '9.0.0' });
    const result = await installReferenceLibrary(host, fetcher, update!);
    expect(result).toMatchObject({ version: '9.0.0', imagesAvailable: true });
    expect(readFileSync(join(result.directory, 'images', 'face_refs', 'f1.png'))).toEqual(
      imageBytes,
    );
    expect(readFileSync(image)).toEqual(imageBytes);
    expect(existsSync(join(old.directory, 'database.db'))).toBe(true);
  } finally {
    host.dispose();
    old.cleanup();
  }
});
