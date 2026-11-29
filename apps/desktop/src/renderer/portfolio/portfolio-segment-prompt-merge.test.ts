import { describe, expect, it } from 'vitest';
import type { PortfolioPromptBindingView } from '@hairuibo/portfolio-domain';
import {
  buildMergedSegmentPrompt,
  extractShotTiming,
  formatH3Timestamp,
} from './portfolio-segment-prompt-merge';

function makeBinding(input: {
  id: string;
  shotId: string;
  prompt: string;
  timing?: { start: number; end: number };
}): PortfolioPromptBindingView {
  return {
    binding: {
      id: input.id,
      promptVersionId: `pver_${input.id}`,
      provenance: {
        sourceId: `pver_${input.id}`,
        sourceRevision: '1',
        createdAt: '2026-11-23T06:00:00Z',
        confirmed: true,
      },
    } as unknown as PortfolioPromptBindingView['binding'],
    adopted: input.shotId.endsWith('-1'),
    version: {
      id: `pver_${input.id}`,
      shotId: input.shotId,
      prompt: input.prompt,
      version: 2,
      legacyVersion: { creation: { userEdited: false } },
      sourceDirectorIR: input.timing
        ? {
            irVersion: 'hairuibo-director-ir/2',
            legacy: {
              segments: [
                {
                  id: 'segment-3',
                  shots: [{ id: input.shotId, timing: input.timing }],
                },
              ],
            },
          }
        : undefined,
    } as unknown as PortfolioPromptBindingView['version'],
    configuration: { targetModel: 'minimax_h3' } as PortfolioPromptBindingView['configuration'],
    active: true,
    stale: false,
    needsRegeneration: false,
    sourceGap: false,
  };
}

