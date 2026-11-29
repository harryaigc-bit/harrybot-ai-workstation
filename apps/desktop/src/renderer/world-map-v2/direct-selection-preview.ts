import { exportObjectFootprint } from './export-object-footprint';
import type { ScenePoint, TerrainReader, TerrainSnapshot } from '@hairuibo/shared-types';
import { emptyScene, resolveObject } from '@hairuibo/world-map-core';
import { clipGeometry, polygonsIntersect } from './export-clipping';
import { directFootprint } from './direct-geometry';
import { sceneObjectGeometry } from './scene-geometry';

export interface DirectSelectionPreview {
  includedObjectIds: readonly string[];
  retainedBuildingIds: readonly string[];
  footprints: readonly {
    objectId: string;
    points: readonly ScenePoint[];
    retainedWhole: boolean;
  }[];
}

/** Mirrors export's complete-building dependency policy, using its actual path clipping geometry. */
export function directSelectionPreview(
  snapshot: Pick<TerrainSnapshot, 'scene'>,
  terrain: TerrainReader,
  selection: readonly ScenePoint[],
): DirectSelectionPreview {
  const scene = snapshot.scene ?? emptyScene(),
    retained = new Set<string>(),
    retainedBuildingIds: string[] = [];
  for (const object of scene.objects) {
    if (object.kind !== 'BUILDING' || resolveObject(scene, object, terrain).status !== 'VALID')
      continue;
    if (polygonsIntersect(directFootprint(scene, object, terrain), selection)) {
      retained.add(object.id);
      retainedBuildingIds.push(object.id);
    }
  }
  let more = true;
  while (more) {
    more = false;
    for (const object of scene.objects)
      if (object.parentId && retained.has(object.parentId) && !retained.has(object.id)) {
        retained.add(object.id);
        more = true;
      }
  }
  const includedObjectIds: string[] = [],
    footprints: { objectId: string; points: ScenePoint[]; retainedWhole: boolean }[] = [];
  for (const object of scene.objects) {
    const resolved = resolveObject(scene, object, terrain);
    if (resolved.status !== 'VALID') continue;
    const points = directFootprint(scene, object, terrain),
      retainedWhole = retained.has(object.id);
    let included = retainedWhole;
    if (!included && (object.geometry.type === 'PATH' || object.kind === 'LAKE')) {
      const geometry = sceneObjectGeometry(object, resolved.transform, terrain);
      try {
        const clipped = clipGeometry(geometry, selection);
        included = clipped.getAttribute('position').count > 0;
        clipped.dispose();
      } finally {
        geometry.dispose();
      }
    } else if (!included) {
      included = polygonsIntersect(exportObjectFootprint(object, resolved.transform), selection);
    }
    if (included) {
      includedObjectIds.push(object.id);
      footprints.push({ objectId: object.id, points, retainedWhole });
    }
  }
  return { includedObjectIds, retainedBuildingIds, footprints };
}
