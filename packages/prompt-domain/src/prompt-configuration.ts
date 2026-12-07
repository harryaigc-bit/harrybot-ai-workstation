/** Explicit user controls; none are inferred from a different control or fact. */
export type PromptOutputLanguage = 'zh' | 'en';
export interface PromptOutputLanguages {
  final: PromptOutputLanguage;
  dimensions: PromptOutputLanguage;
  emotion: PromptOutputLanguage;
}
export function recommendedFinalOutputLanguageForModel(targetModel: string): PromptOutputLanguage {
  return targetModel === 'veo_3_1' || targetModel === 'google_omni_flash_1_2' ? 'en' : 'zh';
}

export function recommendedMaxSegmentSecondsForModelMode(
  targetModel: string,
  generationMode: PromptConfiguration['generationMode'],
): number {
  if (targetModel === 'veo_3_1') return 8;
  if (targetModel === 'google_omni_flash_1_2') return generationMode === 'fl2v' ? 10 : 15;
  if (targetModel === 'kling_3_0') return 10;
  return 15;
}

export function resolvePromptOutputLanguages(value?: PromptOutputLanguages): PromptOutputLanguages {
  return {
    final: value?.final ?? 'zh',
    dimensions: value?.dimensions ?? 'zh',
    emotion: value?.emotion ?? 'zh',
  };
}
export type PromptPlanningMode = 'LINEAR' | 'COVERAGE';

export interface PromptConfiguration {
  /** Generation-time languages; changing them never translates an existing Version. */
  outputLanguages?: PromptOutputLanguages;
  creativeProfile?: 'MOVIE' | 'SHORT_DRAMA';
  planningMode?: PromptPlanningMode;
  professionalLevel: 'quick' | 'director' | 'professional' | 'precision';
  tokenMode: 'quality' | 'balanced' | 'economy';
  generationMode: 't2v' | 'i2v' | 'fl2v' | 'r2v' | 'v2v' | 'rv2v';
  targetModel: string;
  modelVersion: string;
  outputMode: string;
}
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import { assertPromptConfiguration, isPromptConfigurationRecord } from './configuration-validation';

/** Omission preserves legacy; explicit profile removal never writes a default. */
export function updatePromptConfiguration(
  current: PromptConfiguration,
  patch: unknown,
): PromptConfiguration {
  assertPromptConfiguration(current);
  if (!isPromptConfigurationRecord(patch))
    throw new HairuiboError(
      PROMPT_ERROR_CODES.PROMPT_INVALID_CONFIGURATION,
      'Prompt configuration patch must be an object.',
    );
  const merged = { ...current, ...patch };
  assertPromptConfiguration(merged);
  if (merged.creativeProfile === undefined) delete merged.creativeProfile;
  if (merged.planningMode === undefined) delete merged.planningMode;
  return globalThis.structuredClone(merged);
}
