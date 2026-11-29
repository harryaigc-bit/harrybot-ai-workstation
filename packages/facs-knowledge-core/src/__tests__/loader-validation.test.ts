import { describe, expect, it } from 'vitest';
import { FACS_KNOWLEDGE_ERROR_CODES as E } from '@hairuibo/error-codes';
import { sha256Hex } from '../bundle.utils';
import { KnowledgePackLoader } from '../knowledge-pack-loader';
import { createMemoryPackSource } from '../pack-file-source';
import { asRecord, createFixtureBundle, editManifest } from '../test-helpers/fixture-bundle';
import type { FixtureBundle } from '../test-helpers/fixture-bundle';
import type { KnowledgePackLoadResult } from '../loader.types';

type Doc = Record<string, unknown>;

function loadFiles(
  bundle: FixtureBundle,
  files = bundle.files,
): { loader: KnowledgePackLoader; result: KnowledgePackLoadResult } {
  const loader = new KnowledgePackLoader({ trustedSourcePacks: bundle.trusted });
  return { loader, result: loader.load(createMemoryPackSource(asRecord(files))) };
}

function errorCodeOf(bundle: FixtureBundle, files = bundle.files): string | undefined {
  const { result } = loadFiles(bundle, files);
  return result.ok ? undefined : result.error.code;
}

