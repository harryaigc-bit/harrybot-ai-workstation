import { expect, it } from 'vitest';
import type { PromptConfiguration, PromptInput } from '@hairuibo/prompt-domain';
import {
  readPromptFacts,
  buildPromptContext,
  generateWorkspaceDirector,
  loadDirectorCore,
} from './index';
import { usePromptFactFixture } from './testing/fact-fixture';

const build = buildPromptContext;
const fixture = usePromptFactFixture();
const config: PromptConfiguration = {
  professionalLevel: 'director',
  tokenMode: 'balanced',
  generationMode: 't2v',
  targetModel: 'h3',
  modelVersion: 'h3-version',
  outputMode: 'hairuibo_native_h3',
};

it('builds a sourced natural-language context without planning or target grammar', async () => {
  expect(build).toBeTypeOf('function');
  const facts = await readPromptFacts(fixture.projectId, fixture.selection, fixture.readers);
  const result = await build(
    facts,
    { kind: 'NATURAL_LANGUAGE', text: '等待消息后收起手机' },
    config,
    { targetDuration: 300, required: ['收起手机'], forbidden: ['哭泣'] },
  );
  expect(result.coreContext.creationText).toContain('等待消息后收起手机');
  expect(result.coreContext.targetDuration).toBe(300);
  expect(result.coreContext.userConstraints).toEqual({
    required: ['收起手机'],
    forbidden: ['哭泣'],
  });
  expect(result.coreContext).not.toHaveProperty('h3GrammarPreference');
  expect(result).not.toHaveProperty('directorPlanning');
  expect(
    result.sourceProvenance.some(
      (source: { sourceId: string }) => source.sourceId === fixture.script.document.id,
    ),
  ).toBe(true);
});

it('uses the real public Script Parser and Script Intelligence while retaining authored block order', async () => {
  expect(build).toBeTypeOf('function');
  const facts = await readPromptFacts(fixture.projectId, fixture.selection, fixture.readers);
  const result = await build(facts, { kind: 'SCRIPT', direction: '保持克制' }, config);
  expect(result.script).toBeDefined();
  expect(result.script?.parsed.sourceText).toBe(
    fixture.script.blocks.map((block) => block.text).join('\n'),
  );
  expect(result.script?.intelligence.scriptSource).toEqual(result.script?.directorSource);
  expect(result.script?.parsed.scenes[0]?.id).toBe('scene-1');
  expect(result.script?.intelligence.scriptSource.scenes[0]?.id).toBe(fixture.scene.id);
  expect(result.script?.intelligence.scriptSource.scenes[0]?.actions).toEqual(
    result.script?.parsed.scenes[0]?.actions,
  );
  expect(
    result.script?.intelligence.scenes.every(
      (scene: { shots: unknown[] }) => scene.shots.length === 0,
    ),
  ).toBe(true);
  expect(result.coreContext.creationText).toContain(fixture.script.blocks[0]?.text);
});

it('keeps source fingerprint identical across profile, model and path/timestamp changes', async () => {
  expect(build).toBeTypeOf('function');
  const facts = await readPromptFacts(fixture.projectId, fixture.selection, fixture.readers);
  const input: PromptInput = { kind: 'SCRIPT' };
  const first = await build(facts, input, config);
  const relocated = globalThis.structuredClone(facts);
  relocated.project.value = {
    ...relocated.project.value,
    storagePath: 'different/private/path',
    updatedAt: '2099-01-01T00:00:00.000Z',
  };
  relocated.project.source.revision = '2099-01-01T00:00:00.000Z';
  const second = await build(relocated, input, {
    ...config,
    creativeProfile: 'SHORT_DRAMA',
    targetModel: 'veo',
    modelVersion: 'veo-3',
    outputMode: 'native',
  });
  expect(second.sourceFingerprint).toBe(first.sourceFingerprint);
  expect(second.coreContext.platformId).toBe(first.coreContext.platformId);
  expect(JSON.stringify(second.coreContext)).not.toContain('different/private/path');
  expect(second.coreContext.characters).toEqual(first.coreContext.characters);
});

