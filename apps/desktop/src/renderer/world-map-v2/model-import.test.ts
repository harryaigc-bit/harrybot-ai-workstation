import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseModelImport, importPngHeightmap } from './model-import';
import { fixtureInput } from './fixtures';
import { restoreTerrain } from '@hairuibo/world-map-core';
// @ts-expect-error Independent test fixture encoder is plain Node JavaScript.
import { png } from '../../../tests/world-map-3d/png-fixtures/generate.mjs';
const version = '00000000-0000-4000-8000-000000000005';
const encode = (value: string) => new TextEncoder().encode(value);
function tinyGltf() {
  const binary = new Uint8Array(new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, -1]).buffer);
  return {
    asset: { version: '2.0' },
    buffers: [
      {
        byteLength: binary.length,
        uri: `data:application/octet-stream;base64,${Buffer.from(binary).toString('base64')}`,
      },
    ],
    bufferViews: [{ buffer: 0, byteLength: binary.length }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: 'VEC3',
        min: [0, 0, -1],
        max: [1, 0, 0],
      },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    nodes: [{ mesh: 0, translation: [2, 0, 0] }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  };
}
function tinyGlb(): Uint8Array {
  const doc = tinyGltf();
  const binary = Buffer.from(doc.buffers[0]!.uri.split(',')[1]!, 'base64');
  const json = encode(JSON.stringify({ ...doc, buffers: [{ byteLength: binary.length }] }));
  const padded = Math.ceil(json.length / 4) * 4,
    result = new Uint8Array(28 + padded + binary.length),
    view = new DataView(result.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, result.length, true);
  view.setUint32(12, padded, true);
  view.setUint32(16, 0x4e4f534a, true);
  result.fill(32, 20, 20 + padded);
  result.set(json, 20);
  view.setUint32(20 + padded, binary.length, true);
  view.setUint32(24 + padded, 0x004e4942, true);
  result.set(binary, 28 + padded);
  return result;
}
describe('secure independent V2 model previews', () => {
  it.each(['OBJ', 'GLTF', 'GLB'] as const)(
    'parses actual %s geometry and retains immutable exact source bytes',
    async (format) => {
      const bytes =
        format === 'OBJ'
          ? encode('v 0 0 0\nv 1 0 0\nv 0 0 -1\nf 1 2 3\n')
          : format === 'GLTF'
            ? encode(JSON.stringify(tinyGltf()))
            : tinyGlb();
      const original = bytes.slice(),
        preview = await parseModelImport({ format, bytes, assetVersionId: version });
      const triangles = preview.triangles();
      expect(triangles.assetVersionId).toBe(version);
      expect(triangles.indices).toHaveLength(3);
      expect(triangles.positions[0]).toBe(format === 'OBJ' ? 0 : 2);
      bytes.fill(255);
      expect(preview.originalBytes()).toEqual(original);
      const copy = preview.originalBytes();
      copy.fill(2);
      expect(preview.originalBytes()).toEqual(original);
      preview.root.position.y = 4;
      expect(preview.triangles().positions[1]).toBe(4);
      preview.dispose();
      preview.dispose();
      expect(() => preview.triangles()).toThrow(/DISPOSED/);
    },
  );
  it.each(['https://evil.test/a.bin', 'file:///secret', '../secret', 'C:/secret', 'geometry.bin'])(
    'rejects glTF external resource %s before parser IO',
    async (uri) => {
      const doc = tinyGltf();
      doc.buffers[0]!.uri = uri;
      const network = vi
        .spyOn(globalThis, 'fetch')
        .mockRejectedValue(new Error('network must not run'));
      try {
        await expect(
          parseModelImport({
            format: 'GLTF',
            bytes: encode(JSON.stringify(doc)),
            assetVersionId: version,
          }),
        ).rejects.toThrow(/EXTERNAL_RESOURCE/);
        expect(network).not.toHaveBeenCalled();
      } finally {
        network.mockRestore();
      }
    },
  );
  it.each([
    'mtllib ../../secret.mtl\n',
    'call https://evil.test/x\n',
    'v NaN 0 0\n',
    'v 0 0 0\nf 1 2 99\n',
    'v 0 0 0\nv 1 0 0\nv 0 0 1\nf 0 1 2\n',
  ])('rejects unsafe/malformed OBJ %s', async (text) => {
    await expect(
      parseModelImport({ format: 'OBJ', bytes: encode(text), assetVersionId: version }),
    ).rejects.toThrow();
  });
  it('rejects wrong format labels and unpinned source versions', async () => {
    await expect(
      parseModelImport({
        format: 'GLB',
        bytes: encode(JSON.stringify(tinyGltf())),
        assetVersionId: version,
      }),
    ).rejects.toThrow(/FORMAT/);
    await expect(
      parseModelImport({ format: 'OBJ', bytes: encode('v 0 0 0'), assetVersionId: 'latest' }),
    ).rejects.toThrow(/VERSION/);
  });
  it('discards aborted and stale async parsing results', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      parseModelImport(
        { format: 'GLB', bytes: tinyGlb(), assetVersionId: version },
        { signal: controller.signal },
      ),
    ).rejects.toThrow(/CANCELLED/);
    let current = true;
    const task = parseModelImport(
      { format: 'GLTF', bytes: encode(JSON.stringify(tinyGltf())), assetVersionId: version },
      { isCurrent: () => current },
    );
    current = false;
    await expect(task).rejects.toThrow(/STALE_SCOPE/);
  });
  it('pins the original exact asset version before asynchronous parsing', async () => {
    const input = {
      format: 'GLTF' as const,
      bytes: encode(JSON.stringify(tinyGltf())),
      assetVersionId: version,
    };
    const task = parseModelImport(input);
    input.assetVersionId = '00000000-0000-4000-8000-000000000099';
    const preview = await task;
    expect(preview.assetVersionId).toBe(version);
    expect(preview.triangles().assetVersionId).toBe(version);
    preview.dispose();
  });
});
describe('actual bounded grayscale PNG import', () => {
  for (const depth of [8, 16] as const)
    it(`decodes PNG${depth} and applies explicit calibration`, async () => {
      const samples = depth === 8 ? [0, 1, 2, 255] : [0, 1, 256, 65535];
      const bytes = new Uint8Array(png({ width: 2, height: 2, bitDepth: depth, samples }));
      const result = await importPngHeightmap(bytes, {
        terrain: { ...fixtureInput(), bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 } },
        sourceUnit: 'FOOT',
        axis: 'EAST_NORTH',
        elevationOffset: 2,
        elevationScale: 1,
        noData: depth === 8 ? 255 : 65535,
      });
      if (!result.ok) throw new Error(result.error.message);
      const restored = restoreTerrain(result.value);
      if (!restored.ok) throw new Error(restored.error.message);
      expect(restored.value.readSample(0, 0)).toEqual({
        status: 'VALID',
        elevation: Math.fround(2 * 0.3048),
      });
      expect(restored.value.readSample(1, 1)).toEqual({ status: 'NO_DATA' });
    });
  it('rejects color PNG and stale decode results', async () => {
    const color = readFileSync(
      new URL('../../../tests/world-map-3d/fixtures/color.png', import.meta.url),
    );
    await expect(importPngHeightmap(color, {})).rejects.toThrow(/PNG_/);
    await expect(
      importPngHeightmap(
        new Uint8Array(png({ width: 2, height: 2, samples: [1, 2, 3, 4] })),
        {},
        { isCurrent: () => false },
      ),
    ).rejects.toThrow(/STALE_SCOPE/);
  });
});