describe('KnowledgePackLoader — validation', () => {
  it('VALID_PACK loads as READY with every module committed', () => {
    const bundle = createFixtureBundle();
    const { loader, result } = loadFiles(bundle);
    expect(result).toMatchObject({ ok: true, state: 'READY', degradedModules: [] });
    expect(loader.getStatus().state).toBe('READY');
    expect(Object.keys(loader.getLoadedPack()?.modules ?? {})).toHaveLength(10);
    expect(loader.getManifest()?.contentVersion).toBe('1.0.0');
  });

  it('MISSING_MANIFEST is rejected with PACK_NOT_FOUND', () => {
    const bundle = createFixtureBundle();
    const files = new Map(bundle.files);
    files.delete('RUNTIME_BUNDLE_MANIFEST.json');
    expect(errorCodeOf(bundle, files)).toBe(E.KNOWLEDGE_PACK_NOT_FOUND);
  });

  it('invalid manifest (bad JSON / bad shape) is rejected', () => {
    const bundle = createFixtureBundle();
    const notJson = new Map(bundle.files).set(
      'RUNTIME_BUNDLE_MANIFEST.json',
      new TextEncoder().encode('{nope'),
    );
    expect(errorCodeOf(bundle, notJson)).toBe(E.KNOWLEDGE_PACK_MANIFEST_INVALID);
    const badShape = editManifest(bundle.files, (manifest) => delete manifest['integrity']);
    expect(errorCodeOf(bundle, badShape)).toBe(E.KNOWLEDGE_PACK_MANIFEST_INVALID);
  });

  it('BAD_FORMAT_VERSION / BAD_SCHEMA_VERSION / bad content version are rejected', () => {
    expect(errorCodeOf(createFixtureBundle({ formatVersion: 2 }))).toBe(
      E.KNOWLEDGE_PACK_FORMAT_UNSUPPORTED,
    );
    expect(errorCodeOf(createFixtureBundle({ schemaVersion: 9 }))).toBe(
      E.KNOWLEDGE_PACK_SCHEMA_UNSUPPORTED,
    );
    expect(errorCodeOf(createFixtureBundle({ contentVersion: '2.0.0' }))).toBe(
      E.KNOWLEDGE_PACK_CONTENT_INCOMPATIBLE,
    );
    expect(errorCodeOf(createFixtureBundle({ contentVersion: '0.9.0' }))).toBe(
      E.KNOWLEDGE_PACK_CONTENT_INCOMPATIBLE,
    );
    expect(errorCodeOf(createFixtureBundle({ contentVersion: '1.0' }))).toBe(
      E.KNOWLEDGE_PACK_CONTENT_INCOMPATIBLE,
    );
    expect(loadFiles(createFixtureBundle({ contentVersion: '1.4.2' })).result.ok).toBe(true);
  });

  it('HASH_MISMATCH: a changed byte in a module file is rejected', () => {
    const bundle = createFixtureBundle();
    const path = 'anatomy/anatomy-safe.json';
    const bytes = new Uint8Array(bundle.files.get(path) ?? new Uint8Array());
    bytes[bytes.length - 1] = 0x20;
    expect(errorCodeOf(bundle, new Map(bundle.files).set(path, bytes))).toBe(
      E.KNOWLEDGE_PACK_HASH_MISMATCH,
    );
  });

  it('SCHEMA_INVALID: contract violation is rejected', () => {
    const bundle = createFixtureBundle({
      mutate: (docs) => {
        const seeds = docs['expression/expression-seeds.json']?.['seeds'] as Doc[];
        (seeds[0] as Doc)['notFACSOfficial'] = false;
      },
    });
    expect(errorCodeOf(bundle)).toBe(E.KNOWLEDGE_PACK_SCHEMA_VALIDATION_FAILED);
  });

  it('MISSING_REQUIRED_MODULE: undeclared or absent required module is rejected', () => {
    const bundle = createFixtureBundle();
    const undeclared = editManifest(bundle.files, (manifest) => {
      manifest['modules'] = (manifest['modules'] as Doc[]).filter(
        (module) => module['id'] !== 'anatomy',
      );
      manifest['integrity'] = (manifest['integrity'] as Doc[]).filter(
        (entry) => entry['path'] !== 'anatomy/anatomy-safe.json',
      );
    });
    expect(errorCodeOf(bundle, undeclared)).toBe(E.KNOWLEDGE_PACK_REQUIRED_MODULE_MISSING);
    const absent = new Map(bundle.files);
    absent.delete('expression/expression-seeds.json');
    expect(errorCodeOf(bundle, absent)).toBe(E.KNOWLEDGE_PACK_REQUIRED_MODULE_MISSING);
  });

  it('required flag and file list cannot be changed by the bundle', () => {
    const bundle = createFixtureBundle();
    const demoted = editManifest(bundle.files, (manifest) => {
      const anatomy = (manifest['modules'] as Doc[]).find(
        (module) => module['id'] === 'anatomy',
      ) as Doc;
      anatomy['required'] = false;
    });
    expect(errorCodeOf(bundle, demoted)).toBe(E.KNOWLEDGE_PACK_MANIFEST_INVALID);
  });

  it('SOURCE_IDENTITY_MISMATCH: untrusted pack, or file not matching the sealed hash', () => {
    const bundle = createFixtureBundle();
    const production = new KnowledgePackLoader(); // pins only the real sealed PACK-v001
    const result = production.load(createMemoryPackSource(asRecord(bundle.files)));
    expect(result.ok ? undefined : result.error.code).toBe(
      E.KNOWLEDGE_PACK_SOURCE_IDENTITY_MISMATCH,
    );

    const path = 'observation/observation-model.json';
    const forged = new TextEncoder().encode(
      '{"packVersion":"PACK-FIXTURE","fields":{},"ObservationInstance":{},"x":1}',
    );
    const reIntegrity = editManifest(new Map(bundle.files).set(path, forged), (manifest) => {
      const entry = (manifest['integrity'] as Doc[]).find((item) => item['path'] === path) as Doc;
      entry['sha256'] = sha256Hex(forged);
      entry['bytes'] = forged.byteLength;
    });
    expect(errorCodeOf(bundle, reIntegrity)).toBe(E.KNOWLEDGE_PACK_SOURCE_IDENTITY_MISMATCH);
  });

  it('policy: canonical escalation in a required module is rejected', () => {
    const bundle = createFixtureBundle({
      mutate: (docs) => {
        const profiles = docs['anatomy/anatomy-safe.json']?.['profiles'] as Doc[];
        (profiles[0] as Doc)['productionCanonical'] = true;
      },
    });
    expect(errorCodeOf(bundle)).toBe(E.KNOWLEDGE_PACK_POLICY_VIOLATION);
  });

  it('policy: research-only status in safe knowledge is rejected', () => {
    const bundle = createFixtureBundle({
      mutate: (docs) => {
        docs['contracts/facs-knowledge.schema.json'] = {
          $schema: 'https://json-schema.org/draft/2020-12/schema',
          type: 'object',
        };
        const fields = docs['facs-knowledge/facs-safe-knowledge.json']?.['fields'] as Doc[];
        (fields[0] as Doc)['status'] = 'RESEARCH_REFERENCE_ONLY';
      },
    });
    expect(errorCodeOf(bundle)).toBe(E.KNOWLEDGE_PACK_POLICY_VIOLATION);
  });
});
