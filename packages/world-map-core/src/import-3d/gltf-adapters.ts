/**
 * glTF 2.0 Adapters (GLB + GLTF) — M08-B06
 *
 * GLB: binary container (12-byte header, JSON chunk, optional BIN chunk).
 * GLTF: JSON document.
 * Both share one glTF JSON validator so there is a single glTF code path.
 *
 * Reliable facts (per glTF 2.0 spec): unit = meter, up axis = +Y.
 * Bounds come from POSITION accessor min/max (mesh-local, node transforms
 * NOT applied) and are only reported when every POSITION accessor has them.
 *
 * External buffers/images are never loaded. data: URIs are embedded content;
 * relative names are recorded as unresolved; scheme/absolute/traversal
 * references are rejected.
 */

import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import type {
  Map3DAdapterId,
  Map3DMetadataValue,
  Map3DModelSummary,
  Map3DSourceBounds,
  Map3DSourceFormat,
  Map3DSourceType,
  Map3DValidationWarning,
} from '../schema/map-3d-import-schema';
import {
  BaseMap3DImportAdapter,
  boundedText,
  type Map3DInspection,
  type Map3DSourceInput,
} from './map-3d-import-adapter';
import {
  BoundsAccumulator,
  ByteReader,
  decodeUtf8,
  headText,
  invalidSource,
  looksLikeText,
  stripBom,
} from './map-3d-binary';
import { classifyExternalReference } from './map-3d-external-reference';

// ---- Constants ----

