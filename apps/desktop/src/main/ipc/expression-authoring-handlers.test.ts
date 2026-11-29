/**
 * Expression Authoring IPC (AUTHORING-A): Main-side validation, write path, envelope and
 * security, on the real migrated sql.js Global database.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DATABASE_ENTRY_CHANNELS, FACS_PROCEDURAL_ACTIONS } from '@hairuibo/ipc-contracts';
import type {
  ExpressionAuthoringResponse,
  ExpressionDraftContentDto,
  ExpressionDraftRecordDto,
} from '@hairuibo/ipc-contracts';
import { DATABASE_ENTRY_ERROR_CODES as E } from '@hairuibo/error-codes';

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
  app: { getVersion: vi.fn(), getPath: vi.fn(() => 'C:\\secret\\userData') },
}));
vi.mock('./database-entry-handlers', () => ({ getSharedGlobalDb: vi.fn() }));

import {
  ExpressionAuthoringIpcService,
  registerExpressionAuthoringHandlers,
} from './expression-authoring-handlers';
import { createUserDb } from '../facs-knowledge/test-support';
import type { UserDb } from '../facs-knowledge/test-support';

const { EXPRESSION_AUTHORING_LOAD: LOAD, EXPRESSION_AUTHORING_SAVE: SAVE } =
  DATABASE_ENTRY_CHANNELS;

const PERFORMANCE = {
  gazeDirection: null,
  gazeIntensity: null,
  gazeNotes: null,
  blinkMode: null,
  blinkRate: null,
  blinkNotes: null,
  lipsState: null,
  lipsIntensity: null,
  lipsNotes: null,
  jawState: null,
  jawIntensity: null,
  jawNotes: null,
};

function content(overrides: Partial<ExpressionDraftContentDto> = {}): ExpressionDraftContentDto {
  return {
    name: 'IPC draft',
    description: null,
    category: null,
    mode: 'STATIC',
    emotionContext: null,
    narrativeContext: null,
    performanceDescription: null,
    promptDescription: null,
    metadata: null,
    performance: PERFORMANCE,
    aus: [],
    phases: [],
    ...overrides,
  };
}

const auDto = (auNumber: string, intensity: number, laterality: string | null = null) => ({
  auNumber,
  intensity,
  laterality,
  weight: null,
  notes: null,
});

let userDb: UserDb;
const logged: unknown[] = [];

async function invoke(
  channel: string,
  request: unknown,
): Promise<ExpressionAuthoringResponse<ExpressionDraftRecordDto>> {
  const handler = handlerMap.get(channel);
  if (handler === undefined) throw new Error(`No handler for ${channel}`);
  return (await handler({}, request)) as ExpressionAuthoringResponse<ExpressionDraftRecordDto>;
}

function data(
  response: ExpressionAuthoringResponse<ExpressionDraftRecordDto>,
): ExpressionDraftRecordDto {
  if (!response.ok)
    throw new Error(`expected ok, got ${response.error.code}: ${response.error.message}`);
  return response.data;
}

function errorOf(response: ExpressionAuthoringResponse<ExpressionDraftRecordDto>) {
  if (response.ok) throw new Error('expected error');
  return response.error;
}

beforeEach(async () => {
  handlerMap.clear();
  logged.length = 0;
  userDb = await createUserDb();
  registerExpressionAuthoringHandlers(
    new ExpressionAuthoringIpcService({
      getDb: () => Promise.resolve(userDb.db),
      log: (message, detail) => logged.push({ message, detail }),
    }),
  );
});

afterEach(() => {
  userDb.close();
});

describe('registration', () => {
  it('registers exactly the two authoring channels and is idempotent', () => {
    expect([...handlerMap.keys()].sort()).toEqual([LOAD, SAVE].sort());
    expect(() => registerExpressionAuthoringHandlers()).not.toThrow();
    expect(handlerMap.size).toBe(2);
  });
});

describe('create / load / update through the real write path', () => {
  it('round-trips all supplemental actions and an explicit AU28 zero through the real store (r84)', async () => {
    const aus = [
      ...FACS_PROCEDURAL_ACTIONS.map((action, index) =>
        auDto(action.code, (index + 1) / 28, 'left'),
      ),
      auDto('AU28', 0),
    ];
    const saved = data(await invoke(SAVE, { expressionId: null, content: content({ aus }) }));
    const restored = data(await invoke(LOAD, { expressionId: saved.id }));
    expect(restored.content.aus).toHaveLength(28);
    for (const au of aus)
      expect(restored.content.aus.find((item) => item.auNumber === au.auNumber)).toEqual(au);
  });

  it('creates a user expression and loads the identical record back (library list sees it)', async () => {
    const saved = data(
      await invoke(SAVE, {
        expressionId: null,
        content: content({
          name: 'Smile + brow',
          mode: 'DYNAMIC',
          aus: [auDto('AU12', 0.6, 'left'), auDto('AU4', 0.3)],
          phases: [
            { phaseType: 'PEAK', duration: 0.4, performanceNote: null, aus: [auDto('AU12', 0.9)] },
            { phaseType: 'ONSET', duration: 0.2, performanceNote: null, aus: [] },
          ],
        }),
      }),
    );
    expect(saved).toMatchObject({ isBuiltIn: false, editable: true });
    expect(saved.content.phases.map((p) => p.phaseType)).toEqual(['ONSET', 'PEAK']);
    expect(data(await invoke(LOAD, { expressionId: saved.id }))).toEqual(saved);
    expect(userDb.store.list().map((e) => e.name)).toContain('Smile + brow');
  });

  it('updates an existing user expression in place', async () => {
    const created = data(
      await invoke(SAVE, { expressionId: null, content: content({ aus: [auDto('AU1', 0.4)] }) }),
    );
    const updated = data(
      await invoke(SAVE, {
        expressionId: created.id,
        content: content({ name: 'Renamed', aus: [auDto('AU1', 0.8), auDto('AU2', 0.5)] }),
      }),
    );
    expect(updated.id).toBe(created.id);
    expect(updated.content.aus.map((a) => [a.auNumber, a.intensity])).toEqual([
      ['AU1', 0.8],
      ['AU2', 0.5],
    ]);
    expect(userDb.store.list().filter((e) => e.id === created.id)).toHaveLength(1);
  });
});

describe('Main is the trust boundary', () => {
  it('returns every validation issue (path + code) and writes nothing', async () => {
    const before = userDb.store.list().length;
    const response = await invoke(SAVE, {
      expressionId: null,
      content: {
        ...content({ name: '' }),
        aus: [auDto('AU01', 0.5), auDto('AU4', 1.5), auDto('AU9', 0.5, 'center')],
        phases: [
          { phaseType: 'APEX', duration: 1, performanceNote: null, aus: [] },
          { phaseType: 'ONSET', duration: 0, performanceNote: null, aus: [] },
        ],
      },
    });
    const error = errorOf(response);
    expect(error).toMatchObject({ code: E.EXPRESSION_DRAFT_INVALID, category: 'INVALID_INPUT' });
    const codes = (error.issues ?? []).map((i) => i.code).sort();
    expect(codes).toEqual(
      [
        'AU_CODE_INVALID',
        'AU_INTENSITY_RANGE',
        'AU_LATERALITY_INVALID',
        'NAME_REQUIRED',
        'PHASE_DURATION_INVALID',
        'PHASE_TYPE_INVALID',
      ].sort(),
    );
    expect(userDb.store.list()).toHaveLength(before);
  });

  it('rejects duplicate AUs and duplicate phases', async () => {
    const dupAu = errorOf(
      await invoke(SAVE, {
        expressionId: null,
        content: content({ aus: [auDto('AU1', 0.5), auDto('AU1', 0.6)] }),
      }),
    );
    expect(dupAu.issues?.[0]?.code).toBe('AU_DUPLICATE');
    const dupPhase = errorOf(
      await invoke(SAVE, {
        expressionId: null,
        content: content({
          mode: 'DYNAMIC',
          phases: [
            { phaseType: 'HOLD', duration: 1, performanceNote: null, aus: [] },
            { phaseType: 'HOLD', duration: 2, performanceNote: null, aus: [] },
          ],
        }),
      }),
    );
    expect(dupPhase.issues?.[0]?.code).toBe('PHASE_DUPLICATE');
  });

  it('cannot forge a built-in: isBuiltIn / unknown content keys are dropped, top-level extras are rejected', async () => {
    const forged = data(
      await invoke(SAVE, {
        expressionId: null,
        content: { ...content({ name: 'Forged' }), isBuiltIn: 1, is_built_in: 1, id: 'hijack' },
      }),
    );
    expect(forged.isBuiltIn).toBe(false);
    expect(forged.id).not.toBe('hijack');
    for (const bad of [
      { expressionId: null, content: content(), isBuiltIn: 1 },
      { expressionId: null, content: content(), sql: 'DROP TABLE t_expression' },
      { expressionId: null, content: content(), path: 'C:\\x' },
      { content: content() },
      { expressionId: 5, content: content() },
      { expressionId: '', content: content() },
      null,
      [],
      'x',
    ]) {
      const error = errorOf(await invoke(SAVE, bad));
      expect(error.category).toBe('INVALID_INPUT');
    }
  });

  it('built-in rows: load works (read-only), update is FORBIDDEN and the row is unchanged', async () => {
    const created = data(
      await invoke(SAVE, {
        expressionId: null,
        content: content({ name: 'System-like', aus: [auDto('AU12', 0.5)] }),
      }),
    );
    userDb.db.prepare('UPDATE t_expression SET is_built_in = 1 WHERE id = ?').run(created.id);
    const loaded = data(await invoke(LOAD, { expressionId: created.id }));
    expect(loaded).toMatchObject({ isBuiltIn: true, editable: false });
    const error = errorOf(
      await invoke(SAVE, {
        expressionId: created.id,
        content: content({ name: 'Hacked', aus: [auDto('AU12', 1)] }),
      }),
    );
    expect(error).toMatchObject({ code: E.EXPRESSION_BUILTIN_READ_ONLY, category: 'FORBIDDEN' });
    expect(data(await invoke(LOAD, { expressionId: created.id }))).toEqual(loaded);
  });

  it('unknown ids are NOT_FOUND; load rejects extra keys', async () => {
    expect(errorOf(await invoke(LOAD, { expressionId: 'missing' }))).toMatchObject({
      code: E.EXPRESSION_NOT_FOUND,
      category: 'NOT_FOUND',
    });
    expect(
      errorOf(await invoke(SAVE, { expressionId: 'missing', content: content() })).category,
    ).toBe('NOT_FOUND');
    expect(errorOf(await invoke(LOAD, { expressionId: 'x', path: 'C:\\' })).category).toBe(
      'INVALID_INPUT',
    );
  });

  it('unexpected failures are generic: no path, no SQL, no stack; details only in the log', async () => {
    handlerMap.clear();
    registerExpressionAuthoringHandlers(
      new ExpressionAuthoringIpcService({
        getDb: () =>
          Promise.reject(
            new Error(
              'open C:\\secret\\userData\\database.db failed at Object.<anonymous> (x.js:1:1)',
            ),
          ),
        log: (message, detail) => logged.push({ message, detail }),
      }),
    );
    const error = errorOf(await invoke(SAVE, { expressionId: null, content: content() }));
    expect(error.category).toBe('INTERNAL');
    expect(JSON.stringify(error)).not.toMatch(/secret|database\.db|C:\\|\bat\s|x\.js/);
    expect(logged.length).toBeGreaterThan(0);
  });
});
