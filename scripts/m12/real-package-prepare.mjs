// Read-only: run the M12 package-import preparation over the five physical M11 packages.
// Run: pnpm --filter @hairuibo/workflow-production exec node --conditions=import --import tsx ../../scripts/m12/real-package-prepare.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { preparePackage } from '../../apps/desktop/src/main/comfyui/comfy-package.ts';

const root = resolve(import.meta.dirname, '../..');
const exportsRoot = resolve(root, '../hairuibo-m11/.tmp/m11/electron-runtime/run-2lzcOR/exports');
const results = [];
for (const name of readdirSync(exportsRoot).sort()) {
  const prepared = await preparePackage(join(exportsRoot, name));
  for (const material of prepared.materials)
    assert.equal(createHash('sha256').update(material.bytes).digest('hex'), material.hashSha256);
  results.push({
    package: name,
    exportId: prepared.exportId,
    mode: prepared.mode,
    units: prepared.units.map((unit) => ({
      order: unit.order,
      generationSegmentId: unit.generationSegmentId,
      nodeCount: unit.nodeIds.length,
      nodeTypes: unit.nodeTypes.length,
      materialBindings: unit.materialBindings,
    })),
    materials: prepared.materials.map(({ path, hashSha256, subfolder, filename }) => ({
      path,
      hashSha256,
      subfolder,
      filename,
    })),
  });
}
assert.equal(results.length, 5);
assert.deepEqual(results.map((item) => item.mode).sort(), ['i2v', 't2v', 't2v', 't2v', 't2v']);
const out = resolve(root, '.tmp/m12/artifacts');
mkdirSync(out, { recursive: true });
writeFileSync(
  join(out, 'a05-real-package-prepare.json'),
  JSON.stringify({ pass: true, results }, null, 2) + '\n',
);
console.log(
  JSON.stringify(
    results.map((item) => ({
      package: item.package,
      mode: item.mode,
      units: item.units.length,
      materials: item.materials.length,
    })),
    null,
    1,
  ),
);
