import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import type {
  PromptConfiguration,
  PromptInput,
  PromptInputControls,
} from '@hairuibo/prompt-domain';
import { assertPromptConfiguration, assertPromptSourceId } from '@hairuibo/prompt-domain';

function invalid(): never {
  throw new HairuiboError(
    PROMPT_ERROR_CODES.PROMPT_INVALID_CONFIGURATION,
    'Invalid prompt input or independent configuration.',
  );
}

function record(value: unknown): boolean {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function validatePromptContextInput(
  input: PromptInput,
  config: PromptConfiguration,
  controls: PromptInputControls,
  options: { allowEmptyNaturalLanguage?: boolean } = {},
): void {
  if (!record(input) || !record(config) || !record(controls)) invalid();
  assertPromptConfiguration(config);
  if (!['NATURAL_LANGUAGE', 'SCRIPT'].includes(input.kind)) invalid();
  const text = input.kind === 'NATURAL_LANGUAGE' ? input.text : input.direction;
  if (
    (input.kind === 'NATURAL_LANGUAGE' && typeof input.text !== 'string') ||
    (text !== undefined && (typeof text !== 'string' || text.length > 512_000)) ||
    (input.kind === 'NATURAL_LANGUAGE' && !text?.trim() && !options.allowEmptyNaturalLanguage)
  )
    invalid();
  const keys =
    input.kind === 'NATURAL_LANGUAGE'
      ? ['kind', 'text']
      : [
          'kind',
          'direction',
          'sceneHeadingBlockId',
          'portfolioUnit',
          'portfolioSegmentId',
          'portfolioSegmentIds',
          'portfolioShotId',
        ];
  if (Object.keys(input).some((key) => !keys.includes(key))) invalid();
  if (input.kind === 'SCRIPT' && input.portfolioUnit !== undefined) {
    const unit = input.portfolioUnit;
    if (
      !record(unit) ||
      Object.keys(unit).some((key) => !['id', 'kind'].includes(key)) ||
      !['SCENE', 'EPISODE'].includes(unit.kind)
    )
      invalid();
    assertPromptSourceId(unit.id, 'portfolioUnit.id');
  }
  if (input.kind === 'SCRIPT' && input.portfolioSegmentId !== undefined)
    assertPromptSourceId(input.portfolioSegmentId, 'portfolioSegmentId');
  if (input.kind === 'SCRIPT' && input.portfolioShotId !== undefined)
    assertPromptSourceId(input.portfolioShotId, 'portfolioShotId');
  if (input.kind === 'SCRIPT' && input.portfolioSegmentIds !== undefined) {
    const segIds = input.portfolioSegmentIds;
    if (!Array.isArray(segIds) || segIds.length === 0 || segIds.length > 200) invalid();
    for (const segId of segIds) assertPromptSourceId(segId, 'portfolioSegmentIds');
  }
  if (input.kind === 'SCRIPT' && input.sceneHeadingBlockId !== undefined)
    assertPromptSourceId(input.sceneHeadingBlockId, 'sceneHeadingBlockId');
  if (
    Object.keys(controls).some(
      (key) =>
        ![
          'targetDuration',
          'required',
          'forbidden',
          'smartSegmentation',
          'maxSegmentSeconds',
          'segmentPlan',
          'segmentationMode',
          'overwriteExistingSegments',
          'autoImportPortfolio',
          'resumeFromBreakpoint',
        ].includes(key),
    )
  )
    invalid();
  if (
    controls.segmentationMode !== undefined &&
    controls.segmentationMode !== 'story_beat' &&
    controls.segmentationMode !== 'fixed_duration'
  )
    invalid();
  if (
    controls.overwriteExistingSegments !== undefined &&
    typeof controls.overwriteExistingSegments !== 'boolean'
  )
    invalid();
  if (
    controls.autoImportPortfolio !== undefined &&
    typeof controls.autoImportPortfolio !== 'boolean'
  )
    invalid();
  if (
    controls.resumeFromBreakpoint !== undefined &&
    typeof controls.resumeFromBreakpoint !== 'boolean'
  )
    invalid();
  if (
    controls.targetDuration !== undefined &&
    (!Number.isFinite(controls.targetDuration) || controls.targetDuration <= 0)
  )
    invalid();
  if (controls.smartSegmentation !== undefined && typeof controls.smartSegmentation !== 'boolean')
    invalid();
  if (
    controls.maxSegmentSeconds !== undefined &&
    (typeof controls.maxSegmentSeconds !== 'number' ||
      !Number.isFinite(controls.maxSegmentSeconds) ||
      controls.maxSegmentSeconds < 5 ||
      controls.maxSegmentSeconds > 30)
  )
    invalid();
  if (controls.segmentPlan !== undefined) {
    if (
      !Array.isArray(controls.segmentPlan) ||
      controls.segmentPlan.length === 0 ||
      controls.segmentPlan.length > 180
    )
      invalid();
    for (const item of controls.segmentPlan) {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) invalid();
      const rec = item as unknown as Record<string, unknown>;
      if (
        Object.keys(rec).some(
          (key) =>
            key !== 'seconds' &&
            key !== 'reason' &&
            key !== 'characters' &&
            key !== 'scenes' &&
            key !== 'props',
        ) ||
        typeof rec['seconds'] !== 'number' ||
        !Number.isFinite(rec['seconds']) ||
        rec['seconds'] < 5 ||
        rec['seconds'] > 30 ||
        (rec['reason'] !== undefined &&
          (typeof rec['reason'] !== 'string' || rec['reason'].length > 300))
      ) {
        invalid();
      }
      for (const listKey of ['characters', 'scenes', 'props'] as const) {
        const listVal = rec[listKey];
        if (listVal === undefined) continue;
        if (
          !Array.isArray(listVal) ||
          listVal.length > 16 ||
          listVal.some((entry) => typeof entry !== 'string' || !entry.trim() || entry.length > 128)
        ) {
          invalid();
        }
      }
    }
  }
  for (const values of [controls.required, controls.forbidden]) {
    if (
      values !== undefined &&
      (!Array.isArray(values) ||
        values.length > 100 ||
        values.some((value) => typeof value !== 'string' || !value.trim() || value.length > 4000))
    )
      invalid();
  }
}
