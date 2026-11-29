import type {
  TerrainHeightResult,
  TerrainPatch,
  TerrainReader,
  TerrainSessionToken,
  TerrainV2Result,
} from '@hairuibo/shared-types';
import { sampleOwner, type AsyncPagedTerrain } from '@hairuibo/world-map-core';
import { planBrush, type BrushSettings, type MapPoint } from './terrain-brush';

/** Plan one gesture from exact page samples without publishing terrain changes. */
export async function planPagedBrush(
  document: AsyncPagedTerrain,
  token: TerrainSessionToken,
  path: readonly MapPoint[],
  settings: BrushSettings,
  signal?: AbortSignal,
): Promise<TerrainV2Result<TerrainPatch>> {
  const expected = { ...token };
  const check = (): void => {
    if (signal?.aborted) throw new Error('PAGED_BRUSH_ABORTED');
    const d = document.describe();
    if (
      String(expected.schemaVersion) !== d.schemaVersion ||
      expected.projectId !== d.identity.projectId ||
      expected.worldMapId !== d.identity.worldMapId ||
      expected.documentId !== d.identity.documentId ||
      expected.sessionEpoch !== document.scope().sessionEpoch
    )
      throw new Error('PAGED_BRUSH_SCOPE_MISMATCH');
    if (
      !Number.isSafeInteger(expected.expectedRevision) ||
      expected.expectedRevision !== d.draftRevision
    )
      throw new Error('PAGED_BRUSH_REVISION_CONFLICT');
  };
  check();
  const descriptor = document.describe();
  const values = new Map<string, TerrainHeightResult>();
  const reader: TerrainReader = {
    describe: () => descriptor,
    readSample: (x, y) => {
      const b = descriptor.bounds;
      if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) return { status: 'OUTSIDE' };
      return values.get(`${x},${y}`) ?? { status: 'PENDING', pageId: sampleOwner(x, y).tileId };
    },
  };
  // Reuse the exact validation and candidate-area cap before allocating sample requests.
  // An empty map deliberately returns PENDING for the first valid in-bounds candidate.
  const preflight = planBrush(reader, path, settings);
  if (preflight.ok || preflight.error.code !== 'PENDING') return preflight;
  const points = path.map((point) => ({ ...point })),
    brush = { ...settings };
  const c = descriptor.coordinates,
    b = descriptor.bounds;
  const xs = points.map((p) => (p.east - c.originEast) / c.spacingEast);
  const ys = points.map((p) => (p.north - c.originNorth) / c.spacingNorth);
  const halo = brush.kind === 'SMOOTH' ? 1 : 0;
  const minX = Math.max(b.minX, Math.ceil(Math.min(...xs) - brush.radius / c.spacingEast) - halo);
  const maxX = Math.min(b.maxX, Math.floor(Math.max(...xs) + brush.radius / c.spacingEast) + halo);
  const minY = Math.max(b.minY, Math.ceil(Math.min(...ys) - brush.radius / c.spacingNorth) - halo);
  const maxY = Math.min(b.maxY, Math.floor(Math.max(...ys) + brush.radius / c.spacingNorth) + halo);
  // The worst valid candidate shape is 16384×1; a one-sample halo is 16386×3.
  if (Math.max(0, maxX - minX + 1) * Math.max(0, maxY - minY + 1) > 49158)
    throw new Error('PAGED_BRUSH_SAMPLE_BUDGET');
  const owners = new Map<string, { x: number; y: number }[]>();
  for (let y = minY; y <= maxY; y++)
    for (let x = minX; x <= maxX; x++) {
      const id = sampleOwner(x, y).tileId,
        samples = owners.get(id) ?? [];
      samples.push({ x, y });
      owners.set(id, samples);
    }
  for (const [id, samples] of owners) {
    check();
    await document.ensurePages([id], signal);
    check();
    for (const { x, y } of samples) values.set(`${x},${y}`, { ...document.readSample(x, y) });
  }
  check();
  return planBrush(reader, points, brush);
}
