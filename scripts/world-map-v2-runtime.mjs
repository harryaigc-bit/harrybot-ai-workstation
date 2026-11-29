// Run from repository root with the isolated built preview on 127.0.0.1:5183.
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import { cpus, totalmem, platform, release } from 'node:os';
import assert from 'node:assert/strict';
const out = '.tmp/phase2b/runtime';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath:
    process.env.WMV2_BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-webgl', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));
const current = () =>
  page.waitForFunction(
    () => {
      const s = window.worldMapV2?.state();
      return (
        s?.current &&
        document
          .querySelector('#status')
          .textContent.startsWith(`Draft ${s.target.draftRevision} |`) &&
        document.querySelector('#status').textContent.includes('CURRENT')
      );
    },
    null,
    { timeout: 30000 },
  );
const state = () => page.evaluate(() => window.worldMapV2.state());
const sample = (x = 0, y = 0) => page.evaluate(([x, y]) => window.worldMapV2.sample(x, y), [x, y]);
const clickWorld = async (view, x, y) => {
  let p;
  if (view === 'three')
    p = await page.evaluate(([x, y]) => window.worldMapV2.project(x, y), [x, y]);
  else {
    const r = await page.locator('#two').boundingBox();
    p = { x: r.x + ((x + 32) / 64) * r.width, y: r.y + ((32 - y) / 64) * r.height };
  }
  await page.mouse.click(p.x, p.y);
};
try {
  await page.goto(process.env.WMV2_URL ?? 'http://127.0.0.1:5183/');
  await current();
  for (const fixture of ['flat', 'ridge', 'valley', 'slope', 'boundaries']) {
    await page.selectOption('#fixture', fixture);
    await page.click('#remount');
    await page.locator('dialog [data-choice="DISCARD"]').click();
    await current();
    await page.selectOption('#mode', 'contour');
    await page.screenshot({ path: `${out}/${fixture}-contour-and-3d.png` });
    await page.selectOption('#mode', 'hillshade');
    await page.screenshot({ path: `${out}/${fixture}-hillshade-and-3d.png` });
  }
  await page.selectOption('#fixture', 'flat');
  await page.click('#remount');
  await page.locator('dialog [data-choice="DISCARD"]').click();
  await current();
  await page.selectOption('#interaction', 'Numeric');
  await page.fill('#height', '7');
  await clickWorld('two', 0, 0);
  await current();
  assert.equal((await sample()).elevation, 7);
  let s = await state();
  assert.equal(s.two.draftRevision, s.three.draftRevision);
  await page.fill('#height', '13');
  // A separate flat target avoids pixel rounding around the newly raised sharp spike.
  await clickWorld('three', 8, -8);
  await current();
  assert.equal((await sample(8, -8)).elevation, 13);
  assert.equal((await sample()).elevation, 7);
  await page.click('#undo');
  await current();
  assert.equal((await sample(8, -8)).elevation, 0);
  assert.equal((await sample()).elevation, 7);
  await page.click('#redo');
  await current();
  assert.equal((await sample(8, -8)).elevation, 13);
  assert.equal((await sample()).elevation, 7);
  await page.selectOption('#interaction', 'Edit');
  await page.selectOption('#brush', 'RAISE');
  const before = await state();
  await clickWorld('three', 8, 8);
  await current();
  assert.equal((await state()).session.undoDepth, before.session.undoDepth + 1);
  const rect = await page.locator('#two').boundingBox();
  await page.mouse.move(rect.x + 280, rect.y + 280);
  await page.mouse.down();
  await page.mouse.move(rect.x + 300, rect.y + 280);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.equal((await state()).session.undoDepth, before.session.undoDepth + 1);
  // Switching technical projection mode interrupts the active pointer stroke.
  await page.mouse.move(rect.x + 280, rect.y + 280);
  await page.mouse.down();
  await page.selectOption('#mode', 'contour');
  await page.mouse.up();
  assert.equal((await state()).session.undoDepth, before.session.undoDepth + 1);
  await page.evaluate(() => window.worldMapV2.lose());
  await page.waitForFunction(() => !window.worldMapV2.state().current);
  await page.waitForTimeout(200);
  await page.evaluate(() => window.worldMapV2.restore());
  await current();
  assert.equal((await sample(8, -8)).elevation, 13);
  assert.equal((await sample()).elevation, 7);
  // Measure actual pointerup-to-both-applied convergence, including polling overhead.
  const latencies = [];
  await page.selectOption('#mode', 'hillshade');
  await page.fill('#strength', '0.25');
  for (let i = 0; i < 25; i++) {
    const prior = (await state()).target.draftRevision;
    const start = performance.now();
    await clickWorld(i % 2 ? 'three' : 'two', -12, -12);
    await page.waitForFunction(
      (r) =>
        window.worldMapV2.state().current && window.worldMapV2.state().target.draftRevision > r,
      prior,
    );
    latencies.push(performance.now() - start);
  }
  await page.screenshot({ path: `${out}/edited-converged.png` });
  s = await state();
  const gpu = await page.evaluate(() => {
    const gl = document.querySelector('#three').getContext('webgl2');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unavailable';
  });
  const memory = await page.evaluate(() =>
    performance.memory
      ? {
          usedJSHeapSize: performance.memory.usedJSHeapSize,
          totalJSHeapSize: performance.memory.totalJSHeapSize,
        }
      : null,
  );
  const percentile = (a) => [...a].sort((x, y) => x - y)[Math.ceil(a.length * 0.95) - 1];
  assert.deepEqual(errors, []);
  const report = {
    browser: browser.version(),
    hardware: {
      cpu: cpus()[0]?.model,
      logicalCpus: cpus().length,
      totalmem: totalmem(),
      platform: platform(),
      release: release(),
      gpu,
    },
    fixture:
      '65x65 authoritative samples, 64x64 cells, four partial display tiles across negative/positive axes; 560x560 each view',
    iterations: 25,
    brushToBothPollingP95Ms: percentile(latencies),
    brushToBothPollingMs: latencies,
    internalConvergenceP95Ms: percentile(s.convergence.slice(-25)),
    renderSubmissionP95Ms: percentile(s.frameTimes),
    memory,
    gpuResources: s.gpu,
    finalState: s,
    errors,
    checks: [
      '10 deterministic fixture screenshots',
      '2D numeric -> both views',
      '3D numeric -> both views',
      'undo redo exact',
      '3D brush one undo',
      'Escape cancellation',
      'mode switch cancellation',
      'WebGL loss/recovery',
      '25 alternating 2D/3D brushes',
    ],
    limitations: [
      'Headless Edge; hardware renderer recorded; not Electron full product',
      'render time measures CPU submission, not GPU completion or display vsync',
      'Memory is whole browser page heap snapshot, not retained-memory leak proof',
      'Small fixture, not 3x3 full-tile benchmark; no 100 ms target assertion',
    ],
  };
  await writeFile(`${out}/results.json`, JSON.stringify(report, null, 2));
  await page.evaluate(() => window.worldMapV2.dispose());
  assert.equal((await state()).session.closed, true);
  console.log(
    JSON.stringify(
      { checks: report.checks.length, p95: report.brushToBothPollingP95Ms, errors },
      null,
      2,
    ),
  );
} catch (error) {
  await writeFile(
    `${out}/failure.json`,
    JSON.stringify(
      { state: await state().catch(() => null), errors, error: String(error) },
      null,
      2,
    ),
  );
  await page.screenshot({ path: `${out}/failure.png` });
  throw error;
} finally {
  await browser.close();
}