const GLB_MAGIC = 0x46546c67; // 'glTF'
const GLB_CHUNK_JSON = 0x4e4f534a; // 'JSON'
const GLB_CHUNK_BIN = 0x004e4942; // 'BIN\0'
const GLB_HEADER_BYTES = 12;
const GLB_CHUNK_HEADER_BYTES = 8;

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIndex(value: unknown, length: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < length;
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

// ---- Shared glTF JSON validation ----

interface GltfDocumentFacts {
  readonly model: Map3DModelSummary;
  readonly bounds: Map3DSourceBounds | null;
  readonly metadata: Record<string, Map3DMetadataValue>;
  readonly warnings: Map3DValidationWarning[];
}

/**
 * Validate a parsed glTF 2.0 JSON document and extract descriptor facts.
 *
 * @param format - 'GLB' or 'GLTF' (error context / buffer rules)
 * @param root - parsed JSON
 * @param binChunkLength - GLB BIN chunk length, or null when absent / not GLB
 */
export function inspectGltfDocument(
  format: 'GLB' | 'GLTF',
  root: unknown,
  binChunkLength: number | null,
): GltfDocumentFacts {
  if (!isObject(root)) invalidSource(format, 'glTF root must be a JSON object');

  // asset.version (required)
  const asset = root['asset'];
  if (!isObject(asset)) invalidSource(format, 'missing required "asset" object');
  const version = asset['version'];
  if (typeof version !== 'string' || !/^\d+\.\d+$/.test(version)) {
    invalidSource(format, 'asset.version must be a "major.minor" string');
  }
  if (!version.startsWith('2.')) {
    throw new HairuiboError(
      WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_SOURCE_UNSUPPORTED,
      `Unsupported glTF version ${version}; only glTF 2.x is supported`,
      { format, version },
    );
  }
  const minVersion = asset['minVersion'];
  if (minVersion !== undefined && minVersion !== '2.0') {
    throw new HairuiboError(
      WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_SOURCE_UNSUPPORTED,
      `Unsupported glTF minVersion ${String(minVersion)}`,
      { format },
    );
  }

  const arrayOf = (key: string): unknown[] => {
    const value = root[key];
    if (value === undefined) return [];
    if (!Array.isArray(value)) invalidSource(format, `"${key}" must be an array`);
    return value;
  };

  const accessors = arrayOf('accessors');
  const buffers = arrayOf('buffers');
  const bufferViews = arrayOf('bufferViews');
  const meshes = arrayOf('meshes');
  const nodes = arrayOf('nodes');
  const scenes = arrayOf('scenes');
  const materials = arrayOf('materials');
  const images = arrayOf('images');

  const warnings: Map3DValidationWarning[] = [];
  let externalResourceCount = 0;

  // accessors
  for (const [i, accessor] of accessors.entries()) {
    if (!isObject(accessor)) invalidSource(format, `accessors[${i}] must be an object`);
    const count = accessor['count'];
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1) {
      invalidSource(format, `accessors[${i}].count must be an integer >= 1`);
    }
    if (typeof accessor['type'] !== 'string') {
      invalidSource(format, `accessors[${i}].type must be a string`);
    }
    if (
      accessor['bufferView'] !== undefined &&
      !isIndex(accessor['bufferView'], bufferViews.length)
    ) {
      invalidSource(format, `accessors[${i}].bufferView is out of range`);
    }
  }

  // buffers
  for (const [i, buffer] of buffers.entries()) {
    if (!isObject(buffer)) invalidSource(format, `buffers[${i}] must be an object`);
    const byteLength = buffer['byteLength'];
    if (typeof byteLength !== 'number' || !Number.isSafeInteger(byteLength) || byteLength < 1) {
      invalidSource(format, `buffers[${i}].byteLength must be an integer >= 1`);
    }
    const uri = buffer['uri'];
    if (uri === undefined) {
      if (format !== 'GLB' || i !== 0 || binChunkLength === null) {
        invalidSource(format, `buffers[${i}] has no uri and no GLB BIN chunk to refer to`);
      }
      if (byteLength > binChunkLength) {
        invalidSource(format, `buffers[${i}].byteLength exceeds the GLB BIN chunk length`);
      }
    } else {
      if (typeof uri !== 'string') invalidSource(format, `buffers[${i}].uri must be a string`);
      if (classifyExternalReference(format, uri) === 'RELATIVE_UNRESOLVED') {
        externalResourceCount++;
      }
    }
  }

  // bufferViews
  for (const [i, view] of bufferViews.entries()) {
    if (!isObject(view)) invalidSource(format, `bufferViews[${i}] must be an object`);
    if (!isIndex(view['buffer'], buffers.length)) {
      invalidSource(format, `bufferViews[${i}].buffer is out of range`);
    }
    const byteLength = view['byteLength'];
    const byteOffset = view['byteOffset'] ?? 0;
    if (!isNonNegativeInt(byteLength) || !isNonNegativeInt(byteOffset)) {
      invalidSource(
        format,
        `bufferViews[${i}] byteLength/byteOffset must be non-negative integers`,
      );
    }
    const target = buffers[view['buffer']] as JsonObject;
    if (byteOffset + byteLength > (target['byteLength'] as number)) {
      invalidSource(format, `bufferViews[${i}] exceeds its buffer`);
    }
  }

  // images
  for (const [i, image] of images.entries()) {
    if (!isObject(image)) invalidSource(format, `images[${i}] must be an object`);
    const uri = image['uri'];
    if (uri !== undefined) {
      if (typeof uri !== 'string') invalidSource(format, `images[${i}].uri must be a string`);
      if (classifyExternalReference(format, uri) === 'RELATIVE_UNRESOLVED') {
        externalResourceCount++;
      }
    } else if (!isIndex(image['bufferView'], bufferViews.length)) {
      invalidSource(format, `images[${i}] needs a uri or a valid bufferView`);
    }
  }

  // meshes / primitives
  if (meshes.length === 0) invalidSource(format, 'document contains no meshes');
  const bounds = new BoundsAccumulator();
  let boundsReliable = true;
  let primitiveCount = 0;
  let vertexCount: number | null = 0;
  let triangleCount: number | null = 0;

  for (const [m, mesh] of meshes.entries()) {
    if (!isObject(mesh)) invalidSource(format, `meshes[${m}] must be an object`);
    const primitives = mesh['primitives'];
    if (!Array.isArray(primitives) || primitives.length === 0) {
      invalidSource(format, `meshes[${m}].primitives must be a non-empty array`);
    }
    for (const [p, primitive] of primitives.entries()) {
      primitiveCount++;
      const where = `meshes[${m}].primitives[${p}]`;
      if (!isObject(primitive)) invalidSource(format, `${where} must be an object`);
      const attributes = primitive['attributes'];
      if (!isObject(attributes)) invalidSource(format, `${where}.attributes must be an object`);
      for (const [name, index] of Object.entries(attributes)) {
        if (!isIndex(index, accessors.length)) {
          invalidSource(format, `${where}.attributes.${name} is out of range`);
        }
      }
      const indices = primitive['indices'];
      if (indices !== undefined && !isIndex(indices, accessors.length)) {
        invalidSource(format, `${where}.indices is out of range`);
      }
      const mode = primitive['mode'] ?? 4;
      if (typeof mode !== 'number' || !Number.isSafeInteger(mode) || mode < 0 || mode > 6) {
        invalidSource(format, `${where}.mode must be an integer 0..6`);
      }

      const positionIndex = attributes['POSITION'];
      if (positionIndex === undefined) {
        boundsReliable = false;
        vertexCount = null;
        triangleCount = null;
        continue;
      }
      const position = accessors[positionIndex as number] as JsonObject;
      if (position['type'] !== 'VEC3') {
        invalidSource(format, `${where} POSITION accessor must be VEC3`);
      }
      const positionCount = position['count'] as number;
      if (vertexCount !== null) vertexCount += positionCount;

      if (triangleCount !== null) {
        if (mode === 4) {
          const indexCount =
            indices !== undefined
              ? ((accessors[indices] as JsonObject)['count'] as number)
              : positionCount;
          triangleCount += Math.floor(indexCount / 3);
        } else {
          triangleCount = null;
        }
      }

      const min = position['min'];
      const max = position['max'];
      if (isVec3(min) && isVec3(max)) {
        bounds.add(min[0], min[1], min[2]);
        bounds.add(max[0], max[1], max[2]);
      } else {
        boundsReliable = false;
      }
    }
  }

  // nodes / scenes
  for (const [i, node] of nodes.entries()) {
    if (!isObject(node)) invalidSource(format, `nodes[${i}] must be an object`);
    if (node['mesh'] !== undefined && !isIndex(node['mesh'], meshes.length)) {
      invalidSource(format, `nodes[${i}].mesh is out of range`);
    }
    const children = node['children'];
    if (children !== undefined) {
      if (!Array.isArray(children) || !children.every((c) => isIndex(c, nodes.length))) {
        invalidSource(format, `nodes[${i}].children contains an invalid index`);
      }
    }
  }
  for (const [i, scene] of scenes.entries()) {
    if (!isObject(scene)) invalidSource(format, `scenes[${i}] must be an object`);
    const sceneNodes = scene['nodes'];
    if (sceneNodes !== undefined) {
      if (!Array.isArray(sceneNodes) || !sceneNodes.every((n) => isIndex(n, nodes.length))) {
        invalidSource(format, `scenes[${i}].nodes contains an invalid index`);
      }
    }
  }

  // extensionsRequired — B07 may not support them; surface explicitly
  const extensionsRequired = root['extensionsRequired'];
  if (extensionsRequired !== undefined) {
    if (
      !Array.isArray(extensionsRequired) ||
      !extensionsRequired.every((e) => typeof e === 'string')
    ) {
      invalidSource(format, '"extensionsRequired" must be an array of strings');
    }
    if (extensionsRequired.length > 0) {
      const names = extensionsRequired.map((e) => boundedText(e, 64) ?? '').join(', ');
      warnings.push({
        code: 'EXTENSIONS_REQUIRED',
        message: `glTF requires extensions: ${names}`,
      });
    }
  }

  if (externalResourceCount > 0) {
    warnings.push({
      code: 'EXTERNAL_RESOURCE_UNRESOLVED',
      message: `${externalResourceCount} external resource(s) referenced but not resolved; import them as separate Assets`,
    });
  }

  const boundsResult = boundsReliable ? bounds.result() : null;
  if (boundsResult === null) {
    warnings.push({
      code: 'BOUNDS_UNAVAILABLE',
      message: 'POSITION accessor min/max missing; bounds not reported',
    });
  }

  return {
    model: {
      encoding: format === 'GLB' ? 'BINARY' : 'TEXT',
      meshCount: meshes.length,
      primitiveCount,
      vertexCount,
      triangleCount,
      materialCount: materials.length,
      nodeCount: nodes.length,
      externalResourceCount,
    },
    bounds: boundsResult ? { ...boundsResult, space: 'MESH_LOCAL_UNTRANSFORMED' } : null,
    metadata: {
      gltfVersion: version,
      generator: boundedText(asset['generator']),
      sceneCount: scenes.length,
    },
    warnings,
  };
}

