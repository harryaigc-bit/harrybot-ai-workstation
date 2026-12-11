import { describe, expect, it } from 'vitest';
import type { PromptModelAdapter } from '@prompt-skills/h3-prompt-director';
import { HairuiboError } from '@hairuibo/error-codes';
import { planCoverageSheet } from './coverage-planner';

function stubAdapter(replies: readonly Record<string, unknown>[]): PromptModelAdapter {
  let idx = 0;
  return {
    generate: async () => {
      const payload = replies[Math.min(idx, replies.length - 1)]!;
      idx += 1;
      return { text: JSON.stringify(payload) };
    },
  } as PromptModelAdapter;
}

describe('coverage-planner', () => {
  it('rejects a Beat whose durationSeconds exceeds model effectiveMaxSeconds (tela_h3 10.1s)', async () => {
    const adapter = stubAdapter([
      {
        totalSeconds: 12,
        beats: [
          {
            durationSeconds: 12,
            reason: '长段对话未按 Tela 10.1s 上限拆分',
            setups: [
              {
                label: 'A机 全景',
                coverageRole: 'MASTER',
                cameraSlot: 'A机',
                coverageStartOffsetSec: 0,
                coverageDurationSec: 12,
              },
              {
                label: 'B机 近景',
                coverageRole: 'CU',
                cameraSlot: 'B机',
                coverageStartOffsetSec: 2,
                coverageDurationSec: 10,
              },
            ],
          },
        ],
      },
    ]);

    await expect(
      planCoverageSheet(adapter, {
        creationText: '第1场 实验室 对话',
        targetModel: 'tela_h3',
        generationMode: 't2v',
        explicitSeconds: 12,
      }),
    ).rejects.toThrowError(HairuiboError);
  });

  it('rejects a Beat when MASTER setup does not cover full Beat starting at 0s', async () => {
    const adapter = stubAdapter([
      {
        totalSeconds: 14,
        beats: [
          {
            durationSeconds: 14,
            reason: '节拍主镜偷懒只拍半段',
            setups: [
              {
                label: 'A机 全景',
                coverageRole: 'MASTER',
                cameraSlot: 'A机',
                coverageStartOffsetSec: 0,
                coverageDurationSec: 10,
              },
              {
                label: 'B机 过肩',
                coverageRole: 'OTS',
                cameraSlot: 'B机',
                coverageStartOffsetSec: 2,
                coverageDurationSec: 10,
              },
              {
                label: 'C机 特写',
                coverageRole: 'CU',
                cameraSlot: 'C机',
                coverageStartOffsetSec: 4,
                coverageDurationSec: 10,
              },
            ],
          },
        ],
      },
    ]);

    await expect(
      planCoverageSheet(adapter, {
        creationText: '第1场 夜雨街头',
        targetModel: 'minimax_h3',
        generationMode: 't2v',
        explicitSeconds: 14,
      }),
    ).rejects.toThrowError(/missing full-beat MASTER or WIDE/);
  });

  it('accepts a valid 3-Beat Coverage sheet aligned to targetSeconds with 2.0x-4.0x coverage ratio', async () => {
    const adapter = stubAdapter([
      {
        totalSeconds: 42,
        beats: [
          {
            durationSeconds: 14,
            reason: '林舟推门进入档案室，环顾四周确认无人',
            characters: ['林舟'],
            scenes: ['档案室'],
            setups: [
              {
                label: 'A机 门厅全景',
                coverageRole: 'MASTER',
                cameraSlot: 'A机',
                lensMm: 28,
                axisSide: 'LEFT',
                coverageStartOffsetSec: 0,
                coverageDurationSec: 14,
              },
              {
                label: 'B机 过肩跟拍',
                coverageRole: 'OTS',
                cameraSlot: 'B机',
                lensMm: 50,
                axisSide: 'LEFT',
                coverageStartOffsetSec: 2,
                coverageDurationSec: 10,
              },
              {
                label: 'C机 怀表特写',
                coverageRole: 'INSERT',
                cameraSlot: 'C机',
                lensMm: 85,
                axisSide: 'NEUTRAL',
                coverageStartOffsetSec: 6,
                coverageDurationSec: 6,
              },
            ],
          },
          {
            durationSeconds: 14,
            reason: '顾沉从阴影走出，与林舟交锋质问',
            characters: ['林舟', '顾沉'],
            scenes: ['档案室'],
            setups: [
              {
                label: 'A机 双人关系全景',
                coverageRole: 'MASTER',
                cameraSlot: 'A机',
                lensMm: 35,
                axisSide: 'LEFT',
                coverageStartOffsetSec: 0,
                coverageDurationSec: 14,
              },
              {
                label: 'B机 林舟过肩反打',
                coverageRole: 'OTS',
                cameraSlot: 'B机',
                lensMm: 50,
                axisSide: 'LEFT',
                coverageStartOffsetSec: 1,
                coverageDurationSec: 11,
              },
              {
                label: 'C机 顾沉面部特写',
                coverageRole: 'CU',
                cameraSlot: 'C机',
                lensMm: 85,
                axisSide: 'LEFT',
                coverageStartOffsetSec: 3,
                coverageDurationSec: 9,
              },
            ],
          },
          {
            durationSeconds: 14,
            reason: '林舟交出封条文件后转身离去',
            characters: ['林舟', '顾沉'],
            scenes: ['档案室'],
            props: ['封条文件'],
            setups: [
              {
                label: 'A机 走廊大景收尾',
                coverageRole: 'MASTER',
                cameraSlot: 'A机',
                lensMm: 28,
                axisSide: 'LEFT',
                coverageStartOffsetSec: 0,
                coverageDurationSec: 14,
              },
              {
                label: 'B机 文件递交近景',
                coverageRole: 'MCU',
                cameraSlot: 'B机',
                lensMm: 50,
                axisSide: 'LEFT',
                coverageStartOffsetSec: 2,
                coverageDurationSec: 10,
              },
              {
                label: 'C机 顾沉反应镜头',
                coverageRole: 'REACTION',
                cameraSlot: 'C机',
                lensMm: 85,
                axisSide: 'LEFT',
                coverageStartOffsetSec: 5,
                coverageDurationSec: 8,
              },
            ],
          },
        ],
      },
    ]);

    const plan = await planCoverageSheet(adapter, {
      creationText: '第1场 档案室交锋',
      targetModel: 'minimax_h3',
      generationMode: 't2v',
      explicitSeconds: 42,
    });

    expect(plan.totalSeconds).toBe(42);
    expect(plan.maxSetupSeconds).toBe(15);
    expect(plan.beats).toHaveLength(3);
    const totalRaw = plan.beats.reduce(
      (sum, b) => sum + b.setups.reduce((sSum, st) => sSum + st.coverageDurationSec, 0),
      0,
    );
    const ratio = totalRaw / plan.totalSeconds;
    expect(ratio).toBeGreaterThanOrEqual(2.0);
    expect(ratio).toBeLessThanOrEqual(4.0);
  });
});
