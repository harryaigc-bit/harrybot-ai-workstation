// Original TEST_ONLY assets, CC0-1.0. No third-party model or Three geometry export.
import { mkdir, writeFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
const folder = new URL('./fixtures/', import.meta.url);
await mkdir(folder, { recursive: true });
const positions = new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1, 0, 2, 0]);
const uv = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1, 0.5, 0.5]);
const indices = new Uint16Array([0, 4, 1, 1, 4, 2, 2, 4, 3, 3, 4, 0, 0, 1, 2, 0, 2, 3]);
const geometry = Buffer.concat([
  Buffer.from(positions.buffer),
  Buffer.from(uv.buffer),
  Buffer.from(indices.buffer),
]);
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, bytes) {
  const name = Buffer.from(type);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(bytes.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, bytes])));
  return Buffer.concat([size, name, bytes, crc]);
}
const header = Buffer.alloc(13);
header.writeUInt32BE(2, 0);
header.writeUInt32BE(2, 4);
header[8] = 8;
header[9] = 6;
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', header),
  chunk(
    'IDAT',
    deflateSync(
      Buffer.from([
        0, 240, 110, 30, 255, 255, 210, 40, 255, 0, 255, 210, 40, 255, 240, 110, 30, 255,
      ]),
    ),
  ),
  chunk('IEND', Buffer.alloc(0)),
]);
const doc = {
  asset: { version: '2.0', generator: 'WM-R02A TEST_ONLY original pyramid CC0' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [
    {
      name: 'TEST_ONLY_PARENT',
      translation: [3, 1, -2],
      rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2],
      scale: [2, 1, 1],
      children: [1],
    },
    { name: 'TEST_ONLY_PYRAMID', translation: [0, 1, 0], mesh: 0 },
  ],
  meshes: [
    { primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 2, material: 0 }] },
  ],
  buffers: [{ byteLength: geometry.length, uri: 'geometry.bin' }],
  bufferViews: [
    { buffer: 0, byteOffset: 0, byteLength: positions.byteLength },
    { buffer: 0, byteOffset: positions.byteLength, byteLength: uv.byteLength },
    { buffer: 0, byteOffset: positions.byteLength + uv.byteLength, byteLength: indices.byteLength },
  ],
  accessors: [
    {
      bufferView: 0,
      componentType: 5126,
      count: 5,
      type: 'VEC3',
      min: [-1, 0, -1],
      max: [1, 2, 1],
    },
    { bufferView: 1, componentType: 5126, count: 5, type: 'VEC2' },
    { bufferView: 2, componentType: 5123, count: 18, type: 'SCALAR' },
  ],
  images: [{ uri: 'color.png', mimeType: 'image/png' }],
  samplers: [{ magFilter: 9728, minFilter: 9728 }],
  textures: [{ source: 0, sampler: 0 }],
  materials: [
    {
      name: 'TEST_ONLY_TEXTURED_PBR',
      pbrMetallicRoughness: {
        baseColorTexture: { index: 0 },
        metallicFactor: 0,
        roughnessFactor: 0.7,
      },
      doubleSided: true,
    },
  ],
};
await writeFile(new URL('pyramid.gltf', folder), JSON.stringify(doc, null, 2) + '\n');
await writeFile(new URL('geometry.bin', folder), geometry);
await writeFile(new URL('color.png', folder), png);
const glbDoc = structuredClone(doc);
delete glbDoc.buffers[0].uri;
glbDoc.buffers[0].byteLength = geometry.length + png.length;
glbDoc.bufferViews.push({ buffer: 0, byteOffset: geometry.length, byteLength: png.length });
glbDoc.images = [{ bufferView: 3, mimeType: 'image/png' }];
function pad(bytes, fill = 0) {
  return Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4, fill)]);
}
const json = pad(Buffer.from(JSON.stringify(glbDoc)), 32);
const bin = pad(Buffer.concat([geometry, png]));
const glb = Buffer.alloc(12 + 8 + json.length + 8 + bin.length);
glb.writeUInt32LE(0x46546c67);
glb.writeUInt32LE(2, 4);
glb.writeUInt32LE(glb.length, 8);
glb.writeUInt32LE(json.length, 12);
glb.writeUInt32LE(0x4e4f534a, 16);
json.copy(glb, 20);
glb.writeUInt32LE(bin.length, 20 + json.length);
glb.writeUInt32LE(0x004e4942, 24 + json.length);
bin.copy(glb, 28 + json.length);
await writeFile(new URL('pyramid.glb', folder), glb);
