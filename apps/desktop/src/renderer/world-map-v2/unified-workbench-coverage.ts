import type { AsyncPagedTerrain } from '@hairuibo/world-map-core';
import type { Terrain2DView, Terrain3DView } from './terrain-views';
import {
  viewportVisibleTileIds,
  cameraVisibleTileIds,
  MAX_VIEWPORT_TILES,
} from './unified-viewport-coverage';

export function unifiedWorldCoverage(
  document: AsyncPagedTerrain,
  two: Terrain2DView,
  three: Terrain3DView | null = null,
): {
  ids: string[];
  requestedCoverageCount: number;
  displayBudgetLimited: boolean;
} {
  three?.camera.updateMatrixWorld(true);
  const ids = [
    ...new Set([
      ...viewportVisibleTileIds(document, two.bounds()),
      ...(three ? cameraVisibleTileIds(document, three.camera, document.elevationRange()) : []),
    ]),
  ];
  return {
    ids: ids.slice(0, MAX_VIEWPORT_TILES),
    requestedCoverageCount: ids.length,
    displayBudgetLimited: ids.length > MAX_VIEWPORT_TILES,
  };
}
