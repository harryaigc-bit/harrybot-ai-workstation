import { describe, expect, it } from 'vitest';
import type { HairuiboDirectorIR } from '@prompt-skills/h3-prompt-director';
import { loadDirectorCore } from './core-loader';

function buildFixtureIR(
  core: Awaited<ReturnType<typeof loadDirectorCore>>,
  kind: 't2v' | 'v2v' | 'rv2v' = 'rv2v',
): HairuiboDirectorIR {
  return core.buildDirectorIR({
    context: {
      platformId: 'movie',
      generationMode: kind,
      skillId: 'director',
      creationText: 'Lin Wan inspects a compass in rain.',
      characters: [{ characterId: 'char_lin', displayName: 'Lin Wan' }],
      materials:
        kind === 't2v'
          ? {}
          : {
              sourceVideo: { materialId: 'vid-src', kind: 'video', sourceVideoUsage: 'editing', description: 'original take' },
              ...(kind === 'rv2v'
                ? { referenceImages: [{ materialId: 'img-1', kind: 'image', referencePurpose: 'appearance', subjectBindings: ['char_lin'], description: 'beige coat' }] }
                : {}),
            },
      databaseContext: { idioms: [], actions: [], expressions: [], dialogueCases: [] },
      userConstraints: { required: ['Keep compass needle moving'], forbidden: ['blurry text'] },
    },
    subjects: [
      { subjectKey: '<Subject 1>', sourceType: 'character', sourceId: 'char_lin', label: 'Lin Wan', description: 'beige trench coat' },
    ],
    labels: {
      subjects: [{ label: '<Subject 1>', id: 'char_lin' }],
      references:
        kind === 't2v'
          ? []
          : [
              { label: '<Video 1>', id: 'vid-src' },
              ...(kind === 'rv2v' ? [{ label: '<Picture 1>', id: 'img-1' }] : []),
            ],
    },
    plan: {
      directorAnalysis: 'Focused reveal',
      storyBeats: [],
      emotionArcs: [],
      segments: [
        {
          segmentIndex: 1,
          duration: 8,
          storyBeatIds: [],
          boundaryReason: 'test',
          taskRelationships: kind === 't2v' ? [] : ['video_editing'],
          narrativePurpose: 'Turn dial in rain',
          shots: [
            {
              id: 'shot-1',
              startTime: 0,
              endTime: 8,
              shotSize: 'close-up',
              cameraMovement: 'push in slowly',
              subjects: ['<Subject 1>'],
              subjectActions: ['{{subject:char_lin}} steps forward, pauses, and opens the compass'],
              expressions: ['eyes narrow subtly'],
              gaze: ['looks down at dial'],
              breathing: [],
              environment: 'Rainy courtyard',
              lighting: ['Cool blue backlight'],
              audio: { dialogue: [], ambience: ['rain patter'], effects: ['metallic click'] },
              endState: 'Holds compass steady',
            },
          ],
          endState: { characters: [] },
        },
      ],
    },
  });
}

describe('Cross-model prompt hygiene & Gemini Omni stateful edit contract', () => {
  it('gemini_omni_api resolves placeholders, emits zero deprecated tags, and injects stateful preservation clause', async () => {
    const core = await loadDirectorCore();
    const compiler = new core.OmniFamilyCompiler();
    const profile = core.createVerifiedOmniCapabilityProfile();

    const rv2v = compiler.compile(buildFixtureIR(core, 'rv2v'), {
      outputMode: 'gemini_omni_api',
      targetCapability: profile,
      targetOptions: { family: 'omni', previousInteractionId: 'inter-prev-1' },
    });
    expect(rv2v.status).toBe('compiled');
    const text = rv2v.output!.rendered.text;
    expect(text).toContain('Keep everything else identical.');
    expect(text).not.toMatch(core.DEPRECATED_OMNI_CONTROL_PATTERN);
    expect(text).not.toMatch(core.FACS_AU_LEAK_PATTERN);
    expect(text).not.toMatch(core.INTERNAL_DIAGNOSTIC_PATTERN);
    expect(text).not.toMatch(core.FORM_LABEL_LEAK_PATTERN);
  });

  it('produces zero form labels, AU codes, JSON coordinates, or diagnostic tags across all 5 active model families', async () => {
    const core = await loadDirectorCore();
    const platform = core.createDefaultTargetPlatform();
    const ir = buildFixtureIR(core, 't2v');
    for (const [targetModelId, outputMode] of [
      ['minimax_h3', 'hairuibo_native_h3'],
      ['seedance_2_0', 'official_compatible'],
      ['kling_3_0', 'kling_official'],
      ['veo_3_1', 'gemini_vertex_compatible'],
      ['google_omni_flash_1_2', 'gemini_omni_api'],
    ] as const) {
      const compiled = platform.service.compile({
        directorIR: ir,
        targetModelId,
        outputMode,
        controls: { languagePolicy: targetModelId === 'veo_3_1' || targetModelId === 'google_omni_flash_1_2' ? 'en' : 'zh' },
      });
      expect(compiled.status, targetModelId).toBe('compiled');
      const renderedText = compiled.renderedOutput?.text ?? '';
      expect(renderedText, targetModelId).not.toMatch(core.FORM_LABEL_LEAK_PATTERN);
      expect(renderedText, targetModelId).not.toMatch(core.FACS_AU_LEAK_PATTERN);
      expect(renderedText, targetModelId).not.toMatch(core.INTERNAL_DIAGNOSTIC_PATTERN);
    }
  });
});
