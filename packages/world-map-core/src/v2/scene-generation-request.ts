import type {
  GenerateSceneRequest,
  TerrainSessionToken,
  TerrainSnapshot,
  TerrainV2Result,
} from '@hairuibo/shared-types';
import { failure, validId, sameIdentity } from './terrain-validation';
import { previewRegion, validatedPreview } from './constraint-staging';
import { exactRecord, generationText } from './scene-generation-schema';
export const GENERATION_ELEMENTS = [
  'TERRAIN',
  'ROAD',
  'RIVER',
  'LAKE',
  'BUILDING',
  'FLOOR',
  'ROOM',
  'FURNITURE',
  'TREE',
  'FENCE',
  'OBSTACLE',
  'MODEL',
] as const;
export const GENERATION_LIMITS = Object.freeze({
  maxObjects: 256,
  maxLayers: 16,
  maxTerrainSamples: 16384,
  maxPlanBytes: 64 * 1024 * 1024,
});
export function validGenerationScope(input: unknown): input is TerrainSessionToken {
  return (
    exactRecord(input, [
      'schemaVersion',
      'projectId',
      'worldMapId',
      'documentId',
      'sessionId',
      'sessionEpoch',
      'expectedRevision',
    ]) &&
    input['schemaVersion'] === '2.0.0' &&
    ['projectId', 'worldMapId', 'documentId', 'sessionId', 'sessionEpoch'].every((k) =>
      validId(input[k]),
    ) &&
    typeof input['expectedRevision'] === 'number' &&
    Number.isSafeInteger(input['expectedRevision']) &&
    input['expectedRevision'] >= 0
  );
}
export function sameGenerationScope(a: TerrainSessionToken, b: TerrainSessionToken): boolean {
  return (
    sameIdentity(a, b) &&
    a.sessionId === b.sessionId &&
    a.sessionEpoch === b.sessionEpoch &&
    a.expectedRevision === b.expectedRevision
  );
}
export function validateGenerateSceneRequest(
  input: unknown,
  token: TerrainSessionToken,
  snapshot: TerrainSnapshot,
): TerrainV2Result<GenerateSceneRequest> {
  if (
    !exactRecord(input, [
      'schemaVersion',
      'requestId',
      'prompt',
      'scope',
      'targetRegion',
      'unit',
      'allowedElements',
      'mode',
      'replaceConfirmed',
      'seed',
      'budgets',
    ]) ||
    input['schemaVersion'] !== '2.5.0' ||
    !validId(input['requestId']) ||
    !generationText(input['prompt'], 4096) ||
    !generationText(input['seed'], 128) ||
    input['unit'] !== 'METER' ||
    !validGenerationScope(input['scope']) ||
    !validGenerationScope(token) ||
    !sameGenerationScope(input['scope'], token)
  )
    return failure(
      'INVALID_CONTRACT',
      'Invalid request schema/text/units or stale generation scope',
    );
  if (!sameIdentity(input['scope'], snapshot.terrain.identity))
    return failure('SCOPE_MISMATCH', 'Generation request belongs to another document');
  const valid = validatedPreview(snapshot);
  if (!valid.ok) return valid;
  const region = previewRegion(input['targetRegion'], valid.value.terrain.bounds),
    budgets = input['budgets'];
  if (!region.ok) return region;
  if (
    !exactRecord(budgets, ['maxObjects', 'maxLayers', 'maxTerrainSamples', 'maxPlanBytes']) ||
    !Object.entries(GENERATION_LIMITS).every(
      ([key, maximum]) =>
        typeof budgets[key] === 'number' &&
        Number.isSafeInteger(budgets[key]) &&
        budgets[key] >= 1 &&
        budgets[key] <= maximum,
    )
  )
    return failure(
      'ALLOCATION_LIMIT',
      'Generation resource budgets must be explicit and within hard limits',
    );
  const count =
    (region.value.maxX - region.value.minX + 1) * (region.value.maxY - region.value.minY + 1);
  if (count > (budgets['maxTerrainSamples'] as number))
    return failure('ALLOCATION_LIMIT', 'Target region exceeds requested terrain sample budget');
  const allowed = input['allowedElements'];
  if (
    !Array.isArray(allowed) ||
    !allowed.length ||
    allowed.length > GENERATION_ELEMENTS.length ||
    new Set(allowed).size !== allowed.length ||
    !allowed.every(
      (e: unknown) =>
        typeof e === 'string' &&
        GENERATION_ELEMENTS.includes(e as (typeof GENERATION_ELEMENTS)[number]),
    )
  )
    return failure('INVALID_CONTRACT', 'Allowed scene elements are invalid');
  for (const [child, parent] of [
    ['FLOOR', 'BUILDING'],
    ['ROOM', 'FLOOR'],
    ['FURNITURE', 'ROOM'],
  ])
    if (allowed.includes(child) && !allowed.includes(parent))
      return failure(
        'INVALID_CONTRACT',
        'Allowed interior elements require their semantic parent kinds',
      );
  if (
    !['NEW_MAP', 'ADD', 'REPLACE_REGION'].includes(String(input['mode'])) ||
    typeof input['replaceConfirmed'] !== 'boolean' ||
    (input['mode'] === 'REPLACE_REGION' && !input['replaceConfirmed']) ||
    (input['mode'] !== 'REPLACE_REGION' && input['replaceConfirmed'])
  )
    return failure('INVALID_CONTRACT', 'Replacement requires an explicit matching confirmation');
  if (input['mode'] === 'NEW_MAP' && valid.value.scene?.objects.length)
    return failure('INVALID_COMMAND', 'New-map generation requires an empty semantic scene');
  return {
    ok: true,
    value: {
      schemaVersion: '2.5.0',
      requestId: input['requestId'],
      prompt: input['prompt'],
      scope: { ...input['scope'] },
      targetRegion: region.value,
      unit: 'METER',
      allowedElements: [...(allowed as GenerateSceneRequest['allowedElements'])],
      mode: input['mode'] as GenerateSceneRequest['mode'],
      replaceConfirmed: input['replaceConfirmed'],
      seed: input['seed'],
      budgets: {
        maxObjects: budgets['maxObjects'] as number,
        maxLayers: budgets['maxLayers'] as number,
        maxTerrainSamples: budgets['maxTerrainSamples'] as number,
        maxPlanBytes: budgets['maxPlanBytes'] as number,
      },
    },
  };
}
