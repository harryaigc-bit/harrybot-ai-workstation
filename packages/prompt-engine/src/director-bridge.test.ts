import { describe, expect, it, vi } from 'vitest';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import type { PromptModelAdapter } from '@prompt-skills/h3-prompt-director';
import type { WorkspacePromptContext } from './context-adapter';

const core = vi.hoisted(() => ({
  rejectWith: null as null | (() => Error),
  parseModelJson: undefined as undefined | ((response: { text?: string }) => unknown),
  request: null as null | { prompt: string },
  received: null as null | { text?: string },
}));

// The real Core wraps whatever its adapter throws in its own error; this stand-in does the same.
vi.mock('./core-loader', () => ({
  loadDirectorCore: async () => ({
    get parseModelJson() {
      return core.parseModelJson;
    },
    generateDirectorPlan: async (request: { apiAdapter: PromptModelAdapter }) => {
      if (core.rejectWith) throw core.rejectWith();
      try {
        core.received = await request.apiAdapter.generate({
          purpose: 'director_plan',
          systemPrompt: 's',
          prompt: core.request?.prompt ?? 'p',
          responseFormat: 'json',
        } as never);
        return core.received;
      } catch {
        throw new Error('DIRECTOR_PLANNING_FAILED: model adapter failed');
      }
    },
  }),
}));

import { generateWorkspaceDirector } from './director-bridge';

const context = {
  configuration: {
    professionalLevel: 'director',
    tokenMode: 'balanced',
    generationMode: 't2v',
    targetModel: 'minimax_h3',
    modelVersion: 'h3',
    outputMode: 'hairuibo_native_h3',
  },
  coreContext: {
    project: { id: '11111111-1111-4111-8111-111111111111' },
    characters: [],
    materials: {},
  },
  gaps: [],
} as unknown as WorkspacePromptContext;

const adapterThrowing = (error: unknown): PromptModelAdapter => ({
  capabilities: {},
  generate: async () => {
    throw error;
  },
});

it.each([
  ['MOVIE', '电影台（MOVIE）', '抖音短剧台（SHORT_DRAMA）'],
  ['SHORT_DRAMA', '抖音短剧台（SHORT_DRAMA）', '电影台（MOVIE）'],
] as const)('sends only the %s track to the planning adapter', async (creativeProfile, own, other) => {
  const failure = new HairuiboError(PROMPT_ERROR_CODES.PROMPT_PROVIDER_BAD_REPLY, 'test stop');
  const generate = vi.fn<PromptModelAdapter['generate']>().mockRejectedValue(failure);
  await expect(generateWorkspaceDirector(
    { ...context, configuration: { ...context.configuration, creativeProfile } },
    { generate },
  )).rejects.toBe(failure);
  const request = generate.mock.calls[0]?.[0];
  expect(request?.systemPrompt).toContain(own);
  expect(request?.systemPrompt).not.toContain(other);
});

describe('director bridge — what the planning service said survives the Core', () => {
  it.each([
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_AUTH_REJECTED,
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_MODEL_UNAVAILABLE,
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_ENDPOINT_INVALID,
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_QUOTA_EXCEEDED,
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_UNREACHABLE,
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_BAD_REPLY,
    PROMPT_ERROR_CODES.PROMPT_PROVIDER_TIMEOUT,
    PROMPT_ERROR_CODES.PROMPT_CREDENTIAL_UNAVAILABLE,
  ])('reports %s instead of one generic transport failure', async (code) => {
    await expect(
      generateWorkspaceDirector(
        context,
        adapterThrowing(new HairuiboError(code, 'Planning provider refused the request.')),
      ),
    ).rejects.toMatchObject({ code });
  });

  it('still reports a generic transport failure when the adapter failed for another reason', async () => {
    await expect(
      generateWorkspaceDirector(context, adapterThrowing(new TypeError('boom'))),
    ).rejects.toMatchObject({ code: PROMPT_ERROR_CODES.PROMPT_TRANSPORT_FAILURE });
  });
});

