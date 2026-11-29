import { describe, expect, it } from 'vitest';
import type { HairuiboDirectorIR } from '@prompt-skills/h3-prompt-director';
import { loadDirectorCore } from './core-loader';
import { resolveModelModeMaxSegmentSeconds } from './smart-segmentation';

function makeOmniIR(
  core: Awaited<ReturnType<typeof loadDirectorCore>>,
  mutate: (ir: { -readonly [K in keyof HairuiboDirectorIR]: HairuiboDirectorIR[K] }) => void,
): HairuiboDirectorIR {
  const ir = core.buildDirectorIR({
    context: {
      platformId: 'movie',
      generationMode: 't2v',
      skillId: 'director',
      creationText: 'Lin Wan walks across a rainy train platform.',
      characters: [{ characterId: 'char_lin', displayName: 'Lin Wan' }],
      materials: {},
      databaseContext: { idioms: [], actions: [], expressions: [], dialogueCases: [] },
      userConstraints: { required: ['Keep pocket watch visible'], forbidden: ['crying'] },
    },
    subjects: [
      {
        subjectKey: '<Subject 1>',
        sourceType: 'character',
        sourceId: 'char_lin',
        label: 'Lin Wan',
        description: 'Beige trench coat',
      },
    ],
    labels: { subjects: [{ label: '<Subject 1>', id: 'char_lin' }], references: [] },
    plan: {
      directorAnalysis: 'Tense departure',
      storyBeats: [],
      emotionArcs: [],
      segments: [
        {
          segmentIndex: 1,
          duration: 10,
          storyBeatIds: [],
          boundaryReason: 'test',
          taskRelationships: [],
          narrativePurpose: 'Approach the gate',
          shots: [
            {
              id: 'shot-1',
              startTime: 0,
              endTime: 10,
              shotSize: 'medium shot',
              cameraMovement: 'push in',
              subjects: ['<Subject 1>'],
              subjectActions: ['char_lin walks toward the exit'],
              expressions: ['eyes focused'],
              gaze: ['looks ahead'],
              breathing: [],
              environment: 'Rainy station platform',
              lighting: ['Cool overhead neon'],
              audio: { dialogue: [], ambience: ['Rain'], effects: [] },
              endState: 'Paused at the gate',
            },
          ],
          endState: { characters: [] },
        },
      ],
    },
  }) as unknown as { -readonly [K in keyof HairuiboDirectorIR]: HairuiboDirectorIR[K] };
  const draft = globalThis.structuredClone(ir);
  mutate(draft);
  const { metadata, ...body } = draft;
  return core.deepFreezeDirectorIR({
    ...body,
    metadata: { ...metadata, contentFingerprint: core.directorIRContentFingerprint(body) },
  }) as HairuiboDirectorIR;
}

