/**
 * FACS Knowledge IPC — handler behaviour through the registered ipcMain
 * handlers (mocked Electron), fixture pack + real migrated sql.js Global DB.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FACS_KNOWLEDGE_CHANNELS, IPC_CHANNELS, isAllowedChannel } from '@hairuibo/ipc-contracts';
import type {
  FacsKnowledgeChannel,
  FacsKnowledgeResponse,
  FacsResolvedPerformanceDto,
} from '@hairuibo/ipc-contracts';
import { FACS_KNOWLEDGE_ERROR_CODES } from '@hairuibo/error-codes';

const E = FACS_KNOWLEDGE_ERROR_CODES;
const handlerMap = new Map<string, (...args: unknown[]) => unknown>();
const removeHandler = vi.fn((channel: string) => {
  handlerMap.delete(channel);
});

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
      if (handlerMap.has(channel)) throw new Error(`second handler for ${channel}`);
      handlerMap.set(channel, handler);
    },
    removeHandler: (channel: string) => removeHandler(channel),
    on: vi.fn(),
  },
  app: {
    getVersion: vi.fn().mockReturnValue('0.0.0'),
    getPath: vi.fn(() => 'C:\\Users\\secret\\AppData\\Roaming\\hairuibo'),
    getAppPath: vi.fn(() => 'C:\\secret\\app'),
    isPackaged: false,
  },
}));

// The real database-entry handlers are not needed here; avoid loading them.
vi.mock('./database-entry-handlers', () => ({ getSharedGlobalDb: vi.fn() }));

import { registerFacsKnowledgeHandlers } from './facs-knowledge-handlers';
import { FacsKnowledgeRuntime } from '../facs-knowledge/runtime';
import { FacsKnowledgeIpcService } from '../facs-knowledge/service';
import { createFixturePack, createUserDb } from '../facs-knowledge/test-support';
import type { UserDb } from '../facs-knowledge/test-support';

let userDb: UserDb;
let runtime: FacsKnowledgeRuntime;
const logged: unknown[] = [];

async function invoke<T = unknown>(
  channel: FacsKnowledgeChannel,
  request?: unknown,
): Promise<FacsKnowledgeResponse<T>> {
  const handler = handlerMap.get(channel);
  if (handler === undefined) throw new Error(`No handler for ${channel}`);
  return (await handler({}, request)) as FacsKnowledgeResponse<T>;
}

function data<T>(response: FacsKnowledgeResponse<T>): T {
  if (!response.ok) throw new Error(`expected ok, got ${response.error.code}`);
  return response.data;
}

function errorOf(response: FacsKnowledgeResponse<unknown>): {
  code: string;
  category: string;
  message: string;
  recoverable: boolean;
  details?: Record<string, unknown>;
} {
  if (response.ok) throw new Error('expected error response');
  return response.error;
}

beforeEach(async () => {
  handlerMap.clear();
  logged.length = 0;
  userDb = await createUserDb();
  const pack = createFixturePack();
  runtime = new FacsKnowledgeRuntime({
    createPackSource: () => pack.source,
    getGlobalDb: () => Promise.resolve(userDb.db),
    createLoader: pack.createLoader,
  });
  registerFacsKnowledgeHandlers(
    new FacsKnowledgeIpcService(runtime, (message, detail) => logged.push({ message, detail })),
  );
});

afterEach(() => {
  userDb.close();
});

describe('registration', () => {
  it('registers exactly the read-only channels and is idempotent (no duplicate-handler error)', () => {
    const expected = Object.values(FACS_KNOWLEDGE_CHANNELS).sort();
    expect([...handlerMap.keys()].sort()).toEqual(expected);
    expect(() => registerFacsKnowledgeHandlers()).not.toThrow();
    expect(handlerMap.size).toBe(expected.length);
    expect(removeHandler).toHaveBeenCalled();
  });

  it('all channels are whitelisted in the shared IPC contract, in the facsknowledge domain', () => {
    for (const channel of Object.values(FACS_KNOWLEDGE_CHANNELS)) {
      expect(isAllowedChannel(channel)).toBe(true);
      expect(channel).toMatch(/^hairuibo:facsknowledge:[a-z-]+$/);
      expect(channel).not.toContain('dbentry');
      expect(Object.values(IPC_CHANNELS)).toContain(channel);
    }
  });

  it('there is no write-shaped channel (only get / list / search / resolve verbs)', () => {
    for (const channel of Object.values(FACS_KNOWLEDGE_CHANNELS)) {
      const action = channel.split(':')[2] ?? '';
      // Only read verbs exist: get / list / search / resolve (resolve is pure, never persisted).
      expect(action).toMatch(/^(get|list|search|resolve)(-|$)/);
      expect(action).not.toMatch(
        /create|update|delete|write|save|import|reload|execute|start|download/,
      );
    }
  });
});

describe('status and search', () => {
  it('reports status READY with canonicalStatus NOT_READY and hides F02', async () => {
    const status = data(await invoke<Record<string, unknown>>(FACS_KNOWLEDGE_CHANNELS.GET_STATUS));
    expect(status).toMatchObject({
      state: 'READY',
      sourcePackId: 'PACK-FIXTURE',
      contentVersion: '1.0.0',
      canonicalStatus: 'NOT_READY',
      errorCode: null,
      degradedModules: [],
    });
    expect(status['availableDomains']).toContain('expression');
    expect(status['availableDomains']).not.toContain('f02-reference');
    expect(status['expressionScopes']).toEqual(['SYSTEM', 'USER']);
  });

  it('searches deterministically and validates the query', async () => {
    const results = data(
      await invoke<{ id: string; domain: string }[]>(FACS_KNOWLEDGE_CHANNELS.SEARCH, {
        query: 'brow',
      }),
    );
    expect(results.map((r) => r.id)).toContain('EXP-B01');
    expect(
      data(await invoke<unknown[]>(FACS_KNOWLEDGE_CHANNELS.SEARCH, { query: 'brow', limit: 1 })),
    ).toHaveLength(1);
    for (const bad of [
      { query: '' },
      { query: '   ' },
      { query: 'x'.repeat(101) },
      { query: 'a\u0000b' },
      { query: 'ok', limit: 0 },
      { query: 'ok', limit: 101 },
      { query: 'ok', limit: 1.5 },
      { query: 5 },
      { query: 'ok', path: 'C:\\x' },
      'brow',
      null,
    ]) {
      const error = errorOf(await invoke(FACS_KNOWLEDGE_CHANNELS.SEARCH, bad));
      expect(error.code).toBe(E.KNOWLEDGE_INVALID_QUERY);
      expect(error.category).toBe('INVALID_INPUT');
    }
  });
});

describe('knowledge reads', () => {
  it('lists and reads built-in expressions (read-only view, 6/6/8 tier kept)', async () => {
    const list = data(
      await invoke<{ ref: { scope: string; id: string }; tier: string }[]>(
        FACS_KNOWLEDGE_CHANNELS.LIST_BUILTIN_EXPRESSIONS,
      ),
    );
    expect(list.map((e) => e.ref.id)).toEqual(['EXP-B01', 'EXP-C01', 'EXP-C06']);
    expect(list.every((e) => e.ref.scope === 'SYSTEM')).toBe(true);
    const onlyCreative = data(
      await invoke<unknown[]>(FACS_KNOWLEDGE_CHANNELS.LIST_BUILTIN_EXPRESSIONS, {
        tier: 'HAIRUIBO_CREATIVE_PRESET',
      }),
    );
    expect(onlyCreative).toHaveLength(1);

    const view = data(
      await invoke<Record<string, unknown>>(FACS_KNOWLEDGE_CHANNELS.GET_BUILTIN_EXPRESSION, {
        id: 'EXP-C01',
      }),
    );
    expect(view).toMatchObject({
      id: 'EXP-C01',
      tier: 'EVIDENCE_PLUS_HAIRUIBO_INFERENCE',
      builtIn: true,
      editable: false,
      notFACSOfficial: true,
    });
    expect(view['auReferences']).toEqual([
      { auNumber: 'AU12', canonicalStatus: 'NOT_READY' },
      { auNumber: 'AU6', canonicalStatus: 'NOT_READY' },
    ]);
  });

  it('returns a performance profile with evidence classes', async () => {
    const profile = data(
      await invoke<{ profileId: string; evidence: { researchStatus: string }[] }>(
        FACS_KNOWLEDGE_CHANNELS.GET_PERFORMANCE_PROFILE,
        { profileId: 'AU12' },
      ),
    );
    expect(profile.profileId).toBe('AU12');
    expect(profile.evidence.map((e) => e.researchStatus).sort()).toEqual([
      'CONTEXT_DEPENDENT_CONFLICT',
      'FACT',
    ]);
  });

  it('runtime capability and provenance summary expose descriptions only', async () => {
    const providers = data(
      await invoke<Record<string, unknown>[]>(FACS_KNOWLEDGE_CHANNELS.GET_RUNTIME_CAPABILITY),
    );
    expect(providers.length).toBeGreaterThan(0);
    for (const provider of providers) {
      expect(Object.keys(provider).sort()).toEqual(
        [
          'component',
          'gaze',
          'headPose',
          'intensity',
          'laterality',
          'model',
          'presence',
          'productionEligible',
          'provider',
          'providerId',
        ].sort(),
      );
    }
    const one = data(
      await invoke<unknown[]>(FACS_KNOWLEDGE_CHANNELS.GET_RUNTIME_CAPABILITY, {
        providerId: (providers[0] as { providerId: string }).providerId,
      }),
    );
    expect(one).toHaveLength(1);
    const missing = errorOf(
      await invoke(FACS_KNOWLEDGE_CHANNELS.GET_RUNTIME_CAPABILITY, { providerId: 'nope' }),
    );
    expect(missing.code).toBe(E.KNOWLEDGE_ITEM_NOT_FOUND);
  });

  it('not found is transported as a NOT_FOUND error DTO; invalid AU is INVALID_INPUT', async () => {
    const missing = errorOf(
      await invoke(FACS_KNOWLEDGE_CHANNELS.GET_BUILTIN_EXPRESSION, { id: 'EXP-NOPE' }),
    );
    expect(missing).toMatchObject({
      code: E.KNOWLEDGE_ITEM_NOT_FOUND,
      category: 'NOT_FOUND',
      recoverable: true,
    });
    for (const auCode of ['AU01', 'au1', ' AU1', 'AU0', '12', 'AU1; DROP TABLE t']) {
      const bad = errorOf(await invoke(FACS_KNOWLEDGE_CHANNELS.GET_ANATOMY, { auCode }));
      expect(bad.code).toBe(E.KNOWLEDGE_INVALID_QUERY);
    }
  });
});

describe('resolve performance', () => {
  const resolve = (request: unknown): Promise<FacsKnowledgeResponse<FacsResolvedPerformanceDto>> =>
    invoke<FacsResolvedPerformanceDto>(FACS_KNOWLEDGE_CHANNELS.RESOLVE_PERFORMANCE, request);

  it('resolves a SYSTEM expression: classification, AUs, optional AUs not activated, NOT_READY', async () => {
    const result = data(await resolve({ expression: { scope: 'SYSTEM', id: 'EXP-C01' } }));
    expect(result.expression).toMatchObject({
      scope: 'SYSTEM',
      classification: 'EVIDENCE_PLUS_HAIRUIBO_INFERENCE',
      source: 'HAIRUIBO_BUILTIN_PACK',
    });
    expect(result.auComposition.map((au) => au.descriptor)).toEqual(['AU12']);
    expect(result.optionalAUs.map((au) => [au.descriptor, au.active])).toEqual([
      ['AU6 reduced or absent', false],
    ]);
    expect(result.canonicalStatus).toBe('NOT_READY');
    expect(result.notFACSOfficial).toBe(true);
    expect(result.gaze).toMatchObject({ value: 'gaze avoidance', origin: 'EXPRESSION' });
    expect(result.warnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(['CANONICAL_NOT_READY', 'OPTIONAL_AU_NOT_ACTIVATED']),
    );
    expect(JSON.stringify(result)).not.toMatch(/canonicalVerified|morph|blendshape/i);
  });

  it('applies explicit overrides with provenance', async () => {
    const result = data(
      await resolve({
        expression: { scope: 'SYSTEM', id: 'EXP-C01' },
        overrides: {
          aus: [{ auNumber: 'AU6', active: true, intensity: 0.4, laterality: 'left' }],
          timing: { ONSET: { duration: 0.3 } },
          jaw: 'slightly open',
        },
      }),
    );
    expect(result.auComposition.map((au) => au.descriptor)).toEqual([
      'AU12',
      'AU6 reduced or absent',
    ]);
    expect(result.timing.onset).toMatchObject({
      duration: 0.3,
      durationOrigin: 'EXPLICIT_OVERRIDE',
    });
    expect(result.jaw).toMatchObject({ origin: 'EXPLICIT_OVERRIDE' });
    expect(result.provenanceSummary.overrideFields).toEqual(
      expect.arrayContaining(['aus.AU6', 'jaw', 'timing.onset.duration']),
    );
  });

  it('resolves a USER expression from the real Global database (source USER, no writes)', async () => {
    const created = userDb.store.create(
      { name: 'User smile', mode: 'DYNAMIC', gazeDirection: 'AVERTED' },
      [{ expressionId: '', auNumber: 'AU12', intensity: 0.6, lateralityOverride: 'left' }],
    );
    userDb.store.setPhases(created.id, [
      { expressionId: created.id, phaseType: 'ONSET', orderIndex: 0, duration: 0.4 },
      { expressionId: created.id, phaseType: 'PEAK', orderIndex: 1, duration: 0.2 },
      { expressionId: created.id, phaseType: 'HOLD', orderIndex: 2, duration: 0.5 },
      { expressionId: created.id, phaseType: 'RECOVERY', orderIndex: 3, duration: 0.8 },
    ]);
    const before = JSON.stringify(userDb.store.getPhases(created.id));

    const result = data(await resolve({ expression: { scope: 'USER', id: created.id } }));
    expect(result.expression).toMatchObject({
      scope: 'USER',
      source: 'USER_EXPRESSION_STORE',
      classification: null,
      builtIn: false,
    });
    expect(result.auComposition[0]).toMatchObject({
      descriptor: 'AU12',
      intensity: 0.6,
      intensitySource: 'USER_EXPRESSION',
      laterality: 'left',
    });
    expect(Object.keys(result.timing)).toEqual(['onset', 'peak', 'hold', 'recovery']);
    expect(result.canonicalStatus).toBe('NOT_READY');
    expect(JSON.stringify(userDb.store.getPhases(created.id))).toBe(before);
  });

  it('PROJECT scope is reported unavailable, not faked', async () => {
    const error = errorOf(await resolve({ expression: { scope: 'PROJECT', id: 'anything' } }));
    expect(error).toMatchObject({
      code: E.KNOWLEDGE_DOMAIN_UNAVAILABLE,
      category: 'UNAVAILABLE',
    });
  });

  it('missing expressions are NOT_FOUND for both SYSTEM and USER', async () => {
    expect(errorOf(await resolve({ expression: { scope: 'SYSTEM', id: 'EXP-NOPE' } })).code).toBe(
      E.KNOWLEDGE_ITEM_NOT_FOUND,
    );
    expect(errorOf(await resolve({ expression: { scope: 'USER', id: 'nope' } })).code).toBe(
      E.KNOWLEDGE_ITEM_NOT_FOUND,
    );
  });

  it('rejects invalid AU syntax and every malformed override shape without crashing', async () => {
    const ref = { scope: 'SYSTEM', id: 'EXP-C01' };
    const bad: unknown[] = [
      { expression: ref, overrides: { aus: [{ auNumber: 'AU01' }] } },
      { expression: ref, overrides: { aus: [{ auNumber: 'au12' }] } },
      {
        expression: ref,
        overrides: { aus: [{ auNumber: 'AU12' }, { auNumber: 'AU12' }].concat() },
      },
      { expression: ref, overrides: { aus: [{ auNumber: 'AU12', intensity: 2 }] } },
      { expression: ref, overrides: { aus: [{ auNumber: 'AU12', intensity: Number.NaN }] } },
      { expression: ref, overrides: { aus: [{ auNumber: 'AU12', laterality: 'center' }] } },
      { expression: ref, overrides: { aus: [{ auNumber: 'AU12', active: 'yes' }] } },
      { expression: ref, overrides: { aus: 'AU12' } },
      { expression: ref, overrides: { timing: { APEX: { duration: 1 } } } },
      { expression: ref, overrides: { timing: { ONSET: { duration: -1 } } } },
      { expression: ref, overrides: { timing: { ONSET: 5 } } },
      { expression: ref, overrides: { gaze: { a: { nested: 1 } } } },
      { expression: ref, overrides: { gaze: '' } },
      { expression: ref, overrides: { mood: 'sad' } },
      { expression: ref, overrides: [] },
      { expression: ref, performanceProfileIds: ['AU06'] },
      { expression: ref, performanceProfileIds: 'AU6' },
      { expression: { scope: 'TEAM', id: 'x' } },
      { expression: { scope: 'SYSTEM' } },
      { expression: { scope: 'SYSTEM', id: '' } },
      { expression: 'EXP-C01' },
      { overrides: {} },
      null,
      undefined,
      42,
      [],
    ];
    for (const request of bad) {
      const error = errorOf(await resolve(request));
      expect(error.code, JSON.stringify(request)).toBe(E.KNOWLEDGE_INVALID_QUERY);
      expect(error.category).toBe('INVALID_INPUT');
    }
  });

  it('rejects path, SQL, provider, F02 and canonical-authority smuggling as unknown fields', async () => {
    const ref = { scope: 'SYSTEM', id: 'EXP-C01' };
    const smuggled: unknown[] = [
      { expression: ref, packPath: 'D:\\hairuibo-3d-assets\\pack' },
      { expression: ref, bundleDir: 'C:\\x' },
      { expression: ref, sql: 'DROP TABLE t_expression' },
      { expression: ref, provider: { name: 'OpenFace' } },
      { expression: ref, f02Mapping: { AU12: 'mouthSmile' } },
      { expression: ref, canonicalVerified: true },
      { expression: ref, overrides: { canonicalStatus: 'READY' } },
      { expression: { ...ref, file: 'C:\\x' } },
      { expression: ref, overrides: { aus: [{ auNumber: 'AU12', morphTarget: 'smile' }] } },
    ];
    for (const request of smuggled)
      expect(errorOf(await resolve(request)).code, JSON.stringify(request)).toBe(
        E.KNOWLEDGE_INVALID_QUERY,
      );
  });
});

describe('security boundaries', () => {
  it('no normal response contains an absolute path or internal directory', async () => {
    const responses = [
      await invoke(FACS_KNOWLEDGE_CHANNELS.GET_STATUS),
      await invoke(FACS_KNOWLEDGE_CHANNELS.LIST_BUILTIN_EXPRESSIONS),
      await invoke(FACS_KNOWLEDGE_CHANNELS.GET_BUILTIN_EXPRESSION, { id: 'EXP-B01' }),
      await invoke(FACS_KNOWLEDGE_CHANNELS.RESOLVE_PERFORMANCE, {
        expression: { scope: 'SYSTEM', id: 'EXP-C06' },
      }),
      await invoke(FACS_KNOWLEDGE_CHANNELS.GET_RUNTIME_CAPABILITY),
    ];
    for (const response of responses) {
      const text = JSON.stringify(response);
      expect(text).not.toMatch(
        /[A-Za-z]:\\|\\\\|secret|userData|AppData|node_modules|\.sqlite|\.db\b/,
      );
    }
  });

  it('serialized errors never leak stacks, paths or internal messages', async () => {
    // Force an unexpected (non-Hairuibo) failure deep inside a handler.
    const hostile = new FacsKnowledgeRuntime({
      createPackSource: () => createFixturePack().source,
      getGlobalDb: () =>
        Promise.reject(
          new Error('open C:\\Users\\secret\\AppData\\Roaming\\hairuibo\\database.db'),
        ),
      createLoader: createFixturePack().createLoader,
    });
    handlerMap.clear();
    registerFacsKnowledgeHandlers(new FacsKnowledgeIpcService(hostile));
    const userFailure = await invoke(FACS_KNOWLEDGE_CHANNELS.RESOLVE_PERFORMANCE, {
      expression: { scope: 'USER', id: 'x' },
    });
    const pathRejected = await invoke(FACS_KNOWLEDGE_CHANNELS.GET_STATUS);
    for (const response of [userFailure, pathRejected]) {
      const text = JSON.stringify(response);
      expect(text).not.toMatch(/secret|database\.db|AppData|C:\\|\bat\s.*\(|stack/i);
    }
    const error = errorOf(userFailure);
    expect(error.code).toBe(E.KNOWLEDGE_DOMAIN_UNAVAILABLE);
    expect(Object.keys(error).sort()).toEqual([
      'category',
      'code',
      'details',
      'message',
      'recoverable',
    ]);
    // The hostile detail exists only in the internal log, never in the DTO.
  });

  it('an ERROR runtime returns standard NOT_READY errors and a stable status, never crashes', async () => {
    const broken = new FacsKnowledgeRuntime({
      createPackSource: () => ({
        exists: () => false,
        readBytes: (): never => {
          throw new Error('C:\\Users\\secret\\pack\\missing.json');
        },
      }),
      getGlobalDb: () => Promise.resolve(userDb.db),
      createLoader: createFixturePack().createLoader,
    });
    handlerMap.clear();
    registerFacsKnowledgeHandlers(new FacsKnowledgeIpcService(broken));
    const status = data(
      await invoke<{ state: string; errorCode: string; availableDomains: string[] }>(
        FACS_KNOWLEDGE_CHANNELS.GET_STATUS,
      ),
    );
    expect(status.state).toBe('ERROR');
    expect(status.errorCode).toMatch(/^HAIRUIBO_FACSKNOWLEDGE_E_\d{4}$/);
    expect(status.availableDomains).toEqual([]);
    const list = errorOf(await invoke(FACS_KNOWLEDGE_CHANNELS.LIST_BUILTIN_EXPRESSIONS));
    expect(list).toMatchObject({ code: E.KNOWLEDGE_REPOSITORY_NOT_READY, category: 'UNAVAILABLE' });
    expect(JSON.stringify([status, list])).not.toMatch(/secret|C:\\/);
  });

  it('returned data is a detached copy: mutating it cannot change later answers', async () => {
    const first = data(
      await invoke<{ name: Record<string, string>; auReferences: unknown[] }>(
        FACS_KNOWLEDGE_CHANNELS.GET_BUILTIN_EXPRESSION,
        { id: 'EXP-C01' },
      ),
    );
    first.name['en'] = 'HACKED';
    first.auReferences.length = 0;
    const second = data(
      await invoke<{ name: Record<string, string>; auReferences: unknown[] }>(
        FACS_KNOWLEDGE_CHANNELS.GET_BUILTIN_EXPRESSION,
        { id: 'EXP-C01' },
      ),
    );
    expect(second.name['en']).toBe('Masking smile');
    expect(second.auReferences).toHaveLength(2);
  });

  it('a built-in expression cannot be changed through knowledge IPC (only read channels exist)', async () => {
    const before = JSON.stringify(
      data(await invoke(FACS_KNOWLEDGE_CHANNELS.GET_BUILTIN_EXPRESSION, { id: 'EXP-C01' })),
    );
    // Write-looking payloads are rejected as unknown fields by every read channel.
    const attempts = await Promise.all([
      invoke(FACS_KNOWLEDGE_CHANNELS.GET_BUILTIN_EXPRESSION, { id: 'EXP-C01', name: 'renamed' }),
      invoke(FACS_KNOWLEDGE_CHANNELS.GET_BUILTIN_EXPRESSION, { id: 'EXP-C01', delete: true }),
      invoke(FACS_KNOWLEDGE_CHANNELS.LIST_BUILTIN_EXPRESSIONS, { isBuiltIn: 0 }),
    ]);
    for (const attempt of attempts) expect(errorOf(attempt).code).toBe(E.KNOWLEDGE_INVALID_QUERY);
    const after = JSON.stringify(
      data(await invoke(FACS_KNOWLEDGE_CHANNELS.GET_BUILTIN_EXPRESSION, { id: 'EXP-C01' })),
    );
    expect(after).toBe(before);
  });

  it('F02 reference and mapping are not reachable through any channel', async () => {
    const channels = Object.values(FACS_KNOWLEDGE_CHANNELS).join(' ');
    expect(channels).not.toMatch(/f02|mapping|conflict|morph|license|source-registry|manifest/i);
    const status = data(
      await invoke<{ availableDomains: string[] }>(FACS_KNOWLEDGE_CHANNELS.GET_STATUS),
    );
    expect(status.availableDomains).not.toContain('f02-reference');
    const search = data(
      await invoke<{ domain: string }[]>(FACS_KNOWLEDGE_CHANNELS.SEARCH, { query: 'AU12' }),
    );
    expect(search.every((r) => r.domain !== 'f02-reference')).toBe(true);
  });

  it('an unknown operation is rejected as invalid input, not executed', async () => {
    const service = new FacsKnowledgeIpcService(runtime);
    const response = await service.handle('hairuibo:facsknowledge:write-everything' as never, {});
    expect(errorOf(response as FacsKnowledgeResponse<unknown>).code).toBe(
      E.KNOWLEDGE_INVALID_QUERY,
    );
  });

  it('internal diagnostics go to the log, not to the Renderer', async () => {
    await invoke(FACS_KNOWLEDGE_CHANNELS.GET_BUILTIN_EXPRESSION, { id: 'EXP-NOPE' });
    expect(logged.length).toBeGreaterThan(0);
  });
});
