import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { cpus, totalmem, release } from 'node:os';
const out = '.tmp/evidence/phase3';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath:
    process.env.WMV2_BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-webgl', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1200, height: 1080 } }),
  errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const state = () => page.evaluate(() => window.worldMapV2.state());
const current = () =>
  page.waitForFunction(() => window.worldMapV2?.state().current, null, { timeout: 120000 });
try {
  await page.goto('http://127.0.0.1:5183');
  await current();
  await page.locator('#terrain-sources summary').click();
  await page.fill('#terrain-sources [data-id="seed"]', 'phase3-seed');
  await page.click('#terrain-sources [data-id="generate"]');
  assert.equal((await state()).terrain.bounds.maxX, 32);
  await page.click('#terrain-sources [data-id="accept"]');
  await current();
  await page.selectOption('#mode', 'contour');
  await page.screenshot({ path: `${out}/generated-contours.png` });
  const before = await state();
  await page.click('#terrain-sources [data-id="expand"]');
  await current();
  assert.equal((await state()).terrain.bounds.maxY, 48);
  await page.click('#undo');
  await current();
  assert.equal((await state()).terrain.bounds.maxY, 32);
  await page.click('#redo');
  await current();
  assert.equal((await state()).terrain.bounds.maxY, 48);
  await page.screenshot({ path: `${out}/expanded-terrain.png` });
  // Selected, explicit large fixture; camera alone cannot change terrain.
  const started = performance.now();
  const generated = await page.evaluate(() => window.worldMapV2.generate(768, 'phase3-3x3'));
  assert.equal(generated.ok, true);
  await current();
  const creationMs = performance.now() - started;
  await page.click('#terrain-sources [data-id="reset"]');
  await page.selectOption('#mode', 'hillshade');
  await page.screenshot({ path: `${out}/three-by-three-tiles.png` });
  const unchanged = (await state()).target.draftRevision;
  await page.selectOption('#interaction', 'Navigate');
  const r = await page.locator('#three').boundingBox();
  await page.mouse.move(r.x + 280, r.y + 280);
  await page.mouse.down();
  await page.mouse.move(r.x + 320, r.y + 300, { steps: 4 });
  await page.mouse.up();
  assert.equal((await state()).target.draftRevision, unchanged);
  await page.selectOption('#interaction', 'Numeric');
  const times = [];
  for (let i = 0; i < 12; i++) {
    const prior = (await state()).target.draftRevision,
      start = performance.now();
    await page.evaluate((i) => window.worldMapV2.numeric({ east: 384, north: 384 }, i + 10), i);
    await page.waitForFunction(
      (rev) =>
        window.worldMapV2.state().current && window.worldMapV2.state().target.draftRevision > rev,
      prior,
      { timeout: 120000 },
    );
    times.push(performance.now() - start);
  }
  const s = await state(),
    heap = await page.evaluate(() =>
      performance.memory
        ? { used: performance.memory.usedJSHeapSize, total: performance.memory.totalJSHeapSize }
        : null,
    );
  const gpu = await page.evaluate(() => {
    const gl = document.querySelector('#three').getContext('webgl2'),
      x = gl.getExtension('WEBGL_debug_renderer_info');
    return x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : null;
  });
  const p95 = (a) => [...a].sort((a, b) => a - b)[Math.ceil(a.length * 0.95) - 1];
  assert.deepEqual(errors, []);
  const report = {
    browser: browser.version(),
    hardware: { cpu: cpus()[0].model, logical: cpus().length, ram: totalmem(), os: release(), gpu },
    fixture:
      '769x769 samples / 768x768 cells / 3x3 full render tiles, 16 authoritative owner pages including outer edges',
    viewport: '1200x1080 DPR1, canvases560x560',
    creationAndBothViewsMs: creationMs,
    edits: 12,
    convergenceP95Ms: p95(times),
    convergenceMs: times,
    renderSubmissionP95Ms: p95(s.frameTimes),
    heap,
    gpuResources: s.gpu,
    draft: s.target,
    two: s.two,
    three: s.three,
    errors,
    limitations: [
      'CPU render submission only, no GPU fence/vsync metric',
      'One bounded fixture, not maximum sparse capacity',
      'Synchronous finite backing store; async disk streaming pending',
      'Independent model mode is preview until semantic-object persistence phase4',
    ],
    beforeGenerationRevision: before.target.draftRevision,
  };
  await writeFile(`${out}/results.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ creationMs, p95: report.convergenceP95Ms, errors }));
} catch (e) {
  await writeFile(
    `${out}/failure.json`,
    JSON.stringify({ error: String(e), errors, state: await state().catch(() => null) }, null, 2),
  );
  await page.screenshot({ path: `${out}/failure.png` });
  throw e;
} finally {
  await browser.close();
}
