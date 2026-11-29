/**
 * Map 3D Test Fixtures — M08-B06
 *
 * Deterministic, programmatically built minimal sources for every B06 format:
 * GLB, GLTF, OBJ, FBX (binary 32/64-bit + ASCII), STL (binary + ASCII),
 * PNG grayscale heightmap (real zlib stream, valid CRCs).
 *
 * Test-only. Pure (no file system); callers write bytes where they need them.
 */

import { crc32 } from '../import-3d/map-3d-binary';

const encoder = new globalThis.TextEncoder();

export function textBytes(text: string): Uint8Array {
  return encoder.encode(text);
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

class Writer {
  private readonly chunks: Uint8Array[] = [];
  private size = 0;

  get length(): number {
    return this.size;
  }

  bytes(b: Uint8Array): this {
    this.chunks.push(b);
    this.size += b.length;
    return this;
  }

  private num(size: number, fn: (v: DataView) => void): this {
    const b = new Uint8Array(size);
    fn(new DataView(b.buffer));
    return this.bytes(b);
  }

  u8(v: number): this {
    return this.num(1, (d) => d.setUint8(0, v));
  }
  u16le(v: number): this {
    return this.num(2, (d) => d.setUint16(0, v, true));
  }
  i32le(v: number): this {
    return this.num(4, (d) => d.setInt32(0, v, true));
  }
  u32le(v: number): this {
    return this.num(4, (d) => d.setUint32(0, v, true));
  }
  u32be(v: number): this {
    return this.num(4, (d) => d.setUint32(0, v, false));
  }
  u64le(v: number): this {
    return this.num(8, (d) => d.setBigUint64(0, BigInt(v), true));
  }
  i64le(v: number): this {
    return this.num(8, (d) => d.setBigInt64(0, BigInt(v), true));
  }
  f32le(v: number): this {
    return this.num(4, (d) => d.setFloat32(0, v, true));
  }
  f64le(v: number): this {
    return this.num(8, (d) => d.setFloat64(0, v, true));
  }
  ascii(s: string): this {
    const b = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff;
    return this.bytes(b);
  }

  toBytes(): Uint8Array {
    return concat(this.chunks);
  }
}

// ---- glTF / GLB ----

/** One triangle: positions (0,0,0) (10,0,0) (0,5,10) */
export const TRIANGLE_POSITIONS = [0, 0, 0, 10, 0, 0, 0, 5, 10] as const;

function trianglePositionBytes(): Uint8Array {
  const w = new Writer();
  for (const v of TRIANGLE_POSITIONS) w.f32le(v);
  return w.toBytes();
}

export function base64(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] as number;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    const triple = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += alphabet[(triple >> 18) & 63];
    out += alphabet[(triple >> 12) & 63];
    out += b === undefined ? '=' : alphabet[(triple >> 6) & 63];
    out += c === undefined ? '=' : alphabet[triple & 63];
  }
  return out;
}

/** Minimal valid glTF 2.0 document (one triangle mesh) */
export function gltfDocument(bufferUri?: string): Record<string, unknown> {
  const buffer: Record<string, unknown> = { byteLength: 36 };
  if (bufferUri !== undefined) buffer['uri'] = bufferUri;
  return {
    asset: { version: '2.0', generator: 'hairuibo-b06-fixture' },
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
        max: [10, 5, 10],
      },
    ],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
    buffers: [buffer],
  };
}

/** .gltf bytes with the triangle buffer embedded as a data URI */
export function buildGltf(doc?: Record<string, unknown>): Uint8Array {
  const document =
    doc ?? gltfDocument(`data:application/octet-stream;base64,${base64(trianglePositionBytes())}`);
  return textBytes(JSON.stringify(document, null, 2));
}

export interface GlbOptions {
  readonly doc?: Record<string, unknown>;
  readonly includeBin?: boolean;
  readonly version?: number;
  /** Override the header length field */
  readonly declaredLength?: number;
}

