import { PORTFOLIO_CHANNELS } from '@hairuibo/ipc-contracts';
import type { PortfolioIpcRequestMap, PortfolioCommand } from '@hairuibo/ipc-contracts';
import { assertPromptConfiguration } from '@hairuibo/prompt-domain';
import { assertPortfolioWorkspace, assertPortfolioEditDraft } from '@hairuibo/portfolio-domain';
import { PORTFOLIO_COMMAND_SHAPES, PORTFOLIO_PARENT_FIELDS } from './portfolio-command-shapes';
import {
  portfolioRecord,
  portfolioKeys,
  portfolioValues,
  portfolioId,
  invalidPortfolioRequest as invalid,
} from './portfolio-request-values';
function command(value: unknown): void {
  const item = portfolioRecord(value);
  const action = item['action'];
  if (typeof action !== 'string' || !Object.hasOwn(PORTFOLIO_COMMAND_SHAPES, action)) invalid();
  const [level, required, optional] =
    PORTFOLIO_COMMAND_SHAPES[action as PortfolioCommand['action']];
  portfolioKeys(
    item,
    ['action', ...PORTFOLIO_PARENT_FIELDS.slice(0, level), ...required],
    optional,
  );
  portfolioValues(item);
  if (item['consumeDraft'] !== undefined) {
    const draft = portfolioRecord(item['consumeDraft']);
    portfolioKeys(draft, ['segmentId', 'revision']);
    portfolioId(draft['segmentId']);
    if (!Number.isSafeInteger(draft['revision']) || Number(draft['revision']) < 1) invalid();
  }
  if (
    action === 'add-node' &&
    (typeof item['label'] !== 'string' || Array.from(item['label']).length > 12)
  )
    invalid();
  if (action === 'compile-prompt') assertPromptConfiguration(item['configuration']);
  if (
    action === 'fill-prompts' &&
    item['mode'] !== undefined &&
    !['auto', 'update-existing', 'append', 'overwrite'].includes(String(item['mode']))
  )
    invalid();
  if (action === 'sync-scene-assets' && item['segmentId'] !== undefined)
    portfolioId(item['segmentId']);
  if (action === 'align-scene-duration' && item['segmentDurations'] !== undefined) {
    const durations = item['segmentDurations'];
    if (!Array.isArray(durations) || durations.length === 0 || durations.length > 180) invalid();
    for (const seconds of durations) {
      if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 5 || seconds > 30) {
        invalid();
      }
    }
  }
  const validateCoverageSetupFields = (record: Record<string, unknown>): void => {
    if (
      record['coverageRole'] !== undefined &&
      !['MASTER', 'OTS', 'CU', 'MCU', 'WIDE', 'INSERT', 'REACTION', 'CUSTOM'].includes(
        String(record['coverageRole']),
      )
    )
      invalid();
    if (
      record['axisSide'] !== undefined &&
      !['LEFT', 'RIGHT', 'NEUTRAL'].includes(String(record['axisSide']))
    )
      invalid();
    if (
      record['cameraSlot'] !== undefined &&
      (typeof record['cameraSlot'] !== 'string' || record['cameraSlot'].length > 64)
    )
      invalid();
    if (
      record['lensMm'] !== undefined &&
      (typeof record['lensMm'] !== 'number' ||
        !Number.isFinite(record['lensMm']) ||
        record['lensMm'] < 12 ||
        record['lensMm'] > 300)
    )
      invalid();
    if (
      record['coverageStartOffsetSec'] !== undefined &&
      (typeof record['coverageStartOffsetSec'] !== 'number' ||
        !Number.isFinite(record['coverageStartOffsetSec']) ||
        record['coverageStartOffsetSec'] < 0)
    )
      invalid();
    if (
      record['coverageDurationSec'] !== undefined &&
      (typeof record['coverageDurationSec'] !== 'number' ||
        !Number.isFinite(record['coverageDurationSec']) ||
        record['coverageDurationSec'] <= 0)
    )
      invalid();
  };
  if (
    action === 'set-segment-production-mode' &&
    item['productionMode'] !== 'LINEAR' &&
    item['productionMode'] !== 'COVERAGE'
  )
    invalid();
  if (action === 'apply-coverage-sheet') {
    if (
      item['reason'] !== undefined &&
      (typeof item['reason'] !== 'string' || item['reason'].length > 2000)
    )
      invalid();
    if (!Array.isArray(item['beats']) || item['beats'].length === 0 || item['beats'].length > 120)
      invalid();
    for (const rawBeat of item['beats']) {
      const beat = portfolioRecord(rawBeat);
      portfolioKeys(
        beat,
        ['durationSeconds', 'setups'],
        ['sourceBeatId', 'plannedCharacters', 'plannedScenes', 'plannedProps'],
      );
      portfolioValues(beat);
      for (const listKey of ['plannedCharacters', 'plannedScenes', 'plannedProps'] as const) {
        if (beat[listKey] !== undefined) {
          const list = beat[listKey];
          if (
            !Array.isArray(list) ||
            list.length > 64 ||
            !list.every((entry) => typeof entry === 'string' && entry.length <= 200)
          )
            invalid();
        }
      }
      if (!Array.isArray(beat['setups']) || beat['setups'].length === 0 || beat['setups'].length > 32)
        invalid();
      for (const rawSetup of beat['setups']) {
        const setup = portfolioRecord(rawSetup);
        portfolioKeys(
          setup,
          ['label', 'coverageRole'],
          [
            'notes',
            'linkedAssetIds',
            'manualConfirmed',
            'cameraSlot',
            'blockingCameraSetupId',
            'lensMm',
            'axisSide',
            'targetCharacterIds',
            'coverageStartOffsetSec',
            'coverageDurationSec',
          ],
        );
        portfolioValues(setup);
        validateCoverageSetupFields(setup);
      }
    }
  }
  if (action === 'adopt-shot-prompts-batch') {
    if (!Array.isArray(item['bindings']) || item['bindings'].length > 512) invalid();
    for (const rawBinding of item['bindings']) {
      const binding = portfolioRecord(rawBinding);
      portfolioKeys(binding, ['segmentId', 'shotId', 'promptVersionId'], []);
      portfolioValues(binding);
    }
  }
  if (item['options'] !== undefined) {
    const options = portfolioRecord(item['options']);
    portfolioKeys(options, ['role', 'usage', 'selectedAssetIds'], ['stateId']);
    portfolioValues(options);
  }
  if (item['patch'] !== undefined) {
    const patch = portfolioRecord(item['patch']);
    const fields =
      action === 'edit-node'
        ? ['label', 'timeSeconds']
        : action === 'timeline-settings'
          ? ['totalDurationSeconds', 'displayScale']
          : action === 'edit-shot'
            ? [
                'label',
                'notes',
                'linkedAssetIds',
                'manualConfirmed',
                'coverageRole',
                'cameraSlot',
                'blockingCameraSetupId',
                'lensMm',
                'axisSide',
                'targetCharacterIds',
                'coverageStartOffsetSec',
                'coverageDurationSec',
              ]
            : [
                'role',
                'usage',
                'selectedAssetIds',
                'stateId',
                'costumeAssetIds',
                'propAssetIds',
                'relationshipNotes',
              ];
    portfolioKeys(patch, [], fields);
    portfolioValues(patch);
    if (action === 'edit-shot') validateCoverageSetupFields(patch);
    if (
      action === 'edit-node' &&
      patch['label'] !== undefined &&
      (typeof patch['label'] !== 'string' || Array.from(patch['label']).length > 12)
    )
      invalid();
    if (
      patch['displayScale'] !== undefined &&
      ![0.6, 1, 1.6].some((scale) => scale === patch['displayScale'])
    )
      invalid();
  }
  if (item['input'] !== undefined) {
    const result = portfolioRecord(item['input']);
    if (result['status'] === 'SUCCEEDED')
      portfolioKeys(result, ['status', 'assetId', 'assetVersionId']);
    else if (result['status'] === 'FAILED') portfolioKeys(result, ['status', 'failure']);
    else invalid();
    portfolioValues(result);
  }
}
/** Only selections and allowed local patches enter Main, never caller-authored Core artifacts. */
export function validatePortfolioRequest<TChannel extends keyof PortfolioIpcRequestMap>(
  channel: TChannel,
  value: unknown,
): asserts value is PortfolioIpcRequestMap[TChannel] {
  if (!Object.values(PORTFOLIO_CHANNELS).includes(channel)) invalid();
  const request = portfolioRecord(value);
  portfolioId(request['projectId']);
  portfolioId(request['requestId']);
  if (
    typeof request['sessionId'] !== 'string' ||
    !request['sessionId'].trim() ||
    request['sessionId'].length > 128 ||
    !Number.isSafeInteger(request['revision']) ||
    Number(request['revision']) < 0
  )
    invalid();
  const base = ['projectId', 'sessionId', 'requestId', 'revision'];
  const action = channel.slice('hairuibo:portfolio:'.length);
  const required: Record<string, string[]> = {
    mutate: ['command'],
    'segment-view': ['workId', 'actOrEpisodeId', 'segmentId'],
    'workspace-save': ['state'],
    'draft-load': ['workId', 'actOrEpisodeId', 'segmentId'],
    'draft-save': ['workId', 'actOrEpisodeId', 'segmentId', 'state'],
    media: ['assetId'],
  };
  const optional =
    action === 'workspace-load'
      ? ['workId', 'actOrEpisodeId', 'latest']
      : action === 'preparation'
        ? ['workId']
      : action === 'media'
        ? ['assetVersionId']
        : [];
  portfolioKeys(request, [...base, ...(required[action] ?? [])], optional);
  portfolioValues(request);
  if (action === 'mutate') command(request['command']);
  if (action === 'workspace-save')
    assertPortfolioWorkspace(request['state'], String(request['projectId']));
  if (action === 'draft-save')
    assertPortfolioEditDraft(request['state'], String(request['projectId']));
  if (
    action === 'workspace-load' &&
    request['actOrEpisodeId'] !== undefined &&
    request['workId'] === undefined
  )
    invalid();
}
