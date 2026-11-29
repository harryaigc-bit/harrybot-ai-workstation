// TEST_ONLY: build an isolated entry, then exercise actual Electron + GPU + mouse.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { build } from 'vite';
import { _electron } from 'playwright-core';
import { runModelSmoke } from './model-smoke.mjs';
import { runTerrainSmoke } from './terrain-smoke.mjs';
import { runPngPlacementSmoke } from './png-placement-smoke.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const output = path.resolve(
  here,
  '../../../../.tmp/3d-worldmap/wm-r02b-2b-production-binding/renderer-regression',
);
await mkdir(path.join(output, 'logs'), { recursive: true });
await build({
  configFile: false,
  root: here,
  base: './',
  esbuild: { jsx: 'automatic' },
  build: { outDir: path.join(output, 'harness'), emptyOutDir: true },
});
if (process.argv.includes('--build-only')) process.exit(0);
const require = createRequire(import.meta.url);
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const electron = await _electron.launch({
  executablePath: require('electron'),
  args: [path.join(here, 'electron.cjs')],
  env,
});
const results = [];
const errors = [];
const record = (name, evidence) => {
  results.push({ name, status: 'PASS', evidence });
  console.log('PASS', name);
};
try {
  console.log('Electron launched');
  const page = await electron.firstWindow();
  page.setDefaultTimeout(15000);
  console.log('Window loaded', await page.title());
  page.on('pageerror', (error) => errors.push(error.message));
  await page.waitForFunction(() => window.wmR01TestOnly?.diagnostics()?.frames > 3);
  const diagnostic = () => page.evaluate(() => window.wmR01TestOnly.diagnostics());
  const camera = () => page.evaluate(() => window.wmR01TestOnly.camera());
  const initial = await camera();
  const gpu = await page.evaluate(() => {
    const gl = document.querySelector('canvas').getContext('webgl2');
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      webgl2: gl instanceof WebGL2RenderingContext,
      version: gl.getParameter(gl.VERSION),
      renderer: debug
        ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
        : gl.getParameter(gl.RENDERER),
    };
  });
  assert.equal(gpu.webgl2, true);
  const screenshot = path.join(output, 'electron-initial.png');
  await page.screenshot({ path: screenshot });
  const pixels = await electron.evaluate(({ nativeImage }, filename) => {
    const image = nativeImage.createFromPath(filename);
    const bitmap = image.toBitmap();
    let blue = 0;
    let orange = 0;
    for (let i = 0; i < bitmap.length; i += 4) {
      const [b, g, r] = bitmap.subarray(i, i + 3);
      if (b > r * 1.4 && b > 100 && g > 80) blue++;
      if (r > b * 2 && r > 140 && g > 60) orange++;
    }
    return { blue, orange, size: image.getSize() };
  }, screenshot);
  assert.ok(pixels.blue > 300 && pixels.orange > 300, JSON.stringify(pixels));
  record('Actual WebGL2 drawing: visible blue cube and orange sphere', {
    gpu,
    pixels,
    diagnostics: await diagnostic(),
  });
  await page.mouse.move(500, 380);
  await page.mouse.down();
  await page.mouse.move(650, 430, { steps: 12 });
  await page.mouse.up();
  const orbit = await camera();
  assert.notDeepEqual(orbit.position, initial.position);
  record('Mouse orbit', orbit);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(560, 380, { steps: 10 });
  await page.mouse.up({ button: 'right' });
  const pan = await camera();
  assert.notDeepEqual(pan.target, orbit.target);
  record('Mouse pan', pan);
  const distance = (value) => Math.hypot(...value.position.map((v, i) => v - value.target[i]));
  await page.mouse.wheel(0, -240);
  await page.waitForFunction((before) => {
    const c = window.wmR01TestOnly.camera();
    return Math.hypot(...c.position.map((v, i) => v - c.target[i])) < before;
  }, distance(pan));
  record('Mouse zoom', await camera());
  await page.click('#reset');
  const reset = await camera();
  assert.ok(reset.position.every((v, i) => Math.abs(v - initial.position[i]) < 1e-8));
  record('Reset', reset);
  await electron.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(920, 680),
  );
  await page.waitForFunction(() => window.wmR01TestOnly.diagnostics().size.width === 920);
  record('Resize', await diagnostic());
  await page.click('#pause');
  const paused = await diagnostic();
  await page.waitForTimeout(100);
  assert.equal((await diagnostic()).frames, paused.frames);
  assert.equal(paused.pendingFrame, false);
  await page.click('#resume');
  await page.waitForFunction((n) => window.wmR01TestOnly.diagnostics().frames > n, paused.frames);
  record('Pause/resume', await diagnostic());
  await page.evaluate(() => window.wmR01TestOnly.lose());
  await page.waitForFunction(() => window.wmR01TestOnly.diagnostics().state === 'context-lost');
  assert.equal((await diagnostic()).pendingFrame, false);
  await page.evaluate(() => window.wmR01TestOnly.restore());
  await page.waitForFunction(() => window.wmR01TestOnly.diagnostics().state === 'running');
  await page.screenshot({ path: path.join(output, 'electron-restored.png') });
  record('Real context loss/restore', await diagnostic());
  const memories = [];
  for (let i = 0; i < 5; i++) {
    await page.click('#unmount');
    assert.equal(await page.locator('canvas').count(), 0);
    await page.click('#mount');
    await page.waitForFunction(() => window.wmR01TestOnly.diagnostics()?.frames > 2);
    memories.push((await diagnostic()).resources);
  }
  assert.ok(memories.every((value) => JSON.stringify(value) === JSON.stringify(memories[0])));
  await page.click('#unmount');
  const retired = await page.evaluate(() => window.wmR01TestOnly.retired());
  assert.ok(
    retired.every(
      (value) =>
        value.state === 'destroyed' &&
        !value.pendingFrame &&
        value.resources.geometries === 0 &&
        value.resources.textures === 0,
    ),
  );
  await page.waitForTimeout(100);
  assert.deepEqual(await page.evaluate(() => window.wmR01TestOnly.retired()), retired);
  record('React repeated mount/unmount and disposal', { memories, retired });
  assert.deepEqual(errors, []);
  record('No uncaught page errors', errors);
  await runModelSmoke({ page, electron, output, record });
  await runTerrainSmoke({ page, electron, output, record });
  await runPngPlacementSmoke({ page, electron, output, record });
  assert.deepEqual(errors, []);
  const versions = await electron.evaluate(() => process.versions);
  await writeFile(
    path.join(output, 'logs/electron-smoke.json'),
    JSON.stringify({ passed: results.length, failed: 0, skipped: 0, versions, results }, null, 2),
  );
  console.log(JSON.stringify({ passed: results.length, failed: 0, skipped: 0 }));
} catch (error) {
  await writeFile(
    path.join(output, 'logs/electron-smoke-failure.json'),
    JSON.stringify({ results, errors, failure: String(error) }, null, 2),
  );
  throw error;
} finally {
  await electron.close();
}
