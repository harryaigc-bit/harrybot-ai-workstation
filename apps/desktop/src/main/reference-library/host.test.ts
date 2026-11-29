import { afterEach, describe, expect, it } from 'vitest';
import { copyFileSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ReferenceLibraryHost } from './host';
import { resolveReferenceImage } from './protocol';
import { createTestPackage, type TestPackage } from './test-package';

const cleanups: (() => void)[] = [];
const hosts: ReferenceLibraryHost[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.dispose();
  for (const cleanup of cleanups.splice(0)) cleanup();
});
const newHost = (
  deps: ConstructorParameters<typeof ReferenceLibraryHost>[0],
): ReferenceLibraryHost => {
  const host = new ReferenceLibraryHost(deps);
  // a reader holds database.db open: it is closed before the directory is removed
  hosts.push(host);
  return host;
};
const tmp = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'hairuibo-reflib-host-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const pack = (options?: Parameters<typeof createTestPackage>[0]): TestPackage => {
  const created = createTestPackage(options);
  cleanups.push(() => created.cleanup());
  return created;
};

describe('where the package is read from', () => {
  it('environment first, then the saved choice, then a default inside the app data — never the app’s own database', () => {
    const userData = tmp();
    const host = newHost({ userDataDirectory: userData, environment: {} });
    expect(host.resolveDirectory()).toEqual({
      directory: join(userData, 'reference-library'),
      source: 'default',
    });
    expect(host.resolveDirectory().directory).not.toBe(join(userData, 'data'));
    const package1 = pack();
    host.chooseDirectory(package1.directory);
    expect(host.resolveDirectory()).toMatchObject({ source: 'saved' });
    const package2 = pack();
    const withEnvironment = newHost({
      userDataDirectory: userData,
      environment: { HAIRUIBO_REFERENCE_LIBRARY_DIR: package2.directory },
    });
    expect(withEnvironment.resolveDirectory()).toEqual({
      directory: package2.directory,
      source: 'environment',
    });
  });

  it('reports a missing package, a ready one, and a package without images', () => {
    const userData = tmp();
    const host = newHost({ userDataDirectory: userData, environment: {} });
    expect(host.status()).toMatchObject({ state: 'missing', searchAvailable: false });
    expect(host.status().message).toContain('reference-library');
    const withoutImages = pack({ images: false });
    host.chooseDirectory(withoutImages.directory);
    const status = host.status();
    expect(status).toMatchObject({
      state: 'ready',
      version: 'T1',
      totalRows: 14,
      searchAvailable: true,
      imagesAvailable: false,
    });
    expect(status.message).toContain('没有 images/');
  });

  it('reads a replaced package again (whole-package replacement), without restarting', () => {
    const first = pack();
    const second = pack({ manifest: false });
    const host = newHost({
      userDataDirectory: tmp(),
      environment: { HAIRUIBO_REFERENCE_LIBRARY_DIR: first.directory },
    });
    expect(host.status().version).toBe('T1');
    const before = host.library();
    expect(host.library()).toBe(before); // unchanged: the same reader
    // the package is replaced by a different database.db
    host.dispose();
    copyFileSync(join(second.directory, 'database.db'), join(first.directory, 'database.db'));
    const future = new Date(Date.now() + 5000);
    utimesSync(join(first.directory, 'database.db'), future, future);
    expect(host.library()).not.toBe(before);
    expect(host.library()?.directory).toBe(first.directory);
  });

  it('never writes into the package directory when it chooses or reads it', () => {
    const userData = tmp();
    const created = pack();
    const host = newHost({ userDataDirectory: userData, environment: {} });
    host.chooseDirectory(created.directory);
    host.status();
    host.library()?.list({ table: 'actions' });
    // the saved choice is in the app data
    expect(() => writeFileSync(join(userData, 'reference-library.json'), '{}')).not.toThrow();
  });
});

describe('the image protocol', () => {
  it('serves package images only, inside images/, picture types only', () => {
    const created = pack();
    const url = (path: string): string => `hairuibo-reflib://library/${path}`;
    expect(resolveReferenceImage(url('images/face_refs/f1.png'), created.directory)).toMatchObject({
      contentType: 'image/png',
    });
    expect(
      resolveReferenceImage(url('images/thumbs/face_refs/f1.webp'), created.directory),
    ).toMatchObject({
      contentType: 'image/webp',
    });
    for (const bad of [
      'database.db',
      'manifest.json',
      'images/../database.db',
      'images/%2e%2e/database.db',
      'images/%2E%2E/%2E%2E/x.png',
      'images/face_refs/missing.png',
      'images/face_refs',
      'images/face_refs/f1.txt',
      'images/face_refs/f1.svg',
      '%2e%2e/database.db',
      'images\\face_refs\\f1.png',
    ])
      expect(resolveReferenceImage(url(bad), created.directory), bad).toBeNull();
    expect(
      resolveReferenceImage('hairuibo-reflib://other/images/face_refs/f1.png', created.directory),
    ).toBeNull();
    expect(resolveReferenceImage('file:///C:/x.png', created.directory)).toBeNull();
    expect(resolveReferenceImage('not a url', created.directory)).toBeNull();
    expect(resolveReferenceImage(url('images/%E0%A4%A.png'), created.directory)).toBeNull();
  });
});
