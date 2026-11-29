/**
 * In-memory GLB/glTF test fixture builder.
 *
 * TEST FIXTURES ONLY — never a production FACS Head Asset. Every document is
 * tagged via asset.generator and asset.extras.preflightTestFixture, and uses
 * placeholder morph names that carry no AU meaning.
 */

export const FIXTURE_GENERATOR = 'facs-preflight test fixture (NOT a production FACS Head Asset)';

export interface FixtureMeshSpec {
  readonly name?: string;
  readonly vertexCount?: number;
  /** Written verbatim to mesh.extras.targetNames; null omits extras entirely. */
  readonly targetNames?: readonly unknown[] | null;
  /** Morph targets on the primitive; defaults to targetNames length. */
  readonly targetCount?: number;
  readonly withPosition?: boolean;
}

export interface FixtureGltfSpec {
  readonly meshes?: readonly FixtureMeshSpec[];
  readonly materialCount?: number;
  readonly textureCount?: number;
  readonly nodeScale?: readonly number[];
  readonly nodeRotation?: readonly unknown[];
  readonly omitScenes?: boolean;
}

const BYTES_PER_VEC3 = 12;

export function buildFixtureGltfJson(spec: FixtureGltfSpec = {}): Record<string, unknown> {
  const meshSpecs = spec.meshes ?? [{ name: 'FixtureHead', targetNames: ['fixtureMorphA'] }];
  const accessors: Record<string, unknown>[] = [];
  let maxVertexCount = 0;

  const meshes = meshSpecs.map((meshSpec, meshIndex) => {
    const vertexCount = meshSpec.vertexCount ?? 3;
    maxVertexCount = Math.max(maxVertexCount, vertexCount);
    const targetNames = meshSpec.targetNames === undefined ? [] : meshSpec.targetNames;
    const targetCount = meshSpec.targetCount ?? targetNames?.length ?? 0;

    const attributes: Record<string, number> = {};
    if (meshSpec.withPosition ?? true) {
      attributes['POSITION'] = accessors.length;
      accessors.push({ bufferView: 0, componentType: 5126, count: vertexCount, type: 'VEC3' });
    }
    const indices = accessors.length;
    accessors.push({ bufferView: 0, componentType: 5125, count: vertexCount, type: 'SCALAR' });

    const targets: Record<string, number>[] = [];
    for (let target = 0; target < targetCount; target += 1) {
      targets.push({ POSITION: accessors.length });
      accessors.push({ bufferView: 0, componentType: 5126, count: vertexCount, type: 'VEC3' });
    }

    const primitive: Record<string, unknown> = { attributes, indices, material: 0 };
    if (targets.length > 0) {
      primitive['targets'] = targets;
    }
    const mesh: Record<string, unknown> = {
      name: meshSpec.name ?? `FixtureMesh${meshIndex}`,
      primitives: [primitive],
    };
    if (targetNames !== null && targetNames.length > 0) {
      mesh['extras'] = { targetNames: [...targetNames] };
    } else if (targetNames !== null && targetCount > 0) {
      mesh['extras'] = { targetNames: [] };
    }
    return mesh;
  });

  const node: Record<string, unknown> = { name: 'FixtureRoot', mesh: 0 };
  if (spec.nodeScale !== undefined) {
    node['scale'] = [...spec.nodeScale];
  }
  if (spec.nodeRotation !== undefined) {
    node['rotation'] = [...spec.nodeRotation];
  }

  const materialCount = spec.materialCount ?? 1;
  const textureCount = spec.textureCount ?? 0;
  const byteLength = Math.max(maxVertexCount, 1) * BYTES_PER_VEC3;

  const json: Record<string, unknown> = {
    asset: {
      version: '2.0',
      generator: FIXTURE_GENERATOR,
      extras: { preflightTestFixture: true },
    },
    nodes: meshes.length > 0 ? [node] : [],
    meshes,
    accessors,
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength }],
    buffers: [{ byteLength }],
    materials: Array.from({ length: materialCount }, (_, index) => ({
      name: `FixtureMaterial${index}`,
    })),
  };
  if (!(spec.omitScenes ?? false)) {
    json['scene'] = 0;
    json['scenes'] = [{ nodes: meshes.length > 0 ? [0] : [] }];
  }
  if (textureCount > 0) {
    json['samplers'] = [{}];
    json['images'] = Array.from({ length: textureCount }, () => ({
      mimeType: 'image/png',
      bufferView: 0,
    }));
    json['textures'] = Array.from({ length: textureCount }, (_, index) => ({
      sampler: 0,
      source: index,
    }));
  }
  return json;
}

function padTo4(length: number): number {
  return (length + 3) & ~3;
}

/** Encode a glTF JSON document (plus a zero-filled BIN chunk) as GLB 2.0 bytes. */
export function encodeGlb(json: Record<string, unknown>): Uint8Array {
  const buffers = json['buffers'];
  const firstBuffer: unknown = Array.isArray(buffers) ? buffers[0] : undefined;
  const binLength =
    typeof firstBuffer === 'object' &&
    firstBuffer !== null &&
    typeof (firstBuffer as Record<string, unknown>)['byteLength'] === 'number'
      ? ((firstBuffer as Record<string, unknown>)['byteLength'] as number)
      : 0;

  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonChunkLength = padTo4(jsonBytes.byteLength);
  const binChunkLength = padTo4(binLength);
  const total = 12 + 8 + jsonChunkLength + (binLength > 0 ? 8 + binChunkLength : 0);

  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonChunkLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.set(jsonBytes, 20);
  bytes.fill(0x20, 20 + jsonBytes.byteLength, 20 + jsonChunkLength);
  if (binLength > 0) {
    const binHeader = 20 + jsonChunkLength;
    view.setUint32(binHeader, binChunkLength, true);
    view.setUint32(binHeader + 4, 0x004e4942, true);
  }
  return bytes;
}

export function buildFixtureGlb(spec: FixtureGltfSpec = {}): Uint8Array {
  return encodeGlb(buildFixtureGltfJson(spec));
}
