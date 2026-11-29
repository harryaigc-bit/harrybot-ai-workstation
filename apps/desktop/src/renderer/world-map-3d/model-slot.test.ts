import { BufferGeometry, Group, MeshBasicMaterial, Texture } from 'three';
import { describe, it, expect, vi } from 'vitest';
import { ModelSlot } from './model-slot';
import type { LoadedModel } from './model-resource-adapter';
function model(): LoadedModel {
  return {
    root: new Group(),
    bounds: { min: [0, 0, 0], max: [1, 1, 1], center: [0.5, 0.5, 0.5], size: [1, 1, 1] },
    resources: { geometries: [], materials: [], textures: [] },
    dispose: vi.fn(),
  };
}
const input = { data: new ArrayBuffer(0) };
describe('single model asynchronous ownership', () => {
  it('latest wins and late old result is disposed', async () => {
    const pending: ((m: LoadedModel) => void)[] = [];
    const attach = vi.fn();
    const slot = new ModelSlot(attach, () => new Promise((resolve) => pending.push(resolve)));
    const first = slot.load(input);
    const second = slot.load(input);
    expect((await first).state).toBe('cancelled');
    const newer = model();
    pending[1]!(newer);
    expect((await second).state).toBe('ready');
    const older = model();
    pending[0]!(older);
    await Promise.resolve();
    expect(older.dispose).toHaveBeenCalledOnce();
    expect(attach).toHaveBeenCalledOnce();
    slot.unload();
    expect(newer.dispose).toHaveBeenCalledOnce();
  });
  it('settles cancellation immediately and safely releases late completion', async () => {
    let resolve!: (m: LoadedModel) => void;
    const slot = new ModelSlot(
      vi.fn(),
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const request = slot.load(input);
    slot.cancel();
    expect((await request).state).toBe('cancelled');
    const late = model();
    resolve(late);
    await Promise.resolve();
    expect(late.dispose).toHaveBeenCalledOnce();
    slot.unload();
    slot.unload();
  });
  it('retains old display on failure, replaces safely, and recovers', async () => {
    const old = model(),
      next = model();
    const loader = vi
      .fn()
      .mockResolvedValueOnce(old)
      .mockRejectedValueOnce(new Error('corrupt'))
      .mockResolvedValueOnce(next);
    const slot = new ModelSlot(vi.fn(), loader);
    await slot.load(input);
    expect((await slot.load(input)).state).toBe('failed');
    expect(old.dispose).not.toHaveBeenCalled();
    await slot.load(input);
    expect(old.dispose).toHaveBeenCalledOnce();
    slot.unload();
    expect(next.dispose).toHaveBeenCalledOnce();
  });
});
describe('CR-06c-B2: GPU-side release while the context is lost', () => {
  it('disposes geometries, materials and textures once each and keeps the model displayed', async () => {
    const geometry = new BufferGeometry();
    const material = new MeshBasicMaterial();
    const texture = new Texture();
    const spies = [
      vi.spyOn(geometry, 'dispose'),
      vi.spyOn(material, 'dispose'),
      vi.spyOn(texture, 'dispose'),
    ];
    const loaded = model();
    (loaded as { resources: unknown }).resources = {
      geometries: [geometry, geometry],
      materials: [material],
      textures: [texture],
    };
    const slot = new ModelSlot(vi.fn(), () => Promise.resolve(loaded));
    await slot.load(input);
    slot.releaseGpu();
    spies.forEach((spy) => expect(spy).toHaveBeenCalledOnce()); // shared references once
    expect(loaded.dispose).not.toHaveBeenCalled(); // the model itself stays
    expect(slot.snapshot().state).toBe('ready');
    slot.unload();
    expect(loaded.dispose).toHaveBeenCalledOnce();
  });
  it('is a no-op without a model', () => {
    expect(() => new ModelSlot(vi.fn()).releaseGpu()).not.toThrow();
  });
});
