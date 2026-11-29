import type { AsyncPagedTerrain } from '@hairuibo/world-map-core';
import { displayOrigin, validateContours, type ContourSettings } from './contour-settings';
import type { ProjectionTag, TileSnapshot } from './tile-projection';

/** Stream the derivative halo one owner at a time: a full halo can span nine pages. */
export async function snapshotPagedTile(
  document: AsyncPagedTerrain,
  tag: ProjectionTag,
  id: string,
  contours: ContourSettings,
  signal?: AbortSignal,
): Promise<TileSnapshot> {
  validateContours(contours);
  const captured = { ...tag },
    descriptor = document.describe(),
    b = descriptor.bounds;
  const check = (): void => {
    if (signal?.aborted) throw new DOMException('Projection cancelled', 'AbortError');
    const current = document.describe(),
      scope = document.scope();
    if (
      current.draftRevision !== captured.draftRevision ||
      current.identity.documentId !== captured.documentId ||
      current.identity.projectId !== captured.projectId ||
      current.identity.worldMapId !== captured.worldMapId ||
      scope.sessionEpoch !== captured.sessionEpoch
    )
      throw new Error('STALE_PAGED_PROJECTION');
  };
  check();
  const [tx, ty, extra] = id.split(',').map(Number);
  if (
    extra !== undefined ||
    tx === undefined ||
    ty === undefined ||
    !Number.isInteger(tx) ||
    !Number.isInteger(ty)
  )
    throw new Error('Invalid tile ID');
  const minX = Math.max(b.minX, tx * 256),
    minY = Math.max(b.minY, ty * 256),
    maxX = Math.min(b.maxX, (tx + 1) * 256),
    maxY = Math.min(b.maxY, (ty + 1) * 256);
  if (minX >= maxX || minY >= maxY) throw new Error('Tile outside document');
  const { heights, valid } = await document.readWindow(
    { minX: minX - 1, minY: minY - 1, maxX: maxX + 1, maxY: maxY + 1 },
    signal,
  );
  check();
  return {
    tag: captured,
    id,
    descriptor,
    contourSettings: { ...contours },
    displayOrigin: displayOrigin(document),
    minX,
    minY,
    maxX,
    maxY,
    heights,
    valid,
  };
}
