import { _electron as electron } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { cpus, totalmem, release } from 'node:os';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { startCpuProfiles } from './world-map-v2-gap-cdp.mjs';
const root = resolve(import.meta.dirname, '..'),
  out = resolve(
    root,
    process.env.WMV2_CPU_PROFILE ? '.tmp/gap/performance-profile' : '.tmp/gap/performance',
  ),
  profile = randomUUID(),
  errors = [];
await mkdir(out, { recursive: true });
let app;
const p95 = (a) => [...a].sort((x, y) => x - y)[Math.ceil(a.length * 0.95) - 1];
try {
  app = await electron.launch({
    executablePath: resolve(root, 'apps/desktop/node_modules/electron/dist/electron.exe'),
    args: [resolve(root, '.tmp/full/standalone/main.cjs')],
    env: { ...process.env, WMV2_PROFILE: profile },
    timeout: 60000,
  });
  const page = await app.firstWindow();
  page.on('pageerror', (e) => errors.push(String(e)));
  const current = () =>
    page.waitForFunction(() => window.worldMapV2?.state().current, null, { timeout: 120000 });
  await current();
  const began = performance.now();
  assert.equal(
    (await page.evaluate(() => window.worldMapV2.generate(768, 'final-three-by-three'))).ok,
    true,
  );
  await current();
  const creationMs = performance.now() - began;
  await page.locator('#terrain-sources summary').click();
  await page.click('#terrain-sources [data-id="reset"]');
  await page.locator('#terrain-sources summary').click();
  assert.equal((await page.evaluate(() => window.worldMapV2.sceneInitialize())).ok, true);
  for (const [kind, x, y] of [
    ['BUILDING', 360, 380],
    ['ROAD', 330, 330],
    ['RIVER', 400, 400],
    ...Array.from({ length: 10 }, (_, i) => ['TREE', 340 + i * 4, 420]),
  ])
    assert.equal(
      (await page.evaluate(([k, x, y]) => window.worldMapV2.sceneCreate(k, x, y), [kind, x, y])).ok,
      true,
    );
  await current();
  await page.selectOption('#interaction', 'Edit');
  await page.fill('#radius', '8');
  await page.fill('#strength', '2');
  await page.evaluate(() => {
    window.__gapPointerMetrics = [];
    for (const id of ['two', 'three']) {
      const canvas = document.getElementById(id),
        began = new Map();
      for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
        canvas.addEventListener(type, (event) => began.set(event, performance.now()), true);
        canvas.addEventListener(type, (event) => {
          const start = began.get(event);
          if (start !== undefined)
            window.__gapPointerMetrics.push({
              view: id,
              type,
              started: start,
              milliseconds: performance.now() - start,
            });
          began.delete(event);
          if (window.__gapPointerMetrics.length > 128) window.__gapPointerMetrics.shift();
        });
      }
    }
  });
  const cpu = process.env.WMV2_CPU_PROFILE ? await startCpuProfiles(page, out) : null;
  const convergence = [],
    stageMetrics = [];
  for (let i = 0; i < 12; i++) {
    const before = await page.evaluate(() => window.worldMapV2.state()),
      revision = before.target.draftRevision,
      view = i % 2 ? 'three' : 'two';
    await page.locator('#' + view).scrollIntoViewIfNeeded();
    const p =
      view === 'three'
        ? await page.evaluate(() => window.worldMapV2.project(384, 384))
        : await page
            .locator('#two')
            .boundingBox()
            .then((r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 }));
    await page.evaluate(() => {
      window.__gapPointerMetrics.length = 0;
    });
    const start = performance.now();
    await page.mouse.click(p.x, p.y);
    await page.waitForFunction(
      (r) =>
        window.worldMapV2.state().current && window.worldMapV2.state().target.draftRevision > r,
      revision,
      { timeout: 120000 },
    );
    convergence.push(performance.now() - start);
    const after = await page.evaluate(() => ({
      state: window.worldMapV2.state(),
      pointers: window.__gapPointerMetrics,
    }));
    const totals = Object.fromEntries(
      ['snapshotMs', 'executionMs', 'workerBuildMs', 'completedTiles', 'staleResults'].map(
        (key) => [key, after.state.metrics[key] - before.metrics[key]],
      ),
    );
    stageMetrics.push({
      iteration: i,
      view,
      protocolInclusiveMs: convergence.at(-1),
      pointerHandlers: after.pointers,
      coordinator: totals,
      jobs: after.state.metrics.recentJobs.filter((job) => job.revision > revision),
      two: after.state.projectionMetrics.two,
      three: after.state.projectionMetrics.three,
      session: after.state.sessionMetrics.slice(before.sessionMetrics.length),
    });
  }
  const cpuProfiles = await cpu?.stop();
  const snapshot = await page.evaluate(() => ({
    state: window.worldMapV2.state(),
    memory: performance.memory
      ? { used: performance.memory.usedJSHeapSize, total: performance.memory.totalJSHeapSize }
      : null,
    dpr: devicePixelRatio,
    viewport: { width: innerWidth, height: innerHeight },
  }));
  const gpu = await page.evaluate(() => {
    const gl = document.querySelector('#three').getContext('webgl2'),
      ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unavailable';
  });
  assert.equal(snapshot.state.scene.objects.length, 19);
  await writeFile(
    resolve(out, 'stage-metrics.json'),
    JSON.stringify(
      { stageMetrics, finalStateBeforeSaveAndRemount: snapshot.state, cpuProfiles },
      null,
      2,
    ),
  );
  const saveStart = performance.now();
  assert.equal(await page.evaluate(() => window.worldMapV2.save()), true);
  const saveMs = performance.now() - saveStart;
  const read = await page.evaluate(async () => {
    const host = window.worldMapV2Storage,
      t = window.worldMapV2.state().session.token;
    await host.connect(t);
    const started = performance.now(),
      snapshot = await host.request({ kind: 'LOAD', sessionEpoch: t.sessionEpoch });
    return {
      milliseconds: performance.now() - started,
      sampleBytes: snapshot.samples.length,
      sceneObjects: snapshot.scene.objects.length,
    };
  });
  await page.screenshot({
    path: resolve(out, 'three-by-three-with-semantic-objects.png'),
    fullPage: true,
  });
  await page.locator('#portability-controls summary').click();
  const exportStart = performance.now();
  await page.click('#portability-controls [data-id="geometry"]');
  await page.waitForFunction(
    () =>
      document
        .querySelector('#portability-controls [data-id="status"]')
        .textContent.startsWith('Verified geometry publication:'),
    null,
    { timeout: 120000 },
  );
  const exportMs = performance.now() - exportStart,
    exportStatus = await page.locator('#portability-controls [data-id="status"]').textContent();
  await page.locator('#portability-controls summary').click();
  const mount = [];
  for (let i = 0; i < 3; i++) {
    const start = performance.now();
    await page.click('#remount');
    if (await page.locator('dialog').count())
      await page.locator('dialog [data-choice="DISCARD"]').click();
    await current();
    mount.push({
      milliseconds: performance.now() - start,
      gpu: await page.evaluate(() => window.worldMapV2.state().gpu),
    });
  }
  await page.evaluate(() => window.worldMapV2.dispose());
  const disposed = await page.evaluate(() => window.worldMapV2.state().session.closed);
  assert.equal(disposed, true);
  assert.deepEqual(errors, []);
  const report = {
    runtime: 'Actual Electron33.4.11, isolated V2 host',
    profile,
    hardware: {
      cpu: cpus()[0].model,
      logicalCpus: cpus().length,
      ramBytes: totalmem(),
      os: release(),
      gpu,
    },
    fixture: {
      cells: 768,
      samples: '769x769 valid authoritative samples',
      renderTiles: 9,
      ownerPages: 16,
      objectCount: snapshot.state.scene.objects.length,
      viewport: snapshot.viewport,
      dpr: snapshot.dpr,
      canvas: '560x560 each',
    },
    creationAndBothViewsMs: creationMs,
    brushSamples: convergence.length,
    alternating2D3DBrushP95Ms: p95(convergence),
    brushMs: convergence,
    stageMetrics,
    cpuProfiles,
    finalMetricsBeforeRemount: {
      coordinator: snapshot.state.metrics,
      views: snapshot.state.projectionMetrics,
      session: snapshot.state.sessionMetrics,
    },
    cpuRenderSubmissionP95Ms: p95(snapshot.state.frameTimes),
    memory: snapshot.memory,
    gpuResources: snapshot.state.gpu,
    saveMs,
    load: read,
    glbExportAndPublicationMs: exportMs,
    exportStatus,
    repeatedRemount: mount,
    disposed,
    errors,
    limitations: [
      'Single machine and single run; 12 brush iterations, no production performance acceptance',
      'Polling+automation wall time includes pointer dispatch and revision polling',
      'CPU renderer submission, not GPU completion/display presentation',
      'Browser heap snapshot, not a process-wide memory/leak proof',
      'Bounded 3x3 fixture; no unlimited paging or 100ms claim',
    ],
  };
  await writeFile(resolve(out, 'results.json'), JSON.stringify(report, null, 2));
  console.log(
    JSON.stringify({
      p95: report.alternating2D3DBrushP95Ms,
      saveMs,
      loadMs: read.milliseconds,
      exportMs,
      objects: report.fixture.objectCount,
      errors,
    }),
  );
} finally {
  if (app?.process().exitCode === null)
    try {
      execFileSync('taskkill', ['/pid', String(app.process().pid), '/t', '/f'], {
        stdio: 'ignore',
      });
    } catch {}
}
