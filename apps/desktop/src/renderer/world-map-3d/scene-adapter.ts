import type { BufferGeometry, Material, Object3D, Texture } from 'three';
export interface DisplayScene {
  readonly root: Object3D;
  readonly resources: {
    readonly geometries: readonly BufferGeometry[];
    readonly materials: readonly Material[];
    readonly textures: readonly Texture[];
  };
}
export type SceneAdapter = () => DisplayScene;
export function releaseDisplayGpu(scene: Pick<DisplayScene, 'resources'>): void {
  new Set(scene.resources.geometries).forEach((value) => value.dispose());
  new Set(scene.resources.materials).forEach((value) => value.dispose());
  new Set(scene.resources.textures).forEach((value) => value.dispose());
}
export function releaseDisplayScene(scene: DisplayScene): void {
  new Set(scene.resources.geometries).forEach((value) => value.dispose());
  new Set(scene.resources.materials).forEach((value) => value.dispose());
  new Set(scene.resources.textures).forEach((value) => value.dispose());
  scene.root.removeFromParent();
  scene.root.clear();
}
