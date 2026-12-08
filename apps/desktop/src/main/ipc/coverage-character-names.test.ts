import { expect, it } from 'vitest';
import { resolveCoverageCharacters } from './coverage-character-names';
it('returns the unknown names rather than silently discarding them', () => {
  expect(resolveCoverageCharacters(['Ａlice', 'missing'], new Map([['alice', 'id-1']]))).toEqual({
    targetCharacterIds: ['id-1'], droppedCharacterNames: ['missing'],
  });
});
it('keeps known names and accepts an empty list', () => {
  expect(resolveCoverageCharacters([], new Map())).toEqual({ targetCharacterIds: [], droppedCharacterNames: [] });
});
