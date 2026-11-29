import type { GenerateSceneRequest, TerrainSnapshot } from '@hairuibo/shared-types';
import { affectedTerrainAnchors, terrainLayerLocked } from './constraint-staging';
export function unchangedGenerationTerrain(
  current: TerrainSnapshot,
  next: TerrainSnapshot,
  request: GenerateSceneRequest,
): boolean {
  if (
    current.snapshotVersion !== next.snapshotVersion ||
    JSON.stringify(current.terrain) !== JSON.stringify(next.terrain) ||
    JSON.stringify(current.sparse) !== JSON.stringify(next.sparse) ||
    current.samples.length !== next.samples.length
  )
    return false;
  const r = request.targetRegion,
    b = current.terrain.bounds,
    width = b.maxX - b.minX + 1;
  const dependencies = affectedTerrainAnchors(current, request.targetRegion);
  const locked =
    terrainLayerLocked(current) ||
    Boolean(current.scene?.layers.some((l) => l.locked && dependencies.layerIds.includes(l.id)));
  let changes = 0;
  for (let offset = 0; offset < current.samples.length; offset += 5) {
    if (
      current.samples[offset] === next.samples[offset] &&
      current.samples[offset + 1] === next.samples[offset + 1] &&
      current.samples[offset + 2] === next.samples[offset + 2] &&
      current.samples[offset + 3] === next.samples[offset + 3] &&
      current.samples[offset + 4] === next.samples[offset + 4]
    )
      continue;
    if (
      locked ||
      !request.allowedElements.includes('TERRAIN') ||
      current.samples[offset + 4] !== next.samples[offset + 4]
    )
      return false;
    let x: number, y: number;
    if (current.sparse) {
      const page = Math.floor(offset / 327680),
        id = current.sparse.pageIds[page];
      if (!id) return false;
      const [tx = 0, ty = 0] = id.split(',').map(Number),
        sample = (offset % 327680) / 5;
      x = tx * 256 + (sample % 256);
      y = ty * 256 + Math.floor(sample / 256);
    } else {
      const sample = offset / 5;
      x = b.minX + (sample % width);
      y = b.minY + Math.floor(sample / width);
    }
    if (
      x < r.minX ||
      x > r.maxX ||
      y < r.minY ||
      y > r.maxY ||
      ++changes > request.budgets.maxTerrainSamples
    )
      return false;
  }
  return true;
}
