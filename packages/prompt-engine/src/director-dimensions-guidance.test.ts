import { expect, it } from 'vitest';
import { withDirectorDimensionsGuidance } from './director-dimensions-guidance';
it('gives planning stages the exact nested eight-dimension contract without changing the request', () => {
  const request = { purpose: 'director_plan', prompt: 'original' };
  const result = withDirectorDimensionsGuidance(request);
  expect(request.prompt).toBe('original');
  expect(result.prompt).toContain('HOST EIGHT DIMENSIONS');
  expect(result.prompt).toContain('"spatialRelations"');
  expect(result.prompt).toContain('"facialExpressions"');
  expect(result.prompt).toContain('"dialoguePerformance"');
  expect(result.prompt).toContain('string arrays');
});
it('leaves semantic parsing, segmentation and stages that do not own the dimensions unchanged', () => {
  for (const request of [
    { purpose: 'director_plan', prompt: 'p', metadata: { stage: 'semantic_envelope' } },
    { purpose: 'director_plan', prompt: 'p', metadata: { stage: 'segmentation' } },
    { purpose: 'emotion_direct', prompt: 'p' },
    { purpose: 'storyboard_plan', prompt: 'p' },
  ])
    expect(withDirectorDimensionsGuidance(request)).toBe(request);
});
