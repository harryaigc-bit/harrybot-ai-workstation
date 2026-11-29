/**
 * CR-08 L2 — external resources of a packaged glTF / GLB document (pure helper).
 *
 * The package must never call a model self-contained when its document refers to buffers or images that
 * live in other files. `data:` URIs are embedded content. Only readable glTF / GLB documents are judged.
 */
import { describe, it, expect } from 'vitest';
import {
  describeExternalResources,
  findExternalGltfResources,
  gltfFormatOf,
} from './package/package-asset-resources';

const DATA_BUFFER = 'data:application/octet-stream;base64,AAAAAAAAAAA=';
const DATA_IMAGE = 'data:image/png;base64,iVBORw0KGgo=';

const text = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));
const gltf = (doc: object): Uint8Array => text({ asset: { version: '2.0' }, ...doc });

/** A minimal GLB container: JSON chunk (+ optional BIN chunk), each padded to 4 bytes. */
function glb(doc: object, bin?: Uint8Array): Uint8Array {
  const json = text({ asset: { version: '2.0' }, ...doc });
  const jsonLength = Math.ceil(json.length / 4) * 4;
  const binLength = bin === undefined ? 0 : Math.ceil(bin.length / 4) * 4;
  const total = 12 + 8 + jsonLength + (bin === undefined ? 0 : 8 + binLength);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true); // 'glTF'
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true); // 'JSON'
  out.fill(0x20, 20, 20 + jsonLength);
  out.set(json, 20);
  if (bin !== undefined) {
    const at = 20 + jsonLength;
    view.setUint32(at, binLength, true);
    view.setUint32(at + 4, 0x004e4942, true); // 'BIN\0'
    out.set(bin, at + 8);
  }
  return out;
}

describe('CR-08 L2: gltfFormatOf', () => {
  it('recognises glTF and GLB by file name or media type, and nothing else', () => {
    expect(gltfFormatOf('house.gltf', 'application/octet-stream')).toBe('GLTF');
    expect(gltfFormatOf('HOUSE.GLB', 'application/octet-stream')).toBe('GLB');
    expect(gltfFormatOf('model', 'model/gltf+json')).toBe('GLTF');
    expect(gltfFormatOf('model', 'model/gltf-binary')).toBe('GLB');
    expect(gltfFormatOf('hills.png', 'image/png')).toBeNull();
    expect(gltfFormatOf('house.obj', 'model/obj')).toBeNull();
  });
});

describe('CR-08 L2: findExternalGltfResources', () => {
  it('1. a glTF whose buffers and images are data: URIs is embedded content, not a missing file', () => {
    const bytes = gltf({
      buffers: [{ uri: DATA_BUFFER, byteLength: 8 }],
      images: [{ uri: DATA_IMAGE }],
    });
    expect(findExternalGltfResources('house.gltf', 'model/gltf+json', bytes)).toBeNull();
  });

  it('2. an external buffer is reported', () => {
    const bytes = gltf({ buffers: [{ uri: 'house.bin', byteLength: 1024 }] });
    expect(findExternalGltfResources('house.gltf', 'model/gltf+json', bytes)).toEqual({
      format: 'GLTF',
      references: ['house.bin'],
    });
  });

  it('3. an external image is reported', () => {
    const bytes = gltf({
      buffers: [{ uri: DATA_BUFFER, byteLength: 8 }],
      images: [{ uri: 'textures/wall.png' }],
    });
    expect(findExternalGltfResources('house.gltf', 'model/gltf+json', bytes)).toEqual({
      format: 'GLTF',
      references: ['textures/wall.png'],
    });
  });

  it('lists every external file once, in document order, and ignores the embedded ones', () => {
    const bytes = gltf({
      buffers: [
        { uri: 'a.bin', byteLength: 4 },
        { uri: DATA_BUFFER, byteLength: 8 },
      ],
      images: [{ uri: 'wall.png' }, { uri: 'a.bin' }, { bufferView: 0 }],
    });
    expect(findExternalGltfResources('x.gltf', 'model/gltf+json', bytes)?.references).toEqual([
      'a.bin',
      'wall.png',
    ]);
  });

  it('a URL, an absolute path and a traversal are external too (they are never followed)', () => {
    const bytes = gltf({
      buffers: [{ uri: 'http://example.test/a.bin' }, { uri: '../b.bin' }, { uri: '/c.bin' }],
    });
    expect(findExternalGltfResources('x.gltf', 'model/gltf+json', bytes)?.references).toEqual([
      'http://example.test/a.bin',
      '../b.bin',
      '/c.bin',
    ]);
  });

  it('a GLB with its own BIN chunk (a buffer without uri) has nothing external', () => {
    const bytes = glb({ buffers: [{ byteLength: 8 }] }, new Uint8Array(8));
    expect(findExternalGltfResources('house.glb', 'model/gltf-binary', bytes)).toBeNull();
  });

  it('a GLB whose JSON points at files outside the container is reported', () => {
    const bytes = glb({
      buffers: [{ byteLength: 8 }, { uri: 'extra.bin', byteLength: 4 }],
      images: [{ uri: 'wall.png' }],
    });
    expect(findExternalGltfResources('house.glb', 'model/gltf-binary', bytes)).toEqual({
      format: 'GLB',
      references: ['extra.bin', 'wall.png'],
    });
  });

  it('only glTF/GLB documents are judged: other assets and unreadable bytes report nothing', () => {
    expect(
      findExternalGltfResources('hills.png', 'image/png', new Uint8Array([1, 2, 3])),
    ).toBeNull();
    // named like a glTF but not a readable document: no references can be followed (bytes are still hash-verified)
    expect(
      findExternalGltfResources(
        'broken.gltf',
        'model/gltf+json',
        new TextEncoder().encode('{nope'),
      ),
    ).toBeNull();
    expect(
      findExternalGltfResources('broken.glb', 'model/gltf-binary', new Uint8Array(21).fill(7)),
    ).toBeNull();
  });
});

describe('CR-08 L2: describeExternalResources', () => {
  it('names the model and its external files, and says how many are not shown', () => {
    const sentence = describeExternalResources('house.gltf', {
      format: 'GLTF',
      references: ['a.bin', 'b.png', 'c.png', 'd.png', 'e.png'],
    });
    expect(sentence).toContain('house.gltf');
    expect(sentence).toContain('5 external file(s)');
    expect(sentence).toContain('a.bin, b.png, c.png');
    expect(sentence).toContain('+2 more');
    expect(sentence).toContain('does not carry');
  });
});
