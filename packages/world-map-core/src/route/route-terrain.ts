/**
 * Terrain → routing obstacle projection — M08-B11 (pure).
 *
 * Passability truth lives in B08 (TerrainEditRegion.extent +
 * TerrainRegionSemantics.passability). This module only PROJECTS that truth
 * into planner obstacles at query time; nothing is stored on the route.
 *
 * Coordinate assumption: B08 region extents are expressed in the same LOGICAL_2D
 * meter frame as WorldMap positions (the B07 canonical terrain frame).
 */

import type { Passability } from '@hairuibo/shared-types';
import type { EditableTerrainState } from '../schema/terrain-edit-schema';
import type { PassabilityObstacle } from './route-geometry';

/**
 * Build routing obstacles from editable terrain states. Regions without an
 * extent, without semantics, or with null/PASSABLE passability are not
 * obstacles. Soft-deleted regions are skipped. Output order is deterministic
 * (by regionId).
 */
export function buildPassabilityObstacles(
  states: readonly EditableTerrainState[],
): PassabilityObstacle[] {
  const obstacles: PassabilityObstacle[] = [];
  for (const state of states) {
    const passabilityByRegion = new Map<string, Passability>();
    for (const sem of state.regionSemantics) {
      if (sem.passability !== null) passabilityByRegion.set(sem.regionId, sem.passability);
    }
    for (const region of state.regions) {
      if (region.deletedAt !== null || region.extent === null) continue;
      const passability = passabilityByRegion.get(region.id);
      if (passability === undefined || passability === 'PASSABLE') continue;
      obstacles.push({
        regionId: region.id,
        terrainId: state.terrainId,
        extent: {
          minX: region.extent.minX,
          minY: region.extent.minY,
          maxX: region.extent.maxX,
          maxY: region.extent.maxY,
        },
        passability,
      });
    }
  }
  return obstacles.sort((a, b) => (a.regionId < b.regionId ? -1 : a.regionId > b.regionId ? 1 : 0));
}
