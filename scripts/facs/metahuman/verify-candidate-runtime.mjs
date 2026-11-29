/** Run the existing actual-GLB runtime suite against candidate bytes, then remove the temporary test. */
import { readFileSync, writeFileSync, unlinkSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join, sep } from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const desktop = join(root, 'apps/desktop');
const candidate = resolve(process.argv[2] || '');
assert.ok(
  candidate.startsWith(resolve('D:/hairuibo-3d-assets/facs-head/metahuman-multiview') + sep),
);
assert.ok(existsSync(candidate), 'Candidate missing');
const source = join(desktop, 'src/renderer/facs/facs-runtime-controller.test.ts');
const temporary = join(dirname(source), `candidate-verify-${process.pid}-${Date.now()}.test.ts`);
assert.ok(!existsSync(temporary));
let content = readFileSync(source, 'utf8');
const needle = 'model = await loadPreviewModel(response);';
assert.equal(content.split(needle).length, 2, 'Expected one model load boundary');
content =
  "import { readFileSync } from 'node:fs';\n" +
  content.replace(
    needle,
    `const candidate = readFileSync(${JSON.stringify(candidate)});\n  model = await loadPreviewModel({ ...response, bytes: candidate.buffer.slice(candidate.byteOffset, candidate.byteOffset + candidate.byteLength) as ArrayBuffer });`,
  );
const require = createRequire(join(desktop, 'package.json'));
const vitest = join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs');
try {
  writeFileSync(temporary, content, { flag: 'wx' });
  const result = spawnSync(process.execPath, [vitest, 'run', temporary], {
    cwd: desktop,
    env: process.env,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  process.stdout.write(result.stdout || '');
  process.stderr.write(result.stderr || '');
  process.exitCode = result.status ?? 1;
} finally {
  if (existsSync(temporary)) unlinkSync(temporary);
}