/** GLB container: header + JSON chunk (space padded) + BIN chunk (zero padded) */
export function buildGlb(options: GlbOptions = {}): Uint8Array {
  const json = textBytes(JSON.stringify(options.doc ?? gltfDocument()));
  const jsonPadded = new Uint8Array(Math.ceil(json.length / 4) * 4).fill(0x20);
  jsonPadded.set(json);
  const bin = trianglePositionBytes();
  const binPadded = new Uint8Array(Math.ceil(bin.length / 4) * 4);
  binPadded.set(bin);

  const body = new Writer().u32le(jsonPadded.length).u32le(0x4e4f534a).bytes(jsonPadded);
  if (options.includeBin ?? true) {
    body.u32le(binPadded.length).u32le(0x004e4942).bytes(binPadded);
  }
  const bodyBytes = body.toBytes();
  const total = 12 + bodyBytes.length;
  return new Writer()
    .u32le(0x46546c67)
    .u32le(options.version ?? 2)
    .u32le(options.declaredLength ?? total)
    .bytes(bodyBytes)
    .toBytes();
}

// ---- OBJ ----

export const OBJ_MINIMAL = [
  '# hairuibo b06 fixture',
  'o Terrain',
  'v 0 0 0',
  'v 10 0 0',
  'v 0 5 10',
  'v 10 5 10',
  'vn 0 1 0',
  'usemtl ground',
  'f 1 2 3',
  'f 2 4 3',
  '',
].join('\n');

export function buildObj(text: string = OBJ_MINIMAL): Uint8Array {
  return textBytes(text);
}

// ---- STL ----

type Tri = readonly [number, number, number, number, number, number, number, number, number];

export const STL_TRIANGLES: readonly Tri[] = [
  [0, 0, 0, 10, 0, 0, 0, 5, 10],
  [10, 0, 0, 10, 5, 10, 0, 5, 10],
];

export function buildStlBinary(
  triangles: readonly Tri[] = STL_TRIANGLES,
  header = 'binary',
): Uint8Array {
  const w = new Writer();
  const head = new Uint8Array(80);
  for (let i = 0; i < Math.min(80, header.length); i++) head[i] = header.charCodeAt(i);
  w.bytes(head).u32le(triangles.length);
  for (const t of triangles) {
    w.f32le(0).f32le(1).f32le(0);
    for (const v of t) w.f32le(v);
    w.u16le(0);
  }
  return w.toBytes();
}

export function buildStlAscii(triangles: readonly Tri[] = STL_TRIANGLES): Uint8Array {
  const lines = ['solid fixture'];
  for (const t of triangles) {
    lines.push('  facet normal 0 1 0', '    outer loop');
    for (let v = 0; v < 3; v++) {
      lines.push(`      vertex ${t[v * 3]} ${t[v * 3 + 1]} ${t[v * 3 + 2]}`);
    }
    lines.push('    endloop', '  endfacet');
  }
  lines.push('endsolid fixture', '');
  return textBytes(lines.join('\n'));
}

// ---- FBX ----

export type FbxFixtureProp =
  | { readonly t: 'I'; readonly v: number }
  | { readonly t: 'L'; readonly v: number }
  | { readonly t: 'D'; readonly v: number }
  | { readonly t: 'S'; readonly v: string }
  | { readonly t: 'd'; readonly v: readonly number[] }
  | { readonly t: 'i'; readonly v: readonly number[] };

export interface FbxFixtureNode {
  readonly name: string;
  readonly props?: readonly FbxFixtureProp[];
  readonly children?: readonly FbxFixtureNode[];
}

function encodeProps(props: readonly FbxFixtureProp[]): Uint8Array {
  const w = new Writer();
  for (const p of props) {
    w.ascii(p.t);
    switch (p.t) {
      case 'I':
        w.i32le(p.v);
        break;
      case 'L':
        w.i64le(p.v);
        break;
      case 'D':
        w.f64le(p.v);
        break;
      case 'S':
        w.u32le(p.v.length).ascii(p.v);
        break;
      case 'd':
        w.u32le(p.v.length)
          .u32le(0)
          .u32le(p.v.length * 8);
        for (const x of p.v) w.f64le(x);
        break;
      case 'i':
        w.u32le(p.v.length)
          .u32le(0)
          .u32le(p.v.length * 4);
        for (const x of p.v) w.i32le(x);
        break;
    }
  }
  return w.toBytes();
}

