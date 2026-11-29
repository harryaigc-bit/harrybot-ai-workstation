import { describe, expect, it } from 'vitest';
import { loadDirectorCore } from './core-loader';

describe('Cross-model dialogue syntax divergence', () => {
  it('renders quoted lip-sync dialogue for H3 / Kling and colon-no-quotes + No subtitles. for Veo 3.1 / Omni 1.2', async () => {
    const core = await loadDirectorCore();
    const rawIr = core.buildDirectorIR({
      context: {
        platformId: 'movie',
        generationMode: 't2v',
        skillId: 'director',
        creationText: 'Lin Wan speaks softly on the rain platform.',
        characters: [{ characterId: 'char_lin', displayName: 'Lin Wan' }],
        materials: {},
        databaseContext: { idioms: [], actions: [], expressions: [], dialogueCases: [] },
        userConstraints: { required: [], forbidden: [] },
      },
      subjects: [
        { subjectKey: '<Subject 1>', sourceType: 'character', sourceId: 'char_lin', label: 'Lin Wan', description: 'coat' },
      ],
      labels: { subjects: [{ label: '<Subject 1>', id: 'char_lin' }], references: [] },
      plan: {
        directorAnalysis: 'Dialogue test',
        storyBeats: [],
        emotionArcs: [],
        segments: [
          {
            segmentIndex: 1,
            duration: 6,
            storyBeatIds: [],
            boundaryReason: 'test',
            taskRelationships: [],
            narrativePurpose: 'Deliver quiet line',
            shots: [
              {
                id: 'shot-1',
                startTime: 0,
                endTime: 6,
                shotSize: 'medium close-up',
                cameraMovement: 'static shot',
                subjects: ['<Subject 1>'],
                subjectActions: ['Lin Wan lifts her chin and speaks calmly'],
                expressions: ['steady eyes'],
                gaze: ['looks toward camera left'],
                breathing: [],
                environment: 'Station overhang',
                lighting: ['Soft rim light'],
                audio: { dialogue: ['The last train has departed.'], ambience: ['Rain'], effects: [] },
                endState: 'Holds stillness',
              },
            ],
            endState: { characters: [] },
          },
        ],
      },
    });
    const cloned = globalThis.structuredClone(rawIr) as unknown as {
      metadata: Record<string, unknown>;
      segments: { shots: { sound: { dialogue: Array<{ line: string; speakerId?: string; delivery?: string; language?: string }> } }[] }[];
      [k: string]: unknown;
    };
    cloned.segments[0]!.shots[0]!.sound.dialogue = [
      { line: 'The last train has departed.', speakerId: 'char_lin', delivery: 'softly', language: 'en' },
    ];
    const { metadata, ...body } = cloned;
    const ir = core.deepFreezeDirectorIR({
      ...body,
      metadata: { ...metadata, contentFingerprint: core.directorIRContentFingerprint(body as never) },
    } as never);

    const platform = core.createDefaultTargetPlatform();

    const h3 = platform.service.compile({
      directorIR: ir,
      targetModelId: 'minimax_h3',
      outputMode: 'hairuibo_native_h3',
      controls: { languagePolicy: 'en' },
    });
    expect(h3.renderedOutput?.text).toContain('"The last train has departed."');

    const kling = platform.service.compile({
      directorIR: ir,
      targetModelId: 'kling_3_0',
      outputMode: 'kling_official',
      controls: { languagePolicy: 'en' },
    });
    expect(kling.renderedOutput?.text).toContain('"The last train has departed."');

    const veo = platform.service.compile({
      directorIR: ir,
      targetModelId: 'veo_3_1',
      outputMode: 'gemini_vertex_compatible',
      controls: { languagePolicy: 'en' },
    });
    const veoText = veo.renderedOutput?.text ?? '';
    expect(veoText).toMatch(/says.*:\s*The last train has departed\./);
    expect(veoText).not.toContain('"The last train has departed."');
    expect(veoText).toContain('No subtitles.');

    const omni = platform.service.compile({
      directorIR: ir,
      targetModelId: 'google_omni_flash_1_2',
      outputMode: 'gemini_omni_api',
      controls: { languagePolicy: 'en' },
    });
    const omniText = omni.renderedOutput?.text ?? '';
    expect(omniText).toMatch(/says.*:\s*The last train has departed\./);
    expect(omniText).not.toContain('"The last train has departed."');
    expect(omniText).toContain('No subtitles.');
  });
});
