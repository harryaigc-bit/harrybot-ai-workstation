import { describe, expect, it } from 'vitest';
import type { PromptModelAdapter } from '@prompt-skills/h3-prompt-director';
import { buildSegmentationRequest, planSegmentation } from './smart-segmentation';
describe('smart-segmentation script vs natural-language handling', () => {
  it('instructs SCRIPT mode without explicitSeconds to ignore diegetic time words and setup blocks', () => {
    const prompt = buildSegmentationRequest(
      '{"userDirection":"","authoredScript":"第1场 实验室\\n【场景需求】废旧地下室\\n【道具需求】怀表\\n林舟把表调快五分钟。\\n顾临：还有三小时天亮。"}',
      undefined,
      null,
      15,
      5,
      undefined,
      'SCRIPT',
    );
    expect(prompt).toContain('dramatic screenplay scene');
    expect(prompt).toContain('NEVER treat them as the video totalSeconds');
    expect(prompt).toContain('【场景需求】');
    expect(prompt).toContain('【道具需求】');
    expect(prompt).toContain('出场人物');
    expect(prompt).not.toContain('ONLY treat explicitly labeled video/scene target durations');
  });

  it('pins totalSeconds in SCRIPT mode when explicitSeconds is supplied while still filtering setup notes', () => {
    const prompt = buildSegmentationRequest(
      '{"authoredScript":"第2场 车站"}',
      180,
      null,
      15,
      5,
      undefined,
      'SCRIPT',
    );
    expect(prompt).toContain('totalSeconds MUST be exactly 180');
    expect(prompt).toContain('ONLY weigh actual performable on-screen action');
  });

  it('runs planSegmentation in SCRIPT mode with variable durations between min and max bounds', async () => {
    let capturedPrompt = '';
    const adapter = {
      generate: async (req: { prompt: string }) => {
        capturedPrompt = req.prompt;
        return {
          text: JSON.stringify({
            totalSeconds: 26,
            requestedByUser: false,
            segments: [
              { seconds: 6, reason: '林舟推门进入实验室环顾四周', characters: ['林舟'] },
              { seconds: 12, reason: '两人围绕实验台激烈争执', characters: ['林舟', '顾临'] },
              { seconds: 8, reason: '特写怀表指针定格，警报响起', props: ['怀表'] },
            ],
          }),
        };
      },
    } as unknown as PromptModelAdapter;

    const plan = await planSegmentation(adapter, {
      creationText: '第1场 实验室\n【道具需求】怀表\n林舟：把表调快五分钟。',
      inputKind: 'SCRIPT',
      maxSegmentSeconds: 15,
      minSegmentSeconds: 5,
    });

    expect(capturedPrompt).toContain('dramatic screenplay scene');
    expect(plan.totalSeconds).toBe(26);
    expect(plan.segments.map((s) => s.seconds)).toEqual([6, 12, 8]);
  });
});
