import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import * as core from '@prompt-skills/h3-prompt-director';
import * as engine from '../dist/index.js';
import {
  context,
  DeterministicPlanningModel,
} from '../../../docs/m09/precheck/fixtures/h04-inputs.mjs';

function fixture(duration, profile) {
  const c = context();
  c.platformId = 'hairuibo-workstation';
  c.targetDuration = duration;
  c.project.id = randomUUID();
  c.chapter.id = randomUUID();
  const characterId = randomUUID();
  c.characters[0].characterId = characterId;
  class NeutralTransport extends DeterministicPlanningModel {
    async parsePlanningRequest(input) {
      const parsed = await super.parsePlanningRequest(input);
      parsed.characterContexts[0].characterId = characterId;
      parsed.observableEvidence[0].characterId = characterId;
      return parsed;
    }
    async generate(request) {
      const response = await super.generate(request);
      const data = JSON.parse(JSON.stringify(response.data).replaceAll('<Subject 1>', characterId));
      const plan = data.plan ?? data;
      if (plan.segments) {
        plan.segments[0].duration = duration;
        plan.segments[0].shots[0].endTime = duration;
        plan.storyBeats[0].estimatedDuration = duration;
      }
      return { ...response, data };
    }
  }
  const definition = core
    .defaultTargetModelDefinitions()
    .find((entry) => entry.id === new core.H3Adapter().modelId);
  return {
    transport: new NeutralTransport(),
    context: {
      schemaVersion: 'hairuibo-workstation-prompt-context/1',
      sourceFingerprint: core.createContextFingerprint(c),
      sourceIds: [c.project.id, c.chapter.id, characterId],
      sourceProvenance: [],
      gaps: [],
      input: { kind: 'NATURAL_LANGUAGE', text: c.creationText },
      coreContext: c,
      configuration: {
        ...(profile === undefined ? {} : { creativeProfile: profile }),
        professionalLevel: 'director',
        tokenMode: 'balanced',
        generationMode: 't2v',
        targetModel: definition.id,
        modelVersion: definition.version,
        outputMode: definition.defaultOutputMode,
      },
    },
  };
}

test('movie and short drama retain eight dimensions and emotion stages through the actual layered Core', async () => {
  const dimensions = {
    narrative: { objective: '等待渡轮', conflict: '留下还是离开', beats: ['收到消息'] },
    space: {
      environment: '渡轮站',
      characterPositions: ['栏杆旁'],
      spatialRelations: ['相隔一步'],
    },
    subject: { characters: [], objects: ['手机'], referenceRelations: ['同一物件'] },
    rhythm: { pacing: '先慢后快', tempoChanges: ['收起手机后加速'], pausePoints: ['停顿一拍'] },
    cinematography: {
      shotSizes: ['中景'],
      cameraMovements: ['缓慢推进'],
      composition: ['留白'],
      lensFeeling: ['自然透视'],
    },
    lighting: { lighting: ['柔光'], atmosphere: ['晨雾'], colorLanguage: ['冷色'] },
    performance: {
      actions: ['收起手机'],
      facialExpressions: ['克制'],
      gaze: ['看向水面'],
      breathing: ['深呼吸'],
      dialoguePerformance: ['轻声'],
    },
    audio: { dialogue: ['我等你'], ambience: ['海浪'], soundEffects: ['脚步'], music: ['无配乐'] },
  };
  const run = async (structured, profile = 'MOVIE') => {
    const { context, transport } = fixture(30, profile);
    const generate = transport.generate.bind(transport);
    transport.generate = async (request) => {
      assert.match(request.prompt, /HOST EIGHT DIMENSIONS/);
      const response = await generate(request);
      const plan = response.data.plan ?? response.data;
      plan.emotionArcs = [
        {
          subjectId: context.coreContext.characters[0].characterId,
          stages: [
            { timeStart: 0, timeEnd: 15, emotion: '犹豫', intensity: 3 },
            { timeStart: 15, timeEnd: 30, emotion: '坚定', intensity: 7 },
          ],
        },
      ];
      plan.eightDimensions = structured
        ? {
            ...dimensions,
            subject: {
              ...dimensions.subject,
              characters: [context.coreContext.characters[0].characterId],
            },
          }
        : Object.fromEntries(Object.keys(dimensions).map((key) => [key, '八维纯文字说明']));
      return response;
    };
    return (await engine.generateWorkspaceDirector(context, transport)).planning;
  };
  const before = await run(false);
  assert.deepEqual(
    before.directorIR.legacy.globalDirection.cinematographyIntent.cameraMovements,
    [],
  );
  assert.deepEqual(before.directorIR.legacy.globalDirection.performanceStyle.actions, []);
  for (const profile of ['MOVIE', 'SHORT_DRAMA']) {
    const after = await run(true, profile);
    assert.equal(after.validation.valid, true);
    assert.equal(after.creativeStrategy.profile, profile);
    const ir = after.directorIR.legacy;
    assert.equal(ir.globalDirection.narrativePriority.objective, '等待渡轮');
    assert.equal(ir.scene.environment, '渡轮站');
    assert.equal(ir.globalDirection.subjectFocus.characters.length, 1);
    assert.equal(ir.globalDirection.pacing, '先慢后快');
    assert.deepEqual(ir.globalDirection.cinematographyIntent.cameraMovements, ['缓慢推进']);
    assert.deepEqual(ir.globalDirection.visualStyle.lighting, ['柔光']);
    assert.deepEqual(ir.globalDirection.performanceStyle.actions, ['收起手机']);
    assert.deepEqual(ir.globalDirection.soundStyle.ambience, ['海浪']);
    assert.equal(ir.emotionArcs.length, 1);
    assert.equal(ir.emotionArcs[0].stages.length, 2);
  }
});

