import { describe, it, expect, vi } from 'vitest';
import { Scene, Mesh, MeshStandardMaterial, Group } from 'three';
import { TerrainDisplay } from './terrain-display';
import type { TerrainHeightGrid } from './terrain-types';
const grid: TerrainHeightGrid = {
  width: 2,
  height: 2,
  samples: new Float32Array([-1, 0, 1, 2]),
  spacingX: 2,
  spacingZ: 3,
  origin: [0, 0, 0],
  unit: 'local-display-unit',
};
describe('independently owned terrain display', () => {
  it('replaces/disposes once, retains old display on invalid replacement, and keeps other resources', () => {
    const scene = new Scene(),
      foreign = new Mesh();
    scene.add(foreign);
    const foreignDispose = vi.spyOn(foreign.geometry, 'dispose');
    const terrain = new TerrainDisplay((mesh) => scene.add(mesh));
    expect(terrain.snapshot().state).toBe('idle');
    expect(terrain.set(grid).state).toBe('ready');
    const old = scene.children.find((node) => node !== foreign) as Mesh;
    const geometry = vi.spyOn(old.geometry, 'dispose'),
      material = vi.spyOn(old.material as MeshStandardMaterial, 'dispose');
    expect(terrain.set({ ...grid, samples: new Float32Array(3) }).state).toBe('failed');
    expect(old.parent).toBe(scene);
    expect(geometry).not.toHaveBeenCalled();
    expect(terrain.set({ ...grid, spacingX: 5 }).state).toBe('ready');
    expect(old.parent).toBeNull();
    expect(geometry).toHaveBeenCalledOnce();
    expect(material).toHaveBeenCalledOnce();
    const newest = scene.children.find((node) => node !== foreign) as Mesh;
    const newerDispose = vi.spyOn(newest.geometry, 'dispose');
    terrain.unload();
    terrain.unload();
    expect(newerDispose).toHaveBeenCalledOnce();
    expect(scene.children).toEqual([foreign]);
    expect(foreignDispose).not.toHaveBeenCalled();
    expect(terrain.snapshot().state).toBe('idle');
    foreign.geometry.dispose();
  });
  it('releases a newly built terrain if attachment fails', () => {
    let captured: Mesh | Group | undefined;
    const terrain = new TerrainDisplay((mesh) => {
      captured = mesh;
      throw new Error('not mounted');
    });
    const spy = vi.spyOn(MeshStandardMaterial.prototype, 'dispose');
    expect(terrain.set(grid)).toMatchObject({
      state: 'failed',
      error: 'not mounted',
      bounds: null,
    });
    expect(captured?.parent).toBeNull();
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();
    terrain.unload();
  });
  it('returns copied summary values and has no input-array ownership', () => {
    const terrain = new TerrainDisplay(() => {});
    const before = grid.samples.slice();
    const status = terrain.set(grid);
    (status.bounds!.min as unknown as number[])[0] = 999;
    expect(terrain.snapshot().bounds?.min[0]).toBe(0);
    expect(grid.samples).toEqual(before);
    terrain.unload();
  });
});
describe('CR-06c-B2: GPU-side release while the context is lost', () => {
  it('disposes geometry and material but keeps the mesh displayed; the final unload still disposes', () => {
    const scene = new Scene();
    const terrain = new TerrainDisplay((mesh) => scene.add(mesh));
    expect(terrain.set(grid).state).toBe('ready');
    const mesh = scene.children[0] as Mesh;
    const geometry = vi.spyOn(mesh.geometry, 'dispose');
    const material = vi.spyOn(mesh.material as MeshStandardMaterial, 'dispose');
    terrain.releaseGpu();
    expect(geometry).toHaveBeenCalledOnce();
    expect(material).toHaveBeenCalledOnce();
    expect(mesh.parent).toBe(scene); // still displayed
    expect(terrain.snapshot().state).toBe('ready'); // CPU data / status untouched
    terrain.releaseGpu(); // repeated losses are fine
    expect(geometry).toHaveBeenCalledTimes(2);
    terrain.unload();
    expect(geometry).toHaveBeenCalledTimes(3); // the real disposal still happens
    expect(mesh.parent).toBeNull();
    terrain.releaseGpu(); // nothing displayed: a no-op
    expect(geometry).toHaveBeenCalledTimes(3);
  });
  it('is a no-op without a terrain and after an unload', () => {
    const terrain = new TerrainDisplay(() => {});
    expect(() => terrain.releaseGpu()).not.toThrow();
  });
});
