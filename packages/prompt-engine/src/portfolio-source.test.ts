import { it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { validatePromptContextInput } from './context-validation';
import type { PromptInput } from '@hairuibo/prompt-domain';
const config = {
  targetModel: 'minimax_h3',
  modelVersion: 'h3',
  outputMode: 'hairuibo_native_h3',
  professionalLevel: 'director',
  tokenMode: 'economy',
  generationMode: 't2v',
} as const;
it('keeps the script scene separate from the production episode and validates the explicit destination', () => {
  const input = {
    kind: 'SCRIPT',
    sceneHeadingBlockId: randomUUID(),
    portfolioUnit: { id: randomUUID(), kind: 'EPISODE' },
  } as unknown as PromptInput;
  expect(() => validatePromptContextInput(input, config, {})).not.toThrow();
  for (const unit of [
    { id: 'bad', kind: 'EPISODE' },
    { id: randomUUID(), kind: 'ACT' },
    { id: randomUUID(), kind: 'SCENE', extra: true },
  ])
    expect(() =>
      validatePromptContextInput(
        { ...input, portfolioUnit: unit } as unknown as PromptInput,
        config,
        {},
      ),
    ).toThrow();
});
