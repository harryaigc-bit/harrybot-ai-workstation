import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import type { PromptConfiguration } from './prompt-configuration';

const fields = [
  'outputLanguages',
  'creativeProfile',
  'planningMode',
  'professionalLevel',
  'tokenMode',
  'generationMode',
  'targetModel',
  'modelVersion',
  'outputMode',
];

function invalid(): never {
  throw new HairuiboError(
    PROMPT_ERROR_CODES.PROMPT_INVALID_CONFIGURATION,
    'Invalid independent prompt configuration.',
  );
}

export function isPromptConfigurationRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function assertPromptConfiguration(value: unknown): asserts value is PromptConfiguration {
  if (
    !isPromptConfigurationRecord(value) ||
    Object.keys(value).some((key) => !fields.includes(key))
  )
    invalid();
  for (const [field, values] of [
    ['professionalLevel', ['quick', 'director', 'professional', 'precision']],
    ['tokenMode', ['quality', 'balanced', 'economy']],
    ['generationMode', ['t2v', 'i2v', 'fl2v', 'r2v', 'v2v', 'rv2v']],
  ] as const) {
    const selected = value[field];
    if (typeof selected !== 'string' || !values.some((allowed) => selected === allowed)) invalid();
  }
  const profile = value['creativeProfile'];
  if (profile !== undefined && profile !== 'MOVIE' && profile !== 'SHORT_DRAMA') invalid();
  const planningMode = value['planningMode'];
  if (planningMode !== undefined && planningMode !== 'LINEAR' && planningMode !== 'COVERAGE') {
    invalid();
  }
  if (planningMode === 'COVERAGE' && profile !== 'MOVIE') invalid();
  const languages = value['outputLanguages'];
  if (
    languages !== undefined &&
    (!isPromptConfigurationRecord(languages) ||
      Object.keys(languages).some((key) => !['final', 'dimensions', 'emotion'].includes(key)) ||
      ['final', 'dimensions', 'emotion'].some(
        (key) => languages[key] !== 'zh' && languages[key] !== 'en',
      ))
  )
    invalid();
  for (const field of ['targetModel', 'modelVersion', 'outputMode']) {
    const selected = value[field];
    if (typeof selected !== 'string' || !selected.trim() || selected.length > 200) invalid();
  }
}