/** The Core's own rejection (its KnowledgeSafetyError), as the real Core throws it. */
function knowledgeSafetyError(code: string, decision: string, blockReason?: string): Error {
  return Object.assign(new Error(code + ': ' + decision), {
    name: 'KnowledgeSafetyError',
    code,
    decision,
    ...(blockReason
      ? { knowledgeIntegration: { integration: { audit: { safety: { blockReason } } } } }
      : {}),
  });
}

describe('director bridge — the Core rejecting the understanding of the request is said in words', () => {
  const run = async (): Promise<unknown> =>
    generateWorkspaceDirector(context, adapterThrowing(new Error('never called'))).then(
      () => null,
      (error: unknown) => error,
    );

  it.each([
    [
      knowledgeSafetyError('SAFETY_BLOCK', 'BLOCK', 'PK03-STRUCTURAL'),
      ['SAFETY_BLOCK', 'PK03-STRUCTURAL', '重试'],
    ],
    [knowledgeSafetyError('SAFETY_BLOCK', 'BLOCK'), ['SAFETY_BLOCK', '真人']],
    [
      knowledgeSafetyError('SEMANTIC_PARSE_REQUIRED', 'SCHEMA_FAILURE'),
      ['不符合导演引擎要求的格式', 'SCHEMA_FAILURE'],
    ],
    [
      knowledgeSafetyError('SEMANTIC_PARSE_REQUIRED', 'PARSE_REQUIRED'),
      ['没有返回导演引擎能解析的内容', 'PARSE_REQUIRED'],
    ],
  ])('names the check that failed (%#)', async (error, expected) => {
    core.rejectWith = () => error;
    try {
      const failure = await run();
      expect(failure).toMatchObject({ code: PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED });
      for (const text of expected) expect((failure as Error).message).toContain(text);
    } finally {
      core.rejectWith = null;
    }
  });

  it('never lets anything but whitelisted tokens into the message', async () => {
    core.rejectWith = () =>
      knowledgeSafetyError('SAFETY_BLOCK', 'BLOCK', 'secret sk-leak <script>');
    try {
      const failure = (await run()) as Error;
      expect(failure.message).not.toMatch(/sk-leak|script|secret/);
    } finally {
      core.rejectWith = null;
    }
  });

  // HAIRUIBO_PRM_E_0011 on a real generation (2026-11-10): the reply selected reference-library source ids as
  // knowledge decisions and the Core threw a bare Error('KNOWLEDGE_SELECTION_INVALID')
  it('says which rule refused the reply when the Core throws a bare rule token, not a transport failure', async () => {
    core.rejectWith = () => new Error('KNOWLEDGE_SELECTION_INVALID');
    try {
      const failure = await run();
      expect(failure).toMatchObject({ code: PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED });
      expect((failure as Error).message).toContain('KNOWLEDGE_SELECTION_INVALID');
      expect((failure as Error).message).toContain('知识选项');
      core.rejectWith = () => new Error('SOME_OTHER_RULE');
      expect(((await run()) as Error).message).toContain('（SOME_OTHER_RULE）');
    } finally {
      core.rejectWith = null;
    }
  });

  it('keeps the generic transport failure for any other Core error', async () => {
    core.rejectWith = () => new Error('something else');
    try {
      await expect(run()).resolves.toMatchObject({
        code: PROMPT_ERROR_CODES.PROMPT_TRANSPORT_FAILURE,
      });
    } finally {
      core.rejectWith = null;
    }
  });
});

describe('director bridge — knowledge selections the request did not offer never reach the Core', () => {
  it('drops them from the reply, keeps the offered ones, and tells the caller how many', async () => {
    const ignored = vi.fn();
    core.parseModelJson = (response) => JSON.parse(response.text ?? '');
    core.request = {
      prompt:
        'Stage Context: {"directingOptions":[{"decisionId":"decision:aaa"}],"databaseHits":{}}',
    };
    try {
      await generateWorkspaceDirector(
        context,
        {
          capabilities: {},
          generate: async () => ({
            text: JSON.stringify({
              segments: [],
              knowledgeDecisionIds: ['reflib:sounds:12', 'decision:aaa', 'reflib:slang:227', 7],
            }),
          }),
        },
        { onIgnoredKnowledgeSelections: ignored },
      ).catch(() => undefined);
      // what the Core received from its adapter
      expect(JSON.parse(core.received?.text ?? '{}')).toEqual({
        segments: [],
        knowledgeDecisionIds: ['decision:aaa'],
      });
      expect(ignored).toHaveBeenCalledWith(3);
    } finally {
      core.parseModelJson = undefined;
      core.request = null;
      core.received = null;
    }
  });
});

