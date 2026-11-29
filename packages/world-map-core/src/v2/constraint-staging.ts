import {
  TERRAIN_V2_LIMITS,
  type TerrainIndexBounds,
  type TerrainSampleChange,
  type TerrainSampleValue,
  type TerrainSnapshot,
  type TerrainV2Result,
} from '@hairuibo/shared-types';
import { captureTerrain, restoreTerrain, validateTerrainSnapshot } from './terrain-snapshot';
import { validateScene } from './scene-validation';
import { failure, isRecord, validElevation, validIndex } from './terrain-validation';
/** Internal shared preview validation; scene bytes are detached with terrain bytes. */
export function validatedPreview(input: unknown): TerrainV2Result<TerrainSnapshot> {
  const terrain = validateTerrainSnapshot(input);
  if (!terrain.ok) return terrain;
  const scene = validateScene(isRecord(input) ? input['scene'] : undefined);
  return scene.ok
    ? {
        ok: true,
        value: {
          ...terrain.value,
          ...(isRecord(input) && input['scene'] !== undefined ? { scene: scene.value } : {}),
        },
      }
    : scene;
}
export function previewRegion(
  input: unknown,
  bounds: TerrainIndexBounds,
): TerrainV2Result<TerrainIndexBounds> {
  if (
    !isRecord(input) ||
    !validIndex(input['minX']) ||
    !validIndex(input['maxX']) ||
    !validIndex(input['minY']) ||
    !validIndex(input['maxY']) ||
    input['minX'] > input['maxX'] ||
    input['minY'] > input['maxY'] ||
    input['minX'] < bounds.minX ||
    input['maxX'] > bounds.maxX ||
    input['minY'] < bounds.minY ||
    input['maxY'] > bounds.maxY
  )
    return failure(
      'OUTSIDE',
      'Constraint region must be an inclusive sample rectangle inside terrain',
    );
  if (
    (input['maxX'] - input['minX'] + 1) * (input['maxY'] - input['minY'] + 1) >
    TERRAIN_V2_LIMITS.maxCommandSamples
  )
    return failure('ALLOCATION_LIMIT', 'Preview region exceeds command sample budget');
  return {
    ok: true,
    value: { minX: input['minX'], minY: input['minY'], maxX: input['maxX'], maxY: input['maxY'] },
  };
}
export function terrainLayerLocked(snapshot: TerrainSnapshot): boolean {
  return snapshot.scene?.layers.some((l) => l.category === 'TERRAIN' && l.locked) ?? false;
}
export function affectedTerrainAnchors(
  snapshot: TerrainSnapshot,
  region: TerrainIndexBounds,
): { objectIds: string[]; layerIds: string[]; assetVersionIds: string[] } {
  const c = snapshot.terrain.coordinates,
    objects = snapshot.scene?.objects ?? [];
  const ids = new Set(
    objects
      .filter(
        (o) =>
          o.anchor === 'FOLLOW_TERRAIN' &&
          o.transform.east >= c.originEast + (region.minX - 1) * c.spacingEast &&
          o.transform.east <= c.originEast + (region.maxX + 1) * c.spacingEast &&
          o.transform.north >= c.originNorth + (region.minY - 1) * c.spacingNorth &&
          o.transform.north <= c.originNorth + (region.maxY + 1) * c.spacingNorth,
      )
      .map((o) => o.id),
  );
  for (let depth = 0; depth < 16; depth++)
    for (const o of objects) if (o.parentId && ids.has(o.parentId)) ids.add(o.id);
  const affected = objects.filter((o) => ids.has(o.id));
  return {
    objectIds: [...ids].sort(),
    layerIds: [...new Set(affected.map((o) => o.layerId))].sort(),
    assetVersionIds: [
      ...new Set(
        affected.flatMap((o) => (o.geometry.assetVersionId ? [o.geometry.assetVersionId] : [])),
      ),
    ].sort(),
  };
}
/** Applies only to a detached restored document; failure cannot alter caller truth. */
export function stagePreviewRegion(
  snapshot: TerrainSnapshot,
  region: TerrainIndexBounds,
  sample: (x: number, y: number, before: TerrainSampleValue) => TerrainV2Result<TerrainSampleValue>,
): TerrainV2Result<TerrainSnapshot> {
  const dependencies = affectedTerrainAnchors(snapshot, region);
  if (snapshot.scene?.layers.some((l) => dependencies.layerIds.includes(l.id) && l.locked))
    return failure('INVALID_COMMAND', 'Terrain preview would move an anchor on a locked layer');
  const restored = restoreTerrain(snapshot);
  if (!restored.ok) return restored;
  const doc = restored.value,
    changes: TerrainSampleChange[] = [];
  const flush = (): TerrainV2Result<true> => {
    const result = doc.applyPatch(
      {
        schemaVersion: snapshot.terrain.schemaVersion,
        identity: snapshot.terrain.identity,
        changes,
      },
      doc.describe().draftRevision,
    );
    changes.length = 0;
    return result.ok ? { ok: true, value: true } : result;
  };
  for (let y = region.minY; y <= region.maxY; y++)
    for (let x = region.minX; x <= region.maxX; x++) {
      const read = doc.readSample(x, y);
      if (read.status !== 'VALID' && read.status !== 'NO_DATA')
        return failure('OUTSIDE', 'Invalid preview sample');
      const before = {
        valid: read.status === 'VALID',
        elevation: read.status === 'VALID' ? read.elevation : 0,
      };
      const computed = sample(x, y, before);
      if (!computed.ok) return computed;
      if (!validElevation(computed.value.elevation))
        return failure('INVALID_CONTRACT', 'Solver produced invalid Float32 elevation');
      const after = {
        valid: computed.value.valid,
        elevation: computed.value.valid ? Math.fround(computed.value.elevation) : 0,
      };
      if (before.valid === after.valid && Object.is(before.elevation, after.elevation)) continue;
      changes.push({ x, y, before, after });
      if (changes.length >= 1024) {
        const result = flush();
        if (!result.ok) return result;
      }
    }
  if (changes.length) {
    const result = flush();
    if (!result.ok) return result;
  }
  return {
    ok: true,
    value: { ...captureTerrain(doc), ...(snapshot.scene ? { scene: snapshot.scene } : {}) },
  };
}
