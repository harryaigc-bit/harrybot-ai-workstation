import { expect, it } from 'vitest';
import type { PromptConfiguration } from './prompt-configuration';
import { updatePromptConfiguration } from './index';

const update = updatePromptConfiguration;
const legacy: PromptConfiguration = {
  professionalLevel: 'director',
  tokenMode: 'balanced',
  generationMode: 't2v',
  targetModel: 'h3',
  modelVersion: 'version-1',
  outputMode: 'hairuibo_native_h3',
};

it('accepts independent output languages without changing legacy configurations or their source', () => {
  const languages = { final: 'en', dimensions: 'zh', emotion: 'en' };
  expect(update(legacy, { outputLanguages: languages })).toMatchObject({
    outputLanguages: languages,
  });
  expect(update(legacy, {})).not.toHaveProperty('outputLanguages');
  expect(legacy).not.toHaveProperty('outputLanguages');
});

it.each([
  null,
  {},
  { final: 'en' },
  { final: 'zh', dimensions: 'fr', emotion: 'en' },
  { final: 'zh', dimensions: 'zh', emotion: 'en', source: 'en' },
])('rejects malformed output language selections %j', (outputLanguages) => {
  expect(() => update(legacy, { outputLanguages })).toThrow();
});

it('keeps legacy profile absent until an explicit profile patch', () => {
  expect(update).toBeTypeOf('function');
  const unchanged = update(legacy, {});
  expect(unchanged).toEqual(legacy);
  expect(unchanged).not.toHaveProperty('creativeProfile');
  expect(
    update({ ...legacy, creativeProfile: 'MOVIE' }, { creativeProfile: undefined }),
  ).not.toHaveProperty('creativeProfile');
  expect(legacy).not.toHaveProperty('creativeProfile');
});

it.each([
  ['MOVIE', 'quick', 'quality'],
  ['MOVIE', 'precision', 'balanced'],
  ['SHORT_DRAMA', 'professional', 'balanced'],
  ['SHORT_DRAMA', 'director', 'economy'],
] as const)(
  'preserves orthogonal controls for %s/%s/%s',
  (creativeProfile, professionalLevel, tokenMode) => {
    expect(update).toBeTypeOf('function');
    const before = { ...legacy, professionalLevel, tokenMode, generationMode: 'rv2v' as const };
    const configured = update(before, { creativeProfile });
    expect(configured).toEqual({ ...before, creativeProfile });
    expect(
      update(configured, {
        creativeProfile: creativeProfile === 'MOVIE' ? 'SHORT_DRAMA' : 'MOVIE',
      }),
    ).toEqual({
      ...configured,
      creativeProfile: creativeProfile === 'MOVIE' ? 'SHORT_DRAMA' : 'MOVIE',
    });
  },
);

it.each([
  { creativeProfile: null },
  { creativeProfile: 'FILM' },
  { professionalLevel: 'movie' },
  { tokenMode: 'quick' },
  { generationMode: 'base' },
  { modelVersion: '' },
  { capabilityProfileVersion: 'must-not-replace-model-version' },
])('rejects invalid or conflated controls %j', (patch) => {
  expect(update).toBeTypeOf('function');
  expect(() => update(legacy, patch)).toThrow();
});
