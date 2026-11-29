import { describe, expect, it } from 'vitest';
import { combinePrompt, splitCombined, NOT_COMPILED } from './prompt-combined';

const variant = (n: number, body: string): string => `===== 提示词组 1 =====\n\n${body}${n}\n`;
const plan = [
  {
    index: 0,
    startSeconds: 0,
    durationSeconds: 15,
    reason: 'a',
    shots: [{ shotId: 's1', versionId: 'v1', prompt: variant(1, '[Shot 1] 沙滩 ') }],
  },
  {
    index: 1,
    startSeconds: 15,
    durationSeconds: 15,
    reason: 'b',
    shots: [
      { shotId: 's2', versionId: 'v2', prompt: variant(2, '[Shot 1] 追球 ') },
      { shotId: 's3', versionId: 'v3', prompt: variant(3, '[Shot 1] 拥抱 ') },
    ],
  },
];

describe('combinePrompt — the whole plan in one prompt', () => {
  it('uses English generated-version markers and preserves English native headers when saving edits', () => {
    const combined = combinePrompt(
      [
        {
          index: 0,
          startSeconds: 0,
          durationSeconds: 10,
          reason: 'Wait',
          shots: [
            {
              shotId: 's1',
              versionId: 'v1',
              prompt:
                '===== Prompt Group 1 =====\n\nDetailed Description:\n[Shot 1] At 00:00.000, Wait.',
            },
          ],
        },
      ],
      'en',
    );
    expect(combined.text).toContain('===== Segment 1 / 1 · 0–10 s =====');
    expect(combined.text).toContain('--- Shot 1 / 1 ---');
    expect(combined.text).not.toMatch(/提示词组|片段|镜头|Prompt Group/);
    expect(
      splitCombined(combined.text.replace('Wait.', 'Read the message.'), combined.parts),
    ).toEqual({
      ok: true,
      edits: [
        {
          versionId: 'v1',
          text: '===== Prompt Group 1 =====\n\nDetailed Description:\n[Shot 1] At 00:00.000, Read the message.',
        },
      ],
    });
  });
  it('lists every shot of every segment in order, grouped by segment with its time range', () => {
    const { text, parts, segmentOffsets } = combinePrompt(plan);
    expect(text.indexOf('===== 片段 1 / 2 · 0–15 秒 =====')).toBe(0);
    expect(text).toContain('===== 片段 2 / 2 · 15–30 秒 =====');
    expect(text).toContain('--- 镜头 1 / 2 ---');
    expect(text).toContain('--- 镜头 2 / 2 ---');
    expect(text.indexOf('沙滩')).toBeLessThan(text.indexOf('追球'));
    expect(text.indexOf('追球')).toBeLessThan(text.indexOf('拥抱'));
    expect(parts.map((part) => part.shotId)).toEqual(['s1', 's2', 's3']);
    expect(segmentOffsets).toEqual([0, text.indexOf('===== 片段 2')]);
    // the stored first line of each version ("提示词组 1") is not repeated in the box
    expect(text).not.toContain('提示词组');
  });

  it('says so for a shot that has no compiled prompt yet', () => {
    const { text } = combinePrompt([
      { ...plan[0]!, shots: [{ shotId: 's1', versionId: null, prompt: '' }] },
    ]);
    expect(text).toContain(NOT_COMPILED);
  });
});

describe('splitCombined — an edit goes back to the version it belongs to', () => {
  it('an unchanged text changes nothing', () => {
    const combined = combinePrompt(plan);
    expect(splitCombined(combined.text, combined.parts)).toEqual({ ok: true, edits: [] });
  });

  it('only the edited shot is returned, with its stored first line restored', () => {
    const combined = combinePrompt(plan);
    const result = splitCombined(combined.text.replace('追球', '追红球'), combined.parts);
    expect(result).toEqual({
      ok: true,
      edits: [{ versionId: 'v2', text: '===== 提示词组 1 =====\n\n[Shot 1] 追红球 2' }],
    });
  });

  it('several edits, in several segments', () => {
    const combined = combinePrompt(plan);
    const result = splitCombined(
      combined.text.replace('沙滩', '海滩').replace('拥抱', '相拥'),
      combined.parts,
    );
    expect(result.ok && result.edits.map((edit) => edit.versionId)).toEqual(['v1', 'v3']);
  });

  it('refuses a text whose marker lines were removed or reordered', () => {
    const combined = combinePrompt(plan);
    for (const broken of [
      combined.text.replace('--- 镜头 2 / 2 ---\n', ''),
      combined.text.replace('===== 片段 2 / 2 · 15–30 秒 =====\n', ''),
    ]) {
      const result = splitCombined(broken, combined.parts);
      expect(result.ok).toBe(false);
      expect(!result.ok && result.reason).toContain('请保留每个“=====片段”和“---镜头”分隔行');
    }
  });

  it('an edit of the placeholder of an uncompiled shot is ignored (there is nothing to edit)', () => {
    const combined = combinePrompt([
      { ...plan[0]!, shots: [{ shotId: 's1', versionId: null, prompt: '' }] },
    ]);
    expect(splitCombined(combined.text.replace(NOT_COMPILED, '随便写'), combined.parts)).toEqual({
      ok: true,
      edits: [],
    });
  });
});
