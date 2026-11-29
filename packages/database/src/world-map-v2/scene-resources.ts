import type { WorldMapScene } from '@hairuibo/shared-types';
import { hashBytes, MAX_CHUNK_BYTES, type ChunkReference } from './contracts';
export interface SceneManifest {
  metadata: Omit<WorldMapScene, 'assets'>;
  assets: {
    versionId: string;
    format: 'GLB' | 'GLTF' | 'OBJ';
    byteLength: number;
    chunks: ChunkReference[];
  }[];
}
export function sceneManifest(scene: WorldMapScene | undefined): SceneManifest | undefined {
  if (!scene) return undefined;
  return {
    metadata: {
      schemaVersion: scene.schemaVersion,
      ...(scene.generation ? { generation: scene.generation } : {}),
      layers: scene.layers,
      objects: scene.objects,
      displayUnit: scene.displayUnit,
      abstractUnitsPerMeter: scene.abstractUnitsPerMeter,
    },
    assets: scene.assets.map((asset) => {
      const chunks: ChunkReference[] = [];
      for (let i = 0; i < asset.bytes.length; i += MAX_CHUNK_BYTES) {
        const bytes = asset.bytes.subarray(i, i + MAX_CHUNK_BYTES);
        chunks.push({ hash: hashBytes(bytes), size: bytes.length });
      }
      return {
        versionId: asset.versionId,
        format: asset.format,
        byteLength: asset.bytes.length,
        chunks,
      };
    }),
  };
}
export function sceneReferences(value: SceneManifest | undefined): ChunkReference[] {
  if (!value) return [];
  if (!Array.isArray(value.assets) || value.assets.length > 64)
    throw new Error('INVALID_SCENE_RESOURCES');
  const refs: ChunkReference[] = [];
  let total = 0;
  for (const a of value.assets) {
    if (
      !Number.isSafeInteger(a.byteLength) ||
      a.byteLength < 1 ||
      a.byteLength > 16 * 1024 * 1024 ||
      !Array.isArray(a.chunks) ||
      a.chunks.length > 52
    )
      throw new Error('INVALID_ASSET_BUDGET');
    let size = 0;
    for (const c of a.chunks) {
      if (
        !/^[a-f0-9]{64}$/.test(c.hash) ||
        !Number.isSafeInteger(c.size) ||
        c.size < 1 ||
        c.size > MAX_CHUNK_BYTES
      )
        throw new Error('INVALID_ASSET_CHUNK');
      size += c.size;
      refs.push(c);
    }
    if (size !== a.byteLength) throw new Error('INVALID_ASSET_SIZE');
    total += size;
  }
  if (total > 32 * 1024 * 1024) throw new Error('SCENE_ASSET_BUDGET');
  return refs;
}
export function readScene(
  value: SceneManifest | undefined,
  read: (c: ChunkReference) => Uint8Array,
): WorldMapScene | undefined {
  if (!value) return undefined;
  sceneReferences(value);
  return {
    ...value.metadata,
    assets: value.assets.map((asset) => ({
      versionId: asset.versionId,
      format: asset.format,
      bytes: new Uint8Array(
        Buffer.concat(
          asset.chunks.map((c) => Buffer.from(read(c))),
          asset.byteLength,
        ),
      ),
    })),
  };
}
