import { expect, it } from 'vitest';
import type { PromptConfiguration } from '@hairuibo/prompt-domain';
import { projectPromptControls } from './index';

const config: PromptConfiguration = {
  creativeProfile: 'MOVIE',
  professionalLevel: 'quick',
  tokenMode: 'economy',
  generationMode: 'r2v',
  targetModel: 'seedance-2.0',
  modelVersion: '2.0',
  outputMode: 'native',
};

it('maps seven orthogonal host controls to separate planning and compilation values', () => {
  const project = projectPromptControls;
  expect(project).toBeTypeOf('function');
  expect(project(config)).toEqual({
    planning: { creativeProfile: 'MOVIE', skillId: 'quick', tokenMode: 'economy' },
    compilation: {
      targetModel: 'seedance-2.0',
      modelVersion: '2.0',
      outputMode: 'native',
      generationMode: 'r2v',
    },
  });
});
