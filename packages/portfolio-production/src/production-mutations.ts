import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import type { PortfolioProductionState } from '@hairuibo/portfolio-domain';
export function conflict(message: string): never {
  throw new HairuiboError(PORTFOLIO_ERROR_CODES.PORTFOLIO_CONFLICT, message);
}
export function hasSegmentBindings(state: PortfolioProductionState, segmentId: string): boolean {
  if (state.segments.find((item) => item.id === segmentId)?.linkedAssetIds?.length) return true;
  return [
    ...state.promptBindings,
    ...state.characterBindings,
    ...state.shots,
    ...state.generationSegments,
    ...state.packageBindings,
    ...state.results,
  ].some((item) => item.segmentId === segmentId);
}
export function markSegmentStale(state: PortfolioProductionState, segmentId: string): void {
  for (const binding of state.promptBindings.filter((item) => item.segmentId === segmentId)) {
    binding.stale = true;
    binding.needsRegeneration = true;
  }
  for (const item of state.generationSegments.filter((item) => item.segmentId === segmentId))
    item.status = 'STALE';
  for (const item of state.packageBindings.filter((item) => item.segmentId === segmentId))
    item.status = 'STALE';
}