for (const [profile, languages] of [
  ['MOVIE', { final: 'en', dimensions: 'zh', emotion: 'zh' }],
  ['MOVIE', { final: 'zh', dimensions: 'en', emotion: 'en' }],
  ['SHORT_DRAMA', { final: 'en', dimensions: 'en', emotion: 'en' }],
]) {
  test(`output languages: ${profile} ${JSON.stringify(languages)} generates directly and compiles natively`, async () => {
    const { context, transport } = fixture(30, profile);
    context.configuration.outputLanguages = languages;
    // Known identity and dialogue remain literals; authored context is never translated in place.
    context.coreContext.characters[0] = {
      characterId: context.coreContext.characters[0].characterId,
      displayName: 'Lin',
    };
    context.coreContext.userConstraints = { required: [], forbidden: [] };
    const snapshot = JSON.stringify(context);
    const generate = transport.generate.bind(transport);
    const finalText =
      languages.final === 'en'
        ? 'Her fingers tighten around the phone, then relax as she waits.'
        : '手指握紧手机后放松，她继续等待。';
    const dimensionText =
      languages.dimensions === 'en' ? 'A patient pause at the station' : '车站里克制的等待';
    const emotion = languages.emotion === 'en' ? 'hesitation' : '犹豫';
    transport.generate = async (request) => {
      assert.match(
        request.prompt,
        new RegExp(
          `segments / shots: ${languages.final === 'en' ? 'English' : 'Simplified Chinese'}`,
        ),
      );
      assert.match(request.systemPrompt, /Generate directly/);
      assert.match(
        request.prompt,
        new RegExp(
          `eightDimensions / directorAnalysis: ${languages.dimensions === 'en' ? 'English' : 'Simplified Chinese'}`,
        ),
      );
      const response = await generate(request);
      const plan = response.data.plan ?? response.data;
      const localize = (value) =>
        typeof value === 'string' && /[\u3400-\u9fff]/.test(value)
          ? finalText
          : Array.isArray(value)
            ? value.map(localize)
            : value && typeof value === 'object'
              ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, localize(v)]))
              : value;
      const localized = localize(plan);
      Object.assign(plan, localized, {
        directorAnalysis: dimensionText,
        eightDimensions: {
          narrative: { objective: dimensionText, conflict: dimensionText, beats: [dimensionText] },
          subject: {
            characters: [context.coreContext.characters[0].characterId],
            objects: [],
            referenceRelations: [],
          },
          space: {
            environment: dimensionText,
            characterPositions: [dimensionText],
            spatialRelations: [dimensionText],
          },
          rhythm: {
            pacing: dimensionText,
            tempoChanges: [dimensionText],
            pausePoints: [dimensionText],
          },
          cinematography: {
            shotSizes: [dimensionText],
            cameraMovements: [dimensionText],
            composition: [dimensionText],
            lensFeeling: [dimensionText],
          },
          lighting: {
            lighting: [dimensionText],
            atmosphere: [dimensionText],
            colorLanguage: [dimensionText],
          },
          performance: {
            actions: [dimensionText],
            facialExpressions: [dimensionText],
            gaze: [dimensionText],
            breathing: [dimensionText],
            dialoguePerformance: [dimensionText],
          },
          audio: {
            dialogue: [],
            ambience: [dimensionText],
            soundEffects: [dimensionText],
            music: [dimensionText],
          },
        },
        emotionArcs: [
          {
            subjectId: context.coreContext.characters[0].characterId,
            stages: [{ timeStart: 0, timeEnd: 30, emotion, intensity: 3 }],
          },
        ],
      });
      return response;
    };
    const director = await engine.generateWorkspaceDirector(context, transport, {
      maxRepairAttempts: 0,
    });
    assert.equal(director.planning.validation.valid, true);
    const ir = director.planning.directorIR.legacy;
    assert.equal(ir.globalDirection.narrativePriority.objective, dimensionText);
    assert.equal(ir.emotionArcs[0].stages[0].emotion, emotion);
    assert.equal(transport.requests.length, 1, 'language choice adds no translation call');
    const result = await engine.compileWorkspaceModel({
      director,
      selection: context.configuration,
      createdAt: '2026-11-02T13:00:00Z',
    });
    assert.ok(
      result.version.prompt.includes(
        languages.final === 'en' ? 'Detailed description:' : '详细描述:',
      ),
    );
    assert.equal(/[\u3400-\u9fff]/.test(result.version.prompt), languages.final === 'zh');
    assert.equal(transport.requests.length, 1);
    assert.equal(JSON.stringify(context), snapshot);
  });
}

