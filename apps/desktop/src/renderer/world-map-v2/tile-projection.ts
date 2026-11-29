import type { TerrainDescriptor, TerrainReader, TerrainSessionToken } from '@hairuibo/shared-types';
import {
  autoContours,
  validateContours,
  displayOrigin,
  type ContourSettings,
} from './contour-settings';

export interface ProjectionTag {
  documentId: string;
  projectId: string;
  worldMapId: string;
  sessionEpoch: string;
  draftRevision: number;
}
export function projectionTag(t: TerrainSessionToken): ProjectionTag {
  return {
    documentId: t.documentId,
    projectId: t.projectId,
    worldMapId: t.worldMapId,
    sessionEpoch: t.sessionEpoch,
    draftRevision: t.expectedRevision,
  };
}
export function sameTag(a: ProjectionTag, b: ProjectionTag): boolean {
  return (
    a.documentId === b.documentId &&
    a.projectId === b.projectId &&
    a.worldMapId === b.worldMapId &&
    a.sessionEpoch === b.sessionEpoch &&
    a.draftRevision === b.draftRevision
  );
}
export interface TileSnapshot {
  tag: ProjectionTag;
  id: string;
  descriptor: TerrainDescriptor;
  contourSettings: ContourSettings;
  displayOrigin: { east: number; north: number };
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Disposable read-only copy including a one-sample derivative halo. */
  heights: Float32Array;
  valid: Uint8Array;
}
export interface TileProjection {
  buildMilliseconds?: number;
  tag: ProjectionTag;
  id: string;
  positions: Float32Array;
  displayOrigin: { east: number; north: number };
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
  contours: Float32Array;
}
export function renderTileIds(reader: TerrainReader): string[] {
  const b = reader.describe().bounds,
    ids: string[] = [];
  for (let y = Math.floor(b.minY / 256); y <= Math.floor((b.maxY - 1) / 256); y++)
    for (let x = Math.floor(b.minX / 256); x <= Math.floor((b.maxX - 1) / 256); x++)
      ids.push(`${x},${y}`);
  return ids;
}
export function snapshotTile(
  reader: TerrainReader,
  tag: ProjectionTag,
  id: string,
  contourSettings = autoContours(reader),
): TileSnapshot {
  validateContours(contourSettings);
  const d = reader.describe(),
    b = d.bounds,
    [tx, ty] = id.split(',').map(Number);
  if (tx === undefined || ty === undefined || !Number.isInteger(tx) || !Number.isInteger(ty))
    throw new Error('Invalid tile ID');
  const minX = Math.max(b.minX, tx * 256),
    minY = Math.max(b.minY, ty * 256),
    maxX = Math.min(b.maxX, (tx + 1) * 256),
    maxY = Math.min(b.maxY, (ty + 1) * 256);
  if (minX >= maxX || minY >= maxY) throw new Error('Tile outside document');
  const width = maxX - minX + 3,
    count = width * (maxY - minY + 3);
  const heights = new Float32Array(count),
    valid = new Uint8Array(count);
  for (let y = minY - 1; y <= maxY + 1; y++)
    for (let x = minX - 1; x <= maxX + 1; x++) {
      const v = reader.readSample(x, y),
        i = (y - minY + 1) * width + x - minX + 1;
      if (v.status === 'PENDING')
        throw new Error('PENDING: use snapshotPagedTile for asynchronous terrain');
      if (v.status === 'VALID') {
        heights[i] = v.elevation;
        valid[i] = 1;
      }
    }
  return {
    tag,
    id,
    descriptor: d,
    contourSettings,
    displayOrigin: displayOrigin(reader),
    minX,
    minY,
    maxX,
    maxY,
    heights,
    valid,
  };
}

