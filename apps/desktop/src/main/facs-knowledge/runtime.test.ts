/**
 * FACS Knowledge Main runtime — lifecycle and composition tests.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { FACS_KNOWLEDGE_ERROR_CODES } from '@hairuibo/error-codes';
import {
  FACS_KNOWLEDGE_BUNDLE_DIR_ENV,
  resolveFacsKnowledgeBundleDirectory,
} from './pack-location';
import { FacsKnowledgeRuntime } from './runtime';
import type { FacsKnowledgeRuntimeDeps } from './runtime';
import { createFixturePack, createUserDb } from './test-support';
import type { UserDb } from './test-support';

const E = FACS_KNOWLEDGE_ERROR_CODES;

let userDb: UserDb | null = null;
afterEach(() => {
  userDb?.close();
  userDb = null;
});

function runtimeFor(
  pack: ReturnType<typeof createFixturePack>,
  extra: Partial<FacsKnowledgeRuntimeDeps> = {},
): { runtime: FacsKnowledgeRuntime; createPackSource: ReturnType<typeof vi.fn> } {
  const createPackSource = vi.fn(() => pack.source);
  const runtime = new FacsKnowledgeRuntime({
    createPackSource,
    getGlobalDb: () => Promise.reject(new Error('no db in this test')),
    createLoader: pack.createLoader,
    ...extra,
  });
  return { runtime, createPackSource };
}

describe('FacsKnowledgeRuntime lifecycle', () => {
  it('is UNINITIALIZED until first use, then initializes exactly once (lazy, shared attempt)', async () => {
    const { runtime, createPackSource } = runtimeFor(createFixturePack());
    expect(runtime.getState()).toBe('UNINITIALIZED');
    expect(createPackSource).not.toHaveBeenCalled();

    const first = runtime.ensureInitialized();
    expect(runtime.getState()).toBe('INITIALIZING');
    const [a, b, c] = await Promise.all([runtime.getSnapshot(), runtime.getSnapshot(), first]);
    expect(a.state).toBe('READY');
    expect(b.state).toBe('READY');
    expect(c).toBeUndefined();
    expect(createPackSource).toHaveBeenCalledTimes(1);
    expect(runtime.packLoadCount).toBe(1);
  });

  it('reuses the same validated snapshot across calls (no rescan / revalidation)', async () => {
    const { runtime, createPackSource } = runtimeFor(createFixturePack());
    const first = await runtime.getPackServices();
    const second = await runtime.getPackServices();
    await runtime.getSnapshot();
    await runtime.getResolver('SYSTEM');
    expect(second).toBe(first);
    expect(second.repository).toBe(first.repository);
    expect(createPackSource).toHaveBeenCalledTimes(1);
    expect(runtime.packLoadCount).toBe(1);
  });

  it('valid bundle => READY with active pack info and no degraded modules', async () => {
    const { runtime } = runtimeFor(createFixturePack());
    const snapshot = await runtime.getSnapshot();
    expect(snapshot.state).toBe('READY');
    expect(snapshot.loader?.active?.sourcePackId).toBe('PACK-FIXTURE');
    expect(snapshot.loader?.degradedModules).toEqual([]);
    expect(snapshot.availableDomains).toContain('expression');
    expect(snapshot.errorCode).toBeNull();
  });

  it('optional module missing => DEGRADED and still serves the rest', async () => {
    const { runtime } = runtimeFor(createFixturePack({ omitModules: ['runtime-reference'] }));
    const snapshot = await runtime.getSnapshot();
    expect(snapshot.state).toBe('DEGRADED');
    expect(snapshot.loader?.degradedModules.map((m) => m.moduleId)).toEqual(['runtime-reference']);
    expect(snapshot.availableDomains).not.toContain('runtime-reference');
    const services = await runtime.getPackServices();
    expect(services.systemExpressions.listBuiltInExpressions()).toHaveLength(3);
  });

  it('invalid bundle => ERROR with a FACSKNOWLEDGE code, sticky, and no services', async () => {
    const pack = createFixturePack();
    const { runtime } = runtimeFor(pack, {
      createPackSource: () => ({
        exists: () => false,
        readBytes: (): never => {
          throw new Error('disk unavailable');
        },
      }),
    });
    const snapshot = await runtime.getSnapshot();
    expect(snapshot.state).toBe('ERROR');
    expect(snapshot.errorCode).toMatch(/^HAIRUIBO_FACSKNOWLEDGE_E_\d{4}$/);
    await expect(runtime.getPackServices()).rejects.toMatchObject({
      code: E.KNOWLEDGE_REPOSITORY_NOT_READY,
    });
    // Sticky: a second call does not retry the load.
    await runtime.getSnapshot();
    expect(runtime.packLoadCount).toBe(1);
  });

  it('a tampered bundle (not the pinned sealed pack) is rejected', async () => {
    const pack = createFixturePack();
    const { runtime } = runtimeFor(pack, {
      // Default loader pins the real PACK-v001; a fixture pack must not pass it.
      createLoader: undefined,
    });
    const snapshot = await runtime.getSnapshot();
    expect(snapshot.state).toBe('ERROR');
  });
});

describe('FacsKnowledgeRuntime USER wiring', () => {
  it('wires the existing Global database once and reuses it while the handle is unchanged', async () => {
    userDb = await createUserDb();
    const db = userDb.db;
    const getGlobalDb = vi.fn(() => Promise.resolve(db));
    const { runtime } = runtimeFor(createFixturePack(), { getGlobalDb });

    const first = await runtime.getResolver('USER');
    const second = await runtime.getResolver('USER');
    expect(second).toBe(first);
    expect(getGlobalDb).toHaveBeenCalledTimes(2); // handle is re-read, services are not rebuilt
  });

  it('rebuilds USER services only when the Global handle is replaced', async () => {
    userDb = await createUserDb();
    const other = await createUserDb();
    try {
      let current = userDb.db;
      const { runtime } = runtimeFor(createFixturePack(), {
        getGlobalDb: () => Promise.resolve(current),
      });
      const first = await runtime.getResolver('USER');
      current = other.db;
      const second = await runtime.getResolver('USER');
      expect(second).not.toBe(first);
    } finally {
      other.close();
    }
  });

  it('SYSTEM resolution never touches the database', async () => {
    const getGlobalDb = vi.fn(() => Promise.reject(new Error('must not be called')));
    const { runtime } = runtimeFor(createFixturePack(), { getGlobalDb });
    const resolver = await runtime.getResolver('SYSTEM');
    expect(resolver.resolve({ expression: { scope: 'SYSTEM', id: 'EXP-C01' } }).expression.id).toBe(
      'EXP-C01',
    );
    expect(getGlobalDb).not.toHaveBeenCalled();
  });

  it('database failure makes USER unavailable without breaking SYSTEM', async () => {
    const { runtime } = runtimeFor(createFixturePack());
    await expect(runtime.getResolver('USER')).rejects.toMatchObject({
      code: E.KNOWLEDGE_DOMAIN_UNAVAILABLE,
    });
    await expect(runtime.getResolver('SYSTEM')).resolves.toBeDefined();
  });
});

describe('pack location is a Main decision (no path input anywhere)', () => {
  const base = { resourcesPath: '/res', appPath: '/app' };

  it('packaged builds always use the resources directory and ignore the environment', () => {
    const dir = resolveFacsKnowledgeBundleDirectory({
      ...base,
      isPackaged: true,
      env: { [FACS_KNOWLEDGE_BUNDLE_DIR_ENV]: '/evil' },
    });
    expect(dir.replaceAll('\\', '/')).toBe('/res/facs-knowledge/runtime-bundle');
  });

  it('packaged builds prefer primary resourcesPath even when fallback also exists', () => {
    const dir = resolveFacsKnowledgeBundleDirectory({
      ...base,
      isPackaged: true,
      env: { [FACS_KNOWLEDGE_BUNDLE_DIR_ENV]: '/evil' },
      pathExists: () => true,
    });
    expect(dir.replaceAll('\\', '/')).toBe('/res/facs-knowledge/runtime-bundle');
  });

  it('packaged builds fall back to appPath resources when primary manifest is missing and ignore env', () => {
    const dir = resolveFacsKnowledgeBundleDirectory({
      ...base,
      isPackaged: true,
      env: { [FACS_KNOWLEDGE_BUNDLE_DIR_ENV]: '/evil' },
      pathExists: (candidate) =>
        candidate.replaceAll('\\', '/') === '/app/resources/facs-knowledge/runtime-bundle/RUNTIME_BUNDLE_MANIFEST.json',
    });
    expect(dir.replaceAll('\\', '/')).toBe('/app/resources/facs-knowledge/runtime-bundle');
  });

  it('development honours the Main environment override, else app resources', () => {
    const override = resolveFacsKnowledgeBundleDirectory({
      ...base,
      isPackaged: false,
      env: { [FACS_KNOWLEDGE_BUNDLE_DIR_ENV]: '/dev/bundle' },
    });
    expect(override).toBe('/dev/bundle');
    const fallback = resolveFacsKnowledgeBundleDirectory({ ...base, isPackaged: false, env: {} });
    expect(fallback.replaceAll('\\', '/')).toBe('/app/resources/facs-knowledge/runtime-bundle');
  });
});
