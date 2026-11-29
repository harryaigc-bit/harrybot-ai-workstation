import { describe, expect, it, vi } from 'vitest';
import { Mesh, Texture, MeshStandardMaterial, BoxGeometry, BufferGeometry, Group } from 'three';
import { loadPreviewModel, ModelLoadError, ModelResources } from './model-loader';

function triangle(): ArrayBuffer {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const json = new TextEncoder().encode(
    JSON.stringify({
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      buffers: [{ byteLength: 36 }],
      bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
      accessors: [
        {
          bufferView: 0,
          componentType: 5126,
          count: 3,
          type: 'VEC3',
          min: [0, 0, 0],
          max: [1, 1, 0],
        },
      ],
    }),
  );
  const length = Math.ceil(json.length / 4) * 4;
  const bytes = new ArrayBuffer(28 + length + positions.byteLength);
  const view = new DataView(bytes);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, bytes.byteLength, true);
  view.setUint32(12, length, true);
  view.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(bytes, 20, length).fill(32);
  new Uint8Array(bytes, 20, json.length).set(json);
  view.setUint32(20 + length, positions.byteLength, true);
  view.setUint32(24 + length, 0x004e4942, true);
  new Uint8Array(bytes, 28 + length).set(new Uint8Array(positions.buffer));
  return bytes;
}

describe('preview GLTF loader', () => {
  it('parses an actual GLB and releases its mesh resources', async () => {
    const loaded = await loadPreviewModel({ bytes: triangle(), resources: [] });
    let meshes = 0;
    const disposed = vi.fn();
    loaded.scene.traverse((node) => {
      if (node instanceof Mesh) {
        meshes++;
        (node.geometry as BufferGeometry).addEventListener('dispose', disposed);
      }
    });
    expect(meshes).toBe(1);
    loaded.dispose();
    loaded.dispose();
    expect(disposed).toHaveBeenCalledTimes(1);
  });
  it('rejects malformed glTF and parse failures', async () => {
    await expect(loadPreviewModel({ bytes: new ArrayBuffer(4), resources: [] })).rejects.toThrow();
    const bytes = new TextEncoder().encode(
      JSON.stringify({ asset: { version: '2.0' }, scenes: [{ nodes: [42] }] }),
    ).buffer;
    await expect(loadPreviewModel({ bytes, resources: [] })).rejects.toThrow();
  });
  it('never fetches a remote model dependency', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const json = {
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
      bufferViews: [{ buffer: 0, byteLength: 36 }],
      buffers: [{ uri: 'https://example.org/private', byteLength: 36 }],
    };
    await expect(
      loadPreviewModel({
        bytes: new TextEncoder().encode(JSON.stringify(json)).buffer,
        resources: [],
      }),
    ).rejects.toThrow();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
  it('deduplicates shared resources and disposes resources arriving after cancellation', () => {
    const resources = new ModelResources();
    const geometry = new BoxGeometry();
    const texture = new Texture();
    const material = new MeshStandardMaterial({ map: texture });
    const group = new Group();
    group.add(new Mesh(geometry, material), new Mesh(geometry, material));
    const disposeGeometry = vi.spyOn(geometry, 'dispose');
    const disposeTexture = vi.spyOn(texture, 'dispose');
    const disposeMaterial = vi.spyOn(material, 'dispose');
    resources.track(group);
    resources.dispose();
    resources.dispose();
    expect(disposeGeometry).toHaveBeenCalledTimes(1);
    expect(disposeTexture).toHaveBeenCalledTimes(1);
    expect(disposeMaterial).toHaveBeenCalledTimes(1);
    const late = new Texture();
    const disposeLate = vi.spyOn(late, 'dispose');
    resources.track(late);
    expect(disposeLate).toHaveBeenCalledTimes(1);
  });

  function externalBufferGltf(uri: string): ArrayBuffer {
    return new TextEncoder().encode(
      JSON.stringify({
        asset: { version: '2.0' },
        scene: 0,
        scenes: [{ nodes: [0] }],
        nodes: [{ mesh: 0 }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
        accessors: [
          {
            bufferView: 0,
            componentType: 5126,
            count: 3,
            type: 'VEC3',
            min: [0, 0, 0],
            max: [1, 1, 0],
          },
        ],
        bufferViews: [{ buffer: 0, byteLength: 36 }],
        buffers: [{ uri, byteLength: 36 }],
      }),
    ).buffer;
  }

  /**
   * three's FileLoader dispatches DOM ProgressEvents while streaming a response. Electron's
   * renderer provides ProgressEvent; the Node test environment does not, so provide a minimal
   * stand-in for this test only.
   */
  class ProgressEventStandIn extends Event {
    readonly lengthComputable: boolean;
    readonly loaded: number;
    readonly total: number;
    constructor(
      type: string,
      init: { lengthComputable?: boolean; loaded?: number; total?: number } = {},
    ) {
      super(type);
      this.lengthComputable = init.lengthComputable ?? false;
      this.loaded = init.loaded ?? 0;
      this.total = init.total ?? 0;
    }
  }

  it('serves relative resources supplied by Main without network access', async () => {
    if (!('ProgressEvent' in globalThis)) {
      vi.stubGlobal('ProgressEvent', ProgressEventStandIn);
    }
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
      const loaded = await loadPreviewModel({
        bytes: externalBufferGltf('mesh.bin'),
        resources: [{ uri: 'mesh.bin', bytes: positions.buffer }],
      });
      let meshes = 0;
      loaded.scene.traverse((node) => {
        if (node instanceof Mesh) {
          meshes++;
        }
      });
      expect(meshes).toBe(1);
      expect(fetchSpy).toHaveBeenCalled();
      for (const call of fetchSpy.mock.calls) {
        expect(String(call[0] instanceof Request ? call[0].url : call[0])).toMatch(/^blob:/);
      }
      loaded.dispose();
    } finally {
      fetchSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it.each([
    ['absent.bin', 'missing-resource'],
    ['../escape.bin', 'rejected-resource'],
    ['file:///etc/passwd', 'rejected-resource'],
  ] as const)('classifies unavailable resource %s as %s', async (uri, kind) => {
    const error = await loadPreviewModel({ bytes: externalBufferGltf(uri), resources: [] }).catch(
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(ModelLoadError);
    expect((error as ModelLoadError).kind).toBe(kind);
  });

  it('classifies container and parser failures', async () => {
    const invalid = await loadPreviewModel({ bytes: new ArrayBuffer(4), resources: [] }).catch(
      (reason: unknown) => reason,
    );
    expect((invalid as ModelLoadError).kind).toBe('invalid-model');
    const bytes = new TextEncoder().encode(
      JSON.stringify({ asset: { version: '2.0' }, scenes: [{ nodes: [42] }] }),
    ).buffer;
    const parse = await loadPreviewModel({ bytes, resources: [] }).catch(
      (reason: unknown) => reason,
    );
    expect((parse as ModelLoadError).kind).toBe('parse-failure');
  });
});
