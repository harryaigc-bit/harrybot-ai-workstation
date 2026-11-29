import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { FACS_KNOWLEDGE_ERROR_CODES as E, HairuiboError } from '@hairuibo/error-codes';
import { createDirectoryPackSource } from '../directory-pack-source';
import { assertSafeBundlePath, createMemoryPackSource } from '../pack-file-source';
import { buildRuntimeBundle } from '../runtime-bundle-builder';
import { createFixtureBundle } from '../test-helpers/fixture-bundle';

const TMP_ROOT = fileURLToPath(new URL('../../.tmp/source-tests/', import.meta.url));
afterAll(() => rmSync(TMP_ROOT, { recursive: true, force: true }));

function codeOf(action: () => unknown): string | undefined {
  try {
    action();
    return undefined;
  } catch (error) {
    return error instanceof HairuiboError ? error.code : 'NOT_HAIRUIBO_ERROR';
  }
}

describe('bundle path safety', () => {
  it.each([
    '../research-v005/01-standard-ontology.json',
    '/etc/passwd.json',
    'C:/pack/x.json',
    'a\\b.json',
    'anatomy/../x.json',
    'build_pack.py',
    'reports/field-accounting.md',
    'image.png',
    '',
  ])('rejects %j', (path) => {
    expect(codeOf(() => assertSafeBundlePath(path))).toBe(E.KNOWLEDGE_PACK_FILE_ACCESS_DENIED);
  });

  it('accepts normal relative data paths', () => {
    expect(codeOf(() => assertSafeBundlePath('anatomy/anatomy-safe.json'))).toBeUndefined();
    expect(codeOf(() => assertSafeBundlePath('SHA256SUMS.txt'))).toBeUndefined();
  });

  it('directory source cannot escape its root', () => {
    const root = join(TMP_ROOT, 'root');
    mkdirSync(root, { recursive: true });
    writeFileSync(join(TMP_ROOT, 'outside.json'), '{}');
    const source = createDirectoryPackSource(root);
    expect(codeOf(() => source.readBytes('../outside.json'))).toBe(
      E.KNOWLEDGE_PACK_FILE_ACCESS_DENIED,
    );
    expect(codeOf(() => source.readBytes('missing.json'))).toBe(E.KNOWLEDGE_PACK_NOT_FOUND);
  });

  it('memory source reports missing files with PACK_NOT_FOUND', () => {
    expect(codeOf(() => createMemoryPackSource({}).readBytes('x.json'))).toBe(
      E.KNOWLEDGE_PACK_NOT_FOUND,
    );
  });
});

describe('buildRuntimeBundle', () => {
  it('derives versions, identity, modules and integrity without touching sealed bytes', () => {
    const bundle = createFixtureBundle();
    const manifest = bundle.manifest;
    expect(manifest).toMatchObject({ formatVersion: 1, schemaVersion: 1, contentVersion: '1.0.0' });
    expect(manifest.sourcePack.id).toBe('PACK-FIXTURE');
    expect(manifest.sourcePack.manifestSha256).toBe(bundle.trusted[0]?.manifestSha256);
    expect(
      manifest.modules
        .filter((module) => module.required)
        .map((module) => module.id)
        .sort(),
    ).toEqual([
      'anatomy',
      'contracts',
      'expression',
      'facs-knowledge',
      'observation',
      'performance',
      'provenance',
    ]);
    expect(manifest.integrity.map((entry) => entry.path)).not.toContain(
      'RUNTIME_BUNDLE_MANIFEST.json',
    );
    expect(
      manifest.integrity.some((entry) => entry.path.endsWith('.md') || entry.path.endsWith('.py')),
    ).toBe(false);
  });

  it('refuses an untrusted or modified sealed pack', () => {
    const bundle = createFixtureBundle();
    const files = Object.fromEntries(bundle.files);
    expect(
      codeOf(() =>
        buildRuntimeBundle({
          sealedPack: createMemoryPackSource(files),
          formatVersion: 1,
          schemaVersion: 1,
          contentVersion: '1.0.0',
          generatedAt: 'x',
        }),
      ),
    ).toBe(E.KNOWLEDGE_PACK_SOURCE_IDENTITY_MISMATCH);
  });
});
