import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { FACS_KNOWLEDGE_ERROR_CODES as E } from '@hairuibo/error-codes';
import { createDirectoryPackSource } from '../directory-pack-source';
import { KnowledgePackLoader } from '../knowledge-pack-loader';
import { createMemoryPackSource } from '../pack-file-source';
import type { PackFileSource } from '../pack-file-source';
import { asRecord, createFixtureBundle } from '../test-helpers/fixture-bundle';

type Doc = Record<string, unknown>;
const memory = (files: Map<string, Uint8Array>): PackFileSource =>
  createMemoryPackSource(asRecord(files));

// Ignored by .gitignore (".tmp/"); removed after the run.
const TMP_ROOT = fileURLToPath(new URL('../../.tmp/loader-tests/', import.meta.url));
afterAll(() => rmSync(TMP_ROOT, { recursive: true, force: true }));

describe('KnowledgePackLoader — lifecycle, atomicity, LKG', () => {
  it('OPTIONAL_MODULE_MISSING → DEGRADED; required knowledge still available', () => {
    const bundle = createFixtureBundle({ omitModules: ['f02-reference'] });
    const loader = new KnowledgePackLoader({ trustedSourcePacks: bundle.trusted });
    const result = loader.load(memory(bundle.files));
    expect(result).toMatchObject({ ok: true, state: 'DEGRADED' });
    expect(loader.getStatus().degradedModules.map((module) => module.moduleId)).toEqual([
      'f02-reference',
    ]);
    const modules = loader.getLoadedPack()?.modules ?? {};
    expect(modules['expression']).toBeDefined();
    expect(modules['performance']).toBeDefined();
    expect(modules['f02-reference']).toBeUndefined();
  });

  it('invalid optional module is excluded (DEGRADED), never partially loaded', () => {
    const bundle = createFixtureBundle({
      mutate: (docs) => {
        const conflicts = docs['f02-reference/f02-conflicts.json']?.['conflicts'] as Doc[];
        (conflicts[0] as Doc)['adjudicated'] = true;
      },
    });
    const loader = new KnowledgePackLoader({ trustedSourcePacks: bundle.trusted });
    expect(loader.load(memory(bundle.files))).toMatchObject({ ok: true, state: 'DEGRADED' });
    const degraded = loader.getStatus().degradedModules[0];
    expect(degraded?.errorCode).toBe(E.KNOWLEDGE_PACK_POLICY_VIOLATION);
    expect(loader.getLoadedPack()?.modules['f02-reference']).toBeUndefined();
  });

  it('FIRST_LOAD_FAILURE → ERROR with no fabricated fallback', () => {
    const bundle = createFixtureBundle({
      mutate: (docs) => {
        (docs['provenance/license-filter-policy.json'] as Doc)['productionReady'] = true;
      },
    });
    const loader = new KnowledgePackLoader({ trustedSourcePacks: bundle.trusted });
    const result = loader.load(memory(bundle.files));
    expect(result).toMatchObject({ ok: false, state: 'ERROR', servingLastKnownGood: false });
    expect(loader.getLoadedPack()).toBeNull();
    expect(loader.getManifest()).toBeNull();
    expect(loader.getStatus()).toMatchObject({
      state: 'ERROR',
      active: null,
      servingLastKnownGood: false,
    });
  });

  it('atomic: a late required-module failure leaves no partial state', () => {
    // provenance is validated after facs-knowledge/anatomy/... have passed.
    const bundle = createFixtureBundle({
      mutate: (docs) => {
        delete (docs['provenance/source-registry.json'] as Doc)['sources'];
      },
    });
    const loader = new KnowledgePackLoader({ trustedSourcePacks: bundle.trusted });
    const result = loader.load(memory(bundle.files));
    expect(result.ok ? undefined : result.error.code).toBe(
      E.KNOWLEDGE_PACK_SCHEMA_VALIDATION_FAILED,
    );
    expect(loader.getLoadedPack()).toBeNull();
  });

  it('FAILED_UPDATE_PRESERVES_LKG: a bad update keeps the previous bundle active', () => {
    const good = createFixtureBundle({ contentVersion: '1.0.0' });
    const loader = new KnowledgePackLoader({ trustedSourcePacks: good.trusted });
    expect(loader.load(memory(good.files)).ok).toBe(true);
    const before = loader.getLoadedPack();

    const bad = new Map(good.files);
    bad.delete('performance/performance-model.json');
    const result = loader.reload(memory(bad));
    expect(result).toMatchObject({ ok: false, state: 'READY', servingLastKnownGood: true });
    expect(loader.getLoadedPack()).toBe(before);
    expect(loader.getStatus()).toMatchObject({
      state: 'READY',
      servingLastKnownGood: true,
      lastAttempt: { ok: false },
    });

    expect(loader.reload(memory(good.files)).ok).toBe(true);
    expect(loader.getStatus().servingLastKnownGood).toBe(false);
  });

  it('committed knowledge is deeply immutable', () => {
    const bundle = createFixtureBundle();
    const loader = new KnowledgePackLoader({ trustedSourcePacks: bundle.trusted });
    loader.load(memory(bundle.files));
    const anatomy = loader.getLoadedPack()?.modules['anatomy']?.[
      'anatomy/anatomy-safe.json'
    ] as Doc;
    expect(() => {
      (anatomy['profiles'] as Doc[]).push({});
    }).toThrow(TypeError);
  });

  it('no research fallback: only manifest-declared files are ever read', () => {
    const bundle = createFixtureBundle();
    const reads: string[] = [];
    const inner = memory(bundle.files);
    const spy: PackFileSource = {
      exists: (path) => {
        reads.push(path);
        return inner.exists(path);
      },
      readBytes: (path) => {
        reads.push(path);
        return inner.readBytes(path);
      },
    };
    const loader = new KnowledgePackLoader({ trustedSourcePacks: bundle.trusted });
    expect(loader.load(spy).ok).toBe(true);
    const declared = new Set([
      'RUNTIME_BUNDLE_MANIFEST.json',
      ...bundle.manifest.integrity.map((entry) => entry.path),
    ]);
    expect(reads.every((path) => declared.has(path))).toBe(true);
    expect(reads.some((path) => path.includes('research') || path.includes('..'))).toBe(false);
  });

  it('no absolute source path is exposed in results, status or errors', () => {
    const bundle = createFixtureBundle();
    const root = join(TMP_ROOT, 'bundle-abs-check');
    for (const [path, bytes] of bundle.files) {
      const target = join(root, ...path.split('/'));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, bytes);
    }
    const loader = new KnowledgePackLoader({ trustedSourcePacks: bundle.trusted });
    const ok = loader.load(createDirectoryPackSource(root));
    const missing = new KnowledgePackLoader({ trustedSourcePacks: bundle.trusted }).load(
      createDirectoryPackSource(join(root, 'nope')),
    );
    expect(ok.ok).toBe(true);
    expect(missing.ok).toBe(false);
    const serialized = JSON.stringify([ok, missing, loader.getStatus(), loader.getManifest()]);
    for (const needle of [root, root.replace(/\\/g, '/'), TMP_ROOT])
      expect(serialized.includes(needle)).toBe(false);
  });
});
