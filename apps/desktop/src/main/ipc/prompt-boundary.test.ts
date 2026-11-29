import { expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import { PROMPT_CHANNELS } from '@hairuibo/ipc-contracts';
import { validatePromptRequest } from './prompt-request-guard';
vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, app: {}, safeStorage: {} }));
import { promptIpcError } from './prompt-handlers';
const scope = {
  projectId: randomUUID(),
  sessionId: `session-${randomUUID()}`,
  requestId: randomUUID(),
  revision: 0,
};
const config = {
  professionalLevel: 'director',
  tokenMode: 'balanced',
  generationMode: 't2v',
  targetModel: 'minimax_h3',
  modelVersion: 'h3',
  outputMode: 'hairuibo_native_h3',
};
const request = () => ({
  ...scope,
  draft: {
    configuration: { ...config },
    selection: { characters: [], assets: [] },
    input: { kind: 'NATURAL_LANGUAGE', text: '等待消息' },
    controls: {},
    assetSelections: [],
    materialPlacements: [],
  },
});
it('permits an empty saved draft when leaving Script mode but refuses to generate it', () => {
  const empty = request();
  empty.draft.input.text = '';
  expect(() => validatePromptRequest(PROMPT_CHANNELS.BUILD_CONTEXT, empty)).not.toThrow();
  expect(() =>
    validatePromptRequest(PROMPT_CHANNELS.GENERATE, {
      ...empty,
      planningModelProfileId: randomUUID(),
    }),
  ).toThrow();
});
it.each(['', '../private', 'version\nSQL', 'x'.repeat(257), null])(
  'rejects malformed archive identifiers: %j',
  (versionId) => {
    expect(() =>
      validatePromptRequest(PROMPT_CHANNELS.SET_ACTIVE, { ...scope, versionId }),
    ).toThrow();
  },
);

it.each([
  null,
  [],
  { ...scope, projectId: 'bad-id' },
  { ...scope, requestId: 'bad-id' },
  { ...scope, revision: -1 },
  { ...scope, revision: '0' },
  { ...scope, sessionId: '' },
  { ...scope, sql: 'SELECT * FROM t_project' },
  { ...scope, directorIR: {} },
])('rejects malformed scope and caller-provided internals: %j', (value) => {
  expect(() => validatePromptRequest(PROMPT_CHANNELS.LOAD, value)).toThrow();
});
it.each(['creativeProfile', 'professionalLevel', 'tokenMode', 'generationMode'])(
  'rejects unsupported %s independently',
  (field) => {
    const value = request();
    Object.assign(value.draft.configuration, { [field]: 'unsupported' });
    expect(() => validatePromptRequest(PROMPT_CHANNELS.BUILD_CONTEXT, value)).toThrow();
  },
);
it('validates explicit independent fields, null drafts and material placement enums', () => {
  expect(() => validatePromptRequest(PROMPT_CHANNELS.BUILD_CONTEXT, request())).not.toThrow();
  expect(() =>
    validatePromptRequest(PROMPT_CHANNELS.BUILD_CONTEXT, { ...scope, draft: null }),
  ).toThrow();
  for (const placement of [
    { materialId: randomUUID(), slot: 'unsupported' },
    { materialId: randomUUID(), slot: 'inputImage', referencePurpose: 'unsupported' },
    { materialId: randomUUID(), slot: 'sourceVideo', sourceVideoUsage: 'unsupported' },
  ]) {
    const value = request();
    Object.assign(value.draft, { materialPlacements: [placement] });
    expect(() => validatePromptRequest(PROMPT_CHANNELS.BUILD_CONTEXT, value)).toThrow();
  }
});
it('sanitizes credentials, SQL, paths, traces and arbitrary provider exceptions with the canonical serializer', () => {
  const secret = 'sk-test-must-never-leak';
  for (const error of [
    new Error(`SELECT ${secret} FROM D:/private/project.db`),
    new HairuiboError(PROMPT_ERROR_CODES.PROMPT_TRANSPORT_FAILURE, secret, {
      apiKey: secret,
      path: 'D:/private',
    }),
    secret,
  ]) {
    const result = promptIpcError(error);
    expect(result.code).toBe('HAIRUIBO_PRM_E_0011');
    expect(JSON.stringify(result)).not.toMatch(/sk-test|SELECT|private|stack|apiKey/);
  }
});
it('accepts the public Core version identity for adoption, editing and execution', async () => {
  const core = await import('@prompt-skills/h3-prompt-director');
  const versionId = core.createPromptVersionId({
    variantKey: 'runtime-contract',
    versionNumber: 1,
    promptVersionFingerprint: 'contract-fingerprint',
    parentVersionId: null,
  });
  expect(versionId).toMatch(/^pver_/);
  for (const [channel, extra] of [
    [PROMPT_CHANNELS.SET_ACTIVE, {}],
    [PROMPT_CHANNELS.EDIT, { text: '保留人工编辑' }],
    [PROMPT_CHANNELS.BUILD_EXECUTION, { modelProfileId: randomUUID() }],
  ] as const)
    expect(() => validatePromptRequest(channel, { ...scope, versionId, ...extra })).not.toThrow();
});

