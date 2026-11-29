/**
 * F01 Head Preview — Main-side model file boundary tests.
 *
 * Fixtures are generated in a temporary directory by each test; no model asset is committed.
 */

import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readModelFiles } from './model-asset-reader';

/** Minimal valid GLB (JSON chunk only, one empty scene). */
function minimalGlb(): Uint8Array {
  const json = new TextEncoder().encode(
    JSON.stringify({ asset: { version: '2.0' }, scenes: [{ nodes: [] }], scene: 0 }),
  );
  const length = Math.ceil(json.length / 4) * 4;
  const bytes = new Uint8Array(20 + length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, bytes.byteLength, true);
  view.setUint32(12, length, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.fill(0x20, 20);
  bytes.set(json, 20);
  return bytes;
}

describe('model asset file boundary', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'hairuibo-f01-'));
    await mkdir(join(root, 'models'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  const document = (uri?: string): string =>
    JSON.stringify({
      asset: { version: '2.0' },
      scenes: [{ nodes: [] }],
      scene: 0,
      buffers: uri ? [{ uri, byteLength: 4 }] : [],
    });

  it('reads a valid GLB asset without exposing its path', async () => {
    await writeFile(join(root, 'models', 'head.glb'), minimalGlb());
    const result = await readModelFiles(join('models', 'head.glb'), root);
    expect(result.status).toBe('loaded');
    if (result.status === 'loaded') {
      expect(result.bytes.byteLength).toBe(minimalGlb().byteLength);
      expect(result.resources).toEqual([]);
      expect(JSON.stringify(Object.keys(result))).not.toContain('path');
    }
  });

  it('reads glTF and only its contained relative resources', async () => {
    await writeFile(join(root, 'models', 'head.gltf'), document('mesh.bin'));
    await writeFile(join(root, 'models', 'mesh.bin'), new Uint8Array([1, 2, 3, 4]));
    const result = await readModelFiles(join(root, 'models', 'head.gltf'), root);
    expect(result.status).toBe('loaded');
    if (result.status === 'loaded') {
      expect(new Uint8Array(result.resources[0]!.bytes)).toEqual(new Uint8Array([1, 2, 3, 4]));
      expect(result.resources[0]!.uri).toBe('mesh.bin');
      expect(result).not.toHaveProperty('storagePath');
    }
  });

  it('passes embedded data URIs through without reading files', async () => {
    await writeFile(
      join(root, 'models', 'head.gltf'),
      document('data:application/octet-stream;base64,AQIDBA=='),
    );
    const result = await readModelFiles(join(root, 'models', 'head.gltf'), root);
    expect(result.status).toBe('loaded');
    if (result.status === 'loaded') {
      expect(result.resources).toEqual([]);
    }
  });

  it('reports missing model files and unsupported formats', async () => {
    expect((await readModelFiles(join(root, 'missing.glb'), root)).status).toBe('missing-asset');
    await writeFile(join(root, 'image.png'), 'not a model');
    expect((await readModelFiles(join(root, 'image.png'), root)).status).toBe('unsupported-asset');
  });

  it('reports a missing relative resource separately from a missing asset', async () => {
    await writeFile(join(root, 'models', 'head.gltf'), document('absent.bin'));
    expect((await readModelFiles(join(root, 'models', 'head.gltf'), root)).status).toBe(
      'missing-resource',
    );
  });

  it.each(['{}', 'broken JSON', '{"asset":{"version":"1.0"}}'])(
    'rejects invalid glTF %s',
    async (contents) => {
      await writeFile(join(root, 'head.gltf'), contents);
      expect((await readModelFiles(join(root, 'head.gltf'), root)).status).toBe('invalid-model');
    },
  );

  it('rejects corrupt and empty GLB files', async () => {
    await writeFile(join(root, 'head.glb'), new Uint8Array(20));
    expect((await readModelFiles(join(root, 'head.glb'), root)).status).toBe('invalid-model');
    await writeFile(join(root, 'empty.glb'), new Uint8Array(0));
    expect((await readModelFiles(join(root, 'empty.glb'), root)).status).toBe('invalid-model');
  });

  it.each([
    '../secret.bin',
    '%2e%2e/secret.bin',
    'sub/../../secret.bin',
    'https://example.org/head.bin',
    'file:///secret.bin',
    'C:/secret.bin',
    '//server/share.bin',
    '/etc/secret.bin',
    'sub\\..\\secret.bin',
    'data:text/html;base64,PGgxPg==',
  ])('blocks escaping or external URI %s', async (uri) => {
    await writeFile(join(root, 'secret.bin'), '1234');
    await writeFile(join(root, 'models', 'head.gltf'), document(uri));
    expect((await readModelFiles(join(root, 'models', 'head.gltf'), root)).status).toBe(
      'rejected-resource',
    );
  });

  it('blocks an asset record pointing outside the project', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'hairuibo-f01-outside-'));
    try {
      await writeFile(join(outside, 'head.glb'), minimalGlb());
      const result = await readModelFiles(join(outside, 'head.glb'), root);
      expect(result.status).toBe('rejected-resource');
      expect((await readModelFiles(join('..', 'head.glb'), root)).status).not.toBe('loaded');
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it('blocks a directory junction escaping the model folder', async () => {
    await mkdir(join(root, 'private'));
    await writeFile(join(root, 'private', 'mesh.bin'), '1234');
    await symlink(join(root, 'private'), join(root, 'models', 'linked'), 'junction');
    await writeFile(join(root, 'models', 'head.gltf'), document('linked/mesh.bin'));
    expect((await readModelFiles(join(root, 'models', 'head.gltf'), root)).status).toBe(
      'rejected-resource',
    );
  });

  it('blocks a model directory link escaping the project root', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'hairuibo-f01-outside-'));
    try {
      await writeFile(join(outside, 'head.glb'), minimalGlb());
      await symlink(outside, join(root, 'models', 'escape'), 'junction');
      const result = await readModelFiles(join('models', 'escape', 'head.glb'), root);
      expect(result.status).toBe('rejected-resource');
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });
});
