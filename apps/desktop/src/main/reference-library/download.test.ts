import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import AdmZip from 'adm-zip';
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

const sha = '0'.repeat(40);
const filename = 'reference-library-v9.0.0-database.zip';

function createArchive() {
  const fixture = createTestPackage({ images: false });
  try {
    const archive = new AdmZip();
    const manifest = JSON.parse(readFileSync(join(fixture.directory, 'manifest.json'), 'utf8'));
    archive.addFile(
      'manifest.json',
      Buffer.from(JSON.stringify({ ...manifest, version: '9.0.0' })),
    );
    archive.addLocalFile(join(fixture.directory, 'database.db'));
    return archive.toBuffer();
  } finally {
    fixture.cleanup();
  }
}

function publishedResponses(archive: Buffer) {
  const digest = createHash('sha256').update(archive).digest('hex');
  return [
    Response.json({ object: { sha } }),
    Response.json([
      { type: 'dir', name: 'v9.0.0' },
      { type: 'dir', name: 'v8.0.0' },
    ]),
    new Response(digest + '  ' + filename),
  ] as const;
}

function mockPublication(archive: Buffer, download = new Response(Uint8Array.from(archive))) {
  const fetcher = vi.fn<typeof fetch>();
  for (const response of publishedResponses(archive)) fetcher.mockResolvedValueOnce(response);
  return fetcher.mockResolvedValueOnce(download);
}

function mockPause(fetcher = vi.fn<typeof fetch>()) {
  return fetcher.mockResolvedValueOnce(Response.json({ object: { sha } })).mockResolvedValueOnce(
    Response.json([
      { type: 'dir', name: 'v9.0.0' },
      { type: 'file', name: 'downloads-paused.txt' },
    ]),
  );
}

it('blocks a first-time download while public distribution is paused', async () => {
  const fetcher = mockPause();
  await expect(installReferenceLibrary(host, fetcher)).rejects.toThrow('公开下载已暂停');
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(host.status().state).toBe('missing');
  expect(existsSync(join(directory, 'reference-library.json'))).toBe(false);
});

it('rechecks availability before applying a previously checked update', async () => {
  const old = createTestPackage();
  try {
    const manifest = join(old.directory, 'manifest.json');
    const data = JSON.parse(readFileSync(manifest, 'utf8'));
    writeFileSync(manifest, JSON.stringify({ ...data, version: '8.0.0' }));
    host.chooseDirectory(old.directory);
    const fetcher = vi.fn<typeof fetch>();
    for (const response of publishedResponses(createArchive()))
      fetcher.mockResolvedValueOnce(response);
    const update = await checkReferenceLibraryUpdate(host.status(), fetcher);
    expect(update?.version).toBe('9.0.0');

    mockPause(fetcher);
    await expect(installReferenceLibrary(host, fetcher, update?.version)).rejects.toThrow(
      '公开下载已暂停',
    );
    expect(fetcher).toHaveBeenCalledTimes(5);
    expect(host.status()).toMatchObject({
      state: 'ready',
      version: '8.0.0',
      directory: old.directory,
    });
    expect(existsSync(join(directory, 'reference-library-v9.0.0'))).toBe(false);
  } finally {
    host.dispose();
    old.cleanup();
  }
});

it('rejects incomplete data without setting the reference-library directory', async () => {
  const fetcher = mockPublication(createArchive(), new Response('short response'));
  await expect(installReferenceLibrary(host, fetcher)).rejects.toThrow('校验失败');
  expect(host.status().state).toBe('missing');
  expect(existsSync(join(directory, 'reference-library.json'))).toBe(false);
  expect(existsSync(join(directory, 'reference-library-v9.0.0'))).toBe(false);
});

it('installs the verified snapshot without writing into another reference-library folder', async () => {
  const images = join(host.defaultDirectory, 'images');
  mkdirSync(images, { recursive: true });
  const preserved = join(images, 'example.txt');
  writeFileSync(preserved, 'existing asset');
  const fetcher = mockPublication(createArchive());
  await expect(installReferenceLibrary(host, fetcher)).resolves.toMatchObject({
    state: 'ready',
    version: '9.0.0',
    directory: join(directory, 'reference-library-v9.0.0'),
  });
  expect(fetcher).toHaveBeenCalledTimes(4);
  await expect(installReferenceLibrary(host, fetcher)).resolves.toMatchObject({ state: 'ready' });
  expect(fetcher).toHaveBeenCalledTimes(4);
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
    const result = await installReferenceLibrary(host, mockPublication(createArchive()), '9.0.0');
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
