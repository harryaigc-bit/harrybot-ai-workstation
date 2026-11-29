import type {
  TerrainSnapshot,
  TerrainV2Result,
  WorldMapScene,
  SceneObject,
  SceneLayer,
  SceneAsset,
} from '@hairuibo/shared-types';
import { validateScene, emptyScene } from './scene-validation';
import { failure } from './terrain-validation';
export type SceneCommand =
  | { kind: 'PUT_LAYER'; layer: SceneLayer }
  | { kind: 'PUT_OBJECT'; object: SceneObject; asset?: SceneAsset }
  | { kind: 'DELETE_SUBTREE'; id: string }
  | { kind: 'BATCH'; commands: readonly Exclude<SceneCommand, { kind: 'BATCH' }>[] }
  | { kind: 'DISPLAY_UNIT'; unit: WorldMapScene['displayUnit']; abstractUnitsPerMeter: number };

function locked(scene: WorldMapScene, id: string): boolean {
  return scene.layers.some((l) => l.id === id && l.locked);
}
/** Detached scene proposal; validates the complete final graph before returning. */
export function planSceneCommand(
  current: TerrainSnapshot,
  command: SceneCommand,
): TerrainV2Result<TerrainSnapshot> {
  const checked = validateScene(current.scene);
  if (!checked.ok) return checked;
  let scene = checked.value;
  const commands = command.kind === 'BATCH' ? command.commands : [command];
  if (commands.length > 4096) return failure('ALLOCATION_LIMIT', 'Scene command batch budget');
  for (const cmd of commands) {
    if (cmd.kind === 'PUT_LAYER') {
      const old = scene.layers.find((l) => l.id === cmd.layer.id);
      // Unlock/visibility/order are layer controls; content remains protected separately.
      scene = {
        ...scene,
        layers: [...scene.layers.filter((l) => l.id !== old?.id), { ...cmd.layer }],
      };
    } else if (cmd.kind === 'PUT_OBJECT') {
      const old = scene.objects.find((o) => o.id === cmd.object.id);
      const descendants = new Set([cmd.object.id]);
      let added = true;
      while (added) {
        added = false;
        for (const o of scene.objects)
          if (o.parentId && descendants.has(o.parentId) && !descendants.has(o.id)) {
            descendants.add(o.id);
            added = true;
          }
      }
      if (
        old &&
        JSON.stringify(old.transform) !== JSON.stringify(cmd.object.transform) &&
        scene.objects.some((o) => descendants.has(o.id) && locked(scene, o.layerId))
      )
        return failure('INVALID_COMMAND', 'Parent transform would move locked descendants');
      if (locked(scene, cmd.object.layerId) || (old && locked(scene, old.layerId)))
        return failure('INVALID_COMMAND', 'Layer is locked');
      const asset = cmd.asset;
      const pinned = asset ? scene.assets.find((a) => a.versionId === asset.versionId) : undefined;
      if (
        asset &&
        pinned &&
        (asset.format !== pinned.format ||
          asset.bytes.length !== pinned.bytes.length ||
          asset.bytes.some((v, i) => v !== pinned.bytes[i]))
      )
        return failure('INVALID_COMMAND', 'Exact AssetVersion bytes cannot be replaced');
      scene = {
        ...scene,
        objects: [
          ...scene.objects.filter((o) => o.id !== cmd.object.id),
          globalThis.structuredClone(cmd.object),
        ],
        assets: asset
          ? [
              ...scene.assets.filter((a) => a.versionId !== asset.versionId),
              { ...asset, bytes: new Uint8Array(asset.bytes) },
            ]
          : scene.assets,
      };
    } else if (cmd.kind === 'DELETE_SUBTREE') {
      const remove = new Set([cmd.id]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const o of scene.objects)
          if (o.parentId && remove.has(o.parentId) && !remove.has(o.id)) {
            remove.add(o.id);
            changed = true;
          }
      }
      if (scene.objects.some((o) => remove.has(o.id) && locked(scene, o.layerId)))
        return failure('INVALID_COMMAND', 'Subtree includes locked layer');
      scene = { ...scene, objects: scene.objects.filter((o) => !remove.has(o.id)) };
    } else
      scene = { ...scene, displayUnit: cmd.unit, abstractUnitsPerMeter: cmd.abstractUnitsPerMeter };
  }
  const result = validateScene(scene);
  return result.ok
    ? {
        ok: true,
        value: { ...current, samples: new Uint8Array(current.samples), scene: result.value },
      }
    : result;
}
export function defaultLayers(ids: readonly string[]): WorldMapScene {
  const base = emptyScene(),
    categories = [
      'TERRAIN',
      'WATER',
      'ROADS',
      'BUILDINGS',
      'VEGETATION',
      'OBSTACLES',
      'FURNITURE',
    ] as const;
  return {
    ...base,
    layers: categories.map((category, i) => ({
      id: ids[i] ?? '',
      name: category,
      category,
      visible: true,
      locked: false,
      order: i,
    })),
  };
}