for (const [duration, profile] of [
  [30, 'MOVIE'],
  [300, 'SHORT_DRAMA'],
  [600, undefined],
]) {
  test(`A07 root neutral planning preserves ${duration}s/${profile ?? 'legacy'} before target capability`, async () => {
    assert.equal(typeof engine.generateWorkspaceDirector, 'function');
    const { context, transport } = fixture(duration, profile);
    const before = JSON.stringify(context);
    const result = await engine.generateWorkspaceDirector(context, transport);
    assert.equal(result.planning.schemaVersion, core.DIRECTOR_PLANNING_RESULT_VERSION);
    assert.equal(result.planning.validation.valid, true);
    assert.equal(result.planning.directorIR.scenes[0].shots[0].duration, duration);
    assert.equal(result.planning.creativeStrategy?.profile, profile);
    assert.equal(result.sourceFingerprint, context.sourceFingerprint);
    assert.equal(JSON.stringify(context), before);
    for (const request of transport.requests)
      assert.doesNotMatch(
        request.prompt,
        /ref2va|<(?:Subject|Picture|Video|Audio) \d+>|"grammar"|"taskRelationships"/i,
      );
  });
}

test('A07 blocks aborted/required-gap execution before any planning model call', async () => {
  assert.equal(typeof engine.generateWorkspaceDirector, 'function');
  const { context, transport } = fixture(30);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    engine.generateWorkspaceDirector(context, transport, { signal: controller.signal }),
    { code: 'HAIRUIBO_PRM_E_0007' },
  );
  await assert.rejects(
    engine.generateWorkspaceDirector(
      { ...context, gaps: [{ field: 'location.geometry', required: true }] },
      transport,
    ),
    { code: 'HAIRUIBO_PRM_E_0003' },
  );
  assert.equal(transport.requests.length, 0);
  await assert.rejects(
    engine.generateWorkspaceDirector(context, transport, { maxRepairAttempts: 3 }),
    { code: 'HAIRUIBO_PRM_E_0005' },
  );
});

