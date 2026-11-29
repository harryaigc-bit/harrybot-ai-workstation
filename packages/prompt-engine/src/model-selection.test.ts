import { expect, it } from 'vitest';
import type { PromptConfiguration } from '@hairuibo/prompt-domain';
import { loadDirectorCore, createWorkspaceModelAdapter, listWorkspaceModels } from './index';

const createAdapter = createWorkspaceModelAdapter;
const listModels = listWorkspaceModels;

it('forwards the selected final-output language to native compilation without altering other panel preferences', async () => {
  const configuration: PromptConfiguration = {
    professionalLevel: 'director',
    tokenMode: 'balanced',
    generationMode: 't2v',
    targetModel: 'minimax_h3',
    modelVersion: 'h3',
    outputMode: 'hairuibo_native_h3',
    outputLanguages: { final: 'en', dimensions: 'zh', emotion: 'zh' },
  };
  const before = structuredClone(configuration);
  const selected = await createAdapter(configuration);
  expect(selected.adapterOptions.controls?.languagePolicy).toBe('en');
  expect(configuration).toEqual(before);
});

it('lists actual six implemented definitions and preserves reserved unavailable models', async () => {
  expect(listModels).toBeTypeOf('function');
  const models = await listModels();
  expect(
    models.filter((entry: { compileAvailable: boolean }) => entry.compileAvailable),
  ).toHaveLength(6);
  expect(
    models
      .filter((entry: { definition: { reserved: boolean } }) => entry.definition.reserved)
      .every((entry: { compileAvailable: boolean }) => !entry.compileAvailable),
  ).toBe(true);
});

it.each(['minimax_h3', 'seedance_2_0', 'seedance_2_5', 'kling_3_0', 'veo_3_1', 'google_omni_flash_1_2'])(
  'uses the existing public %s adapter with independently selected definition.version',
  async (targetModel) => {
    expect(createAdapter).toBeTypeOf('function');
    const core = await loadDirectorCore();
    const definition = core
      .defaultTargetModelDefinitions()
      .find((entry) => entry.id === targetModel);
    expect(definition).toBeDefined();
    if (!definition) return;
    const config: PromptConfiguration = {
      targetModel,
      modelVersion: definition.version,
      outputMode: definition.defaultOutputMode ?? '',
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode: 't2v',
    };
    const selection = await createAdapter(config);
    expect(selection.adapter.modelId).toBe(targetModel);
    expect(selection.definition.version).toBe(config.modelVersion);
    await expect(
      createAdapter({ ...config, modelVersion: 'capabilityProfileVersion-is-not-modelVersion' }),
    ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0006' });
    await expect(createAdapter({ ...config, outputMode: 'unknown-output' })).rejects.toMatchObject({
      code: 'HAIRUIBO_PRM_E_0006',
    });
  },
);

it.each([
  'hairuibo_native_h3',
  'aimixer_director',
  'imbutus_minimax_director',
  'eaglering_refdirector',
])('forwards explicit H3 output mode %s without deriving other controls', async (outputMode) => {
  expect(createAdapter).toBeTypeOf('function');
  const config: PromptConfiguration = {
    targetModel: 'minimax_h3',
    modelVersion: 'h3',
    outputMode,
    professionalLevel: 'precision',
    tokenMode: 'economy',
    generationMode: 'r2v',
  };
  const selected = await createAdapter(config);
  expect(selected.adapterOptions).toMatchObject({ outputMode, generationMode: 'r2v' });
  expect(config.professionalLevel).toBe('precision');
  expect(config.tokenMode).toBe('economy');
});

it.each(['runway_gen_4_5', 'luma_ray_3_2', 'not-registered'])(
  'rejects reserved/unknown %s rather than constructing fake READY adapters',
  async (targetModel) => {
    expect(createAdapter).toBeTypeOf('function');
    await expect(
      createAdapter({
        targetModel,
        modelVersion: 'unknown',
        outputMode: 'hairuibo_native',
        professionalLevel: 'director',
        tokenMode: 'balanced',
        generationMode: 't2v',
      }),
    ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0006' });
  },
);

it('keeps bundled unknown duration/reference capability values unknown', async () => {
  const models = await listModels();
  const seedance = models.find((item) => item.definition.id === 'seedance_2_0');
  expect(seedance?.capability?.maxSingleClipDurationSeconds).toBeNull();
  expect(seedance?.capability?.referenceImage.supported).toBeNull();
});

it('rejects capability target/version/mode mismatch without aliasing capabilityVersion to modelVersion', async () => {
  const core = await loadDirectorCore();
  const profile = core.createDefaultTargetPlatform().capabilities.get('minimax_h3');
  expect(profile).toBeDefined();
  if (!profile) return;
  const config: PromptConfiguration = {
    targetModel: 'minimax_h3',
    modelVersion: 'h3',
    outputMode: 'hairuibo_native_h3',
    professionalLevel: 'director',
    tokenMode: 'balanced',
    generationMode: 'r2v',
  };
  for (const mismatch of [
    { ...profile, targetModelId: 'veo_3_1' },
    { ...profile, modelVersion: 'capability-version' },
    { ...profile, supportedGenerationModes: ['t2v'] },
  ]) {
    await expect(
      createAdapter(config, {
        targetCapabilityOverride: { profile: mismatch, source: 'test_override' },
      }),
    ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0006' });
  }
});
