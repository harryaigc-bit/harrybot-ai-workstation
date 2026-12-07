import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import {
  assertPromptSourceId,
  assertPromptConfiguration,
  validatePromptFactSelection,
} from '@hairuibo/prompt-domain';
import type {
  PromptInput,
  PromptInputControls,
  PromptFactSelection,
} from '@hairuibo/prompt-domain';
import { validatePromptContextInput } from '@hairuibo/prompt-engine';
import type { PromptWorkspaceIpcRequestMap } from '@hairuibo/ipc-contracts';

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function invalid(): never {
  throw new HairuiboError(
    PROMPT_ERROR_CODES.PROMPT_INVALID_CONFIGURATION,
    'Invalid Prompt Workspace request.',
  );
}
function keys(value: Record<string, unknown>, allowed: string[]): void {
  if (Object.keys(value).some((key) => !allowed.includes(key))) invalid();
}
function id(value: unknown): void {
  if (typeof value !== 'string') invalid();
  assertPromptSourceId(value, 'request field');
}
// Core archive IDs are opaque identities; ownership is checked against Main's archive.
function archiveId(value: unknown): void {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/.test(value)) invalid();
}

/** Boundaries accept business selections, never a caller-supplied Director IR or saved state. */
export function validatePromptRequest<TChannel extends keyof PromptWorkspaceIpcRequestMap>(
  channel: TChannel,
  value: unknown,
): asserts value is PromptWorkspaceIpcRequestMap[TChannel] {
  if (!record(value)) invalid();
  id(value['projectId']);
  id(value['requestId']);
  if (
    typeof value['sessionId'] !== 'string' ||
    !value['sessionId'].trim() ||
    value['sessionId'].length > 128 ||
    !Number.isSafeInteger(value['revision']) ||
    Number(value['revision']) < 0
  )
    invalid();
  const base = ['projectId', 'sessionId', 'requestId', 'revision'];
  const extra: Record<string, string[]> = {
    'build-context': ['draft'],
    generate: ['draft', 'planningModelProfileId', 'targetModelProfileId', 'antigravityModelId'],
    'plan-segments': [
      'draft',
      'planningModelProfileId',
      'antigravityModelId',
      'maxSegmentSeconds',
      'syncToPortfolio',
    ],
    'plan-coverage': [
      'draft',
      'planningModelProfileId',
      'antigravityModelId',
      'maxSegmentSeconds',
      'applyToPortfolio',
    ],
    compile: ['configuration', 'targetModelProfileId', 'shotId'],
    'set-active': ['versionId'],
    edit: ['versionId', 'text'],
    'clear-versions': ['keepVersionIds'],
    'build-execution': ['versionId', 'modelProfileId', 'segmentId'],
    'resolve-provider': ['packageId', 'modelProfileId'],
    cancel: ['cancelledRequestId'],
    'call-log': ['logRequestId'],
    'source-options': ['storyId'],
    'model-options': ['discoverCliModels'],
  };
  const action = channel.slice('hairuibo:prompt:'.length);
  keys(value, [...base, ...(extra[action] ?? [])]);
  if (value['storyId'] !== undefined) id(value['storyId']);
  if (value['discoverCliModels'] !== undefined && typeof value['discoverCliModels'] !== 'boolean')
    invalid();
  for (const field of [
    'modelProfileId',
    'planningModelProfileId',
    'cancelledRequestId',
    'logRequestId',
  ])
    if (extra[action]?.includes(field)) id(value[field]);
  for (const field of ['versionId', 'packageId'])
    if (extra[action]?.includes(field)) archiveId(value[field]);
  if (
    value['shotId'] !== undefined &&
    (typeof value['shotId'] !== 'string' || !value['shotId'] || value['shotId'].length > 256)
  )
    invalid();
  if (
    value['segmentId'] !== undefined &&
    (typeof value['segmentId'] !== 'string' ||
      !value['segmentId'] ||
      value['segmentId'].length > 256)
  )
    invalid();
  if (
    action === 'edit' &&
    (typeof value['text'] !== 'string' || !value['text'].trim() || value['text'].length > 512_000)
  )
    invalid();
  if (action === 'clear-versions') {
    const keep = value['keepVersionIds'];
    if (!Array.isArray(keep) || keep.length === 0 || keep.length > 256) invalid();
    for (const item of keep) archiveId(item);
  }
  if (action === 'compile') assertPromptConfiguration(value['configuration']);
  if (
    value['maxSegmentSeconds'] !== undefined &&
    (typeof value['maxSegmentSeconds'] !== 'number' ||
      !Number.isFinite(value['maxSegmentSeconds']) ||
      value['maxSegmentSeconds'] < 5 ||
      value['maxSegmentSeconds'] > 30)
  )
    invalid();
  if (value['syncToPortfolio'] !== undefined && typeof value['syncToPortfolio'] !== 'boolean')
    invalid();
  if (value['applyToPortfolio'] !== undefined && typeof value['applyToPortfolio'] !== 'boolean')
    invalid();
  if (value['targetModelProfileId'] !== undefined) id(value['targetModelProfileId']);
  if (
    value['antigravityModelId'] !== undefined &&
    (typeof value['antigravityModelId'] !== 'string' ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value['antigravityModelId']))
  )
    invalid();
  if (
    action !== 'generate' &&
    action !== 'build-context' &&
    action !== 'plan-segments' &&
    action !== 'plan-coverage'
  )
    return;
  const draft = value['draft'];
  if (!record(draft)) invalid();
  keys(draft, [
    'configuration',
    'selection',
    'input',
    'controls',
    'assetSelections',
    'materialPlacements',
  ]);
  assertPromptConfiguration(draft['configuration']);
  validatePromptFactSelection(
    String(value['projectId']),
    draft['selection'] as PromptFactSelection,
  );
  validatePromptContextInput(
    draft['input'] as PromptInput,
    draft['configuration'],
    draft['controls'] as PromptInputControls,
    { allowEmptyNaturalLanguage: action === 'build-context' },
  );
  const references = draft['assetSelections'],
    placements = draft['materialPlacements'];
  if (
    !Array.isArray(references) ||
    references.length > 100 ||
    !Array.isArray(placements) ||
    placements.length > 100
  )
    invalid();
  for (const item of references as unknown[]) {
    if (!record(item)) invalid();
    keys(item, ['owner', 'id', 'type', 'role', 'subjectBindings']);
    id(item['id']);
    if (
      !['asset', 'character', 'scene', 'location', 'action', 'expression'].includes(
        String(item['owner']),
      ) ||
      !record(item['role'])
    )
      invalid();
    if (
      ![
        'image',
        'video',
        'audio',
        'character',
        'scene',
        'object',
        'costume',
        'action',
        'expression',
      ].includes(String(item['type']))
    )
      invalid();
    const role = item['role'];
    if (!record(role)) invalid();
    keys(role, ['role', 'purpose']);
    if (
      ![
        'subject',
        'character-reference',
        'scene-reference',
        'style-reference',
        'motion-reference',
        'audio-reference',
        'environment-reference',
      ].includes(String(role['role'])) ||
      (role['purpose'] !== undefined &&
        (typeof role['purpose'] !== 'string' || role['purpose'].length > 4000))
    )
      invalid();
    const bindings = item['subjectBindings'];
    if (bindings !== undefined) {
      if (
        !Array.isArray(bindings) ||
        bindings.length > 100 ||
        new Set(bindings).size !== bindings.length
      )
        invalid();
      for (const binding of bindings as unknown[]) id(binding);
    }
  }
  const ids = new Set<string>();
  for (const item of placements as unknown[]) {
    if (!record(item)) invalid();
    keys(item, ['materialId', 'slot', 'referencePurpose', 'sourceVideoUsage']);
    id(item['materialId']);
    if (
      ids.has(String(item['materialId'])) ||
      ![
        'inputImage',
        'firstFrame',
        'lastFrame',
        'referenceImages',
        'referenceVideos',
        'referenceAudios',
        'sourceVideo',
      ].includes(String(item['slot']))
    )
      invalid();
    if (
      item['sourceVideoUsage'] !== undefined &&
      !['editing', 'continuation', 'auto'].includes(String(item['sourceVideoUsage']))
    )
      invalid();
    if (
      item['referencePurpose'] !== undefined &&
      ![
        'identity',
        'appearance',
        'environment',
        'motion',
        'camera',
        'style',
        'first_frame',
        'last_frame',
        'source_video',
        'voice',
        'ambience',
        'music',
        'other',
      ].includes(String(item['referencePurpose']))
    )
      invalid();
    ids.add(String(item['materialId']));
  }
}
