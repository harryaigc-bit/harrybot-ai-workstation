import type {
  SceneObject,
  ScenePoint,
  TerrainEditReceipt,
  TerrainSnapshot,
  TerrainV2Result,
} from '@hairuibo/shared-types';
import {
  defaultLayers,
  emptyScene,
  makeSceneObject,
  planSceneCommand,
  previewConstruction,
  buildingInteriors,
  type SceneCommand,
} from '@hairuibo/world-map-core';
import type { SceneSessionPort as WorldMapDocumentSession } from './scene-session-port';
export class SceneEditor {
  selected: string | null = null;
  activeLayer: string | null = null;
  constructor(
    readonly session: WorldMapDocumentSession,
    private readonly changed: (r: TerrainEditReceipt) => void,
  ) {}
  apply(proposal: TerrainV2Result<TerrainSnapshot>): TerrainV2Result<TerrainEditReceipt> {
    if (!proposal.ok) return proposal;
    const result = this.session.restore(this.session.state().token, proposal.value);
    if (result.ok) this.changed(result.value);
    return result;
  }
  command(command: SceneCommand): TerrainV2Result<TerrainEditReceipt> {
    return this.apply(planSceneCommand(this.session.snapshot(), command));
  }
  initialize(): TerrainV2Result<TerrainEditReceipt> {
    const snapshot = this.session.snapshot();
    if (snapshot.scene)
      return {
        ok: false,
        error: { code: 'INVALID_COMMAND', message: 'Layers already initialized' },
      };
    return this.apply({
      ok: true,
      value: {
        ...snapshot,
        scene: defaultLayers(Array.from({ length: 7 }, () => crypto.randomUUID())),
      },
    });
  }
  create(
    kind: SceneObject['kind'],
    point: ScenePoint,
    construction: 'NONE' | 'GRADE' | 'CARVE',
    depth: number,
    floors: number,
  ): TerrainV2Result<TerrainEditReceipt> {
    const scene = this.session.scene() ?? emptyScene();
    const category =
      kind === 'ROAD'
        ? 'ROADS'
        : kind === 'RIVER' || kind === 'LAKE'
          ? 'WATER'
          : kind === 'BUILDING' || kind === 'FLOOR' || kind === 'ROOM'
            ? 'BUILDINGS'
            : kind === 'FURNITURE'
              ? 'FURNITURE'
              : kind === 'TREE'
                ? 'VEGETATION'
                : 'OBSTACLES';
    const layer =
      scene.layers.find((l) => l.id === this.activeLayer) ??
      scene.layers.find((l) => l.category === category);
    if (!layer)
      return {
        ok: false,
        error: { code: 'INVALID_COMMAND', message: 'Initialize semantic layers first' },
      };
    const object = makeSceneObject(crypto.randomUUID(), layer.id, kind, point);
    if (kind === 'FURNITURE') {
      const room = scene.objects.find((o) => o.id === this.selected && o.kind === 'ROOM');
      if (!room)
        return {
          ok: false,
          error: { code: 'INVALID_COMMAND', message: 'Select a room before furniture placement' },
        };
      object.parentId = room.id;
      object.anchor = 'FIXED_WORLD';
      object.transform = { east: 0, north: 0, up: 0, rotation: 0, scale: 1 };
    }
    this.selected = object.id;
    if (kind === 'BUILDING') {
      const batch = buildingInteriors(
        object,
        floors,
        Array.from({ length: floors * 2 }, () => crypto.randomUUID()),
      );
      if (!batch.ok) return batch;
      const graded = previewConstruction(this.session.snapshot(), object, construction, depth);
      return graded.ok ? this.apply(planSceneCommand(graded.value, batch.value)) : graded;
    }
    return this.apply(previewConstruction(this.session.snapshot(), object, construction, depth));
  }
  replaceModel(
    objectId: string,
    asset: { versionId: string; format: 'GLB' | 'GLTF' | 'OBJ'; bytes: Uint8Array },
  ): TerrainV2Result<TerrainEditReceipt> {
    const object = this.session.scene()?.objects.find((o) => o.id === objectId);
    if (!object)
      return {
        ok: false,
        error: { code: 'INVALID_COMMAND', message: 'Select an existing object' },
      };
    return this.command({
      kind: 'PUT_OBJECT',
      object: {
        ...object,
        geometry: { ...object.geometry, type: 'MODEL', assetVersionId: asset.versionId },
      },
      asset,
    });
  }
}
