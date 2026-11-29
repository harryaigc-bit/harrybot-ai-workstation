import {
  TERRAIN_TILE_SIZE,
  type TerrainDirtySet,
  type TerrainIndexBounds,
  type TerrainSampleIndex,
} from '@hairuibo/shared-types';

/** Callers validate integer sample indices before using this internal layout helper. */
export function sampleOwner(x: number, y: number): { tileId: string; offset: number } {
  const tx = Math.floor(x / TERRAIN_TILE_SIZE),
    ty = Math.floor(y / TERRAIN_TILE_SIZE);
  return {
    tileId: `${tx},${ty}`,
    offset: (y - ty * TERRAIN_TILE_SIZE) * TERRAIN_TILE_SIZE + x - tx * TERRAIN_TILE_SIZE,
  };
}
export function emptyDirtySet(): TerrainDirtySet {
  return { sampleBounds: null, cellBounds: null, ownerTileIds: [], renderTileIds: [] };
}
export function unionBounds(
  a: TerrainIndexBounds | null,
  b: TerrainIndexBounds | null,
): TerrainIndexBounds | null {
  if (!a) return b;
  if (!b) return a;
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}
export function mergeDirtySets(a: TerrainDirtySet, b: TerrainDirtySet): TerrainDirtySet {
  return {
    sampleBounds: unionBounds(a.sampleBounds, b.sampleBounds),
    cellBounds: unionBounds(a.cellBounds, b.cellBounds),
    ownerTileIds: [...new Set([...a.ownerTileIds, ...b.ownerTileIds])].sort(),
    renderTileIds: [...new Set([...a.renderTileIds, ...b.renderTileIds])].sort(),
  };
}
export function dirtyForSamples(
  bounds: TerrainIndexBounds,
  samples: readonly TerrainSampleIndex[],
): TerrainDirtySet {
  if (!samples.length) return emptyDirtySet();
  let sampleBounds: TerrainIndexBounds | null = null;
  const owners = new Set<string>();
  for (const p of samples) {
    owners.add(sampleOwner(p.x, p.y).tileId);
    sampleBounds = unionBounds(sampleBounds, { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y });
  }
  if (!sampleBounds) return emptyDirtySet();
  // Adjacent cells plus one extra cell for future central-difference normals.
  const cellBounds = {
    minX: Math.max(bounds.minX, sampleBounds.minX - 2),
    minY: Math.max(bounds.minY, sampleBounds.minY - 2),
    maxX: Math.min(bounds.maxX, sampleBounds.maxX + 2),
    maxY: Math.min(bounds.maxY, sampleBounds.maxY + 2),
  };
  const renderTileIds: string[] = [];
  for (
    let ty = Math.floor(cellBounds.minY / 256);
    ty <= Math.floor((cellBounds.maxY - 1) / 256);
    ty++
  )
    for (
      let tx = Math.floor(cellBounds.minX / 256);
      tx <= Math.floor((cellBounds.maxX - 1) / 256);
      tx++
    )
      renderTileIds.push(`${tx},${ty}`);
  return {
    sampleBounds,
    cellBounds,
    ownerTileIds: [...owners].sort(),
    renderTileIds: renderTileIds.sort(),
  };
}
