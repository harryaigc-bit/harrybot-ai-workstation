import type { MapFramePoint, TerrainFramePoint, TerrainPlacement } from '@hairuibo/shared-types';
/** TEST_ONLY declarations for direct access to the sealed implementation. */
export declare function mapPointToTerrain(
  point: MapFramePoint,
  placement: TerrainPlacement,
): TerrainFramePoint;
export declare function terrainPointToMap(
  point: TerrainFramePoint,
  placement: TerrainPlacement,
): MapFramePoint;