/** SW-SE-NE and SW-NE-NW triangles; contour segments are intersections of those planes. */
export function buildTile(s: TileSnapshot): TileProjection {
  const started = performance.now();
  const w = s.maxX - s.minX + 1,
    h = s.maxY - s.minY + 1,
    hw = w + 2,
    c = s.descriptor.coordinates;
  const positions = new Float32Array(w * h * 3),
    normals = new Float32Array(w * h * 3),
    colors = new Float32Array(w * h * 3);
  const indices: number[] = [],
    contours: number[] = [];
  const at = (x: number, y: number): number => (y + 1) * hw + x + 1;
  const height = (x: number, y: number): number => s.heights[at(x, y)] ?? 0;
  const valid = (x: number, y: number): boolean => s.valid[at(x, y)] === 1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3,
        z = height(x, y);
      positions.set(
        [
          (s.minX + x) * c.spacingEast - s.displayOrigin.east,
          z,
          -((s.minY + y) * c.spacingNorth - s.displayOrigin.north),
        ],
        i,
      );
      // Identical global neighbourhood at every duplicate display border vertex.
      const left = valid(x - 1, y),
        right = valid(x + 1, y),
        south = valid(x, y - 1),
        north = valid(x, y + 1);
      const dx =
        ((right ? height(x + 1, y) : z) - (left ? height(x - 1, y) : z)) /
        ((Number(left) + Number(right) || 1) * c.spacingEast);
      const dy =
        ((north ? height(x, y + 1) : z) - (south ? height(x, y - 1) : z)) /
        ((Number(north) + Number(south) || 1) * c.spacingNorth);
      const length = Math.hypot(dx, 1, dy);
      normals.set([-dx / length, 1 / length, dy / length], i);
      const slope = 1 - Math.min(1, Math.max(0, 1 / length));
      const t = Math.max(0, Math.min(1, (z + 20) / 140));
      const rock = Math.min(1, slope * 2.2);
      const r = 0.48 + 0.36 * t - 0.08 * rock;
      const gg = 0.62 + 0.24 * t - 0.12 * rock;
      const bb = 0.42 + 0.35 * t - 0.05 * rock;
      colors.set(
        [Math.max(0.08, Math.min(0.98, r)), Math.max(0.08, Math.min(0.98, gg)), Math.max(0.08, Math.min(0.98, bb))],
        i,
      );
    }
  const emit = (a: number, b: number, d: number): void => {
    indices.push(a, b, d);
    const vertices = [a, b, d].map((i) => [
      positions[i * 3] ?? 0,
      positions[i * 3 + 1] ?? 0,
      positions[i * 3 + 2] ?? 0,
    ]);
    const elevations = vertices.map((v) => v[1] ?? 0),
      lo = Math.min(...elevations),
      hi = Math.max(...elevations);
    const { interval, minimum, maximum } = s.contourSettings;
    for (
      let levelIndex = Math.ceil(Math.max(minimum, lo) / interval);
      levelIndex * interval < hi && levelIndex * interval <= maximum;
      levelIndex++
    ) {
      const level = levelIndex * interval;
      const hits: number[][] = [];
      for (let j = 0; j < 3; j++) {
        const p = vertices[j],
          q = vertices[(j + 1) % 3];
        if (!p || !q) continue;
        const ph = p[1] ?? 0,
          qh = q[1] ?? 0;
        if ((ph <= level && qh > level) || (qh <= level && ph > level)) {
          const t = (level - ph) / (qh - ph);
          hits.push([
            (p[0] ?? 0) + t * ((q[0] ?? 0) - (p[0] ?? 0)),
            level,
            (p[2] ?? 0) + t * ((q[2] ?? 0) - (p[2] ?? 0)),
          ]);
        }
      }
      if (hits.length === 2) contours.push(...(hits[0] ?? []), ...(hits[1] ?? []));
      if (contours.length > 4_000_000) throw new Error('Contour tile budget exceeded');
    }
  };
  for (let y = 0; y < h - 1; y++)
    for (let x = 0; x < w - 1; x++) {
      const a = y * w + x,
        b = a + 1,
        d = a + w + 1,
        e = a + w;
      if (valid(x, y) && valid(x + 1, y) && valid(x + 1, y + 1)) emit(a, b, d);
      if (valid(x, y) && valid(x + 1, y + 1) && valid(x, y + 1)) emit(a, d, e);
    }
  return {
    tag: s.tag,
    id: s.id,
    displayOrigin: s.displayOrigin,
    positions,
    normals,
    colors,
    indices: new Uint32Array(indices),
    contours: new Float32Array(contours),
    buildMilliseconds: performance.now() - started,
  };
}