it('changes fingerprint for authored input, source facts and Script contentVersion changes', async () => {
  expect(build).toBeTypeOf('function');
  const facts = await readPromptFacts(fixture.projectId, fixture.selection, fixture.readers);
  const first = await build(facts, { kind: 'SCRIPT' }, config);
  const changed = globalThis.structuredClone(facts);
  if (changed.script)
    changed.script.value = {
      ...changed.script.value,
      document: {
        ...changed.script.value.document,
        contentVersion: changed.script.value.document.contentVersion + 1,
      },
    };
  expect((await build(changed, { kind: 'SCRIPT' }, config)).sourceFingerprint).not.toBe(
    first.sourceFingerprint,
  );
  expect(
    (await build(facts, { kind: 'SCRIPT', direction: '改变创作要求' }, config)).sourceFingerprint,
  ).not.toBe(first.sourceFingerprint);
});

it('rejects missing Script, blank natural input, invalid controls/configuration and required gaps', async () => {
  expect(build).toBeTypeOf('function');
  const facts = await readPromptFacts(
    fixture.projectId,
    { characters: [], assets: [] },
    fixture.readers,
  );
  await expect(build(facts, { kind: 'SCRIPT' }, config)).rejects.toMatchObject({
    code: 'HAIRUIBO_PRM_E_0002',
  });
  await expect(
    build(facts, { kind: 'NATURAL_LANGUAGE', text: '  ' }, config),
  ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0005' });
  await expect(
    build(facts, { kind: 'NATURAL_LANGUAGE', text: '等待' }, config, { targetDuration: -1 }),
  ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0005' });
  await expect(
    build(facts, { kind: 'NATURAL_LANGUAGE', text: '等待' }, { ...config, modelVersion: '' }),
  ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0005' });
  facts.requiredFacts = ['location.geometry'];
  await expect(
    build(facts, { kind: 'NATURAL_LANGUAGE', text: '等待' }, config),
  ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0003' });
});

it('智能分段: the app sets no duration of its own; only the user’s own target reaches the context, and the switch is part of the source', async () => {
  const facts = await readPromptFacts(fixture.projectId, fixture.selection, fixture.readers);
  const long = '字'.repeat(184);
  const on = await build(facts, { kind: 'NATURAL_LANGUAGE', text: long }, config, {
    smartSegmentation: true,
  });
  // no estimate (it used to be 4 characters per second): the API model decides the total during generation
  expect(on.coreContext).not.toHaveProperty('targetDuration');
  const explicit = await build(facts, { kind: 'NATURAL_LANGUAGE', text: long }, config, {
    smartSegmentation: true,
    targetDuration: 30,
  });
  expect(explicit.coreContext.targetDuration).toBe(30);
  const off = await build(facts, { kind: 'NATURAL_LANGUAGE', text: long }, config, {});
  expect(off.coreContext).not.toHaveProperty('targetDuration');
  // turning it on makes earlier results out of date; off keeps old fingerprints
  expect(on.sourceFingerprint).not.toBe(off.sourceFingerprint);
  const offExplicit = await build(facts, { kind: 'NATURAL_LANGUAGE', text: long }, config, {
    smartSegmentation: false,
  });
  expect(offExplicit.sourceFingerprint).toBe(off.sourceFingerprint);
});

it('智能分段: only a boolean is accepted', async () => {
  const facts = await readPromptFacts(fixture.projectId, fixture.selection, fixture.readers);
  for (const bad of ['yes', 1, null, {}])
    await expect(
      build(facts, { kind: 'NATURAL_LANGUAGE', text: '等待' }, config, {
        smartSegmentation: bad as never,
      }),
    ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0005' });
});

it.each([false, true])(
  'passes a stated one-minute total to Core with smart segmentation %s',
  async (smartSegmentation) => {
    const facts = await readPromptFacts(fixture.projectId, fixture.selection, fixture.readers);
    const input: PromptInput = {
      kind: 'NATURAL_LANGUAGE',
      text: '一个小男孩和狗在沙滩上玩耍，有一个小女孩想要过来和男孩一起玩，720p，16：9，1分钟',
    };
    const result = await build(facts, input, config, { smartSegmentation });
    expect(result.coreContext.targetDuration).toBe(60);
    expect(
      (await build(facts, input, config, { smartSegmentation, targetDuration: 30 })).coreContext
        .targetDuration,
    ).toBe(30);
  },
);

it.each([
  ['总时长：90秒', 90],
  ['一分钟', 60],
  ['1 minute', 60],
  ['时长1分30秒', 90],
  ['小女孩等待3秒后走过来', undefined],
  ['720p，16：9', undefined],
  ['总时长30秒，时长60秒', undefined],
])('reads an unambiguous total, not action timing: %s', async (text, seconds) => {
  const facts = await readPromptFacts(fixture.projectId, fixture.selection, fixture.readers);
  const result = await build(facts, { kind: 'NATURAL_LANGUAGE', text }, config);
  expect(result.coreContext.targetDuration).toBe(seconds);
});

it('the same 60s model plan fails with the old 10s fallback, then completes with the authored total', async () => {
  const facts = await readPromptFacts(fixture.projectId, fixture.selection, fixture.readers);
  const result = await build(facts, { kind: 'NATURAL_LANGUAGE', text: '沙滩玩耍，1分钟' }, config);
  const path = '../../../docs/m09/precheck/fixtures/h04-inputs.mjs';
  const { DeterministicPlanningModel } = await import(/* @vite-ignore */ path);
  const model = new DeterministicPlanningModel();
  const id = result.coreContext.characters[0]!.characterId;
  const adapter = {
    async parsePlanningRequest(context: typeof result.coreContext) {
      const parsed = await model.parsePlanningRequest(context);
      parsed.characterContexts[0].characterId = id;
      parsed.observableEvidence[0].characterId = id;
      return parsed;
    },
    async generate(request: Parameters<typeof model.generate>[0]) {
      const response = await model.generate(request);
      const plan = JSON.parse(JSON.stringify(response.data).replaceAll('<Subject 1>', id));
      plan.segments[0].duration = 60;
      plan.segments[0].shots[0].endTime = 60;
      plan.storyBeats[0].estimatedDuration = 60;
      plan.emotionArcs = [
        {
          subjectId: id,
          stages: [
            [0, 14],
            [14, 26],
            [26, 40],
            [40, 60],
          ].map(([timeStart, timeEnd]) => ({
            timeStart,
            timeEnd,
            emotion: '克制',
            intensity: 2,
            trigger: '阅读消息',
            externalExpression: '克制',
          })),
        },
      ];
      return { data: plan };
    },
  };
  const core = await loadDirectorCore();
  const old = structuredClone(result.coreContext);
  delete old.targetDuration;
  await expect(
    core.generateDirectorPlan({ context: old, skillId: 'director', apiAdapter: adapter }),
  ).rejects.toMatchObject({
    name: 'DirectorPlanningValidationError',
    validation: {
      errors: Array.from({ length: 3 }, () =>
        expect.objectContaining({ code: 'INVALID_EMOTION_STAGE_TIME' }),
      ),
    },
  });
  const completed = await generateWorkspaceDirector(result, adapter);
  expect(completed.planning.validation.errors).toHaveLength(0);
  expect(
    completed.planning.directorIR.legacy.segments.reduce((n, s) => n + s.durationSeconds, 0),
  ).toBe(60);
  // two full Director Core plans (about 20 s on an idle machine): the suite's 30 s limit is too close under load
}, 120_000);

it('uses authored scene estimatedDurationSeconds in SCRIPT mode when controls.targetDuration is absent', async () => {
  const facts = await readPromptFacts(fixture.projectId, fixture.selection, fixture.readers);
  if (!facts.script) throw new Error('missing script fixture');
  const scriptWithDuration = globalThis.structuredClone(facts);
  const baseBlock = scriptWithDuration.script!.value.blocks[0]!;
  const headingId = baseBlock.id;
  scriptWithDuration.script!.value = {
    ...scriptWithDuration.script!.value,
    blocks: [
      {
        ...baseBlock,
        index: 0,
        type: 'SCENE_HEADING',
        text: '第1场 外/内景 栖霞里天井 日 预计时长：8分钟',
      },
      {
        ...baseBlock,
        id: 'b850e75a-9e31-4667-8d43-b1a05841a0fd',
        index: 1,
        type: 'ACTION',
        text: '林知夏站在天井里仰望雨幕。',
      },
    ],
  };
  const fromHeading = await build(
    scriptWithDuration,
    { kind: 'SCRIPT', sceneHeadingBlockId: headingId },
    config,
  );
  expect(fromHeading.coreContext.targetDuration).toBe(480);

  const overridden = await build(
    scriptWithDuration,
    { kind: 'SCRIPT', sceneHeadingBlockId: headingId },
    config,
    { targetDuration: 60 },
  );
  expect(overridden.coreContext.targetDuration).toBe(60);
});