function isVec3(value: unknown): value is [number, number, number] {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((v) => typeof v === 'number' && Number.isFinite(v))
  );
}

function parseJson(format: string, text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return invalidSource(format, 'JSON content could not be parsed');
  }
}

function gltfInspection(format: Map3DSourceFormat, facts: GltfDocumentFacts): Map3DInspection {
  return {
    sourceFormat: format,
    // glTF 2.0 spec: units are meters, +Y is up
    unit: { name: 'METER', metersPerSourceUnit: 1, basis: 'FORMAT_SPEC' },
    axis: { upAxis: 'Y', upAxisSign: 1, basis: 'FORMAT_SPEC' },
    bounds: facts.bounds,
    model: facts.model,
    heightmap: null,
    metadata: facts.metadata,
    warnings: facts.warnings,
  };
}

// ---- GLB Adapter ----

export class GlbMap3DImportAdapter extends BaseMap3DImportAdapter {
  readonly adapterId: Map3DAdapterId = 'GLB';
  readonly sourceType: Map3DSourceType = 'MODEL';

  detect(bytes: Uint8Array): boolean {
    return bytes.length >= 4 && new ByteReader(bytes, 'GLB').u32le(0) === GLB_MAGIC;
  }

  inspect(input: Map3DSourceInput): Map3DInspection {
    const r = new ByteReader(input.bytes, 'GLB');
    if (r.length < GLB_HEADER_BYTES + GLB_CHUNK_HEADER_BYTES) {
      invalidSource('GLB', 'file is too small for a GLB header and JSON chunk');
    }
    if (r.u32le(0) !== GLB_MAGIC) invalidSource('GLB', 'missing "glTF" magic');
    const containerVersion = r.u32le(4);
    if (containerVersion !== 2) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_SOURCE_UNSUPPORTED,
        `Unsupported GLB container version ${containerVersion}; only version 2 is supported`,
        { format: 'GLB', version: containerVersion },
      );
    }
    const declaredLength = r.u32le(8);
    if (declaredLength !== r.length) {
      invalidSource('GLB', `header length ${declaredLength} does not match file size ${r.length}`);
    }

    let offset = GLB_HEADER_BYTES;
    let json: unknown = undefined;
    let binChunkLength: number | null = null;
    let chunkIndex = 0;

    while (offset < r.length) {
      const chunkLength = r.u32le(offset);
      const chunkType = r.u32le(offset + 4);
      const dataStart = offset + GLB_CHUNK_HEADER_BYTES;
      if (chunkLength % 4 !== 0)
        invalidSource('GLB', `chunk ${chunkIndex} length is not 4-byte aligned`);
      const data = r.slice(dataStart, chunkLength);

      if (chunkIndex === 0) {
        if (chunkType !== GLB_CHUNK_JSON) invalidSource('GLB', 'first chunk must be JSON');
        // JSON chunk is padded with trailing spaces
        json = parseJson('GLB', decodeUtf8(data, 'GLB'));
      } else if (chunkType === GLB_CHUNK_JSON) {
        invalidSource('GLB', 'multiple JSON chunks');
      } else if (chunkType === GLB_CHUNK_BIN) {
        if (chunkIndex !== 1) invalidSource('GLB', 'BIN chunk must directly follow the JSON chunk');
        binChunkLength = chunkLength;
      }
      // Unknown chunk types are ignored per the GLB spec

      offset = dataStart + chunkLength;
      chunkIndex++;
    }

    return gltfInspection('GLB', inspectGltfDocument('GLB', json, binChunkLength));
  }
}

// ---- GLTF Adapter ----

export class GltfMap3DImportAdapter extends BaseMap3DImportAdapter {
  readonly adapterId: Map3DAdapterId = 'GLTF';
  readonly sourceType: Map3DSourceType = 'MODEL';

  detect(bytes: Uint8Array): boolean {
    if (!looksLikeText(bytes)) return false;
    const head = stripBom(headText(bytes, 65536)).trimStart();
    return head.startsWith('{') && head.includes('"asset"');
  }

  inspect(input: Map3DSourceInput): Map3DInspection {
    const text = stripBom(decodeUtf8(input.bytes, 'GLTF'));
    return gltfInspection('GLTF', inspectGltfDocument('GLTF', parseJson('GLTF', text), null));
  }
}
