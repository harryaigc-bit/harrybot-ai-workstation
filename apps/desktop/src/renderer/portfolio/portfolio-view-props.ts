import type { PortfolioUiState } from './portfolio-ui-state';
import type { PortfolioStore } from './portfolio-store';
export interface PortfolioViewProps {
  state: PortfolioUiState;
  store: PortfolioStore;
}
/** The unit the author is in was detached from its source: its production history is archived read-only. */
export function selectedUnitDetached(state: PortfolioUiState): boolean {
  const unit = state.navigation?.actOrEpisodeId;
  return (
    !!unit &&
    state.production?.state.divisions.some(
      (item) => item.id === unit && item.detachedAt !== undefined,
    ) === true
  );
}
export function portfolioDisabled(state: PortfolioUiState): boolean {
  return (
    state.busy || state.project?.readOnly === true || !state.project || selectedUnitDetached(state)
  );
}
export function divisionScope(
  state: PortfolioUiState,
): import('@hairuibo/ipc-contracts').PortfolioDivisionScope | null {
  const nav = state.navigation;
  return nav?.workId && nav.actOrEpisodeId
    ? { workId: nav.workId, actOrEpisodeId: nav.actOrEpisodeId }
    : null;
}
export function timeLabel(seconds: number): string {
  const ticks = Math.round(seconds * 10);
  const minutes = Math.floor(ticks / 600);
  const remainder = ticks % 600;
  return (
    minutes +
    ':' +
    (remainder / 10)
      .toFixed(remainder % 10 === 0 ? 0 : 1)
      .padStart(remainder % 10 === 0 ? 2 : 4, '0')
  );
}
/** A segment length: seconds below one minute (38.0秒), timecode from one minute on (1:21.7). */
export function durationLabel(seconds: number): string {
  return seconds < 60 ? `${seconds.toFixed(1)}秒` : timeLabel(seconds);
}