function encodeNodeList(
  nodes: readonly FbxFixtureNode[],
  start: number,
  is64: boolean,
): Uint8Array {
  const headerSize = is64 ? 25 : 13;
  const w = new Writer();
  for (const node of nodes) {
    const nodeStart = start + w.length;
    const props = encodeProps(node.props ?? []);
    const bodyStart = nodeStart + headerSize + node.name.length + props.length;
    const children =
      node.children && node.children.length > 0
        ? concat([encodeNodeList(node.children, bodyStart, is64), new Uint8Array(headerSize)])
        : new Uint8Array(0);
    const endOffset = bodyStart + children.length;
    if (is64) {
      w.u64le(endOffset)
        .u64le(node.props?.length ?? 0)
        .u64le(props.length);
    } else {
      w.u32le(endOffset)
        .u32le(node.props?.length ?? 0)
        .u32le(props.length);
    }
    w.u8(node.name.length).ascii(node.name).bytes(props).bytes(children);
  }
  return w.toBytes();
}

export interface FbxFixtureOptions {
  readonly version?: number;
  readonly upAxis?: number;
  readonly upAxisSign?: number;
  readonly unitScaleFactor?: number;
  readonly includeObjects?: boolean;
  readonly meshCount?: number;
  readonly externalFileName?: string;
}

export function fbxNodes(options: FbxFixtureOptions = {}): FbxFixtureNode[] {
  const p70: FbxFixtureNode[] = [];
  if (options.upAxis !== undefined) {
    p70.push({
      name: 'P',
      props: [
        { t: 'S', v: 'UpAxis' },
        { t: 'S', v: 'int' },
        { t: 'S', v: 'Integer' },
        { t: 'S', v: '' },
        { t: 'I', v: options.upAxis },
      ],
    });
  }
  if (options.upAxisSign !== undefined) {
    p70.push({
      name: 'P',
      props: [
        { t: 'S', v: 'UpAxisSign' },
        { t: 'S', v: 'int' },
        { t: 'S', v: 'Integer' },
        { t: 'S', v: '' },
        { t: 'I', v: options.upAxisSign },
      ],
    });
  }
  if (options.unitScaleFactor !== undefined) {
    p70.push({
      name: 'P',
      props: [
        { t: 'S', v: 'UnitScaleFactor' },
        { t: 'S', v: 'double' },
        { t: 'S', v: 'Number' },
        { t: 'S', v: '' },
        { t: 'D', v: options.unitScaleFactor },
      ],
    });
  }

  const objects: FbxFixtureNode[] = [];
  for (let m = 0; m < (options.meshCount ?? 1); m++) {
    objects.push({
      name: 'Geometry',
      props: [
        { t: 'L', v: 1000 + m },
        { t: 'S', v: `Terrain${m}\u0000\u0001Geometry` },
        { t: 'S', v: 'Mesh' },
      ],
      children: [
        { name: 'Vertices', props: [{ t: 'd', v: [0, 0, 0, 10, 0, 0, 0, 5, 10] }] },
        { name: 'PolygonVertexIndex', props: [{ t: 'i', v: [0, 1, -3] }] },
      ],
    });
  }
  objects.push({
    name: 'Model',
    props: [
      { t: 'L', v: 2000 },
      { t: 'S', v: 'Terrain\u0000\u0001Model' },
      { t: 'S', v: 'Mesh' },
    ],
  });
  if (options.externalFileName !== undefined) {
    objects.push({
      name: 'Video',
      props: [
        { t: 'L', v: 3000 },
        { t: 'S', v: 'Tex\u0000\u0001Video' },
        { t: 'S', v: 'Clip' },
      ],
      children: [{ name: 'RelativeFilename', props: [{ t: 'S', v: options.externalFileName }] }],
    });
  }

  const nodes: FbxFixtureNode[] = [
    {
      name: 'FBXHeaderExtension',
      children: [
        { name: 'FBXHeaderVersion', props: [{ t: 'I', v: 1003 }] },
        { name: 'FBXVersion', props: [{ t: 'I', v: options.version ?? 7400 }] },
      ],
    },
    {
      name: 'GlobalSettings',
      children: [
        { name: 'Version', props: [{ t: 'I', v: 1000 }] },
        { name: 'Properties70', children: p70 },
      ],
    },
  ];
  if (options.includeObjects ?? true) nodes.push({ name: 'Objects', children: objects });
  nodes.push({ name: 'Connections', children: [] });
  return nodes;
}

const FBX_MAGIC = 'Kaydara FBX Binary  \u0000\u001a\u0000';

/** Binary FBX (32-bit records before 7500, 64-bit from 7500) */
export function buildFbxBinary(
  options: FbxFixtureOptions = {},
  nodes: readonly FbxFixtureNode[] = fbxNodes(options),
): Uint8Array {
  const version = options.version ?? 7400;
  const is64 = version >= 7500;
  const headerSize = is64 ? 25 : 13;
  const records = encodeNodeList(nodes, 27, is64);
  return new Writer()
    .ascii(FBX_MAGIC)
    .u32le(version)
    .bytes(records)
    .bytes(new Uint8Array(headerSize)) // top-level null record
    .bytes(new Uint8Array(16)) // footer (not validated)
    .toBytes();
}

