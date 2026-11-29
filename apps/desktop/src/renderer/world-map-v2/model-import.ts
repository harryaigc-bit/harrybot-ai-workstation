import { LoadingManager, Mesh, Vector3, type Object3D } from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import {
  importHeightmap,
  inspectMap3DSourceDependencies,
  MESH_CONVERSION_LIMITS,
  type TriangleMeshSource,
} from '@hairuibo/world-map-core';
import type { TerrainSnapshot, TerrainV2Result } from '@hairuibo/shared-types';
import { loadModel } from '../world-map-3d/model-loader';
import { ModelResourceOwner } from '../world-map-3d/model-resource-adapter';
import { decodePngHeightSamples } from '../world-map-3d/png-height-decoder';

export const MODEL_IMPORT_MAX_BYTES = 8 * 1024 * 1024;
export interface ImportLifecycle {
  readonly signal?: AbortSignal;
  /** Capture session scope/revision before beginning; stale work is disposed, never applied. */
  readonly isCurrent?: () => boolean;
}
export interface ModelImportInput {
  readonly format: 'GLB' | 'GLTF' | 'OBJ';
  readonly bytes: Uint8Array;
  readonly assetVersionId: string;
}
export interface IndependentModelPreview {
  readonly assetVersionId: string;
  /** Independent, transformable display object. No terrain/session mutation authority. */
  readonly root: Object3D;
  readonly limitations: readonly string[];
  originalBytes(): Uint8Array;
  /** Current preview world transforms are included; returned arrays are detached. */
  triangles(): TriangleMeshSource;
  dispose(): void;
}
function checkCurrent(lifecycle: ImportLifecycle): void {
  if (lifecycle.signal?.aborted) throw new Error('CANCELLED: import');
  if (lifecycle.isCurrent && !lifecycle.isCurrent()) throw new Error('STALE_SCOPE: import');
}

/** Preflight happens before OBJLoader allocates expanded triangle buffers. */
function inspectObj(text: string): void {
  let vertices = 0,
    uv = 0,
    normals = 0,
    triangles = 0;
  for (const line of text.split(/\r?\n/)) {
    const fields = line.split('#')[0]?.trim().split(/\s+/) ?? [];
    const kind = fields[0];
    if (!kind) continue;
    if (kind === 'v' || kind === 'vn' || kind === 'vt') {
      const count = fields.length - 1;
      if (
        !(kind === 'v'
          ? count === 3 || count === 6
          : kind === 'vn'
            ? count === 3
            : count === 2 || count === 3) ||
        fields
          .slice(1)
          .some(
            (v) =>
              !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(v) ||
              !Number.isFinite(Number(v)) ||
              Math.abs(Number(v)) > 1e9,
          )
      )
        throw new Error('INVALID_MODEL: OBJ vertex/normal/UV');
      if (kind === 'v') vertices++;
      if (kind === 'vt') uv++;
      if (kind === 'vn') normals++;
      if (vertices + uv + normals > MESH_CONVERSION_LIMITS.maxVertices * 3)
        throw new Error('LIMIT: OBJ source elements');
    } else if (kind === 'f') {
      if (fields.length !== 4)
        throw new Error('UNSUPPORTED_FEATURE: OBJ requires triangulated faces');
      for (const token of fields.slice(1)) {
        if (!/^-?\d+(?:\/-?\d*(?:\/-?\d+)?)?$/.test(token))
          throw new Error('INVALID_MODEL: OBJ face syntax');
        token.split('/').forEach((part, axis) => {
          if (axis && part === '') return;
          const index = Number(part),
            count = axis === 0 ? vertices : axis === 1 ? uv : normals;
          if (
            !Number.isSafeInteger(index) ||
            index === 0 ||
            (index > 0 ? index > count : -index > count)
          )
            throw new Error('INVALID_MODEL: OBJ face index');
        });
      }
      triangles++;
      if (
        triangles * 3 > MESH_CONVERSION_LIMITS.maxVertices ||
        triangles > MESH_CONVERSION_LIMITS.maxTriangles
      )
        throw new Error('LIMIT: OBJ expanded triangles');
    } else if (!['o', 'g', 's', 'usemtl'].includes(kind)) {
      throw new Error(`UNSUPPORTED_FEATURE: OBJ directive ${kind}`);
    }
  }
  if (!triangles || vertices > MESH_CONVERSION_LIMITS.maxVertices)
    throw new Error('INVALID_MODEL: OBJ has no bounded triangle mesh');
}
function extractTriangles(root: Object3D, assetVersionId: string): TriangleMeshSource {
  root.updateMatrixWorld(true);
  const meshes: Mesh[] = [];
  let vertices = 0,
    elements = 0;
  root.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const mesh = node as Mesh;
    const position = mesh.geometry.getAttribute('position');
    const count = mesh.geometry.index?.count ?? position.count;
    if (position.itemSize !== 3 || count % 3)
      throw new Error('INVALID_MODEL: triangle geometry required');
    vertices += position.count;
    elements += count;
    if (
      vertices > MESH_CONVERSION_LIMITS.maxVertices ||
      elements / 3 > MESH_CONVERSION_LIMITS.maxTriangles
    )
      throw new Error('LIMIT: extracted mesh vertices/triangles');
    meshes.push(mesh);
  });
  if (!elements) throw new Error('INVALID_MODEL: no mesh geometry');
  const positions = new Float64Array(vertices * 3),
    indices = new Uint32Array(elements);
  let base = 0,
    offset = 0;
  const point = new Vector3();
  for (const mesh of meshes) {
    const position = mesh.geometry.getAttribute('position'),
      index = mesh.geometry.index;
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      if (![point.x, point.y, point.z].every(Number.isFinite))
        throw new Error('INVALID_MODEL: nonfinite transformed geometry');
      positions.set(point.toArray(), (base + i) * 3);
    }
    const count = index?.count ?? position.count;
    for (let i = 0; i < count; i++) {
      const vertex = index ? index.getX(i) : i;
      if (!Number.isSafeInteger(vertex) || vertex < 0 || vertex >= position.count)
        throw new Error('INVALID_MODEL: triangle index');
      indices[offset++] = base + vertex;
    }
    base += position.count;
  }
  return { assetVersionId, positions, indices };
}