describe('director bridge — 智能分段 guidance reaches the planning model', () => {
  it('appends the segmentation guidance to the model request when asked, and not otherwise', async () => {
    const seen: string[] = [];
    const adapter = {
      capabilities: {},
      generate: async (request: { prompt: string }) => {
        seen.push(request.prompt);
        return { text: '{}' };
      },
    } as unknown as PromptModelAdapter;
    await generateWorkspaceDirector(context, adapter, {
      segmentation: {
        plan: { totalSeconds: 60, requestedByUser: true, segments: [{ seconds: 15, reason: 'r' }] },
        basis: 'model',
        maxSegmentSeconds: 15,
        skill: 'director',
      },
    }).catch(() => undefined);
    await generateWorkspaceDirector(context, adapter).catch(() => undefined);
    expect(seen).toHaveLength(2);
    expect(seen[0]).toContain('HOST SEGMENTATION');
    expect(seen[0]).toContain('Plan the whole 60 seconds');
    expect(seen[1]).not.toContain('HOST SEGMENTATION');
    expect(seen[1]).toContain('HOST EIGHT DIMENSIONS');
  });
});

describe('director bridge — planning validation identifies the rule and location safely', () => {
  it('keeps the rejected emotion timing rule instead of reporting transport failure', async () => {
    core.rejectWith = () =>
      Object.assign(new Error('raw private model text'), {
        name: 'DirectorPlanningValidationError',
        validation: {
          errors: [
            {
              code: 'INVALID_EMOTION_STAGE_TIME',
              path: 'emotionArcs.11111111-1111-4111-8111-111111111111.1',
              message: 'sk-never-leak',
            },
            {
              code: 'NON_MONOTONIC_EMOTION_ARC',
              path: 'emotionArcs.11111111-1111-4111-8111-111111111111.2',
            },
          ],
        },
      });
    try {
      await expect(
        generateWorkspaceDirector(context, adapterThrowing('unused')),
      ).rejects.toMatchObject({
        code: PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED,
        message: expect.stringMatching(
          /方案校验.*INVALID_EMOTION_STAGE_TIME.*emotionArcs.*NON_MONOTONIC_EMOTION_ARC/,
        ),
      });
    } finally {
      core.rejectWith = null;
    }
  });

  it('does not expose raw messages or arbitrary rule/path content', async () => {
    core.rejectWith = () =>
      Object.assign(new Error('sk-private'), {
        name: 'DirectorPlanningValidationError',
        validation: {
          errors: [
            { code: 'sk-private', path: 'D:/private/project.db', message: 'sk-private' },
            { code: 'INVALID_EMOTION_STAGE_TIME', path: 'emotionArcs.sk-private' },
          ],
        },
      });
    try {
      await expect(
        generateWorkspaceDirector(context, adapterThrowing('unused')),
      ).rejects.toMatchObject({
        code: PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED,
        message: expect.not.stringMatching(/sk-private|D:\/|project.db/),
      });
    } finally {
      core.rejectWith = null;
    }
  });
});

it('reports the model JSON rule without exposing the raw answer or parser exception', async () => {
  core.rejectWith = () =>
    Object.assign(new Error('REMOTE_SECRET_ANSWER at character 9'), {
      name: 'PromptModelOutputError',
      response: { text: 'REMOTE_SECRET_ANSWER' },
    });
  try {
    const error = await generateWorkspaceDirector(
      context,
      adapterThrowing(new Error('never called')),
    ).then(
      () => null,
      (e) => e,
    );
    expect(error).toBeInstanceOf(HairuiboError);
    expect(error).toMatchObject({ code: PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED });
    expect(error.message).toContain('MODEL_JSON_INVALID');
    expect(error.message).toContain('未进入方案校验');
    expect(error.message).not.toMatch(/REMOTE_SECRET|character 9/);
  } finally {
    core.rejectWith = null;
  }
});