it('accepts a call-log read for one generation and rejects a malformed one', () => {
  const logRequestId = randomUUID();
  expect(() =>
    validatePromptRequest(PROMPT_CHANNELS.CALL_LOG, { ...scope, logRequestId }),
  ).not.toThrow();
  for (const bad of [undefined, '', '../x', 'a\nb', 'x'.repeat(300), 7]) {
    expect(() =>
      validatePromptRequest(PROMPT_CHANNELS.CALL_LOG, { ...scope, logRequestId: bad }),
    ).toThrow();
  }
  expect(() =>
    validatePromptRequest(PROMPT_CHANNELS.CALL_LOG, { ...scope, logRequestId, extra: 1 }),
  ).toThrow();
});

it('accepts a clear-versions request for a few versions and rejects malformed ones', () => {
  const ok = { ...scope, keepVersionIds: ['pver_0123456789abcdef0123456789abcdef'] };
  expect(() => validatePromptRequest(PROMPT_CHANNELS.CLEAR_VERSIONS, ok)).not.toThrow();
  for (const bad of [
    undefined,
    [],
    'pver_1',
    [''],
    ['../x'],
    ['a\nb'],
    [7],
    Array.from({ length: 257 }, (_, index) => `pver_${index}`),
  ])
    expect(() =>
      validatePromptRequest(PROMPT_CHANNELS.CLEAR_VERSIONS, { ...scope, keepVersionIds: bad }),
    ).toThrow();
  expect(() =>
    validatePromptRequest(PROMPT_CHANNELS.CLEAR_VERSIONS, { ...ok, extra: 1 }),
  ).toThrow();
});

it('validates PLAN_SEGMENTS requests and segmentPlan/maxSegmentSeconds controls', () => {
  const planningModelProfileId = randomUUID();
  const basePlanReq = {
    ...request(),
    planningModelProfileId,
    maxSegmentSeconds: 10,
    syncToPortfolio: true,
  };
  expect(() => validatePromptRequest(PROMPT_CHANNELS.PLAN_SEGMENTS, basePlanReq)).not.toThrow();
  expect(() =>
    validatePromptRequest(PROMPT_CHANNELS.PLAN_SEGMENTS, {
      ...basePlanReq,
      syncToPortfolio: false,
    }),
  ).not.toThrow();
  expect(() =>
    validatePromptRequest(PROMPT_CHANNELS.PLAN_SEGMENTS, {
      ...basePlanReq,
      syncToPortfolio: 'yes',
    }),
  ).toThrow();

  for (const badMax of [4, 31, NaN]) {
    expect(() =>
      validatePromptRequest(PROMPT_CHANNELS.PLAN_SEGMENTS, {
        ...basePlanReq,
        maxSegmentSeconds: badMax,
      }),
    ).toThrow();
  }

  const genWithPlan = {
    ...request(),
    planningModelProfileId,
    draft: {
      ...request().draft,
      controls: {
        targetDuration: 29,
        maxSegmentSeconds: 15,
        segmentPlan: [
          {
            seconds: 8,
            reason: '起势',
            characters: ['林之夏'],
            scenes: ['古城长街'],
            props: ['炎龙剑'],
          },
          { seconds: 12, reason: '冲突推进', characters: ['林之夏', '陈默'], scenes: ['古城长街'], props: [] },
          { seconds: 9, reason: '收束' },
        ],
      },
    },
  };
  expect(() => validatePromptRequest(PROMPT_CHANNELS.GENERATE, genWithPlan)).not.toThrow();

  const genBadPlan = {
    ...request(),
    planningModelProfileId,
    draft: {
      ...request().draft,
      controls: {
        segmentPlan: [{ seconds: 3 }, { seconds: 35 }],
      },
    },
  };
  expect(() => validatePromptRequest(PROMPT_CHANNELS.GENERATE, genBadPlan)).toThrow();

  expect(() =>
    validatePromptRequest(PROMPT_CHANNELS.GENERATE, {
      ...request(),
      planningModelProfileId,
      antigravityModelId: 'gemini-pro-orchestrator-neon',
    }),
  ).not.toThrow();
  expect(() =>
    validatePromptRequest(PROMPT_CHANNELS.PLAN_SEGMENTS, {
      ...basePlanReq,
      antigravityModelId: 'gemini-3.8-flash-medium',
    }),
  ).not.toThrow();
  expect(() =>
    validatePromptRequest(PROMPT_CHANNELS.GENERATE, {
      ...request(),
      planningModelProfileId,
      antigravityModelId: 'invalid model with spaces',
    }),
  ).toThrow();

  const scriptGenerateBase = {
    ...request(),
    planningModelProfileId,
    draft: {
      ...request().draft,
      selection: {
        storyId: randomUUID(),
        scriptId: randomUUID(),
        characters: [],
        assets: [],
      },
      input: {
        kind: 'SCRIPT',
        sceneHeadingBlockId: randomUUID(),
        portfolioUnit: { id: randomUUID(), kind: 'SCENE' },
        direction: '',
      },
    },
  };
  expect(() =>
    validatePromptRequest(PROMPT_CHANNELS.GENERATE, {
      ...scriptGenerateBase,
      draft: {
        ...scriptGenerateBase.draft,
        input: {
          ...scriptGenerateBase.draft.input,
          portfolioSegmentIds: [randomUUID(), randomUUID()],
        },
      },
    }),
  ).not.toThrow();

  for (const badIds of [[], [123], [' '], ['not-a-valid-source-id']]) {
    expect(() =>
      validatePromptRequest(PROMPT_CHANNELS.GENERATE, {
        ...scriptGenerateBase,
        draft: {
          ...scriptGenerateBase.draft,
          input: {
            ...scriptGenerateBase.draft.input,
            portfolioSegmentIds: badIds,
          },
        },
      }),
    ).toThrow();
  }
});
