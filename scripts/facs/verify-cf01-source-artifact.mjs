import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
const [originalFile, rawFile, finalFile, originalBlend, parentBlend, editableBlend, output] =
  process.argv.slice(2);
assert.ok(
  output,
  'Usage: node verify-cf01-source-artifact.mjs ORIGINAL_GLB RAW_GLB FINAL_GLB ORIGINAL_BLEND PARENT_BLEND EDITABLE_BLEND REPORT_JSON',
);
assert.equal(path.extname(output), '.json');
const canonical = (p) =>
  fs.existsSync(p) ? fs.realpathSync(p).toLowerCase() : path.resolve(p).toLowerCase();
for (const input of [originalFile, rawFile, finalFile, originalBlend, parentBlend, editableBlend])
  assert.notEqual(canonical(input), canonical(output), 'Never overwrite an input');
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
function glb(file) {
  const bytes = fs.readFileSync(file),
    j = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12))),
    at = 20 + bytes.readUInt32LE(12),
    bin = bytes.subarray(at + 8);
  return {
    j,
    bin,
    bytes,
    view(i) {
      const v = j.bufferViews[i];
      return bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength);
    },
    values(id) {
      const a = j.accessors[id];
      assert.equal(a.componentType, 5126);
      assert.equal(a.type, 'VEC3');
      const out = new Float32Array(a.count * 3);
      if (a.bufferView !== undefined) {
        const v = j.bufferViews[a.bufferView],
          b = this.view(a.bufferView);
        for (let i = 0; i < a.count; i++)
          for (let k = 0; k < 3; k++)
            out[i * 3 + k] = b.readFloatLE((a.byteOffset || 0) + i * (v.byteStride || 12) + k * 4);
      }
      if (a.sparse) {
        const s = a.sparse,
          ib = this.view(s.indices.bufferView),
          vb = this.view(s.values.bufferView),
          n = { 5121: 1, 5123: 2, 5125: 4 }[s.indices.componentType];
        for (let i = 0; i < s.count; i++) {
          const idx = ib[{ 1: 'readUInt8', 2: 'readUInt16LE', 4: 'readUInt32LE' }[n]](
            (s.indices.byteOffset || 0) + i * n,
          );
          for (let k = 0; k < 3; k++)
            out[idx * 3 + k] = vb.readFloatLE((s.values.byteOffset || 0) + (i * 3 + k) * 4);
        }
      }
      return out;
    },
  };
}
const original = glb(originalFile),
  raw = glb(rawFile),
  final = glb(finalFile);
let positions = 0;
for (let m = 0; m < raw.j.meshes.length; m++)
  for (let p = 0; p < raw.j.meshes[m].primitives.length; p++) {
    const a = raw.j.meshes[m].primitives[p],
      b = final.j.meshes[m].primitives[p];
    for (const [x, y] of [
      [a.attributes.POSITION, b.attributes.POSITION],
      ...(a.targets || []).map((t, i) => [t.POSITION, b.targets[i].POSITION]),
    ]) {
      assert.deepEqual(raw.values(x), final.values(y));
      positions++;
    }
  }
const textures = final.j.images.map((im) => {
  const before = original.j.images.find((i) => i.name === im.name);
  assert.ok(before);
  assert.deepEqual(final.view(im.bufferView), original.view(before.bufferView));
  return { name: im.name, sha256: hash(final.view(im.bufferView)) };
});
const om = original.j.meshes.find((m) => m.extras?.targetNames?.includes('EyeClose_L')),
  fm = final.j.meshes.find((m) => m.extras?.targetNames?.includes('EyeClose_L'));
assert.deepEqual(om.extras.targetNames, fm.extras.targetNames);
function residual(g, m, au) {
  const names = m.extras.targetNames,
    p = m.primitives[0],
    v = (s) => g.values(p.targets[names.indexOf(au + '_' + s)].POSITION),
    l = v('L'),
    r = v('R'),
    b = v('B');
  let max = 0;
  for (let i = 0; i < b.length; i += 3)
    max = Math.max(
      max,
      Math.hypot(
        l[i] + r[i] - b[i],
        l[i + 1] + r[i + 1] - b[i + 1],
        l[i + 2] + r[i + 2] - b[i + 2],
      ),
    );
  const pos = g.j.accessors[p.attributes.POSITION];
  return (100 * max) / (pos.max[0] - pos.min[0]);
}
const report = {
  assetSha256: hash(final.bytes),
  assetBytes: final.bytes.length,
  unchangedPositionAccessors: positions,
  unchangedEmbeddedTextures: textures,
  unchangedTargetInventory: fm.extras.targetNames.length,
  au25BilateralResidualPercent: {
    before: residual(original, om, 'AU25'),
    after: residual(final, fm, 'AU25'),
  },
  originalBlendSha256: hash(fs.readFileSync(originalBlend)),
  originalGlbSha256: hash(original.bytes),
  parentEditableBlendSha256: hash(fs.readFileSync(parentBlend)),
  editableBlendSha256: hash(fs.readFileSync(editableBlend)),
};
assert.equal(
  report.originalBlendSha256,
  '88525a053539c4ad26868f0f8d076f9f4dab9d947f61f5c33d39aa5a20550623',
);
assert.equal(
  report.originalGlbSha256,
  '0d5f6e667df482b7fef6697a91a452c354d5e972dbd27ba81debb6551b26cf03',
);
assert.ok(report.au25BilateralResidualPercent.after < 0.0001);
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ ...report, unchangedEmbeddedTextures: textures.length }));
