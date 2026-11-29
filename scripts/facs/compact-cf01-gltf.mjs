import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import path from 'node:path';
// Preserve positions exactly. Discard only morph-normal noise below 1e-4
// (less than 0.006 degrees), then repack sparse accessors. Reuse the retained
// source's embedded texture bytes instead of Blender re-encoding 8K originals.
const [input, output, textureSource] = process.argv.slice(2);
assert.ok(input && output && input !== output);
assert.ok(textureSource, 'Retained texture GLB is required');
const real = (p) => fs.realpathSync(path.resolve(p)).toLowerCase();
const outputReal = fs.existsSync(output)
  ? real(output)
  : path.join(real(path.dirname(output)), path.basename(output).toLowerCase());
assert.notEqual(outputReal, real(input), 'Never overwrite the raw export');
assert.notEqual(outputReal, real(textureSource), 'Never overwrite retained textures');
assert.ok(
  !outputReal.startsWith(path.dirname(real(textureSource)) + path.sep),
  'Keep retained production directory read-only',
);
const bytes = fs.readFileSync(input),
  doc = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
const start = 20 + bytes.readUInt32LE(12);
const bin = bytes.subarray(start + 8, start + 8 + bytes.readUInt32LE(start));
const buffers = doc.bufferViews.map((v) =>
  Buffer.from(bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength)),
);
let reusedTextures = 0;
assert.ok(textureSource, 'Retained texture GLB is required');
if (textureSource) {
  const sb = fs.readFileSync(textureSource);
  assert.equal(
    createHash('sha256').update(sb).digest('hex'),
    '0d5f6e667df482b7fef6697a91a452c354d5e972dbd27ba81debb6551b26cf03',
    'Unexpected texture source revision',
  );
  const sj = JSON.parse(sb.subarray(20, 20 + sb.readUInt32LE(12))),
    so = 20 + sb.readUInt32LE(12) + 8;
  for (const im of doc.images) {
    const original = sj.images.find((x) => x.name === im.name);
    assert.ok(original, `Missing source texture ${im.name}`);
    const v = sj.bufferViews[original.bufferView];
    buffers[im.bufferView] = Buffer.from(
      sb.subarray(so + (v.byteOffset || 0), so + (v.byteOffset || 0) + v.byteLength),
    );
    doc.bufferViews[im.bufferView].byteLength = v.byteLength;
    im.mimeType = original.mimeType;
    reusedTextures++;
  }
}
const tolerance = 1e-4;
let maxError = 0,
  changed = 0;
const ids = new Set(
  doc.meshes.flatMap((m) =>
    m.primitives.flatMap((p) =>
      (p.targets || []).flatMap((t) => (t.NORMAL === undefined ? [] : [t.NORMAL])),
    ),
  ),
);
for (const id of ids) {
  const a = doc.accessors[id];
  assert.equal(a.type, 'VEC3');
  assert.equal(a.componentType, 5126);
  const data = new Float32Array(a.count * 3);
  if (a.bufferView !== undefined) {
    const view = doc.bufferViews[a.bufferView],
      b = buffers[a.bufferView],
      stride = view.byteStride || 12;
    for (let i = 0; i < a.count; i++)
      for (let k = 0; k < 3; k++)
        data[i * 3 + k] = b.readFloatLE((a.byteOffset || 0) + i * stride + k * 4);
  }
  if (a.sparse) {
    const s = a.sparse,
      ib = buffers[s.indices.bufferView],
      vb = buffers[s.values.bufferView];
    const size = { 5121: 1, 5123: 2, 5125: 4 }[s.indices.componentType];
    assert.ok(size);
    for (let i = 0; i < s.count; i++) {
      const index = ib[{ 1: 'readUInt8', 2: 'readUInt16LE', 4: 'readUInt32LE' }[size]](
        (s.indices.byteOffset || 0) + i * size,
      );
      for (let k = 0; k < 3; k++)
        data[index * 3 + k] = vb.readFloatLE((s.values.byteOffset || 0) + (i * 3 + k) * 4);
    }
  }
  const indices = [],
    values = [];
  for (let i = 0; i < a.count; i++) {
    const n = Math.hypot(...data.subarray(i * 3, i * 3 + 3));
    assert.ok(Number.isFinite(n));
    if (n <= tolerance) {
      maxError = Math.max(maxError, n);
      continue;
    }
    indices.push(i);
    values.push(...data.subarray(i * 3, i * 3 + 3));
  }
  delete a.bufferView;
  delete a.byteOffset;
  delete a.sparse;
  delete a.min;
  delete a.max;
  if (indices.length) {
    const ib = Buffer.alloc(indices.length * 4),
      vb = Buffer.alloc(values.length * 4);
    indices.forEach((x, i) => ib.writeUInt32LE(x, i * 4));
    values.forEach((x, i) => vb.writeFloatLE(x, i * 4));
    const add = (b) => {
      const id = buffers.length;
      buffers.push(b);
      doc.bufferViews.push({ buffer: 0, byteLength: b.length });
      return id;
    };
    a.sparse = {
      count: indices.length,
      indices: { bufferView: add(ib), componentType: 5125 },
      values: { bufferView: add(vb) },
    };
  }
  changed++;
}
// Repack every still-referenced view, including embedded images and sparse data.
const refs = [];
function walk(x) {
  if (!x || typeof x !== 'object') return;
  for (const [k, v] of Object.entries(x)) {
    if (k === 'bufferView') {
      refs.push([x, v]);
    } else walk(v);
  }
}
walk({ ...doc, bufferViews: undefined });
const used = [...new Set(refs.map(([, id]) => id))].sort((a, b) => a - b),
  remap = new Map();
let offset = 0;
const parts = [],
  views = [];
for (const old of used) {
  const b = buffers[old],
    v = { ...doc.bufferViews[old], buffer: 0, byteOffset: offset, byteLength: b.length };
  remap.set(old, views.length);
  views.push(v);
  parts.push(b);
  offset += b.length;
  const pad = (4 - (offset % 4)) % 4;
  if (pad) {
    parts.push(Buffer.alloc(pad));
    offset += pad;
  }
}
for (const [parent, old] of refs) parent.bufferView = remap.get(old);
doc.bufferViews = views;
doc.buffers = [{ byteLength: offset }];
let json = Buffer.from(JSON.stringify(doc));
json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 32)]);
const payload = Buffer.concat(parts),
  header = Buffer.alloc(20),
  bh = Buffer.alloc(8);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(28 + json.length + payload.length, 8);
header.writeUInt32LE(json.length, 12);
header.writeUInt32LE(0x4e4f534a, 16);
bh.writeUInt32LE(payload.length, 0);
bh.writeUInt32LE(0x004e4942, 4);
fs.writeFileSync(output, Buffer.concat([header, json, bh, payload]));
console.log(
  JSON.stringify({
    inputBytes: bytes.length,
    outputBytes: fs.statSync(output).size,
    normalAccessors: changed,
    tolerance,
    maxDiscardedNormalVector: maxError,
    positionAccessorsModified: 0,
    reusedTextures,
  }),
);
