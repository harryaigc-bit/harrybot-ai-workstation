import { Box3, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import {
  TerrainPlacementDisplayAdapter,
  type TerrainPlacementDisplayInput,
} from './terrain-placement-display-adapter';
import { buildTerrainGeometry } from './terrain-geometry';
import type { TerrainHeightGrid, TerrainStatus } from './terrain-types';
/** Synchronous single-terrain display. No model ownership, task system or business state. */
export class TerrainDisplay {
  private current: { mesh: Mesh; dispose: () => void; releaseGpu: () => void } | null = null;
  private status: TerrainStatus = { state: 'idle', bounds: null, error: null };
  constructor(private readonly attach: (root: Mesh | Group) => void) {}
  snapshot(): TerrainStatus {
    return structuredClone(this.status);
  }
  set(input: TerrainHeightGrid, placement?: TerrainPlacementDisplayInput): TerrainStatus {
    let dispose: (() => void) | undefined;
    try {
      const transform = placement ? new TerrainPlacementDisplayAdapter(placement).transform : null;
      const { geometry, summary } = buildTerrainGeometry(input);
      const owned: { material?: MeshStandardMaterial; mesh?: Mesh; parent?: Group } = {};
      let disposed = false;
      dispose = () => {
        if (disposed) return;
        disposed = true;
        owned.mesh?.removeFromParent();
        owned.parent?.removeFromParent();
        geometry.dispose();
        owned.material?.dispose();
      };
      const material = (owned.material = new MeshStandardMaterial({
        color: 0x4d9b6a,
        roughness: 1,
        metalness: 0,
      }));
      const mesh = (owned.mesh = new Mesh(geometry, material));
      mesh.name = 'LOCAL_HEIGHT_GRID_TERRAIN';
      let bounds = summary;
      if (transform) {
        const parent = (owned.parent = new Group());
        parent.name = 'TERRAIN_PLACEMENT_DISPLAY';
        parent.position.fromArray(transform.translation);
        parent.rotation.y = transform.rotationY;
        parent.scale.setScalar(transform.scale);
        parent.add(mesh);
        parent.updateMatrixWorld(true);
        // Precise=true visits actual transformed vertices, not rotated local AABB corners.
        const box = new Box3().setFromObject(parent, true);
        const min = box.min.toArray(),
          max = box.max.toArray(),
          size = box.getSize(new Vector3()).toArray(),
          center = box.getCenter(new Vector3()).toArray();
        if (![...min, ...max, ...size, ...center].every(Number.isFinite))
          throw new Error('PLACEMENT: invalid transformed bounds');
        bounds = { ...summary, min, max, size, center };
        this.attach(parent);
      } else this.attach(mesh);
      this.current?.dispose();
      this.current = {
        mesh,
        dispose,
        releaseGpu: () => {
          if (disposed) return;
          geometry.dispose();
          owned.material?.dispose();
        },
      };
      this.status = { state: 'ready', bounds, error: null };
    } catch (error) {
      dispose?.();
      this.status = {
        state: 'failed',
        bounds: this.status.bounds,
        error: error instanceof Error ? error.message : String(error),
      };
    }
    return this.snapshot();
  }
  /** GPU-side release only (context loss): the mesh stays attached and is re-uploaded on the next render. */
  releaseGpu(): void {
    this.current?.releaseGpu();
  }
  unload(): void {
    this.current?.dispose();
    this.current = null;
    this.status = { state: 'idle', bounds: null, error: null };
  }
}
