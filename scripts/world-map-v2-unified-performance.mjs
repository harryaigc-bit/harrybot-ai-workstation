import { _electron as electron } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { cpus, totalmem, release } from 'node:os';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
const root = resolve(import.meta.dirname, '..'),
  out = resolve(root, '.tmp/unified/paged-performance');
await mkdir(out, { recursive: true });
const profile = randomUUID(),
  errors = [],
  samples = [],
  stages = [];
let app;
const p95 = (values) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];
try {
  app = await electron.launch({
    executablePath: resolve(root, 'apps/desktop/node_modules/electron/dist/electron.exe'),
    args: [resolve(root, '.tmp/full/standalone/main.cjs')],
    env: { ...process.env, WMV2_PROFILE: profile },
  });
  const page = await app.firstWindow();
  page.on('pageerror', (e) => errors.push(String(e)));
  const current = () =>
    page.waitForFunction(() => window.worldMapV2?.state().current, null, { timeout: 120000 });
  await current();
  await page.evaluate(() => {
    const api = window.worldMapV2;
    const result = api.generate(768, 'final-three-by-three');
    if (!result.ok) throw new Error(result.error.message);
    api.sceneInitialize();
    for (const [kind, x, y] of [
      ['BUILDING', 360, 380],
      ['ROAD', 330, 330],
      ['RIVER', 400, 400],
      ...Array.from({ length: 10 }, (_, i) => ['TREE', 340 + i * 4, 420]),
    ]) {
      const created = api.sceneCreate(kind, x, y);
      if (!created.ok) throw new Error(created.error.message);
    }
  });
  await current();
  const start = performance.now();
  await page.evaluate(() => window.worldMapV2PromoteUnified());
  await current();
  assert.equal(
    (
      await page.evaluate(() =>
        window.worldMapV2Unified.expand({ minX: 0, minY: 0, maxX: 1536, maxY: 1024 }),
      )
    ).ok,
    true,
  );
  await page.evaluate(() =>
    window.worldMapV2Unified.viewport({ minX: 0, minY: 0, maxX: 768, maxY: 768 }),
  );
  await current();
  const creationMs = performance.now() - start;
  await page.selectOption('#interaction', 'Edit');
  await page.fill('#radius', '8');
  await page.fill('#strength', '2');
  for (let i = 0; i < 12; i++) {
    const before = await page.evaluate(() => window.worldMapV2Unified.state()),
      view = i % 2 ? 'three' : 'two';
    await page.locator('#' + view).scrollIntoViewIfNeeded();
    const point =
      view === 'three'
        ? await page.evaluate(async () => {
            const h = await window.worldMapV2Unified.sample(384, 384);
            if (h.status !== 'VALID') throw new Error('MISSING_SAMPLE');
            return window.worldMapV2Unified.project(384, 384, h.elevation);
          })
        : await page
            .locator('#two')
            .boundingBox()
            .then((r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 }));
    const began = performance.now();
    await page.mouse.click(point.x, point.y);
    await page.waitForFunction(
      (r) =>
        window.worldMapV2Unified.state().current &&
        window.worldMapV2Unified.state().target.draftRevision > r,
      before.target.draftRevision,
      { timeout: 120000 },
    );
    samples.push(performance.now() - began);
    const after = await page.evaluate(() => window.worldMapV2Unified.state());
    stages.push({
      iteration: i,
      view,
      protocolInclusiveMs: samples.at(-1),
      jobs: after.recentJobs.filter((j) => j.revision > before.target.draftRevision),
      session: after.sessionMetrics.slice(before.sessionMetrics.length),
      two: after.projectionMetrics.two,
      three: after.projectionMetrics.three,
      pages: {
        loads: after.session.loads - before.session.loads,
        evictions: after.session.evictions - before.session.evictions,
        resident: after.session.residentPages,
        backing: after.session.backingPages,
      },
    });
  }
  const sampled = await page.evaluate(() => ({
    state: window.worldMapV2Unified.state(),
    memory: performance.memory
      ? { used: performance.memory.usedJSHeapSize, total: performance.memory.totalJSHeapSize }
      : null,
    viewport: { width: innerWidth, height: innerHeight },
    dpr: devicePixelRatio,
  }));
  assert.equal(sampled.state.scene.objects.length, 19);
  assert.equal(sampled.state.terrain.sampleCount, 1537 * 1025);
  assert.ok(
    sampled.state.displayedCoverage.length >= 9 && sampled.state.displayedCoverage.length <= 16,
  );
  assert.ok(sampled.state.session.residentPages <= 8);
  const saveStart = performance.now();
  const saved = await page.evaluate(() => window.worldMapV2Unified.save());
  const saveMs = performance.now() - saveStart;
  assert.equal(saved, 1);
  const load = await page.evaluate(async () => {
    const host = window.worldMapV2Storage,
      t = window.worldMapV2Unified.session.token();
    await host.connect(t);
    const began = performance.now(),
      snapshot = await host.request({ kind: 'LOAD', sessionEpoch: t.sessionEpoch });
    return {
      milliseconds: performance.now() - began,
      bytes: snapshot.samples.length,
      objects: snapshot.scene.objects.length,
    };
  });
  await page.screenshot({
    path: resolve(out, 'larger-paged-world-viewport-and-19-objects.png'),
    fullPage: true,
  });
  const gpu = await page.evaluate(() => {
    const gl = document.querySelector('#three').getContext('webgl2'),
      ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unavailable';
  });
  const mounts = [];
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => window.worldMapV2Unified.flush());
    const needsDecision = await page.evaluate(() => window.worldMapV2Unified.state().session.dirty);
    const began = performance.now();
    const resume = page.evaluate(() => window.worldMapV2ResumeUnified());
    if (needsDecision) await page.click('dialog [data-choice="DISCARD"]');
    await resume;
    await current();
    mounts.push({
      milliseconds: performance.now() - began,
      gpu: await page.evaluate(() => window.worldMapV2Unified.state().gpu),
    });
  }
  await page.evaluate(() => window.worldMapV2Unified.dispose());
  assert.deepEqual(errors, []);
  const result = {
    runtime: 'Actual isolated Electron33.4.11',
    profile,
    hardware: {
      cpu: cpus()[0].model,
      logicalCpus: cpus().length,
      ramBytes: totalmem(),
      os: release(),
      gpu,
    },
    fixture: {
      cells: '1536x1024',
      samples: '1537x1025',
      visibleTiles: sampled.state.displayedCoverage.length,
      twoDimensionalViewportTiles: 9,
      semanticObjects: 19,
      canvases: 'two 560x560',
      ...sampled.viewport,
      dpr: sampled.dpr,
    },
    creationAndViewsMs: creationMs,
    p95Ms: p95(samples),
    brushMs: samples,
    stages,
    saveMs,
    load,
    memory: sampled.memory,
    cpuSubmissionP95Ms: p95(sampled.state.frameTimes),
    finalState: sampled.state,
    repeatedMount: mounts,
    errors,
    limitations: [
      '12 alternating real-pointer samples retained; same wall-clock/poll definition as earlier fixture',
      'Larger world is a separate benchmark, not a replacement for the same 768-cell before/after comparison',
      'CPU submission and sampled JS heap; GPU presentation and peak total process memory not measured',
    ],
  };
  await writeFile(resolve(out, 'results.json'), JSON.stringify(result, null, 2));
  console.log(
    JSON.stringify({ p95Ms: result.p95Ms, saveMs, load, memory: result.memory, out }, null, 2),
  );
} catch (error) {
  await writeFile(
    resolve(out, 'failure.json'),
    JSON.stringify({ error: String(error), errors, samples, stages }, null, 2),
  );
  throw error;
} finally {
  if (app?.process().exitCode === null)
    try {
      execFileSync('taskkill', ['/pid', String(app.process().pid), '/t', '/f'], {
        stdio: 'ignore',
      });
    } catch {
      /* Exited. */
    }
}
