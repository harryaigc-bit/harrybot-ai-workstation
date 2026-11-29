import { expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { validatePromptFactSelection } from './index';

it('detaches the selected IDs without replacing omitted facts or selected states', () => {
  expect(validatePromptFactSelection).toBeTypeOf('function');
  const projectId = randomUUID();
  const input = {
    characters: [{ characterId: randomUUID(), stateId: randomUUID() }],
    assets: [randomUUID()],
  };
  const validated = validatePromptFactSelection(projectId, input);
  expect(validated).toEqual(input);
  expect(validated).not.toBe(input);
  expect(validated).not.toHaveProperty('scriptId');
});

it('rejects invalid, duplicated and excessive IDs before a source service call', () => {
  expect(validatePromptFactSelection).toBeTypeOf('function');
  const id = randomUUID();
  expect(() => validatePromptFactSelection('invalid', { characters: [], assets: [] })).toThrow();
  expect(() => validatePromptFactSelection(id, { characters: [], assets: [id, id] })).toThrow();
  expect(() =>
    validatePromptFactSelection(id, {
      characters: [],
      assets: Array.from({ length: 101 }, randomUUID),
    }),
  ).toThrow();
});
