import { describe, expect, it } from 'vitest';
import { loadDirectorCore } from './core-loader';
import { createWorkspaceModelAdapter, listWorkspaceModels } from './model-selection';

describe('Director Core TargetRegistry & OmniAdapter integrity', () => {
  it('passes all 11 TargetRegistryValidator checks and separates veo_3_1 from google_omni_flash_1_2', async () => {
    const core = await loadDirectorCore();
    const integrity = core.validateDefaultTargetRegistries();
    expect(integrity.valid).toBe(true);
    expect(integrity.checks).toHaveLength(11);
    expect(integrity.issues).toEqual([]);

    const platform = core.createDefaultTargetPlatform();
    const veo = platform.models.get('veo_3_1');
    const omni = platform.models.get('google_omni_flash_1_2');
    expect(veo?.family).toBe('veo');
    expect(omni?.family).toBe('omni');
    expect(omni?.displayName).toBe('Gemini Omni 1.2 Flash');
    expect(omni?.supportedGenerationModes).toEqual([
      't2v',
      'i2v',
      'fl2v',
      'r2v',
      'v2v',
      'rv2v',
    ]);
    expect(omni?.supportedOutputModes.map((m) => m.id)).toEqual([
      'hairuibo_native',
      'gemini_omni_api',
      'google_flow_compatible',
    ]);
  });

  it('instantiates top-level core.OmniAdapter and exposes google_omni_flash_1_2 in workspace models', async () => {
    const core = await loadDirectorCore();
    expect(typeof core.OmniAdapter).toBe('function');
    const directAdapter = new core.OmniAdapter();
    expect(directAdapter.modelId).toBe('google_omni_flash_1_2');

    const models = await listWorkspaceModels();
    const omniOption = models.find((m) => m.definition.id === 'google_omni_flash_1_2');
    expect(omniOption?.compileAvailable).toBe(true);
    expect(omniOption?.definition.family).toBe('omni');

    const selected = await createWorkspaceModelAdapter({
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode: 'r2v',
      targetModel: 'google_omni_flash_1_2',
      modelVersion: '1.2',
      outputMode: 'gemini_omni_api',
      outputLanguages: { final: 'en', dimensions: 'zh', emotion: 'zh' },
    });
    expect(selected.adapter.modelId).toBe('google_omni_flash_1_2');
    expect(selected.definition.family).toBe('omni');
  });
});
