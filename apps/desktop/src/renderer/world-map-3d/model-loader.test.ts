import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { loadModel } from './model-loader';
const fixture = (name: string): ArrayBuffer => {
  const b = readFileSync(new URL(`../../../tests/world-map-3d/fixtures/${name}`, import.meta.url));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const decodeImage = vi.fn(async () => ({ width: 2, height: 2, close: vi.fn() }));
const external = () => ({
  data: fixture('pyramid.gltf'),
  resources: new Map([
    ['geometry.bin', fixture('geometry.bin')],
    ['color.png', fixture('color.png')],
  ]),
});
describe('controlled real GLTFLoader parsing', () => {
  it('bounds repeated resource materialization before buffer copies', async () => {
    const input = external();
    const doc = JSON.parse(new TextDecoder().decode(input.data));
    doc.buffers = Array.from({ length: 40 }, () => ({ ...doc.buffers[0] }));
    await expect(
      loadModel(
        { ...input, data: new TextEncoder().encode(JSON.stringify(doc)).buffer },
        { decodeImage, limits: { maxTotalBytes: 5000 } },
      ),
    ).rejects.toThrow(/LIMIT/);
  });
  it('rejects oversized image dimensions before invoking decoder', async () => {
    const input = external();
    const png = input.resources.get('color.png')!;
    new DataView(png).setUint32(16, 100000000);
    const decoder = vi.fn();
    await expect(loadModel(input, { decodeImage: decoder })).rejects.toThrow(/LIMIT/);
    expect(decoder).not.toHaveBeenCalled();
  });
  it('supports embedded data buffers/images without any fetch', async () => {
    const input = external();
    const doc = JSON.parse(new TextDecoder().decode(input.data));
    doc.buffers[0].uri =
      'data:application/octet-stream;base64,' +
      Buffer.from(fixture('geometry.bin')).toString('base64');
    doc.images[0].uri =
      'data:image/png;base64,' + Buffer.from(fixture('color.png')).toString('base64');
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('network forbidden'));
    try {
      const model = await loadModel(
        { data: new TextEncoder().encode(JSON.stringify(doc)).buffer },
        { decodeImage },
      );
      expect(fetchSpy).not.toHaveBeenCalled();
      model.dispose();
    } finally {
      fetchSpy.mockRestore();
    }
  });
  it('closes late decoded bitmap exactly once after abort', async () => {
    let finish!: (image: ImageBitmap) => void;
    const abort = new AbortController();
    const task = loadModel(external(), {
      signal: abort.signal,
      decodeImage: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    });
    abort.abort();
    const close = vi.fn();
    finish({ width: 2, height: 2, close });
    await expect(task).rejects.toThrow('CANCELLED');
    expect(close).toHaveBeenCalledOnce();
  });
  it('owns shared model resources once and releases independently loaded copies', async () => {
    const a = await loadModel(external(), { decodeImage });
    const b = await loadModel(external(), { decodeImage });
    const bSpy = vi.spyOn(b.resources.textures[0]!, 'dispose');
    a.dispose();
    expect(bSpy).not.toHaveBeenCalled();
    b.dispose();
    expect(bSpy).toHaveBeenCalledOnce();
  });
  it.each([
    'bad texture index',
    'nonfinite geometry',
    'out of range index',
    'cyclic node',
    'invalid material',
  ])('rejects %s', async (kind) => {
    const input = external();
    const doc = JSON.parse(new TextDecoder().decode(input.data));
    if (kind === 'bad texture index')
      doc.materials[0].pbrMetallicRoughness.baseColorTexture.index = 99;
    if (kind === 'invalid material') doc.materials[0].alphaMode = 'INVALID';
    if (kind === 'cyclic node') doc.nodes[1].children = [0];
    if (kind === 'nonfinite geometry')
      new DataView(input.resources.get('geometry.bin')!).setFloat32(0, NaN, true);
    if (kind === 'out of range index')
      new DataView(input.resources.get('geometry.bin')!).setUint16(100, 99, true);
    await expect(
      loadModel(
        { ...input, data: new TextEncoder().encode(JSON.stringify(doc)).buffer },
        { decodeImage },
      ),
    ).rejects.toThrow(/INVALID/);
  });
  it.each(['glb', 'gltf'])(
    'parses real %s geometry, hierarchy, transform, texture and bounds',
    async (format) => {
      const model = await loadModel(
        format === 'glb' ? { data: fixture('pyramid.glb') } : external(),
        { decodeImage },
      );
      model.bounds.min.forEach((v, i) => expect(v).toBeCloseTo([2, 2, -4][i]!, 10));
      model.bounds.max.forEach((v, i) => expect(v).toBeCloseTo([4, 4, 0][i]!, 10));
      expect(model.root.getObjectByName('TEST_ONLY_PYRAMID')?.position.toArray()).toEqual([
        0, 1, 0,
      ]);
      expect(model.resources.geometries[0]!.getAttribute('position').count).toBe(5);
      expect(model.resources.textures).toHaveLength(1);
      const spies = [
        ...model.resources.geometries,
        ...model.resources.materials,
        ...model.resources.textures,
      ].map((r) => vi.spyOn(r, 'dispose'));
      model.dispose();
      model.dispose();
      spies.forEach((spy) => expect(spy).toHaveBeenCalledOnce());
    },
  );
  it('rejects missing resources and invalid JSON/GLB', async () => {
    await expect(loadModel({ data: fixture('pyramid.gltf') })).rejects.toThrow(/MISSING_RESOURCE/);
    await expect(loadModel({ data: new TextEncoder().encode('{bad').buffer })).rejects.toThrow(
      /INVALID/,
    );
    await expect(loadModel({ data: fixture('pyramid.glb').slice(0, 40) })).rejects.toThrow(
      /INVALID/,
    );
  });
  it.each([
    '../secret.bin',
    '/secret.bin',
    'C:/secret.bin',
    'https://evil.test/a',
    'file:///a',
    'a%2fb',
    'a\\b',
    '//host/a',
  ])('rejects unsafe URI %s without fetching', async (uri) => {
    const doc = JSON.parse(new TextDecoder().decode(fixture('pyramid.gltf')));
    doc.buffers[0].uri = uri;
    await expect(
      loadModel({ data: new TextEncoder().encode(JSON.stringify(doc)).buffer }),
    ).rejects.toThrow(/UNSAFE_URI/);
  });
  it('rejects extensions and size limits explicitly', async () => {
    const input = external();
    await expect(loadModel(input, { limits: { maxFileBytes: 8 } })).rejects.toThrow(/LIMIT/);
    const doc = JSON.parse(new TextDecoder().decode(input.data));
    doc.extensionsUsed = ['KHR_draco_mesh_compression'];
    await expect(
      loadModel({ ...input, data: new TextEncoder().encode(JSON.stringify(doc)).buffer }),
    ).rejects.toThrow(/UNSUPPORTED/);
  });
  it('propagates image decode failure instead of silently rendering missing textures', async () => {
    await expect(
      loadModel(external(), {
        decodeImage: async () => {
          throw new Error('bad image');
        },
      }),
    ).rejects.toThrow(/bad image/);
  });
});
