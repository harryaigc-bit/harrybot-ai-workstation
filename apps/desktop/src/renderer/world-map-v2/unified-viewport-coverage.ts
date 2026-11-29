import type { TerrainIndexBounds, TerrainReader } from '@hairuibo/shared-types';
import { Box3, Frustum, Matrix4, Vector3, type Camera } from 'three';
import { displayOrigin } from './contour-settings';

export const MAX_VIEWPORT_TILES = 16;

function tileLimit(maxTiles: number): number {
  if (!Number.isInteger(maxTiles) || maxTiles < 1 || maxTiles > MAX_VIEWPORT_TILES)
    throw new Error(`Viewport tile budget must be 1–${MAX_VIEWPORT_TILES}`);
  return maxTiles;
}

/** Sample-index rectangle; display cells end at the document's inclusive last sample. */
export function viewportTileIds(
  reader: TerrainReader,
  bounds: TerrainIndexBounds,
  maxTiles = MAX_VIEWPORT_TILES,
): string[] {
  tileLimit(maxTiles);
  return viewportVisibleTileIds(reader, bounds).slice(0, maxTiles);
}

export function viewportVisibleTileIds(
  reader: TerrainReader,
  bounds: TerrainIndexBounds,
): string[] {
  if (!Object.values(bounds).every(Number.isFinite)) throw new Error('Invalid viewport bounds');
  const document = reader.describe().bounds;
  const minX = Math.max(bounds.minX, document.minX),
    minY = Math.max(bounds.minY, document.minY);
  const maxX = Math.min(bounds.maxX, document.maxX),
    maxY = Math.min(bounds.maxY, document.maxY);
  if (minX >= maxX || minY >= maxY) return [];
  const centerX = (minX + maxX) / 512 - 0.5,
    centerY = (minY + maxY) / 512 - 0.5;
  const candidates: { id: string; distance: number }[] = [];
  for (let tileY = Math.floor(minY / 256); tileY <= Math.ceil(maxY / 256) - 1; tileY++)
    for (let tileX = Math.floor(minX / 256); tileX <= Math.ceil(maxX / 256) - 1; tileX++) {
      candidates.push({
        id: `${tileX},${tileY}`,
        distance: (tileX - centerX) ** 2 + (tileY - centerY) ** 2,
      });
    }
  return candidates
    .sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id))
    .map((candidate) => candidate.id);
}

/** Conservative frustum intersection of terrain columns. Never reads or mutates sample pages. */
export function cameraCoverage(
  reader: TerrainReader,
  camera: Camera,
  maxTiles = MAX_VIEWPORT_TILES,
  range?: { min: number; max: number },
): string[] {
  tileLimit(maxTiles);
  return cameraVisibleTileIds(reader, camera, range).slice(0, maxTiles);
}

export function cameraVisibleTileIds(
  reader: TerrainReader,
  camera: Camera,
  range?: { min: number; max: number },
): string[] {
  const descriptor = reader.describe(),
    coordinates = descriptor.coordinates,
    origin = displayOrigin(reader);
  const viewProjection = new Matrix4().multiplyMatrices(
    camera.projectionMatrix,
    camera.matrixWorldInverse,
  );
  const frustum = new Frustum().setFromProjectionMatrix(viewProjection);
  const inverse = viewProjection.clone().invert(),
    extent = new Box3();
  for (const x of [-1, 1])
    for (const y of [-1, 1])
      for (const z of [-1, 1]) extent.expandByPoint(new Vector3(x, y, z).applyMatrix4(inverse));
  const minimum = Math.max(extent.min.y, range?.min ?? extent.min.y);
  const maximum = Math.min(extent.max.y, range?.max ?? extent.max.y);
  if (minimum > maximum) return [];
  const indexBounds = {
    minX: (extent.min.x + origin.east) / coordinates.spacingEast,
    maxX: (extent.max.x + origin.east) / coordinates.spacingEast,
    minY: (-extent.max.z + origin.north) / coordinates.spacingNorth,
    maxY: (-extent.min.z + origin.north) / coordinates.spacingNorth,
  };
  if (!Object.values(indexBounds).every(Number.isFinite)) return [];
  const bounds = descriptor.bounds;
  const minX = Math.max(bounds.minX, indexBounds.minX),
    maxX = Math.min(bounds.maxX, indexBounds.maxX);
  const minY = Math.max(bounds.minY, indexBounds.minY),
    maxY = Math.min(bounds.maxY, indexBounds.maxY);
  if (minX >= maxX || minY >= maxY) return [];
  const focus = new Vector3().setFromMatrixPosition(camera.matrixWorld);
  const direction = new Vector3(0, 0, -1).transformDirection(camera.matrixWorld);
  // Downward cameras prioritize the central ground intersection; horizontal views prioritize near terrain.
  if (direction.y < -0.00001 && focus.y > 0)
    focus.addScaledVector(direction, -focus.y / direction.y);
  const candidates: { id: string; distance: number }[] = [];
  for (let tileY = Math.floor(minY / 256); tileY <= Math.ceil(maxY / 256) - 1; tileY++)
    for (let tileX = Math.floor(minX / 256); tileX <= Math.ceil(maxX / 256) - 1; tileX++) {
      const west = Math.max(bounds.minX, tileX * 256) * coordinates.spacingEast - origin.east;
      const east = Math.min(bounds.maxX, (tileX + 1) * 256) * coordinates.spacingEast - origin.east;
      const south = -Math.max(bounds.minY, tileY * 256) * coordinates.spacingNorth + origin.north;
      const north =
        -Math.min(bounds.maxY, (tileY + 1) * 256) * coordinates.spacingNorth + origin.north;
      const column = new Box3(new Vector3(west, minimum, north), new Vector3(east, maximum, south));
      if (frustum.intersectsBox(column))
        candidates.push({
          id: `${tileX},${tileY}`,
          distance: ((west + east) / 2 - focus.x) ** 2 + ((south + north) / 2 - focus.z) ** 2,
        });
    }
  return candidates
    .sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id))
    .map((candidate) => candidate.id);
}
