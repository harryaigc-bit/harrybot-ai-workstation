import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import type { PortfolioProductionState, PortfolioWorkspaceState } from '@hairuibo/portfolio-domain';

export interface PortfolioViewportBounds {
  maxScrollTop: number;
  maxTimelineScrollLeft: number;
}
export function workspaceContextKey(workId: string | null, divisionId: string | null): string {
  return `${workId ?? 'root'}:${divisionId ?? 'root'}`;
}
export function assertWorkspaceSources(
  state: PortfolioWorkspaceState,
  business: PortfolioProductionState,
): void {
  const work = business.works.find((item) => item.id === state.workId);
  const division = business.divisions.find((item) => item.id === state.actOrEpisodeId);
  if (
    (state.workId && (!work || work.kind !== state.platform)) ||
    (state.actOrEpisodeId && (!division || division.workId !== state.workId))
  )
    throw new HairuiboError(
      PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
      'Workspace context differs from production ownership.',
    );
  for (const [id, collection] of [
    [state.selectedSegmentId, business.segments],
    [state.selectedNodeId, business.nodes],
  ] as const) {
    if (
      id &&
      !collection.some(
        (item) =>
          item.id === id &&
          item.state === 'ACTIVE' &&
          item.workId === state.workId &&
          item.actOrEpisodeId === state.actOrEpisodeId,
      )
    )
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
        'Workspace selection differs from its live context.',
      );
  }
}
/** Resolve saved positions only after business data; no fact/scale/order copies in navigation. */
export function restorePortfolioWorkspace(
  state: PortfolioWorkspaceState,
  business: PortfolioProductionState,
  bounds?: PortfolioViewportBounds,
): PortfolioWorkspaceState {
  const next = globalThis.structuredClone(state);
  const work = business.works.find((item) => item.id === next.workId);
  if (next.workId && !work) {
    next.workId = null;
    next.actOrEpisodeId = null;
    next.route = 'WORK_LIST';
  }
  if (work) next.platform = work.kind;
  const division = business.divisions.find(
    (item) => item.id === next.actOrEpisodeId && item.workId === next.workId,
  );
  if (next.actOrEpisodeId && !division) {
    next.actOrEpisodeId = null;
    next.route = 'WORK_CONTENT';
  }
  const active = business.segments
    .filter(
      (item) =>
        item.state === 'ACTIVE' &&
        item.workId === next.workId &&
        item.actOrEpisodeId === next.actOrEpisodeId,
    )
    .sort((a, b) => a.order - b.order);
  if (next.selectedSegmentId && !active.some((item) => item.id === next.selectedSegmentId)) {
    const previous = business.segments.find((item) => item.id === next.selectedSegmentId);
    next.selectedSegmentId =
      (active.find((item) => item.order >= (previous?.order ?? 0)) ?? active.at(-1))?.id ?? null;
  }
  if (
    !business.nodes.some(
      (item) =>
        item.id === next.selectedNodeId &&
        item.state === 'ACTIVE' &&
        item.actOrEpisodeId === next.actOrEpisodeId &&
        item.workId === next.workId,
    )
  )
    next.selectedNodeId = null;
  if (!next.selectedSegmentId) next.managementOpen = false;
  if (bounds) {
    if (
      ![bounds.maxScrollTop, bounds.maxTimelineScrollLeft].every(
        (item) => Number.isFinite(item) && item >= 0,
      )
    )
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_CONTRACT,
        'Invalid viewport bounds.',
      );
    next.scrollTop = Math.min(next.scrollTop, bounds.maxScrollTop);
    next.timelineScrollLeft = Math.min(next.timelineScrollLeft, bounds.maxTimelineScrollLeft);
  }
  return next;
}
