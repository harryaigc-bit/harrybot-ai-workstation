import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import { isDeepStrictEqual } from 'node:util';
import type { PortfolioProductionState } from '@hairuibo/portfolio-domain';

function isEmptyDivision(state: PortfolioProductionState, divisionId: string): boolean {
  return !Object.entries(state).some(
    ([key, value]) =>
      key !== 'divisions' &&
      Array.isArray(value) &&
      (value as readonly Record<string, unknown>[]).some(
        (entry) => entry['actOrEpisodeId'] === divisionId,
      ),
  );
}

/**
 * A work is only a name and its units when nothing but empty divisions hangs on it: no segment, shot, binding or
 * result names it. Such a work carries no production history (the same reasoning as an empty division).
 */
function isEmptyWork(state: PortfolioProductionState, workId: string): boolean {
  const hangsOn = Object.entries(state).some(
    ([key, value]) =>
      key !== 'works' &&
      key !== 'divisions' &&
      Array.isArray(value) &&
      (value as readonly Record<string, unknown>[]).some((entry) => entry['workId'] === workId),
  );
  return (
    !hangsOn &&
    state.divisions
      .filter((item) => item.workId === workId)
      .every((item) => isEmptyDivision(state, item.id))
  );
}

export interface PortfolioRemoveSegmentStitch {
  readonly segmentId: string;
  readonly oldStartNodeId: string;
  readonly newStartNodeId: string;
}

export interface PortfolioRestoreSceneSnapshot {
  readonly workId: string;
  readonly actOrEpisodeId: string;
  readonly restoredNodeIds: readonly string[];
  readonly restoredSegmentIds: readonly string[];
}

/** Deletion is archival; identity and parent links are never reassigned by a later save. */
export function assertPortfolioHistory(
  previous: PortfolioProductionState,
  next: PortfolioProductionState,
  relocation?: { resultId: string; versionIds: readonly string[] },
  removeSegmentStitch?: PortfolioRemoveSegmentStitch,
  restoreSceneSnapshot?: PortfolioRestoreSceneSnapshot,
): void {
  const collections = [
    ['works', 'id'],
    ['divisions', 'id'],
    ['timelines', 'id'],
    ['nodes', 'id'],
    ['segments', 'id'],
    ['promptBindings', 'id'],
    ['characterBindings', 'id'],
    ['shots', 'shotId'],
    ['shotPromptBindings', 'id'],
    ['generationSegments', 'generationSegmentId'],
    ['packageBindings', 'id'],
    ['results', 'resultId'],
  ] as const;
  const stable = [
    'projectId',
    'workId',
    'actOrEpisodeId',
    'timelineId',
    'segmentId',
    'shotId',
    'generationSegmentId',
    'startNodeId',
    'endNodeId',
    'kind',
    'promptVariantId',
    'promptVersionId',
    'promptBindingId',
    'executionPackageId',
    'executionPackageBindingId',
    'coreShotId',
    'directorRevisionId',
    'coreGenerationSegmentId',
    'generationPlanId',
    'characterId',
  ];
  const ownedShot = (id: unknown): boolean =>
    previous.shots.some(
      (shot) =>
        shot.shotId === id &&
        !shot.manualConfirmed &&
        !shot.directorRevisionId &&
        shot.linkedAssetIds.length === 0 &&
        shot.provenance.sourceRevision === relocation?.resultId &&
        previous.shotPromptBindings.some(
          (link) =>
            link.shotId === shot.shotId &&
            previous.promptBindings.some(
              (binding) =>
                binding.id === link.promptBindingId &&
                relocation?.versionIds.includes(binding.promptVersionId), // eslint-disable-line @typescript-eslint/no-unnecessary-condition -- Keep this optional authorization guard explicit at runtime.
            ),
        ),
    );
  for (const [collection, identity] of collections) {
    const entries = next[collection] as unknown as Record<string, unknown>[];
    const byId = new Map(entries.map((entry) => [entry[identity], entry]));
    for (const old of previous[collection] as unknown as Record<string, unknown>[]) {
      const current = byId.get(old[identity]);
      const canRelocate =
        !!relocation &&
        ((collection === 'shots' && ownedShot(old['shotId'])) ||
          (collection === 'shotPromptBindings' &&
            ownedShot(old['shotId']) &&
            previous.promptBindings.some(
              (binding) =>
                binding.id === old['promptBindingId'] &&
                relocation.versionIds.includes(binding.promptVersionId),
            )) ||
          (collection === 'promptBindings' &&
            relocation.versionIds.includes(String(old['promptVersionId'])) &&
            previous.shotPromptBindings.some(
              (link) => link.promptBindingId === old['id'] && ownedShot(link.shotId),
            )));
      // a division nothing hangs on carries no history: it may follow its deleted act
      if (!current && collection === 'divisions' && isEmptyDivision(previous, String(old['id'])))
        continue;
      // a work that is only a name and empty units carries no history: it may be deleted with its units
      if (!current && collection === 'works' && isEmptyWork(previous, String(old['id']))) continue;
      if (!current)
        throw new HairuiboError(
          PORTFOLIO_ERROR_CODES.PORTFOLIO_CONFLICT,
          'Stored production history must be archived, never removed or silently retargeted.',
        );
      const canStitchSegmentStart =
        collection === 'segments' &&
        !!removeSegmentStitch &&
        old['id'] === removeSegmentStitch.segmentId &&
        old['startNodeId'] === removeSegmentStitch.oldStartNodeId &&
        current['startNodeId'] === removeSegmentStitch.newStartNodeId &&
        previous.nodes.some(
          (n) => n.id === removeSegmentStitch.oldStartNodeId && n.state === 'ACTIVE',
        ) &&
        next.nodes.some(
          (n) => n.id === removeSegmentStitch.oldStartNodeId && n.state === 'ARCHIVED',
        );
      if (
        (collection === 'results' && !isDeepStrictEqual(old, current)) ||
        stable.some(
          (key) =>
            old[key] !== current[key] &&
            !(key === 'segmentId' && canRelocate) &&
            !(key === 'startNodeId' && canStitchSegmentStart),
        ) ||
        !isDeepStrictEqual(old['provenance'], current['provenance']) ||
        !isDeepStrictEqual(old['previousSegmentIds'], current['previousSegmentIds'])
      )
        throw new HairuiboError(
          PORTFOLIO_ERROR_CODES.PORTFOLIO_CONFLICT,
          'Stored production history must be archived, never removed or silently retargeted.',
        );
      const canRestoreSnapshot =
        !!restoreSceneSnapshot &&
        old['workId'] === restoreSceneSnapshot.workId &&
        old['actOrEpisodeId'] === restoreSceneSnapshot.actOrEpisodeId &&
        ((collection === 'nodes' && restoreSceneSnapshot.restoredNodeIds.includes(String(old['id']))) ||
          (collection === 'segments' &&
            restoreSceneSnapshot.restoredSegmentIds.includes(String(old['id']))));
      if (
        collection !== 'shots' &&
        old['state'] === 'ARCHIVED' &&
        current['state'] !== 'ARCHIVED' &&
        !canRestoreSnapshot
      )
        throw new HairuiboError(
          PORTFOLIO_ERROR_CODES.PORTFOLIO_CONFLICT,
          'Archived history is immutable.',
        );
    }
  }
}
