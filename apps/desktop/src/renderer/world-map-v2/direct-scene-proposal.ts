import type { SceneObject, TerrainSnapshot, TerrainV2Result } from '@hairuibo/shared-types';
import {
  buildingInteriors,
  planSceneCommand,
  previewConstruction,
  restoreTerrain,
  terrainAffectsLockedScene,
} from '@hairuibo/world-map-core';

export interface DirectConstructionOptions {
  construction?: 'NONE' | 'GRADE' | 'CARVE';
  depth?: number;
  floors?: number;
  parentId?: string;
}

/** Reuse authoritative planners; object, interiors and terrain publish in one restore. */
export function directSceneProposal(
  snapshot: TerrainSnapshot,
  object: SceneObject,
  options: DirectConstructionOptions,
  creating: boolean,
): TerrainV2Result<TerrainSnapshot> {
  const mode = options.construction ?? 'NONE';
  if (
    object.geometry.type === 'PATH' &&
    object.geometry.points.some((point, index, points) => {
      const previous = points[index - 1];
      return (
        previous !== undefined &&
        Math.hypot(point.east - previous.east, point.north - previous.north) <= 1e-8
      );
    })
  )
    return {
      ok: false,
      error: { code: 'INVALID_COMMAND', message: 'A path needs distinct consecutive vertices' },
    };
  if (mode !== 'NONE' && (object.kind === 'ROOM' || object.kind === 'FURNITURE'))
    return {
      ok: false,
      error: { code: 'INVALID_COMMAND', message: 'Interior edits do not grade or carve terrain' },
    };
  const previous = snapshot.scene?.objects.find((candidate) => candidate.id === object.id);
  if (
    previous &&
    snapshot.scene &&
    JSON.stringify(previous.transform) !== JSON.stringify(object.transform)
  ) {
    const descendants = new Set([object.id]);
    let more = true;
    while (more) {
      more = false;
      for (const candidate of snapshot.scene.objects)
        if (
          candidate.parentId &&
          descendants.has(candidate.parentId) &&
          !descendants.has(candidate.id)
        ) {
          descendants.add(candidate.id);
          more = true;
        }
    }
    if (
      snapshot.scene.objects.some(
        (candidate) =>
          descendants.has(candidate.id) &&
          snapshot.scene?.layers.some(
            (layer) => layer.id === candidate.layerId && (!layer.visible || layer.locked),
          ),
      )
    )
      return {
        ok: false,
        error: {
          code: 'INVALID_COMMAND',
          message: 'Transform would move hidden or locked descendants',
        },
      };
  }
  if (
    mode !== 'NONE' &&
    snapshot.scene?.layers.some(
      (layer) => layer.category === 'TERRAIN' && (layer.locked || !layer.visible),
    )
  )
    return {
      ok: false,
      error: { code: 'INVALID_COMMAND', message: 'Terrain layer is hidden or locked' },
    };
  const proposal = previewConstruction(snapshot, object, mode, options.depth ?? 2);
  if (!proposal.ok) return proposal;
  if (mode !== 'NONE' && snapshot.scene) {
    const before = restoreTerrain(snapshot),
      after = restoreTerrain(proposal.value);
    if (!before.ok) return before;
    if (!after.ok) return after;
    const descriptor = before.value.describe(),
      changes = [],
      visited = new Set<string>();
    for (const root of snapshot.scene.objects) {
      if (root.parentId !== null || root.anchor !== 'FOLLOW_TERRAIN') continue;
      const east =
        (root.transform.east - descriptor.coordinates.originEast) /
        descriptor.coordinates.spacingEast;
      const north =
        (root.transform.north - descriptor.coordinates.originNorth) /
        descriptor.coordinates.spacingNorth;
      for (let y = Math.ceil(north - 1); y <= Math.floor(north + 1); y++)
        for (let x = Math.ceil(east - 1); x <= Math.floor(east + 1); x++) {
          const key = `${x}:${y}`;
          if (visited.has(key)) continue;
          visited.add(key);
          const previous = before.value.readSample(x, y),
            next = after.value.readSample(x, y);
          if (
            previous.status === 'VALID' &&
            next.status === 'VALID' &&
            previous.elevation !== next.elevation
          )
            changes.push({
              x,
              y,
              before: { valid: true, elevation: previous.elevation },
              after: { valid: true, elevation: next.elevation },
            });
        }
    }
    const protectedScene = {
      ...snapshot.scene,
      layers: snapshot.scene.layers.map((layer) => ({
        ...layer,
        locked: layer.locked || !layer.visible,
      })),
    };
    if (
      terrainAffectsLockedScene(
        protectedScene,
        { schemaVersion: descriptor.schemaVersion, identity: descriptor.identity, changes },
        before.value,
      )
    )
      return {
        ok: false,
        error: { code: 'INVALID_COMMAND', message: 'Construction would move locked attachments' },
      };
  }
  if (!creating || object.kind !== 'BUILDING') return proposal;
  const floors = options.floors ?? 1;
  if (!Number.isSafeInteger(floors) || floors < 1 || floors > 128)
    return {
      ok: false,
      error: { code: 'INVALID_COMMAND', message: 'Floor count must be between 1 and 128' },
    };
  const interiors = buildingInteriors(
    object,
    floors,
    Array.from({ length: floors * 2 }, () => crypto.randomUUID()),
  );
  return interiors.ok ? planSceneCommand(proposal.value, interiors.value) : interiors;
}
