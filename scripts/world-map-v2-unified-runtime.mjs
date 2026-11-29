import { _electron as electron } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const root = resolve(import.meta.dirname, '..');
const out = resolve(root, '.tmp/unified/runtime');
const profile = randomUUID();
await mkdir(out, { recursive: true });
let app, page;
const checks = [],
  errors = [],
  timings = {};
const check = (name, condition) => {
  assert.ok(condition, name);
  checks.push(name);
  console.log(`PASS ${checks.length}: ${name}`);
};
function terminate() {
  if (app?.process().exitCode === null) {
    try {
      execFileSync('taskkill', ['/pid', String(app.process().pid), '/t', '/f'], {
        stdio: 'ignore',
      });
    } catch {
      /* Already exited. */
    }
  }
}
async function launch() {
  app = await electron.launch({
    executablePath: resolve(root, 'apps/desktop/node_modules/electron/dist/electron.exe'),
    args: [resolve(root, '.tmp/full/standalone/main.cjs')],
    env: { ...process.env, WMV2_PROFILE: profile },
  });
  page = await app.firstWindow();
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.waitForFunction(() => window.worldMapV2?.state().current, null, { timeout: 120000 });
}
async function current() {
  await page.waitForFunction(
    () =>
      window.worldMapV2Unified?.state().current && !window.worldMapV2Unified.state().session.busy,
    null,
    { timeout: 120000 },
  );
}
async function capture(name) {
  await page.locator('#two').scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve(out, `${name}.png`), fullPage: true });
}
async function worldPoint(view, east, north) {
  await page.locator(`#${view}`).scrollIntoViewIfNeeded();
  if (view === 'three') {
    return page.evaluate(
      async ({ east, north }) => {
        const sample = await window.worldMapV2Unified.sample(east, north);
        if (sample.status !== 'VALID') throw new Error('Expected valid authoritative height');
        return window.worldMapV2Unified.project(east, north, sample.elevation);
      },
      { east, north },
    );
  }
  const box = await page.locator('#two').boundingBox();
  const state = await page.evaluate(() => window.worldMapV2Unified.state());
  const bounds = state.bounds,
    c = state.terrain.coordinates;
  return {
    x:
      box.x +
      (((east - c.originEast) / c.spacingEast - bounds.minX) / (bounds.maxX - bounds.minX)) *
        box.width,
    y:
      box.y +
      ((bounds.maxY - (north - c.originNorth) / c.spacingNorth) / (bounds.maxY - bounds.minY)) *
        box.height,
  };
}
async function clickWorld(view, east, north) {
  const point = await worldPoint(view, east, north);
  await page.mouse.click(point.x, point.y);
}
async function sample(east, north) {
  return page.evaluate(({ east, north }) => window.worldMapV2Unified.sample(east, north), {
    east,
    north,
  });
}
async function fingerprint() {
  return page.evaluate(async () => {
    const snapshot = await window.worldMapV2Unified.snapshot();
    const digest = await crypto.subtle.digest('SHA-256', snapshot.samples);
    return {
      terrainHash: Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join(
        '',
      ),
      terrain: snapshot.terrain,
      sparse: snapshot.sparse,
      scene: snapshot.scene,
    };
  });
}
try {
  await launch();
  await page.evaluate(() => {
    const api = window.worldMapV2;
    const generated = api.generate(768, 'unified-world-runtime');
    if (!generated.ok) throw new Error(generated.error.message);
    const initialized = api.sceneInitialize();
    if (!initialized.ok) throw new Error(initialized.error.message);
    for (const [kind, east, north] of [
      ['ROAD', 160, 200],
      ['RIVER', 320, 320],
      ['LAKE', 450, 450],
      ['BUILDING', 240, 240],
      ['TREE', 500, 160],
    ]) {
      const result = api.sceneCreate(kind, east, north);
      if (!result.ok) throw new Error(result.error.message);
    }
    const session = api.direct.scene.session,
      snapshot = session.snapshot();
    const model = snapshot.scene.objects.find((o) => o.kind === 'TREE'),
      versionId = crypto.randomUUID();
    model.geometry = { ...model.geometry, type: 'MODEL', assetVersionId: versionId };
    snapshot.scene.assets = [
      {
        versionId,
        format: 'OBJ',
        bytes: new TextEncoder().encode('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'),
      },
    ];
    const placed = session.restore(session.state().token, snapshot);
    if (!placed.ok) throw new Error(placed.error.message);
    api.visible(null);
  });
  await page.waitForFunction(() => window.worldMapV2.state().current, null, { timeout: 120000 });
  check(
    'Normal scene-bearing map explicitly saved before promotion',
    await page.evaluate(() => window.worldMapV2.save()),
  );
  await page.evaluate(() => window.worldMapV2.numeric({ east: 256, north: 256 }, 42));
  await page.waitForFunction(() => window.worldMapV2.state().current);
  const source = await page.evaluate(() => window.worldMapV2.state());
  const started = performance.now();
  await page.evaluate(() => window.worldMapV2PromoteUnified());
  await current();
  timings.promotionAndVisibleMs = performance.now() - started;
  let state = await page.evaluate(() => window.worldMapV2Unified.state());
  check(
    'Promotion preserves project/map/document and same session/epoch/revision',
    JSON.stringify(state.session.token) === JSON.stringify(source.session.token),
  );
  check(
    'Promotion preserves exact scene IDs, hierarchy and assets',
    JSON.stringify(state.scene) === JSON.stringify(source.scene),
  );
  check(
    'Promotion preserves existing undo and redo depth and saved reference',
    state.session.undoDepth === source.session.undoDepth &&
      state.session.redoDepth === source.session.redoDepth &&
      state.session.savedRevision === 1,
  );
  check('Unsaved terrain survives promotion', (await sample(256, 256)).elevation === 42);
  await page.evaluate(() =>
    window.worldMapV2Unified.viewport({ minX: 0, minY: 0, maxX: 768, maxY: 768 }),
  );
  await current();
  state = await page.evaluate(() => window.worldMapV2Unified.state());
  check(
    'Viewport displays at least nine terrain tiles with semantic contents',
    state.displayedCoverage.length >= 9 && state.scene.objects.length >= 10,
  );
  await capture('promoted-nine-tile-semantic-world');
  const shape = JSON.stringify({
    bounds: state.terrain.bounds,
    revision: state.session.token.expectedRevision,
  });
  await page.evaluate(() =>
    window.worldMapV2Unified.viewport({ minX: 256, minY: 0, maxX: 768, maxY: 512 }),
  );
  await current();
  state = await page.evaluate(() => window.worldMapV2Unified.state());
  check(
    'Camera navigation streams coverage without terrain expansion/revision mutation',
    JSON.stringify({
      bounds: state.terrain.bounds,
      revision: state.session.token.expectedRevision,
    }) === shape,
  );
  await page.evaluate(() =>
    window.worldMapV2Unified.viewport({ minX: 0, minY: 0, maxX: 768, maxY: 768 }),
  );
  await current();
  await page.selectOption('#interaction', 'Numeric');
  await page.fill('#height', '51');
  const before2D = state.session.token.expectedRevision;
  await clickWorld('two', 300, 300);
  await page.waitForFunction(
    (r) =>
      window.worldMapV2Unified.state().current &&
      window.worldMapV2Unified.state().target.draftRevision > r,
    before2D,
    { timeout: 120000 },
  );
  check(
    'Real 2D numeric pointer converges both revisions',
    (await sample(300, 300)).elevation === 51,
  );
  await page.fill('#height', '55');
  const before3D = (await page.evaluate(() => window.worldMapV2Unified.state())).target
    .draftRevision;
  await clickWorld('three', 400, 400);
  await page.waitForFunction(
    (r) =>
      window.worldMapV2Unified.state().current &&
      window.worldMapV2Unified.state().target.draftRevision > r,
    before3D,
    { timeout: 120000 },
  );
  check(
    'Real authoritative 3D ray edits and converges both views',
    (await sample(400, 400)).elevation === 55,
  );
  // Real direct polygon input in paged mode uses the existing direct editor controls.
  await page.locator('#direct-tools').evaluate((el) => {
    el.open = true;
  });
  await page.selectOption('#direct-tools [data-id="tool"]', 'BUILDING');
  await page.click('#direct-tools [data-id="start"]');
  for (const [east, north] of [
    [340, 180],
    [370, 180],
    [370, 210],
    [340, 210],
  ])
    await clickWorld('two', east, north);
  await page.click('#direct-tools [data-id="finish"]');
  await page.evaluate(() => window.worldMapV2Unified.waitForIdle());
  await current();
  state = await page.evaluate(() => window.worldMapV2Unified.state());
  check(
    'Paged direct footprint creates a building with hierarchy',
    state.scene.objects.filter((o) => o.kind === 'BUILDING').length === 2,
  );
  await capture('paged-direct-building-and-both-terrain-views');
  const cancelBefore = await fingerprint();
  await page.selectOption('#direct-tools [data-id="tool"]', 'LAKE');
  await page.click('#direct-tools [data-id="start"]');
  await clickWorld('two', 520, 520);
  await clickWorld('two', 540, 520);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.worldMapV2Unified.waitForIdle());
  check(
    'Escape cancels unfinished paged polygon without business mutation',
    JSON.stringify(await fingerprint()) === JSON.stringify(cancelBefore),
  );
  const roadId = state.scene.objects.find((o) => o.kind === 'ROAD').id;
  await page.selectOption('#direct-tools [data-id="object"]', roadId);
  await page.click('#direct-tools [data-id="choose"]');
  await page.fill('#direct-tools [data-id="width"]', '6');
  await page.click('#direct-tools [data-id="properties"]');
  await page.evaluate(() => window.worldMapV2Unified.waitForIdle());
  await current();
  state = await page.evaluate(() => window.worldMapV2Unified.state());
  check(
    'Existing road remains directly editable with stable ID in paged mode',
    state.scene.objects.find((o) => o.id === roadId).geometry.width === 6,
  );
  const beforeGrading = await fingerprint();
  await page.selectOption('#direct-tools [data-id="construction"]', 'GRADE');
  await page.click('#direct-tools [data-id="construct"]');
  await page.evaluate(() => window.worldMapV2Unified.waitForIdle());
  await current();
  const graded = await fingerprint();
  check(
    'Paged road grading updates scene and terrain as one action',
    graded.terrainHash !== beforeGrading.terrainHash &&
      graded.scene.objects.find((o) => o.id === roadId).anchor === 'FIXED_WORLD',
  );
  await page.evaluate(() => window.worldMapV2Unified.history(true));
  await current();
  check(
    'Combined grading undo restores exact terrain and scene',
    JSON.stringify(await fingerprint()) === JSON.stringify(beforeGrading),
  );
  await page.evaluate(() => window.worldMapV2Unified.history(false));
  await current();
  check(
    'Combined grading redo restores exact terrain and scene',
    JSON.stringify(await fingerprint()) === JSON.stringify(graded),
  );
  const beforeExpand = await fingerprint();
  const expanded = await page.evaluate(() =>
    window.worldMapV2Unified.expand({ minX: 0, minY: 0, maxX: 1536, maxY: 1024 }),
  );
  check('Explicit larger paged world expansion is validated', expanded.ok);
  await current();
  state = await page.evaluate(() => window.worldMapV2Unified.state());
  check(
    'Larger world exceeds dense guard and keeps semantic structure',
    state.terrain.sampleCount === 1537 * 1025 &&
      JSON.stringify(state.scene) === JSON.stringify(beforeExpand.scene),
  );
  await page.evaluate(() =>
    window.worldMapV2Unified.viewport({ minX: 768, minY: 256, maxX: 1536, maxY: 1024 }),
  );
  await current();
  await capture('larger-world-multi-region-streaming');
  const commandStart = performance.now();
  const brushResult = await page.evaluate(() =>
    window.worldMapV2Unified.brush([{ east: 1024, north: 512 }], {
      kind: 'RAISE',
      radius: 8,
      strength: 4,
      height: 0,
    }),
  );
  check('Four-owner brush in previously unloaded region commits', brushResult.ok);
  await current();
  timings.largeBrushToBothMs = performance.now() - commandStart;
  await page.evaluate(() => window.worldMapV2Unified.release());
  check(
    'Undo survives page eviction',
    (await page.evaluate(() => window.worldMapV2Unified.history(true))).ok,
  );
  check(
    'Redo survives page eviction',
    (await page.evaluate(() => window.worldMapV2Unified.history(false))).ok,
  );
  await current();
  await page.evaluate(() => window.worldMapV2Unified.history(true));
  await page.evaluate(() => window.worldMapV2Unified.history(true));
  await current();
  check(
    'Structural shrink undo restores exact pre-expansion world',
    JSON.stringify(await fingerprint()) === JSON.stringify(beforeExpand),
  );
  await page.evaluate(() => window.worldMapV2Unified.history(false));
  await current();
  await page.evaluate(() =>
    window.worldMapV2Unified.viewport({ minX: 0, minY: 0, maxX: 768, maxY: 768 }),
  );
  await current();
  const exact = await fingerprint();
  const saveStart = performance.now();
  const savedRevision = await page.evaluate(() => window.worldMapV2Unified.save());
  timings.largeSaveMs = performance.now() - saveStart;
  check('Explicit complete paged Save appends immutable revision', savedRevision === 2);
  const scope = await page.evaluate(() => window.worldMapV2Unified.scope());
  await page.evaluate(() => window.worldMapV2Unified.numeric({ east: 600, north: 600 }, 99));
  await page.evaluate(() => window.worldMapV2Unified.flush());
  const unsaved = await fingerprint();
  await capture('larger-paged-semantic-draft-before-restart');
  terminate();
  await launch();
  const reopenStart = performance.now();
  const resuming = page.evaluate(() => window.worldMapV2ResumeUnified());
  await page.locator('dialog [data-choice="DISCARD"]').click();
  await resuming;
  await current();
  timings.restartRecoveryAndViewsMs = performance.now() - reopenStart;
  check(
    'Process restart recovers exact unsaved terrain and scene identities',
    JSON.stringify(await fingerprint()) === JSON.stringify(unsaved),
  );
  const loaded = await page.evaluate(() => window.worldMapV2Unified.loadSaved(2));
  check(
    'Saved scene and asset identities remain separate from temporary draft',
    JSON.stringify(loaded.scene) === JSON.stringify(exact.scene),
  );
  check(
    'Full historical restoration commits into current draft',
    (await page.evaluate(() => window.worldMapV2Unified.restoreHistory(2))).ok,
  );
  await current();
  check(
    'Complete historical terrain and scene exactly restored',
    JSON.stringify(await fingerprint()) === JSON.stringify(exact),
  );
  const staleToken = await page.evaluate(() => window.worldMapV2Unified.session.token());
  check(
    'Restart preserves exact model AssetVersion identity and bytes',
    loaded.scene.assets.length === 1 &&
      JSON.stringify(loaded.scene.assets) === JSON.stringify(exact.scene.assets),
  );
  const cleaned = await page.evaluate(() => window.worldMapV2Unified.cleanupTemporary());
  check(
    'Explicit temporary GC preserves saved historical document',
    Number.isInteger(cleaned.removedPages) &&
      JSON.stringify(await fingerprint()) === JSON.stringify(exact),
  );
  check(
    'Recovered same logical scope',
    staleToken.documentId === scope.documentId && staleToken.sessionEpoch === scope.sessionEpoch,
  );
  await capture('reopened-complete-saved-world');
  await page.evaluate(() => window.worldMapV2Unified.lose());
  await page.waitForTimeout(100);
  await page.evaluate(() => window.worldMapV2Unified.restoreContext());
  await current();
  check(
    'WebGL loss/recovery preserves complete document',
    JSON.stringify(await fingerprint()) === JSON.stringify(exact),
  );
  const final = await page.evaluate(() => window.worldMapV2Unified.state());
  check('Bounded resident page count', final.session.residentPages <= 8);
  check('No renderer exceptions', errors.length === 0);
  await writeFile(
    resolve(out, 'results.json'),
    JSON.stringify(
      { runtime: 'Actual isolated Electron', profile, checks, errors, timings, final },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ passed: checks.length, errors, timings, out }, null, 2));
} catch (error) {
  if (page && !page.isClosed()) {
    await page.screenshot({ path: resolve(out, 'failure.png'), fullPage: true }).catch(() => {});
    await writeFile(
      resolve(out, 'failure-state.json'),
      JSON.stringify(
        await page
          .evaluate(() => ({
            unified: window.worldMapV2Unified?.state(),
            normal: window.worldMapV2?.state(),
          }))
          .catch(() => null),
        null,
        2,
      ),
    );
  }
  await writeFile(
    resolve(out, 'failure.json'),
    JSON.stringify({ error: String(error), checks, errors }, null, 2),
  );
  throw error;
} finally {
  terminate();
}
