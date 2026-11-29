import { Box3, BufferGeometry, Material, Mesh, Object3D, Texture, Vector3 } from 'three';
import type { DisplayScene } from './scene-adapter';
import type { ModelBounds } from './model-types';
export interface LoadedModel extends DisplayScene {
  readonly bounds: ModelBounds;
  dispose(): void;
}
/** One owner per parse, never a global cache. Late allocations are released too. */
export class ModelResourceOwner {
  private disposed = false;
  private readonly tracked = new Set<BufferGeometry | Material | Texture>();
  private readonly bitmaps = new Set<ImageBitmap>();
  private readonly roots = new Set<Object3D>();
  readonly resources = {
    geometries: [] as BufferGeometry[],
    materials: [] as Material[],
    textures: [] as Texture[],
  };
  own<T extends BufferGeometry | Material | Texture>(value: T): T {
    if (this.tracked.has(value)) return value;
    this.tracked.add(value);
    if (this.disposed) {
      value.dispose();
      return value;
    }
    if (value instanceof BufferGeometry) this.resources.geometries.push(value);
    else if (value instanceof Material) this.resources.materials.push(value);
    else this.resources.textures.push(value);
    return value;
  }
  bitmap(value: ImageBitmap): ImageBitmap {
    if (!this.bitmaps.has(value)) {
      this.bitmaps.add(value);
      if (this.disposed) value.close();
    }
    return value;
  }
  collect(root: Object3D): void {
    this.roots.add(root);
    root.traverse((node) => {
      if (node instanceof Mesh) {
        this.own(node.geometry);
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
          this.own(material);
          for (const value of Object.values(material as Material))
            if (value instanceof Texture) this.own(value);
        }
      }
    });
    if (this.disposed) {
      root.removeFromParent();
      root.clear();
    }
  }
  finish(root: Object3D): LoadedModel {
    this.collect(root);
    root.updateMatrixWorld(true);
    const box = new Box3().setFromObject(root, true);
    if (box.isEmpty() || ![...box.min.toArray(), ...box.max.toArray()].every(Number.isFinite))
      throw new Error('INVALID_MODEL: empty/nonfinite bounds');
    const bounds: ModelBounds = {
      min: box.min.toArray(),
      max: box.max.toArray(),
      size: box.getSize(new Vector3()).toArray(),
      center: box.getCenter(new Vector3()).toArray(),
    };
    return { root, resources: this.resources, bounds, dispose: () => this.dispose() };
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.tracked.forEach((value) => value.dispose());
    this.bitmaps.forEach((value) => value.close());
    this.roots.forEach((root) => {
      root.removeFromParent();
      root.clear();
    });
  }
}
