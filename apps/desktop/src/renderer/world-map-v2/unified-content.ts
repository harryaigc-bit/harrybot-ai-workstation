import type { TerrainSnapshot } from '@hairuibo/shared-types';

/** Exact logical content across dense→owner-page promotion; Float32 bytes stay exact. */
export function sameUnifiedContent(a: TerrainSnapshot, b: TerrainSnapshot): boolean {
  const metadata = (s: TerrainSnapshot) =>
    JSON.stringify({
      identity: s.terrain.identity,
      regionId: s.terrain.regionId,
      coordinates: s.terrain.coordinates,
      bounds: s.terrain.bounds,
      scene: s.scene,
      provenance: s.sparse?.provenance,
      continuation: s.sparse?.continuation,
    });
  if (metadata(a) !== metadata(b)) return false;
  if (a.snapshotVersion === b.snapshotVersion) {
    return a.samples.length === b.samples.length && a.samples.every((v, i) => v === b.samples[i]);
  }
  const pages = (s: TerrainSnapshot) => new Map(s.sparse?.pageIds.map((id, i) => [id, i]));
  const pa = pages(a),
    pb = pages(b),
    bounds = a.terrain.bounds;
  const offset = (s: TerrainSnapshot, p: Map<string, number>, x: number, y: number): number => {
    if (!s.sparse)
      return ((y - bounds.minY) * (bounds.maxX - bounds.minX + 1) + x - bounds.minX) * 5;
    const tx = Math.floor(x / 256),
      ty = Math.floor(y / 256),
      page = p.get(`${tx},${ty}`);
    if (page === undefined) throw new Error('MISSING_SAVED_OWNER');
    return (page * 65536 + (y - ty * 256) * 256 + x - tx * 256) * 5;
  };
  for (let y = bounds.minY; y <= bounds.maxY; y++)
    for (let x = bounds.minX; x <= bounds.maxX; x++) {
      const ao = offset(a, pa, x, y),
        bo = offset(b, pb, x, y);
      for (let j = 0; j < 5; j++) if (a.samples[ao + j] !== b.samples[bo + j]) return false;
    }
  return true;
}
