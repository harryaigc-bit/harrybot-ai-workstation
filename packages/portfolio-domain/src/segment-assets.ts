import type { PortfolioProductionState } from './production-contract';
export function portfolioSegmentAssetIds(
  state: PortfolioProductionState,
  segmentId: string,
): string[] {
  const segment = state.segments.find((item) => item.id === segmentId);
  return segment?.linkedAssetIds
    ? [...segment.linkedAssetIds]
    : [
        ...new Set(
          state.shots
            .filter((shot) => shot.segmentId === segmentId && shot.state === 'ACTIVE')
            .flatMap((shot) => shot.linkedAssetIds),
        ),
      ];
}
