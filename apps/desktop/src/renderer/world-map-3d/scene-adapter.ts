import type { BufferGeometry, Material, Object3D, Texture } from 'three';

/** Internal owned scene output. Future business adapters must copy input data. */
export interface DisplayScene {
  readonly root: Object3D;
  readonly resources: {
    readonly geometries: readonly BufferGeometry[];
    readonly materials: readonly Material[];
    readonly textures: readonly Texture[];
  };
}
export type SceneAdapter = () => DisplayScene;

/**
 * Releases only the GPU side of a displayed scene: every geometry, material and texture is disposed,
 * but the scene graph, the CPU data (attributes, images, ImageBitmaps) and the ownership records stay.
 * Three.js re-uploads whatever is rendered again, in the then-current context epoch. Used while a WebGL
 * context is lost: the browser has already freed all of that context's objects, and disposing now (a
 * valid no-op on a lost context) detaches Three's per-epoch dispose listeners so that neither a stale
 * delete nor an accumulating listener survives the restoration. Idempotent.
 */
export function releaseDisplayGpu(scene: Pick<DisplayScene, 'resources'>): void {
  new Set(scene.resources.geometries).forEach((value) => value.dispose());
  new Set(scene.resources.materials).forEach((value) => value.dispose());
  new Set(scene.resources.textures).forEach((value) => value.dispose());
}

/** Each mounted scene owns these resources; shared references dispose once. */
export function releaseDisplayScene(scene: DisplayScene): void {
  new Set(scene.resources.geometries).forEach((value) => value.dispose());
  new Set(scene.resources.materials).forEach((value) => value.dispose());
  new Set(scene.resources.textures).forEach((value) => value.dispose());
  scene.root.removeFromParent();
  scene.root.clear();
}