/** Self-contained GLB/glTF and triangulated OBJ only; no filesystem/network resolver exists. */
export async function parseModelImport(
  input: unknown,
  lifecycle: ImportLifecycle = {},
): Promise<IndependentModelPreview> {
  checkCurrent(lifecycle);
  if (typeof input !== 'object' || input === null || Array.isArray(input))
    throw new Error('INVALID_MODEL: import contract');
  const record = input as Record<string, unknown>;
  const assetVersionId = record['assetVersionId'],
    format = record['format'],
    bytes = record['bytes'];
  if (
    typeof assetVersionId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(assetVersionId)
  )
    throw new Error('INVALID_ASSET_VERSION: exact UUID required');
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.byteLength > MODEL_IMPORT_MAX_BYTES)
    throw new Error('LIMIT: model byte input');
  if (format !== 'GLB' && format !== 'GLTF' && format !== 'OBJ')
    throw new Error('UNSUPPORTED_FORMAT: model');
  const original = new Uint8Array(bytes),
    data = new Uint8Array(original).buffer;
  const isGlb = data.byteLength >= 4 && new DataView(data).getUint32(0, true) === 0x46546c67;
  if ((format === 'GLB') !== isGlb)
    throw new Error('INVALID_FORMAT: GLB signature does not match explicit format');
  const dependencies = inspectMap3DSourceDependencies(format, original);
  if (
    dependencies.inspection !== 'INSPECTED' ||
    dependencies.references.some((r) => r.classification !== 'EMBEDDED')
  )
    throw new Error('EXTERNAL_RESOURCE: imports require self-contained controlled bytes');
  let owner: { root: Object3D; dispose(): void };
  if (format === 'OBJ') {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
    inspectObj(text);
    const manager = new LoadingManager();
    manager.setURLModifier(() => {
      throw new Error('EXTERNAL_RESOURCE: OBJ IO is forbidden');
    });
    const resources = new ModelResourceOwner();
    try {
      owner = resources.finish(new OBJLoader(manager).parse(text));
    } catch (error) {
      resources.dispose();
      throw error;
    }
  } else {
    owner = await loadModel(
      { data },
      {
        signal: lifecycle.signal,
        limits: {
          maxFileBytes: MODEL_IMPORT_MAX_BYTES,
          maxTotalBytes: 32 * 1024 * 1024,
          maxElements: 300_000,
          maxNodes: 1024,
        },
      },
    );
  }
  let disposed = false;
  const dispose = (): void => {
    if (!disposed) {
      disposed = true;
      owner.dispose();
    }
  };
  try {
    checkCurrent(lifecycle);
    extractTriangles(owner.root, assetVersionId);
    return {
      assetVersionId,
      root: owner.root,
      limitations:
        format === 'OBJ'
          ? [
              'Triangulated geometry and inline vertex colors; external MTL files and textures are rejected.',
            ]
          : [
              'Static glTF 2.0 triangles only; unsupported extensions, skins and animations are rejected.',
            ],
      originalBytes: () => new Uint8Array(original),
      triangles: () => {
        if (disposed) throw new Error('DISPOSED: model preview');
        checkCurrent(lifecycle);
        return extractTriangles(owner.root, assetVersionId);
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}

/** Safe existing decoder preserves unsigned gray8/gray16 samples; no RGB/luminance guess. */
export async function importPngHeightmap(
  bytes: Uint8Array,
  interpretation: unknown,
  lifecycle: ImportLifecycle = {},
): Promise<TerrainV2Result<TerrainSnapshot>> {
  checkCurrent(lifecycle);
  if (!(bytes instanceof Uint8Array)) throw new Error('PNG_INPUT: unsigned bytes required');
  // Decoder enforces 4 MiB file / 257² pixels / bounded inflation before allocation.
  if (bytes.byteLength > 4 * 1024 * 1024) throw new Error('PNG_BUDGET: file bytes');
  const decoded = await decodePngHeightSamples(new Uint8Array(bytes).buffer);
  checkCurrent(lifecycle);
  const input = typeof interpretation === 'object' && interpretation !== null ? interpretation : {};
  return importHeightmap({ ...input, ...decoded });
}