describe('portfolio-segment-prompt-merge', () => {
  it('formats H3 timecodes accurately', () => {
    expect(formatH3Timestamp(0)).toBe('00:00.000');
    expect(formatH3Timestamp(6)).toBe('00:06.000');
    expect(formatH3Timestamp(65.5)).toBe('01:05.500');
    expect(formatH3Timestamp(-2)).toBe('00:00.000');
  });

  it('merges multi-shot ZH H3 prompts into one group with real timestamps and filtered Picture refs', () => {
    const sharedRefs =
      '<Picture 1>：外观/服装，支持 周建国；<Picture 2>：外观/服装，支持 陈默；<Picture 3>：外观/服装，支持 唐耀宗；<Picture 4>：外观/服装，支持 苏婉青；<Picture 5>：外观/服装，支持 林知夏';
    const b1 = makeBinding({
      id: 'pb-1',
      shotId: 'segment-3-shot-1',
      timing: { start: 0, end: 6 },
      prompt: `===== 提示词组 1 =====

详细描述:
[reference generation] 参考关系：${sharedRefs}

[Shot 1] At 00:00.000, 周建国处于栖霞里19号门内，双手猛地拉开门闩跨出门槛。

整体声景:
老木门轴吱呀声与黄铜钥匙叮当声。

非叙事配乐:
无非叙事配乐，凸显老周登场。`,
    });
    const b2 = makeBinding({
      id: 'pb-2',
      shotId: 'segment-3-shot-2',
      timing: { start: 6, end: 11 },
      prompt: `===== 提示词组 1 =====

详细描述:
[reference generation] 参考关系：${sharedRefs}

[Shot 1] At 00:00.000, 周建国处于门外青石板，慢悠悠晃起包边老蒲扇并察觉红纸。

整体声景:
老木门轴吱呀声与黄铜钥匙叮当声。

非叙事配乐:
无非叙事配乐，凸显老周登场。`,
    });

    expect(extractShotTiming(b1.version)).toEqual({ startSeconds: 0, endSeconds: 6 });
    expect(extractShotTiming(b2.version)).toEqual({ startSeconds: 6, endSeconds: 11 });

    const merged = buildMergedSegmentPrompt({
      bindings: [b1, b2],
      allowedCharacterNames: ['周建国'],
    });

    expect(merged.structured).toBe(true);
    expect(merged.language).toBe('zh');
    expect(merged.shotCount).toBe(2);
    expect(merged.text.match(/===== 提示词组 1 =====/g)?.length).toBe(1);
    expect(merged.text.match(/详细描述:/g)?.length).toBe(1);
    expect(merged.text.match(/整体声景:/g)?.length).toBe(1);
    expect(merged.text.match(/非叙事配乐:/g)?.length).toBe(1);
    expect(merged.text).toContain('[reference generation] 参考关系：<Picture 1>：外观/服装，支持 周建国');
    expect(merged.text).not.toContain('陈默');
    expect(merged.text).not.toContain('林知夏');
    expect(merged.text).toContain('[Shot 1] At 00:00.000, 周建国处于栖霞里19号门内，双手猛地拉开门闩跨出门槛。');
    expect(merged.text).toContain('[Shot 2] At 00:06.000, 周建国处于门外青石板，慢悠悠晃起包边老蒲扇并察觉红纸。');
  });

  it('drops unused character Picture refs on empty-cast segments while preserving non-character refs', () => {
    const b1 = makeBinding({
      id: 'pb-empty-1',
      shotId: 'segment-1-shot-1',
      timing: { start: 0, end: 13 },
      prompt: `===== 提示词组 1 =====

详细描述:
[reference generation] 参考关系：<Picture 1>：外观/服装，支持 周建国；已知内容：穿藏青棉布汗衫；<Picture 2>：外观/服装，支持 陈默；<Picture 6>：环境；已知内容：清晨湿润老街

[Shot 1] At 00:00.000, 空镜俯瞰清晨六点的栖霞里19号青石板老街。

整体声景:
远处隐约铜锣声与清晨虫鸣。

非叙事配乐:
无；除非用户明确要求非叙事配乐。`,
    });

    const withEnvKept = buildMergedSegmentPrompt({
      bindings: [b1],
      allowedCharacterNames: [],
    });
    expect(withEnvKept.text).toContain('[reference generation] 参考关系：<Picture 1>：环境；已知内容：清晨湿润老街');
    expect(withEnvKept.text).not.toContain('周建国');
    expect(withEnvKept.text).not.toContain('陈默');

    const bCharOnly = makeBinding({
      id: 'pb-empty-2',
      shotId: 'segment-2-shot-1',
      timing: { start: 0, end: 9 },
      prompt: `===== 提示词组 1 =====

详细描述:
[reference generation] 参考关系：<Picture 1>：外观/服装，支持 周建国；<Picture 2>：外观/服装，支持 陈默

[Shot 1] At 00:00.000, 街道办干事将《城市更新百日腾退通知书》贴上黑木门。

整体声景:
纸张拍打木门的脆响。

非叙事配乐:
无。`,
    });

    const cleanEmptyCast = buildMergedSegmentPrompt({
      bindings: [bCharOnly],
      allowedCharacterNames: [],
    });
    expect(cleanEmptyCast.text).not.toContain('[reference generation]');
    expect(cleanEmptyCast.text).not.toContain('参考关系');
    expect(cleanEmptyCast.text).toContain('详细描述:\n[Shot 1] At 00:00.000, 街道办干事');
  });

  it('keeps original Picture numbering untouched when shot prose explicitly references <Picture N>', () => {
    const b1 = makeBinding({
      id: 'pb-pic-1',
      shotId: 'segment-4-shot-1',
      timing: { start: 0, end: 5 },
      prompt: `===== 提示词组 1 =====

详细描述:
[reference generation] 参考关系：<Picture 1>：外观/服装，支持 周建国；<Picture 2>：外观/服装，支持 陈默

[Shot 1] At 00:00.000, <Picture 2>从门内探身望向天井。

整体声景:
门框轻响。

非叙事配乐:
无。`,
    });

    const result = buildMergedSegmentPrompt({
      bindings: [b1],
      allowedCharacterNames: ['陈默'],
    });
    expect(result.text).toContain(
      '<Picture 1>：外观/服装，支持 周建国；<Picture 2>：外观/服装，支持 陈默',
    );
  });

  it('merges English H3 prompts using English section headings and supporting filters', () => {
    const enRefs =
      '<Picture 1>：Appearance/clothing, supporting Alice；<Picture 2>：Appearance/clothing, supporting Bob';
    const b1 = makeBinding({
      id: 'pb-en-1',
      shotId: 'segment-5-shot-1',
      timing: { start: 0, end: 4 },
      prompt: `===== Prompt Group 1 =====

Detailed description:
[reference generation] Reference relationships: ${enRefs}

[Shot 1] At 00:00.000, Alice enters the courtyard quietly.

Overall soundscape:
Soft footsteps on wet flagstones.

Non-narrative music:
None, unless the user explicitly requests non-narrative music.`,
    });
    const b2 = makeBinding({
      id: 'pb-en-2',
      shotId: 'segment-5-shot-2',
      timing: { start: 4, end: 9 },
      prompt: `===== Prompt Group 1 =====

Detailed description:
[reference generation] Reference relationships: ${enRefs}

[Shot 1] At 00:00.000, Alice stops before the wooden door.

Overall soundscape:
Soft footsteps on wet flagstones.

Non-narrative music:
Sparse solo cello ostinato.`,
    });

    const merged = buildMergedSegmentPrompt({
      bindings: [b1, b2],
      allowedCharacterNames: ['Alice'],
    });
    expect(merged.structured).toBe(true);
    expect(merged.language).toBe('en');
    expect(merged.text.match(/===== Prompt Group 1 =====/g)?.length).toBe(1);
    expect(merged.text).toContain(
      '[reference generation] Reference relationships: <Picture 1>：Appearance/clothing, supporting Alice',
    );
    expect(merged.text).not.toContain('Bob');
    expect(merged.text).toContain('[Shot 1] At 00:00.000, Alice enters the courtyard quietly.');
    expect(merged.text).toContain('[Shot 2] At 00:04.000, Alice stops before the wooden door.');
    expect(merged.text).toContain('Non-narrative music:\nSparse solo cello ostinato.');
    expect(merged.text).not.toContain('unless the user explicitly requests non-narrative music');
  });

  it('falls back to raw concatenation for non-H3 plain text prompts', () => {
    const b1 = makeBinding({ id: 'pb-txt-1', shotId: 's-1', prompt: '第一镜纯文本描述' });
    const b2 = makeBinding({ id: 'pb-txt-2', shotId: 's-2', prompt: '第二镜纯文本描述' });

    const merged = buildMergedSegmentPrompt({ bindings: [b1, b2] });
    expect(merged.structured).toBe(false);
    expect(merged.language).toBe('unknown');
    expect(merged.shotCount).toBe(2);
    expect(merged.text).toBe('第一镜纯文本描述\n\n第二镜纯文本描述');
  });

  it('cleans up <Subject N> tags and empty-cast subject backfill on already-saved segments', () => {
    const dirtyRefs =
      '<Picture 1>：外观/服装，支持 周建国；<Picture 2>：外观/服装，支持 陈默';
    const b1 = makeBinding({
      id: 'pb-clean-1',
      shotId: 'segment-1-shot-1',
      timing: { start: 0, end: 5 },
      prompt: `===== 提示词组 1 =====

详细描述:
[reference generation] 参考关系：${dirtyRefs}

[Shot 1] At 00:00.000, 周建国；陈默处于清晨空巷，风吹动地上落叶；镜头结束状态：<Subject 2>未入画。

整体声景:
风吹落叶沙沙声。`,
    });

    const cleaned = buildMergedSegmentPrompt({
      bindings: [b1],
      allowedCharacterNames: [],
    });
    expect(cleaned.text).toContain('[Shot 1] At 00:00.000, 画面位于清晨空巷');
    expect(cleaned.text).not.toContain('周建国；陈默处于');
    expect(cleaned.text).not.toContain('<Subject 2>');
    expect(cleaned.text).toContain('镜头结束状态：陈默未入画。');
  });
});