test('A07 sanitizes transport errors and does not persist raw secret failure content', async () => {
  assert.equal(typeof engine.generateWorkspaceDirector, 'function');
  const { context, transport } = fixture(30);
  await assert.rejects(
    engine.generateWorkspaceDirector(context, {
      // Complete PRIMARY parsing so this exercises a transport failure in the planning stage.
      parsePlanningRequest: (input) => transport.parsePlanningRequest(input),
      async generate() {
        throw new Error('api_key=must-never-be-exposed');
      },
    }),
    (error) => {
      assert.equal(error.code, 'HAIRUIBO_PRM_E_0011');
      assert.doesNotMatch(error.message, /must-never|api_key/);
      return true;
    },
  );
});

test('A07 cancellation during PRIMARY parsing rejects the late result before a planning call', async () => {
  assert.equal(typeof engine.generateWorkspaceDirector, 'function');
  const { context, transport } = fixture(30);
  const controller = new AbortController();
  const adapter = {
    generate: (request) => transport.generate(request),
    async parsePlanningRequest(input) {
      const parsed = await transport.parsePlanningRequest(input);
      controller.abort();
      return parsed;
    },
  };
  await assert.rejects(
    engine.generateWorkspaceDirector(context, adapter, { signal: controller.signal }),
    { code: 'HAIRUIBO_PRM_E_0007' },
  );
  assert.equal(transport.requests.length, 0);
});

test('A07 the configured canonical Gateway consumes the actual Core-owned PRIMARY schema and qualified planning stage', async () => {
  assert.equal(typeof engine.createDirectorPlanningAdapter, 'function');
  const configured = fixture(30, 'MOVIE');
  const { context, transport } = configured;
  const providerId = randomUUID();
  const modelId = randomUUID();
  const base = {
    createdAt: '2026-10-09T00:00:00.000Z',
    updatedAt: '2026-10-09T00:00:00.000Z',
    deletedAt: null,
  };
  const provider = {
    ...base,
    id: providerId,
    enabled: true,
    providerType: 'CUSTOM',
    providerMode: 'LOCAL',
    name: 'test-only',
    displayName: 'test-only',
    baseUrl: null,
    metadata: null,
  };
  const model = {
    ...base,
    id: modelId,
    providerId,
    enabled: true,
    modelId: 'opaque-planning-model',
    displayName: 'test-only',
    capabilities: '["TEXT_GENERATION","STRUCTURED_OUTPUT"]',
    supportsStructuredOutput: true,
    contextWindow: 32000,
    maxOutputTokens: 12000,
  };
  const requests = [];
  const gateway = {
    name: 'test-only-canonical-gateway',
    capabilities: ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'],
    async executeTask(task, request) {
      assert.equal(task, 'PROMPT_GENERATION');
      const coreRequest = request.data.request;
      requests.push(structuredClone(coreRequest));
      const response =
        coreRequest.metadata?.stage === 'semantic_envelope'
          ? { data: await transport.parsePlanningRequest(context.coreContext) }
          : await transport.generate(coreRequest);
      return {
        warnings: [],
        providerTraceId: null,
        modelProfileId: model.id,
        providerMetadata: null,
        data: { response },
      };
    },
  };
  const adapter = await engine.createDirectorPlanningAdapter({
    provider,
    model,
    credential: null,
    gateway,
    projectId: context.coreContext.project.id,
  });
  assert.equal(adapter.parsePlanningRequest, undefined);
  const result = await engine.generateWorkspaceDirector(context, adapter);
  assert.equal(result.planning.validation.valid, true);
  assert.equal(requests[0].metadata.stage, 'semantic_envelope');
  assert.match(requests[0].prompt, /"schema"/);
  assert.ok(
    requests.some((request) =>
      request.prompt.includes('Qualified model-neutral Director Planning input'),
    ),
  );
  assert.equal(result.planning.knowledgeIntegration.semanticParsing.method, 'generate_interface');
});
