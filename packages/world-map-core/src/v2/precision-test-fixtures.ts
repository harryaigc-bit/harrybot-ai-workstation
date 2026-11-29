import type {
  BlankTerrainInput,
  SceneObject,
  TerrainSnapshot,
  WorldMapScene,
  TerrainReader,
} from '@hairuibo/shared-types';
import { createBlankTerrain } from './terrain-document';
import { captureTerrain, restoreTerrain } from './terrain-snapshot';
export const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const region = { minX: 0, minY: 0, maxX: 2, maxY: 2 };
export const metadata = (): BlankTerrainInput => ({
  schemaVersion: '2.0.0' as const,
  identity: { projectId: id(1), worldMapId: id(2), documentId: id(3) },
  regionId: id(4),
  coordinates: {
    frame: 'EAST_NORTH_UP' as const,
    unit: 'METER' as const,
    originEast: 0,
    originNorth: 0,
    spacingEast: 1,
    spacingNorth: 1,
  },
  bounds: region,
  baseElevation: 1,
});
export function object(n: number, parentId: string | null = null): SceneObject {
  return {
    id: id(n),
    name: `object${n}`,
    kind: parentId ? 'FLOOR' : 'BUILDING',
    parentId,
    layerId: id(10),
    transform: { east: 2, north: 3, up: 4, rotation: 0.4, scale: 2 },
    anchor: parentId ? 'FIXED_WORLD' : 'FOLLOW_TERRAIN',
    geometry: {
      type: 'BOX',
      points: [],
      width: parentId ? 2 : 20,
      depth: parentId ? 3 : 20,
      height: 4,
      curved: false,
    },
    color: '#224466',
  };
}
export function scene(): WorldMapScene {
  return {
    schemaVersion: '2.3.0',
    layers: [
      {
        id: id(10),
        name: 'buildings',
        category: 'BUILDINGS',
        visible: true,
        locked: false,
        order: 0,
      },
    ],
    objects: [object(11), object(12, id(11))],
    assets: [],
    displayUnit: 'METER',
    abstractUnitsPerMeter: 1,
  };
}
export function snapshot(): TerrainSnapshot {
  const doc = createBlankTerrain(metadata());
  if (!doc.ok) throw Error(doc.error.message);
  return { ...captureTerrain(doc.value), scene: scene() };
}
export function height(
  s: TerrainSnapshot,
  x: number,
  y: number,
): ReturnType<TerrainReader['readSample']> {
  const restored = restoreTerrain(s);
  if (!restored.ok) throw Error(restored.error.message);
  return restored.value.readSample(x, y);
}
