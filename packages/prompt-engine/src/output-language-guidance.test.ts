import { expect, it } from 'vitest';
import { withOutputLanguageGuidance } from './output-language-guidance';

it('requires same-language emotional performance in executable shot fields, not analysis-only text', () => {
  const result = withOutputLanguageGuidance({ purpose: 'precision_plan', prompt: 'original' });
  expect(result.prompt).toContain('global midpoint');
  expect(result.prompt).toContain('onset -> peak -> release');
  expect(result.prompt).not.toContain('externalExpression verbatim');
  expect(result.prompt).toContain('semanticInput alone does not execute');
  expect(result.prompt).toContain('every shot after the first');
  expect(result.prompt).toContain('表情逐渐从');
  expect(result.prompt).toContain('ACTOR ATTRIBUTION');
  expect(result.prompt).toContain('sourceId: performance');
  expect(result.prompt).toContain('镜头切至');
  const mixed = withOutputLanguageGuidance(
    { purpose: 'precision_plan', prompt: 'original' },
    { final: 'en', dimensions: 'zh', emotion: 'zh' },
  );
  expect(mixed.prompt).not.toContain('onset -> peak -> release');
  expect(mixed.prompt).not.toContain('表情逐渐从');
});

it('requests three independent languages in the existing planning call, not a translation call', () => {
  const source = { purpose: 'director_plan', prompt: 'original', systemPrompt: 'system' };
  const result = withOutputLanguageGuidance(source, {
    final: 'en',
    dimensions: 'zh',
    emotion: 'en',
  });
  expect(source.prompt).toBe('original');
  expect(result.prompt).toContain('segments / shots: English');
  expect(result.prompt).toContain('eightDimensions / directorAnalysis: Simplified Chinese');
  expect(result.prompt).toContain('emotionArcs: English');
  expect(result.prompt).toContain('Generate directly');
  expect(result.prompt).toContain('Do not return bilingual versions');
  expect(`${result.systemPrompt}\n${result.prompt}`.match(/HOST OUTPUT LANGUAGES —/g)).toHaveLength(
    1,
  );
});
it('defaults to Chinese regardless of the creation text, but does not change semantic parsing or segmentation', () => {
  expect(
    withOutputLanguageGuidance({ purpose: 'director_plan', prompt: 'English brief' }).prompt,
  ).toContain('segments / shots: Simplified Chinese');
  for (const stage of ['semantic_envelope', 'segmentation']) {
    const source = { purpose: 'director_plan', prompt: 'p', metadata: { stage } };
    expect(withOutputLanguageGuidance(source)).toBe(source);
  }
});
it('keeps ownership of story, emotion and storyboard stages intact', () => {
  const languages = { final: 'en', dimensions: 'zh', emotion: 'zh' } as const;
  const story = withOutputLanguageGuidance(
    { purpose: 'story_analyze', prompt: 'p' },
    languages,
  ).prompt;
  expect(story).toContain('eightDimensions / directorAnalysis: Simplified Chinese');
  expect(story).not.toContain('emotionArcs:');
  const emotion = withOutputLanguageGuidance(
    { purpose: 'emotion_direct', prompt: 'p' },
    languages,
  ).prompt;
  expect(emotion).toContain('emotionArcs: Simplified Chinese');
  expect(emotion).not.toContain('eightDimensions /');
  const shots = withOutputLanguageGuidance(
    { purpose: 'storyboard_plan', prompt: 'p' },
    languages,
  ).prompt;
  expect(shots).toContain('segments / shots: English');
  expect(shots).not.toContain('eightDimensions /');
});
