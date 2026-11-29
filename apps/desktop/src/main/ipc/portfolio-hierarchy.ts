import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import type { PortfolioProductionState } from '@hairuibo/portfolio-domain';
function present(value: unknown): boolean {
  return value !== null && value !== undefined;
}
/** Every supplied parent is checked together, in addition to the leaf service's source checks. */
export function assertPortfolioHierarchy(state: PortfolioProductionState, value: object): void {
  const item = value as Record<string, unknown>;
  const invalid = (): never => {
    throw new HairuiboError(
      PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
      'Portfolio hierarchy differs from the current project.',
    );
  };
  const work = item['workId'],
    division = item['actOrEpisodeId'],
    segment = item['segmentId'],
    shot = item['shotId'],
    generation = item['generationSegmentId'];
  if (present(work) && !state.works.some((entry) => entry.id === work)) invalid();
  if (
    present(division) &&
    !state.divisions.some((entry) => entry.id === division && entry.workId === work)
  )
    invalid();
  if (
    present(segment) &&
    !state.segments.some(
      (entry) => entry.id === segment && entry.workId === work && entry.actOrEpisodeId === division,
    )
  )
    invalid();
  if (
    present(shot) &&
    !state.shots.some((entry) => entry.shotId === shot && entry.segmentId === segment)
  )
    invalid();
  if (
    present(generation) &&
    !state.generationSegments.some(
      (entry) =>
        entry.generationSegmentId === generation &&
        entry.shotId === shot &&
        entry.segmentId === segment,
    )
  )
    invalid();
  if (
    present(item['nodeId']) &&
    !state.nodes.some(
      (entry) =>
        entry.id === item['nodeId'] && entry.workId === work && entry.actOrEpisodeId === division,
    )
  )
    invalid();
  if (
    present(item['timelineId']) &&
    !state.timelines.some(
      (entry) =>
        entry.id === item['timelineId'] &&
        entry.workId === work &&
        entry.actOrEpisodeId === division,
    )
  )
    invalid();
}
