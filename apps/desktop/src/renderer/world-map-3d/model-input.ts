import { DEFAULT_MODEL_LIMITS, type ModelInput, type ModelLimits } from './model-types';
interface BufferDef {
  byteLength: number;
  uri?: string;
}
interface ViewDef {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
}
interface ImageDef {
  uri?: string;
  bufferView?: number;
  mimeType?: string;
}
export interface ModelDocument {
  asset?: { version: string; minVersion?: string };
  buffers: BufferDef[];
  bufferViews: ViewDef[];
  accessors: {
    bufferView?: number;
    byteOffset?: number;
    componentType: number;
    count: number;
    type: string;
    sparse?: unknown;
  }[];
  images: ImageDef[];
  textures: { source: number; sampler?: number }[];
  samplers: { magFilter?: number; minFilter?: number; wrapS?: number; wrapT?: number }[];
  nodes: {
    children?: number[];
    mesh?: number;
    matrix?: number[];
    translation?: number[];
    rotation?: number[];
    scale?: number[];
  }[];
  meshes: {
    primitives: {
      attributes?: Record<string, number | undefined>;
      indices?: number;
      material?: number;
      mode?: number;
      targets?: unknown;
    }[];
  }[];
  materials: Record<string, unknown>[];
  scenes: { nodes: number[] }[];
  scene?: number;
  skins?: unknown[];
  animations?: unknown[];
}
function invalid(message: string): never {
  throw new Error(`INVALID_MODEL: ${message}`);
}
function integer(value: number, min = 0): void {
  if (!Number.isSafeInteger(value) || value < min) invalid('integer out of range');
}
export function at<T>(items: readonly T[], index: number): T {
  reference(index, items);
  const value = items[index];
  if (value === undefined) invalid('missing indexed value');
  return value;
}
function reference(index: number, items: readonly unknown[]): void {
  integer(index);
  if (index >= items.length) invalid('index out of range');
}
export function resourceKey(uri: string): string {
  if (
    !/^[A-Za-z0-9_\-./ ]+$/.test(uri) ||
    uri.startsWith('/') ||
    uri.split('/').some((p) => p === '' || p === '.' || p === '..')
  )
    throw new Error(`UNSAFE_URI: ${uri}`);
  return uri;
}
export function prepareModel(
  input: ModelInput,
  overrides: Partial<ModelLimits> = {},
): {
  json: ModelDocument;
  buffers: ArrayBuffer[];
  images: { bytes: ArrayBuffer; mime: string }[];
  limits: ModelLimits;
} {
  const limits = { ...DEFAULT_MODEL_LIMITS, ...overrides };
  Object.values(limits).forEach((v) => {
    integer(v, 1);
  });
  if (input.data.byteLength > limits.maxFileBytes) throw new Error('LIMIT: model file bytes');
  let total = input.data.byteLength;
  if (total > limits.maxTotalBytes) throw new Error('LIMIT: total bytes');
  const supplied = new Map<string, ArrayBuffer>();
  let materialized = 0;
  const allocate = (bytes: number): void => {
    materialized += bytes;
    if (materialized > limits.maxTotalBytes) throw new Error('LIMIT: materialized bytes');
  };
  if ((input.resources?.size ?? 0) > limits.maxResources) throw new Error('LIMIT: resource count');
  for (const [key, value] of input.resources ?? []) {
    resourceKey(key);
    total += value.byteLength;
    if (value.byteLength > limits.maxFileBytes || total > limits.maxTotalBytes)
      throw new Error('LIMIT: resource bytes');
    supplied.set(key, value.slice(0));
  }
  const data = input.data.slice(0);
  let bin: ArrayBuffer | undefined;
  let text: string;
  const view = new DataView(data);
  if (data.byteLength >= 4 && view.getUint32(0, true) === 0x46546c67) {
    if (
      data.byteLength < 20 ||
      view.getUint32(4, true) !== 2 ||
      view.getUint32(8, true) !== data.byteLength
    )
      invalid('GLB header/length');
    let offset = 12;
    let jsonChunk: ArrayBuffer | undefined;
    while (offset < data.byteLength) {
      if (offset + 8 > data.byteLength) invalid('GLB chunk header');
      const size = view.getUint32(offset, true),
        type = view.getUint32(offset + 4, true);
      offset += 8;
      if (size % 4 !== 0 || offset + size > data.byteLength) invalid('GLB chunk bounds');
      if (type === 0x4e4f534a && !jsonChunk && offset === 20)
        jsonChunk = data.slice(offset, offset + size);
      else if (type === 0x004e4942 && jsonChunk && !bin) bin = data.slice(offset, offset + size);
      else invalid('unsupported/duplicate GLB chunk');
      offset += size;
    }
    if (!jsonChunk) invalid('missing JSON chunk');
    text = new TextDecoder('utf-8', { fatal: true }).decode(jsonChunk);
  } else {
    text = new TextDecoder('utf-8', { fatal: true }).decode(data);
  }
  if (text.length > 8 * 1024 * 1024) throw new Error('LIMIT: JSON text');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    invalid('JSON');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) invalid('document');
  // Reject every extension explicitly, including optional ones; never silently ignore a feature.
  const inspect = (value: unknown, depth = 0): void => {
    if (depth > 64) throw new Error('LIMIT: JSON nesting');
    if (value && typeof value === 'object')
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        if (
          (key === 'extensions' || key === 'extensionsUsed' || key === 'extensionsRequired') &&
          child &&
          typeof child === 'object' &&
          Object.keys(child).length
        )
          throw new Error(`UNSUPPORTED_FEATURE: ${key} ${JSON.stringify(child).slice(0, 160)}`);
        if (typeof child === 'number' && !Number.isFinite(child)) invalid('nonfinite number');
        inspect(child, depth + 1);
      }
  };
  inspect(raw);
  const obj = raw as Record<string, unknown>;
  for (const key of [
    'buffers',
    'bufferViews',
    'accessors',
    'images',
    'textures',
    'samplers',
    'nodes',
    'meshes',
    'materials',
    'scenes',
  ]) {
    if (obj[key] === undefined) obj[key] = [];
    if (
      !Array.isArray(obj[key]) ||
      (obj[key] as unknown[]).some((v) => !v || typeof v !== 'object' || Array.isArray(v))
    )
      invalid(`${key} array`);
  }
  const json = raw as ModelDocument;
  if (
    json.asset?.version !== '2.0' ||
    (json.asset.minVersion !== undefined && json.asset.minVersion !== '2.0')
  )
    throw new Error('UNSUPPORTED_VERSION: requires glTF 2.0');
  if (json.skins?.length || json.animations?.length)
    throw new Error('UNSUPPORTED_FEATURE: skins/animations');
  if (
    json.nodes.length > limits.maxNodes ||
    json.accessors.length > limits.maxAccessors ||
    json.bufferViews.length > limits.maxAccessors ||
    json.images.length + json.buffers.length > limits.maxResources ||
    json.textures.length > limits.maxResources ||
    json.materials.length > limits.maxResources ||
    json.meshes.length > limits.maxNodes
  )
    throw new Error('LIMIT: object count');
  const resolve = (uri: string): ArrayBuffer => {
    if (typeof uri !== 'string') invalid('URI type');
    if (uri.startsWith('data:')) {
      const match =
        /^data:(application\/(?:octet-stream|gltf-buffer)|image\/(?:png|jpeg));base64,([A-Za-z0-9+/]*={0,2})$/.exec(
          uri,
        );
      if (!match) throw new Error('UNSAFE_URI: unsupported data URI');
      const decoded = atob(match[2] ?? '');
      total += decoded.length;
      if (decoded.length > limits.maxFileBytes || total > limits.maxTotalBytes)
        throw new Error('LIMIT: embedded bytes');
      return Uint8Array.from(decoded, (c) => c.charCodeAt(0)).buffer;
    }
    const result = supplied.get(resourceKey(uri));
    if (!result) throw new Error(`MISSING_RESOURCE: ${uri}`);
    return result;
  };
  const buffers = json.buffers.map((b, i) => {
    integer(b.byteLength, 1);
    const bytes = b.uri !== undefined ? resolve(b.uri) : i === 0 ? bin : undefined;
    if (!bytes || bytes.byteLength < b.byteLength || bytes.byteLength - b.byteLength > 3)
      invalid('buffer length');
    allocate(b.byteLength);
    return bytes.slice(0, b.byteLength);
  });
  for (const v of json.bufferViews) {
    // GLTFLoader materializes bufferViews even when an accessor uses only a small part.
    allocate(v.byteLength);
    reference(v.buffer, buffers);
    integer(v.byteLength, 1);
    integer(v.byteOffset ?? 0);
    if ((v.byteOffset ?? 0) + v.byteLength > at(buffers, v.buffer).byteLength)
      invalid('bufferView range');
    if (v.byteStride !== undefined) {
      integer(v.byteStride, 4);
      if (v.byteStride > 252 || v.byteStride % 4) invalid('stride');
    }
  }
  let elements = 0;
  for (const a of json.accessors) {
    if (a.sparse !== undefined) throw new Error('UNSUPPORTED_FEATURE: sparse accessor');
    integer(a.count, 1);
    elements += a.count;
    if (elements > limits.maxElements) throw new Error('LIMIT: accessor elements');
    const bytes = (
      { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 } as Record<number, number | undefined>
    )[a.componentType];
    const components = (
      { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as Record<string, number | undefined>
    )[a.type];
    if (!bytes || !components) throw new Error('UNSUPPORTED_FEATURE: accessor component/type');
    if (a.bufferView === undefined) invalid('accessor bufferView');
    reference(a.bufferView, json.bufferViews);
    const v = at(json.bufferViews, a.bufferView);
    integer(a.byteOffset ?? 0);
    if (
      (a.byteOffset ?? 0) % bytes ||
      ((v.byteOffset ?? 0) + (a.byteOffset ?? 0)) % bytes ||
      (v.byteStride ?? bytes * components) < bytes * components ||
      (a.byteOffset ?? 0) +
        (a.count - 1) * (v.byteStride ?? bytes * components) +
        bytes * components >
        v.byteLength
    )
      invalid('accessor range/alignment');
    if (a.componentType === 5126) {
      const dataView = new DataView(at(buffers, v.buffer));
      for (let i = 0; i < a.count; i++)
        for (let c = 0; c < components; c++) {
          const offset =
            (v.byteOffset ?? 0) +
            (a.byteOffset ?? 0) +
            i * (v.byteStride ?? bytes * components) +
            c * bytes;
          if (!Number.isFinite(dataView.getFloat32(offset, true))) invalid('nonfinite accessor');
        }
    }
  }
  let primitiveCount = 0;
  for (const mesh of json.meshes) {
    if (!Array.isArray(mesh.primitives) || !mesh.primitives.length) invalid('primitives');
    primitiveCount += mesh.primitives.length;
    if (primitiveCount > limits.maxAccessors) throw new Error('LIMIT: primitives');
    for (const p of mesh.primitives) {
      if ((p.mode !== undefined && p.mode !== 4) || p.targets !== undefined)
        throw new Error('UNSUPPORTED_FEATURE: non-triangle/morph');
      if (!p.attributes || p.attributes['POSITION'] === undefined) invalid('POSITION missing');
      for (const index of Object.values(p.attributes)) reference(index as number, json.accessors);
      if (
        at(json.accessors, p.attributes['POSITION']).type !== 'VEC3' ||
        at(json.accessors, p.attributes['POSITION']).componentType !== 5126
      )
        invalid('POSITION type');
      if (p.indices !== undefined) {
        const index = at(json.accessors, p.indices),
          position = at(json.accessors, p.attributes['POSITION']);
        if (
          index.type !== 'SCALAR' ||
          ![5121, 5123, 5125].includes(index.componentType) ||
          index.count % 3
        )
          invalid('triangle indices');
        const v = at(json.bufferViews, index.bufferView as number);
        const dataView = new DataView(at(buffers, v.buffer));
        const bytes = index.componentType === 5121 ? 1 : index.componentType === 5123 ? 2 : 4;
        for (let i = 0; i < index.count; i++) {
          const offset =
            (v.byteOffset ?? 0) + (index.byteOffset ?? 0) + i * (v.byteStride ?? bytes);
          const value =
            bytes === 1
              ? dataView.getUint8(offset)
              : bytes === 2
                ? dataView.getUint16(offset, true)
                : dataView.getUint32(offset, true);
          if (value >= position.count) invalid('index exceeds vertex count');
        }
      }
      if (p.material !== undefined) reference(p.material, json.materials);
    }
  }
  const parents = new Set<number>();
  for (const node of json.nodes) {
    if (node.mesh !== undefined) reference(node.mesh, json.meshes);
    for (const [key, n] of [
      ['matrix', 16],
      ['translation', 3],
      ['rotation', 4],
      ['scale', 3],
    ] as const) {
      const vector = node[key];
      if (
        vector !== undefined &&
        (!Array.isArray(vector) || vector.length !== n || !vector.every(Number.isFinite))
      )
        invalid('node transform');
    }
    if (node.matrix && (node.translation || node.rotation || node.scale)) invalid('matrix and TRS');
    if (node.children !== undefined && !Array.isArray(node.children)) invalid('children');
    for (const child of node.children ?? []) {
      reference(child, json.nodes);
      if (parents.has(child)) invalid('multiple parents');
      parents.add(child);
    }
  }
  const visit = (i: number, ancestors: Set<number>): void => {
    if (ancestors.has(i) || ancestors.size > 64) invalid('node cycle/depth');
    const next = new Set(ancestors).add(i);
    for (const child of at(json.nodes, i).children ?? []) visit(child, next);
  };
  json.nodes.forEach((_, i) => visit(i, new Set()));
  for (const scene of json.scenes) {
    if (!Array.isArray(scene.nodes)) invalid('scene nodes');
    scene.nodes.forEach((i) => reference(i, json.nodes));
  }
  if (!json.scenes.length || !json.meshes.length) invalid('no mesh scene');
  reference(json.scene ?? 0, json.scenes);
  for (const t of json.textures) {
    reference(t.source, json.images);
    if (t.sampler !== undefined) reference(t.sampler, json.samplers);
  }
  for (const material of json.materials) {
    if (
      material['alphaMode'] !== undefined &&
      !['OPAQUE', 'MASK', 'BLEND'].includes(String(material['alphaMode']))
    )
      invalid('material alphaMode');
    const check = (value: unknown): void => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('texture info');
      const info = value as Record<string, unknown>;
      reference(info['index'] as number, json.textures);
      if (info['texCoord'] !== undefined) {
        integer(info['texCoord'] as number);
        if ((info['texCoord'] as number) > 1) throw new Error('UNSUPPORTED_FEATURE: texCoord > 1');
      }
    };
    for (const key of ['normalTexture', 'occlusionTexture', 'emissiveTexture'])
      if (material[key] !== undefined) check(material[key]);
    const pbr = material['pbrMetallicRoughness'];
    if (pbr !== undefined) {
      if (!pbr || typeof pbr !== 'object' || Array.isArray(pbr)) invalid('PBR material');
      const values = pbr as Record<string, unknown>;
      for (const key of ['baseColorTexture', 'metallicRoughnessTexture'])
        if (values[key] !== undefined) check(values[key]);
    }
  }
  for (const sampler of json.samplers) {
    if (
      (sampler.magFilter !== undefined && ![9728, 9729].includes(sampler.magFilter)) ||
      (sampler.minFilter !== undefined &&
        ![9728, 9729, 9984, 9985, 9986, 9987].includes(sampler.minFilter)) ||
      (sampler.wrapS !== undefined && ![33071, 33648, 10497].includes(sampler.wrapS)) ||
      (sampler.wrapT !== undefined && ![33071, 33648, 10497].includes(sampler.wrapT))
    )
      invalid('sampler');
  }
  const images = json.images.map((image) => {
    let bytes: ArrayBuffer;
    if (image.uri !== undefined) bytes = resolve(image.uri);
    else {
      if (image.bufferView === undefined) invalid('image source');
      reference(image.bufferView, json.bufferViews);
      const v = at(json.bufferViews, image.bufferView);
      allocate(v.byteLength);
      bytes = at(buffers, v.buffer).slice(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    }
    const u = new Uint8Array(bytes);
    const mime =
      u[0] === 137 && u[1] === 80 && u[2] === 78 && u[3] === 71
        ? 'image/png'
        : u[0] === 255 && u[1] === 216
          ? 'image/jpeg'
          : '';
    if (!mime || (image.mimeType !== undefined && image.mimeType !== mime))
      throw new Error('UNSUPPORTED_IMAGE: expected PNG/JPEG');
    return { bytes, mime };
  });
  return { json, buffers, images, limits };
}
