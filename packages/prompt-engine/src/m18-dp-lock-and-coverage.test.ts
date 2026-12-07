import { describe, expect, it } from 'vitest';
import type { SceneDpLockRow } from '@hairuibo/database';
import type { PromptConfiguration } from '@hairuibo/prompt-domain';
import type { PromptModelAdapter } from '@prompt-skills/h3-prompt-director';
import {
  buildPromptContext,
  createPromptSourceFingerprint,
  planCoverageSheet,
  readPromptFactsSync,
  sanitizeCompiledPromptText,
  withSceneDpLockGuidance,
} from './index';
import { usePromptFactFixture } from './testing/fact-fixture';

const fixture = usePromptFactFixture();
const movieConfig: PromptConfiguration = {
  creativeProfile: 'MOVIE',
  planningMode: 'COVERAGE',
  professionalLevel: 'director',
  tokenMode: 'balanced',
  generationMode: 't2v',
  targetModel: 'minimax_h3',
  modelVersion: 'h3',
  outputMode: 'hairuibo_native_h3',
};

describe('M18 DP Lock & Coverage planner prompt-engine integration', () => {
  it('[FIX-3a] preserves exact legacy SHA-256 fingerprint when sceneDpLock is absent, null, or disabled', () => {
    const baselineFacts = readPromptFactsSync(fixture.projectId, fixture.selection, fixture.readers);
    const baselineHash = createPromptSourceFingerprint(baselineFacts, { kind: 'SCRIPT' }, {});

    const nullLockFacts = readPromptFactsSync(fixture.projectId, fixture.selection, {
      ...fixture.readers,
      sceneDpLock: () => null,
    });
    expect(nullLockFacts).not.toHaveProperty('dpLock');
    expect(createPromptSourceFingerprint(nullLockFacts, { kind: 'SCRIPT' }, {})).toBe(baselineHash);

    const disabledLockRow: SceneDpLockRow = {
      id: 'dp-disabled',
      projectId: fixture.projectId,
      sceneId: fixture.scene.id,
      enabled: false,
      keyLightDirection: 'LEFT_45_HIGH',
      contrastRatio: '4:1',
      colorTempKelvin: 4800,
      lutPresetId: null,
      colorPaletteNotes: null,
      defaultFocalMm: 35,
      dofStyle: 'SHALLOW',
      aspectRatio: '21:9',
      blockingPresetId: null,
      axisRuleNote: null,
      spatialAnchorAssetIds: [],
      createdAt: '2026-12-06T00:00:00.000Z',
      updatedAt: '2026-12-06T00:00:00.000Z',
    };
    const disabledFacts = readPromptFactsSync(fixture.projectId, fixture.selection, {
      ...fixture.readers,
      sceneDpLock: () => disabledLockRow,
    });
    expect(disabledFacts).not.toHaveProperty('dpLock');
    expect(createPromptSourceFingerprint(disabledFacts, { kind: 'SCRIPT' }, {})).toBe(baselineHash);

    // Enabling DP Lock and mutating colorTempKelvin changes the fingerprint
    const warmLockFacts = readPromptFactsSync(fixture.projectId, fixture.selection, {
      ...fixture.readers,
      sceneDpLock: () => ({ ...disabledLockRow, enabled: true, colorTempKelvin: 3200 }),
    });
    const coolLockFacts = readPromptFactsSync(fixture.projectId, fixture.selection, {
      ...fixture.readers,
      sceneDpLock: () => ({ ...disabledLockRow, enabled: true, colorTempKelvin: 6500 }),
    });
    const warmHash = createPromptSourceFingerprint(warmLockFacts, { kind: 'SCRIPT' }, {});
    const coolHash = createPromptSourceFingerprint(coolLockFacts, { kind: 'SCRIPT' }, {});
    expect(warmHash).not.toBe(baselineHash);
    expect(coolHash).not.toBe(warmHash);
  });

  it('[FIX-3b] changes fingerprint when portfolioShotId setupSpec lensMm or axisSide changes', () => {
    const shotId = 'shot-cu-1';
    const baseSetup = {
      shotId,
      segmentId: 'seg-1',
      label: 'CU 林岚',
      coverageRole: 'CU',
      lensMm: 85,
      axisSide: 'LEFT',
    };
    const f1 = readPromptFactsSync(
      fixture.projectId,
      fixture.selection,
      {
        ...fixture.readers,
        portfolioSetup: () => baseSetup,
      },
      { portfolioShotId: shotId },
    );
    const f2 = readPromptFactsSync(
      fixture.projectId,
      fixture.selection,
      {
        ...fixture.readers,
        portfolioSetup: () => ({ ...baseSetup, lensMm: 50, axisSide: 'RIGHT' }),
      },
      { portfolioShotId: shotId },
    );
    const input = {
      kind: 'SCRIPT' as const,
      portfolioSegmentId: '00000000-0000-4000-8000-000000000010',
      portfolioShotId: shotId,
    };
    expect(createPromptSourceFingerprint(f1, input, {})).not.toBe(
      createPromptSourceFingerprint(f2, input, {}),
    );
  });

  it('[FIX-6a] injects DP Lock + setup guidance cleanly and strips any leaked internal engineering labels', async () => {
    const facts = readPromptFactsSync(
      fixture.projectId,
      fixture.selection,
      {
        ...fixture.readers,
        sceneDpLock: () => ({
          id: 'dp-1',
          projectId: fixture.projectId,
          sceneId: fixture.scene.id,
          enabled: true,
          keyLightDirection: 'BACK_RIM',
          contrastRatio: '8:1',
          colorTempKelvin: 4500,
          lutPresetId: 'teal_amber',
          colorPaletteNotes: '冷蓝雨夜暗部点缀暖橘路灯',
          defaultFocalMm: 35,
          dofStyle: 'SHALLOW',
          aspectRatio: '2.39:1',
          blockingPresetId: null,
          axisRuleNote: '摄影机保持站台西侧',
          spatialAnchorAssetIds: [],
          createdAt: '2026-12-06T00:00:00.000Z',
          updatedAt: '2026-12-06T00:00:00.000Z',
        }),
        portfolioSetup: () => ({
          shotId: '00000000-0000-4000-8000-000000000099',
          segmentId: '00000000-0000-4000-8000-000000000010',
          label: '林岚反应特写',
          coverageRole: 'CU',
          lensMm: 85,
          axisSide: 'LEFT',
          coverageStartOffsetSec: 2,
          coverageDurationSec: 5,
        }),
      },
      { portfolioShotId: '00000000-0000-4000-8000-000000000099' },
    );

    const ctx = await buildPromptContext(
      facts,
      {
        kind: 'SCRIPT',
        portfolioSegmentId: '00000000-0000-4000-8000-000000000010',
        portfolioShotId: '00000000-0000-4000-8000-000000000099',
      },
      movieConfig,
    );

    const wrapped = withSceneDpLockGuidance(
      { purpose: 'director_plan', prompt: 'Original director prompt', systemPrompt: 'Base sys' },
      ctx,
    );
    expect(wrapped.prompt).toContain('85mm');
    expect(wrapped.prompt).toContain('4500K');
    expect(wrapped.prompt).toContain('2.39:1');

    const cleaned = sanitizeCompiledPromptText(
      '[HOST SCENE DP LOCK] axisSide: LEFT xMeters: 2.1 AU12 Low-key 4500K 85mm close-up shot.',
    );
    expect(cleaned).not.toContain('[HOST SCENE DP LOCK]');
    expect(cleaned).not.toContain('axisSide:');
    expect(cleaned).not.toContain('xMeters:');
    expect(cleaned).not.toContain('AU12');
    expect(cleaned).toContain('Low-key 4500K 85mm close-up shot.');
  });

  it('[FIX-6b] enforces per-model duration ceilings and 180-degree axis rules with 1 repair attempt', async () => {
    let calls = 0;
    const veoAdapter: PromptModelAdapter = {
      generate: async () => {
        calls += 1;
        if (calls === 1) {
          // Violates veo_3_1 8s cap on first attempt (setup duration 12s)
          return {
            text: JSON.stringify({
              totalSeconds: 12,
              beats: [
                {
                  durationSeconds: 12,
                  reason: '过长机位测试',
                  setups: [
                    {
                      label: 'Master',
                      coverageRole: 'MASTER',
                      lensMm: 35,
                      axisSide: 'LEFT',
                      coverageStartOffsetSec: 0,
                      coverageDurationSec: 12,
                    },
                    {
                      label: 'CU',
                      coverageRole: 'CU',
                      lensMm: 85,
                      axisSide: 'LEFT',
                      coverageStartOffsetSec: 2,
                      coverageDurationSec: 6,
                    },
                  ],
                },
              ],
            }),
          };
        }
        return {
          text: JSON.stringify({
            totalSeconds: 8,
            beats: [
              {
                durationSeconds: 8,
                reason: '收手机节拍',
                setups: [
                  {
                    label: 'Master 全景',
                    coverageRole: 'MASTER',
                    cameraSlot: 'CAM_A',
                    lensMm: 35,
                    axisSide: 'LEFT',
                    coverageStartOffsetSec: 0,
                    coverageDurationSec: 8,
                  },
                  {
                    label: '林岚特写',
                    coverageRole: 'CU',
                    cameraSlot: 'CAM_B',
                    lensMm: 85,
                    axisSide: 'LEFT',
                    coverageStartOffsetSec: 2,
                    coverageDurationSec: 5,
                  },
                ],
              },
            ],
          }),
        };
      },
    };

    const plan = await planCoverageSheet(veoAdapter, {
      creationText: '林岚收起手机。',
      targetModel: 'veo_3_1',
      generationMode: 't2v',
      maxSegmentSeconds: 15,
    });
    expect(calls).toBe(2);
    expect(plan.maxSetupSeconds).toBe(8);
    expect(plan.beats[0]?.setups[0]?.coverageDurationSec).toBe(8);

    // Axis violation (LEFT + RIGHT in same beat) always rejected after retries
    const axisBreakingAdapter: PromptModelAdapter = {
      generate: async () => ({
        text: JSON.stringify({
          totalSeconds: 8,
          beats: [
            {
              durationSeconds: 8,
              reason: '越轴测试',
              setups: [
                {
                  label: 'Master',
                  coverageRole: 'MASTER',
                  lensMm: 35,
                  axisSide: 'LEFT',
                  coverageStartOffsetSec: 0,
                  coverageDurationSec: 8,
                },
                {
                  label: 'OTS 反打',
                  coverageRole: 'OTS',
                  lensMm: 50,
                  axisSide: 'RIGHT',
                  coverageStartOffsetSec: 1,
                  coverageDurationSec: 6,
                },
              ],
            },
          ],
        }),
      }),
    };
    await expect(
      planCoverageSheet(axisBreakingAdapter, {
        creationText: '越轴测试',
        targetModel: 'google_omni_flash_1_2',
        generationMode: 'fl2v',
      }),
    ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0021' });
  });
});
