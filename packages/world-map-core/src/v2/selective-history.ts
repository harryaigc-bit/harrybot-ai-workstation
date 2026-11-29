import type {
  SceneAsset,
  SceneObject,
  TerrainIndexBounds,
  TerrainSnapshot,
  TerrainV2Result,
} from '@hairuibo/shared-types';
import { emptyScene, validateScene } from './scene-validation';
import { restoreTerrain } from './terrain-snapshot';
import {
  affectedTerrainAnchors,
  previewRegion,
  stagePreviewRegion,
  terrainLayerLocked,
  validatedPreview,
} from './constraint-staging';
import { failure, isRecord, sameIdentity, validId } from './terrain-validation';

export type SelectiveRestoreSelection =
  | { readonly kind: 'OBJECT' | 'SUBTREE' | 'LAYER'; readonly id: string }
  | { readonly kind: 'TERRAIN_REGION'; readonly region: TerrainIndexBounds };
export interface SelectiveRestoreDependencies {
  objectIds: string[];
  layerIds: string[];
  assetVersionIds: string[];
  terrainRegion?: TerrainIndexBounds;
}
export interface SelectiveRestoreProposal {
  readonly snapshot: TerrainSnapshot;
  readonly dependencies: SelectiveRestoreDependencies;
}
function descendants(objects: readonly SceneObject[], id: string): Set<string> {
  const selected = new Set([id]);
  for (let depth = 0; depth < 16; depth++) {
    const before = selected.size;
    for (const o of objects) if (o.parentId && selected.has(o.parentId)) selected.add(o.id);
    if (selected.size === before) break;
  }
  return selected;
}
function sameAsset(a: SceneAsset, b: SceneAsset): boolean {
  return (
    a.format === b.format &&
    a.bytes.length === b.bytes.length &&
    a.bytes.every((v, i) => v === b.bytes[i])
  );
}
/** Caller must additionally validate its captured session token when accepting this staged proposal. */
export function previewSelectiveRestore(
  currentInput: unknown,
  historicalInput: unknown,
  selection: unknown,
): TerrainV2Result<SelectiveRestoreProposal> {
  const current = validatedPreview(currentInput),
    historical = validatedPreview(historicalInput);
  if (!current.ok) return current;
  if (!historical.ok) return historical;
  const now = current.value,
    old = historical.value;
  if (
    !sameIdentity(now.terrain.identity, old.terrain.identity) ||
    now.terrain.regionId !== old.terrain.regionId
  )
    return failure('SCOPE_MISMATCH', 'Historical snapshot belongs to another terrain scope');
  if (!isRecord(selection))
    return failure('INVALID_CONTRACT', 'Explicit selective restoration target required');
  if (selection['kind'] === 'TERRAIN_REGION') {
    if (terrainLayerLocked(now)) return failure('INVALID_COMMAND', 'Terrain layer is locked');
    if (JSON.stringify(now.terrain.coordinates) !== JSON.stringify(old.terrain.coordinates))
      return failure(
        'INVALID_COORDINATE',
        'Historical terrain region uses a different lattice; explicit resampling required',
      );
    const region = previewRegion(selection['region'], now.terrain.bounds);
    if (!region.ok) return region;
    const oldRegion = previewRegion(region.value, old.terrain.bounds);
    if (!oldRegion.ok) return oldRegion;
    const restored = restoreTerrain(old);
    if (!restored.ok) return restored;
    const proposal = stagePreviewRegion(now, region.value, (x, y) => {
      const sample = restored.value.readSample(x, y);
      return sample.status === 'VALID' || sample.status === 'NO_DATA'
        ? {
            ok: true,
            value: {
              valid: sample.status === 'VALID',
              elevation: sample.status === 'VALID' ? sample.elevation : 0,
            },
          }
        : failure('OUTSIDE', 'Historical terrain is missing a region sample');
    });
    return proposal.ok
      ? {
          ok: true,
          value: {
            snapshot: proposal.value,
            dependencies: {
              ...affectedTerrainAnchors(now, region.value),
              terrainRegion: region.value,
            },
          },
        }
      : proposal;
  }
  const kind = selection['kind'],
    id = selection['id'];
  if (!['OBJECT', 'SUBTREE', 'LAYER'].includes(String(kind)) || !validId(id))
    return failure('INVALID_CONTRACT', 'Invalid selective scene target');
  const scene = now.scene ?? emptyScene(),
    before = old.scene ?? emptyScene();
  let affected: Set<string>, incoming: SceneObject[];
  if (kind === 'LAYER') {
    if (!before.layers.some((l) => l.id === id))
      return failure('INVALID_CONTRACT', 'Historical layer does not exist');
    incoming = before.objects.filter((o) => o.layerId === id);
    affected = new Set([
      ...scene.objects.filter((o) => o.layerId === id).map((o) => o.id),
      ...incoming.map((o) => o.id),
    ]);
  } else {
    const target = before.objects.find((o) => o.id === id);
    if (!target) return failure('INVALID_CONTRACT', 'Historical object does not exist');
    const oldIds = kind === 'SUBTREE' ? descendants(before.objects, id) : new Set([id]);
    affected = kind === 'SUBTREE' ? descendants(scene.objects, id) : new Set([id]);
    for (const selected of oldIds) affected.add(selected);
    incoming = before.objects.filter((o) => oldIds.has(o.id));
  }
  const dependencyIds = new Set(affected);
  for (let depth = 0; depth < 16; depth++)
    for (const o of scene.objects)
      if (o.parentId && dependencyIds.has(o.parentId)) dependencyIds.add(o.id);
  const affectedLayers = new Set([
    ...scene.objects.filter((o) => dependencyIds.has(o.id)).map((o) => o.layerId),
    ...incoming.map((o) => o.layerId),
    ...(kind === 'LAYER' ? [id] : []),
  ]);
  if ([...scene.layers, ...before.layers].some((l) => affectedLayers.has(l.id) && l.locked))
    return failure('INVALID_COMMAND', 'Selective restoration touches a locked layer');
  const layers = scene.layers.filter((l) => kind !== 'LAYER' || l.id !== id);
  for (const layerId of affectedLayers) {
    if (layers.some((l) => l.id === layerId)) continue;
    const layer = before.layers.find((l) => l.id === layerId);
    if (!layer) return failure('INVALID_CONTRACT', 'Missing historical layer dependency');
    layers.push(layer);
  }
  const assets = [...scene.assets],
    assetVersionIds = [
      ...new Set(
        incoming.flatMap((o) => (o.geometry.assetVersionId ? [o.geometry.assetVersionId] : [])),
      ),
    ];
  for (const version of assetVersionIds) {
    const historicalAsset = before.assets.find((a) => a.versionId === version),
      existing = assets.find((a) => a.versionId === version);
    if (!historicalAsset)
      return failure('INVALID_CONTRACT', 'Missing historical exact asset dependency');
    if (existing && !sameAsset(existing, historicalAsset))
      return failure('INVALID_CONTRACT', 'Pinned asset version has conflicting bytes');
    if (!existing) assets.push(historicalAsset);
  }
  const merged = validateScene({
    ...scene,
    layers,
    assets,
    objects: [...scene.objects.filter((o) => !affected.has(o.id)), ...incoming],
  });
  if (!merged.ok) return merged;
  const dependencies = {
    objectIds: [...dependencyIds].sort(),
    layerIds: [...affectedLayers].sort(),
    assetVersionIds: [
      ...new Set([
        ...assetVersionIds,
        ...merged.value.objects
          .filter((o) => dependencyIds.has(o.id))
          .flatMap((o) => (o.geometry.assetVersionId ? [o.geometry.assetVersionId] : [])),
      ]),
    ].sort(),
  };
  return { ok: true, value: { snapshot: { ...now, scene: merged.value }, dependencies } };
}