describe('Gemini Omni 1.2 Flash hard limits & mode duration segmentation', () => {
  it('clamps fl2v durations over 10s to 10s and emits degraded issue OMNI_FL2V_DURATION_CLAMPED', async () => {
    const core = await loadDirectorCore();
    const compiler = new core.OmniFamilyCompiler();
    const profile = core.createVerifiedOmniCapabilityProfile();
    const ir = makeOmniIR(core, (draft) => {
      draft.sourceContext = { ...draft.sourceContext, generationKind: 'fl2v' };
      draft.references = [
        { id: 'f1', kind: 'image', role: 'first_frame', purpose: 'first_frame', subjectIds: [], hasMediaPayload: false },
        { id: 'f2', kind: 'image', role: 'last_frame', purpose: 'last_frame', subjectIds: [], hasMediaPayload: false },
      ];
      draft.segments = [{ ...draft.segments[0]!, durationSeconds: 12 }];
    });
    const res = compiler.compile(ir, { outputMode: 'gemini_omni_api', targetCapability: profile });
    expect(res.status).toBe('compiled');
    expect(res.output?.compiled.clips[0]?.effectiveDurationSeconds).toBe(10);
    expect(res.output?.compiled.clips[0]?.clampedFromSeconds).toBe(12);
    expect(res.issues.some((i) => i.code === 'OMNI_FL2V_DURATION_CLAMPED' && i.status === 'degraded')).toBe(true);
  });

  it('degrades reference videos > 1 for 11-15s clips and reports references=degraded', async () => {
    const core = await loadDirectorCore();
    const compiler = new core.OmniFamilyCompiler();
    const profile = core.createVerifiedOmniCapabilityProfile();
    const ir = makeOmniIR(core, (draft) => {
      draft.sourceContext = { ...draft.sourceContext, generationKind: 'r2v' };
      draft.segments = [{ ...draft.segments[0]!, durationSeconds: 14 }];
      draft.references = [
        { id: 'v1', kind: 'video', role: 'reference_video', purpose: 'motion', subjectIds: [], description: 'walk cycle', hasMediaPayload: false },
        { id: 'v2', kind: 'video', role: 'reference_video', purpose: 'camera', subjectIds: [], description: 'dolly push', hasMediaPayload: false },
      ];
    });
    const res = compiler.compile(ir, { outputMode: 'gemini_omni_api', targetCapability: profile });
    expect(res.status).toBe('compiled');
    const kept = res.output!.compiled.references.filter((r) => r.kind === 'video' && !r.degradedToText);
    const downgraded = res.output!.compiled.references.filter((r) => r.kind === 'video' && r.degradedToText);
    expect(kept).toHaveLength(1);
    expect(downgraded).toHaveLength(1);
    expect(res.issues.some((i) => i.code === 'OMNI_REFERENCE_VIDEO_LIMIT_DEGRADED' && i.status === 'degraded')).toBe(true);
  });

  it('caps r2v images at 6 (API) and 3 (google_flow_compatible) while preserving text constraints', async () => {
    const core = await loadDirectorCore();
    const compiler = new core.OmniFamilyCompiler();
    const profile = core.createVerifiedOmniCapabilityProfile();
    const images = Array.from({ length: 7 }, (_, i) => ({
      id: `img-${i + 1}`,
      kind: 'image' as const,
      role: 'reference_image' as const,
      purpose: 'appearance' as const,
      subjectIds: [],
      description: `detail-${i + 1}`,
      hasMediaPayload: false,
    }));
    const ir = makeOmniIR(core, (draft) => {
      draft.sourceContext = { ...draft.sourceContext, generationKind: 'r2v' };
      draft.references = images;
    });

    const apiRes = compiler.compile(ir, { outputMode: 'gemini_omni_api', targetCapability: profile });
    expect(apiRes.output!.compiled.references.filter((r) => !r.degradedToText)).toHaveLength(6);
    expect(apiRes.output!.compiled.references.filter((r) => r.degradedToText)).toHaveLength(1);
    expect(apiRes.output!.rendered.text).toContain('Keep pocket watch visible');

    const flowRes = compiler.compile(ir, { outputMode: 'google_flow_compatible', targetCapability: profile });
    expect(flowRes.output!.compiled.references.filter((r) => !r.degradedToText)).toHaveLength(3);
    expect(flowRes.output!.compiled.references.filter((r) => r.degradedToText)).toHaveLength(4);
  });

  it('computes dynamic segmentation ceilings for veo_3_1 (8s) and google_omni_flash_1_2 fl2v (10s)', () => {
    expect(resolveModelModeMaxSegmentSeconds('veo_3_1', 't2v', 15)).toBe(8);
    expect(resolveModelModeMaxSegmentSeconds('google_omni_flash_1_2', 't2v', 15)).toBe(15);
    expect(resolveModelModeMaxSegmentSeconds('google_omni_flash_1_2', 'fl2v', 15)).toBe(10);
    expect(resolveModelModeMaxSegmentSeconds('kling_3_0', 'r2v', 15)).toBe(10);
  });
});