export function buildFbxAscii(options: FbxFixtureOptions = {}): Uint8Array {
  const version = options.version ?? 7400;
  const lines = [
    '; FBX 7.4.0 project file',
    '; ----------------------------------------------------',
    '',
    'FBXHeaderExtension:  {',
    '\tFBXHeaderVersion: 1003',
    `\tFBXVersion: ${version}`,
    '}',
    'GlobalSettings:  {',
    '\tVersion: 1000',
    '\tProperties70:  {',
    `\t\tP: "UpAxis", "int", "Integer", "",${options.upAxis ?? 1}`,
    `\t\tP: "UpAxisSign", "int", "Integer", "",${options.upAxisSign ?? 1}`,
    `\t\tP: "UnitScaleFactor", "double", "Number", "",${options.unitScaleFactor ?? 100}`,
    '\t}',
    '}',
  ];
  if (options.includeObjects ?? true) {
    lines.push(
      'Objects:  {',
      '\tGeometry: 1000, "Geometry::Terrain", "Mesh" {',
      '\t\tVertices: *9 {',
      '\t\t\ta: 0,0,0,10,0,0,0,5,10',
      '\t\t}',
      '\t}',
      '\tModel: 2000, "Model::Terrain", "Mesh" {',
      '\t}',
      '}',
    );
  }
  lines.push('Connections:  {', '}', '');
  return textBytes(lines.join('\n'));
}

// ---- PNG heightmap ----

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (const byte of bytes) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/** zlib stream using stored (uncompressed) blocks */
function zlibStored(raw: Uint8Array): Uint8Array {
  const w = new Writer().u8(0x78).u8(0x01);
  let offset = 0;
  do {
    const len = Math.min(65535, raw.length - offset);
    const final = offset + len >= raw.length ? 1 : 0;
    w.u8(final)
      .u16le(len)
      .u16le(~len & 0xffff)
      .bytes(raw.subarray(offset, offset + len));
    offset += len;
  } while (offset < raw.length);
  return w.u32be(adler32(raw)).toBytes();
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeAndData = new Writer().ascii(type).bytes(data).toBytes();
  return new Writer().u32be(data.length).bytes(typeAndData).u32be(crc32(typeAndData)).toBytes();
}

export interface PngOptions {
  readonly width?: number;
  readonly height?: number;
  readonly bitDepth?: number;
  readonly colorType?: number;
  readonly interlace?: number;
  readonly omitIdat?: boolean;
  readonly omitIend?: boolean;
  readonly corruptIhdrCrc?: boolean;
  readonly trailing?: Uint8Array;
}

const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** Valid PNG (all-zero samples) with configurable header fields */
export function buildPng(options: PngOptions = {}): Uint8Array {
  const width = options.width ?? 4;
  const height = options.height ?? 4;
  const bitDepth = options.bitDepth ?? 8;
  const colorType = options.colorType ?? 0;

  const ihdr = new Writer()
    .u32be(width)
    .u32be(height)
    .u8(bitDepth)
    .u8(colorType)
    .u8(0)
    .u8(0)
    .u8(options.interlace ?? 0)
    .toBytes();
  const ihdrChunk = pngChunk('IHDR', ihdr);
  if (options.corruptIhdrCrc) {
    const last = ihdrChunk.length - 1;
    ihdrChunk[last] = (ihdrChunk[last] as number) ^ 0xff;
  }

  const rowBytes = Math.ceil((width * (CHANNELS[colorType] ?? 1) * bitDepth) / 8);
  const rawSize = height * (1 + rowBytes);
  const parts: Uint8Array[] = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    ihdrChunk,
  ];
  if (!options.omitIdat) parts.push(pngChunk('IDAT', zlibStored(new Uint8Array(rawSize))));
  if (!options.omitIend) parts.push(pngChunk('IEND', new Uint8Array(0)));
  if (options.trailing) parts.push(options.trailing);
  return concat(parts);
}

/** Minimal JPEG signature (SOI + APP0 JFIF) — used as an unsupported/mismatched source */
export function buildJpegStub(): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
    0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
  ]);
}
