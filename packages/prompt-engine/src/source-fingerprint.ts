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
  // the project row is touched every time the app opens it: not an authored fact (it used to be part of the
  // fingerprint, so every restart made the saved plan "out of date" and refused to compile its shots)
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

/** Source observations retain timestamps separately; paths/clocks are not authored facts. */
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
      // only when on, so the fingerprints of everything made before the switch existed do not change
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

/**
 * The fingerprint as builds before the fix computed it (the project's `lastOpenedAt` counted). Only used to recognise a
 * workspace saved by such a build: see `rebaseLegacyFingerprint`.
 */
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
