import { createHash } from 'node:crypto';
import type { PromptInput, PromptInputControls } from '@hairuibo/prompt-domain';
import type { PromptSourceFacts } from './fact-contract';
const transportKeys = new Set([
  'storagePath',
  'projectRoot',
  'projectDbPath',
  'directoryPath',
  'createdAt',
  'updatedAt',
  'lastOpenedAt',
]);
const unorderedFamilies = new Set([
  'characters',
  'assets',
  'expressions',
  'actions',
  'dialogues',
  'idioms',
  'anchors',
  'blocking',
  'places',
  'routes',
  'requiredFacts',
]);
function sourceValue(
  value: unknown,
  key = '',
  transport: ReadonlySet<string> = transportKeys,
): unknown {
  if (Array.isArray(value)) {
    const values: unknown[] = value.map((entry: unknown) => sourceValue(entry, '', transport));
    return unorderedFamilies.has(key)
      ? values.sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)))
      : values;
  }
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .filter(
        ([field, entry]) =>
          !transport.has(field) &&
          !(field === 'revision' && typeof entry === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(entry)),
      )
      .map(([field, entry]: [string, unknown]) => [field, sourceValue(entry, field, transport)]),
  );
}
export function createPromptSourceFingerprint(
  facts: PromptSourceFacts,
  input: PromptInput,
  controls: PromptInputControls,
): string {
  const source = sourceValue({
    facts,
    input,
    controls: {
      ...(controls.targetDuration !== undefined ? { targetDuration: controls.targetDuration } : {}),
      required: controls.required ?? [],
      forbidden: controls.forbidden ?? [],
      ...(controls.smartSegmentation === true ? { smartSegmentation: true } : {}),
      ...(controls.maxSegmentSeconds !== undefined
        ? { maxSegmentSeconds: controls.maxSegmentSeconds }
        : {}),
      ...(controls.segmentPlan && controls.segmentPlan.length > 0
        ? { segmentPlan: controls.segmentPlan }
        : {}),
      ...(controls.segmentationMode !== undefined
        ? { segmentationMode: controls.segmentationMode }
        : {}),
    },
  });
  return createHash('sha256').update(JSON.stringify(source)).digest('hex');
}
export function createLegacyPromptSourceFingerprint(
  facts: PromptSourceFacts,
  input: PromptInput,
  controls: PromptInputControls,
): string {
  const legacy = new Set([...transportKeys].filter((key) => key !== 'lastOpenedAt'));
  const source = sourceValue(
    {
      facts,
      input,
      controls: {
        ...(controls.targetDuration !== undefined
          ? { targetDuration: controls.targetDuration }
          : {}),
        required: controls.required ?? [],
        forbidden: controls.forbidden ?? [],
        ...(controls.smartSegmentation === true ? { smartSegmentation: true } : {}),
        ...(controls.maxSegmentSeconds !== undefined
          ? { maxSegmentSeconds: controls.maxSegmentSeconds }
          : {}),
        ...(controls.segmentPlan && controls.segmentPlan.length > 0
          ? { segmentPlan: controls.segmentPlan }
          : {}),
        ...(controls.segmentationMode !== undefined
          ? { segmentationMode: controls.segmentationMode }
          : {}),
      },
    },
    '',
    legacy,
  );
  return createHash('sha256').update(JSON.stringify(source)).digest('hex');
}
