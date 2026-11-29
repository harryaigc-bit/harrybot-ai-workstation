// CR-06c real-application Electron E2E for the PUBLIC read-only 3D preview (TEST_ONLY driver).
//
// Runs the ACTUAL built app: Main (dist/main), registered IPC handlers, Preload, the real React
// App + WorldMapPage from dist/renderer, a real project database and the official services.
// It does NOT load production.html and never injects a prepared TerrainHeightGrid.
//
// What is instrumented (and therefore NOT user-interface navigation), recorded in the result:
//  * native dialogs are answered by the driver (dialog.showOpenDialog override in Main);
//  * test data is created by calling the real Preload API with page.evaluate (projects, asset
//    import, terrain bind / placement / normalize with SamplingRecipe, a place in another
//    project) -- the same official services the UI would use, but the app has no UI for these;
//  * project close / reopen / switch are issued through the real Preload API (the 2D page has
//    no such controls);
//  * Main handlers are wrapped (call counters; a hold on the version-bytes read; an injectable
//    failure of get-current-context). The wrapped handlers still call the originals;
//  * WebGL context loss is forced with the real WEBGL_lose_context extension;
//  * the window size is set through Main (BrowserWindow.setSize).
// Everything else is real UI: clicking the nav item, choosing the map, the mode tabs, the
// version selector, the toolbar and strip buttons, the "Open" button of the project gate, real
// mouse wheel input over the canvas.
//
// No developer flag exists or is set: whether the 3D switch is offered depends only on what the real Main
// process answers for capabilities.view3d. --expect says which answer this run is built for:
//   --expect READY           the full 3D flow (Main built with view3d READY)
//   --expect NOT_IMPLEMENTED the switch must be absent, no chunk requested, no canvas created
// Usage: node cr06c-app-e2e.mjs [--expect READY|NOT_IMPLEMENTED] [--dev-server-url URL]
import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { _electron } from 'playwright-core';

const PHASE = 'cr06c-complete';
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../..');
const desktop = join(root, 'apps/desktop');
const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const EXPECT = opt('--expect', 'READY');
assert.ok(
  ['READY', 'NOT_IMPLEMENTED'].includes(EXPECT),
  '--expect must be READY or NOT_IMPLEMENTED',
);
assert.equal(process.env.VITE_HAIRUIBO_WM3D_PREVIEW, undefined, 'no developer flag may be set');
const devServerUrl = opt('--dev-server-url', '');
const output = join(root, '.tmp', PHASE, `e2e-${devServerUrl ? 'dev' : 'prod'}-${EXPECT}`);
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
const run = mkdtempSync(join(root, '.tmp', PHASE, 'run-'));
const userData = join(run, 'user-data');
const parent = join(run, 'projects');
mkdirSync(userData);
mkdirSync(parent);
const req = createRequire(join(desktop, 'package.json'));

if (!devServerUrl) {
  // The packaged app loads dist/renderer. Stage the requested production renderer there.
  const built = join(root, '.tmp', PHASE, 'builds', 'default');
  assert.ok(existsSync(join(built, 'index.html')), `missing build ${built}`);
  rmSync(join(desktop, 'dist/renderer'), { recursive: true, force: true });
  cpSync(built, join(desktop, 'dist/renderer'), { recursive: true });
}

const result = {
  expect: EXPECT,
  devServerUrl,
  status: 'RUNNING',
  steps: [],
  instrumentation: [],
  console: [],
  pageErrors: [],
  requests: [],
};
const record = (name, evidence = {}) => {
  result.steps.push({ name, status: 'PASS', evidence });
  console.log('PASS', name);
};
const note = (what) => result.instrumentation.push(what);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const env = {
  ...process.env,
  CR06C_USER_DATA: userData,
  HAIRUIBO_ELECTRON_DEV_SERVER_URL: devServerUrl,
};
delete env.ELECTRON_RUN_AS_NODE;
delete env.VITE_HAIRUIBO_WM3D_PREVIEW;
let app;
let page;
try {
  app = await _electron.launch({
    executablePath: req('electron'),
    args: [join(here, 'cr06c-electron.cjs')],
    env,
  });
  result.stderr = [];
  app.process().stderr.on('data', (c) => result.stderr.push(String(c)));
  await app.firstWindow();
  const until = Date.now() + 30000;
  const isApp = (w) =>
    devServerUrl
      ? w.url().startsWith(devServerUrl) && !/overlay/.test(w.url())
      : /\/renderer\/index\.html(?:$|[?#])/.test(w.url());
  while (!(page = app.windows().find(isApp))) {
    if (Date.now() > until) throw new Error('application window missing');
    await sleep(100);
  }
  // CSP violations, WebGL contexts and every request, from the very first document on.
  await app.context().addInitScript(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) =>
      window.__csp.push({
        directive: e.violatedDirective,
        blocked: e.blockedURI,
        sample: e.sample,
      }),
    );
    // CR-08 follow-up. A wheel that reaches the bubble phase of window was NOT held back by the preview's input guard
    // (the guard stops it at the capture phase of the canvas host). Every wheel this driver sends has deltaY -500, so
    // any other wheel is input that did not come from the driver (a physical device over the visible window).
    window.__wheelThrough = 0;
    window.__externalInput = [];
    window.addEventListener('wheel', () => window.__wheelThrough++, false);
    window.addEventListener(
      'wheel',
      (e) => {
        if (e.isTrusted && Math.abs(e.deltaY) !== 500)
          window.__externalInput.push({
            t: Math.round(performance.now()),
            deltaY: e.deltaY,
            screenX: e.screenX,
            screenY: e.screenY,
          });
      },
      true,
    );
    window.__gl = { created: 0 };
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      const first = !this.__seen;
      this.__seen = true;
      if (first && (type === 'webgl2' || type === 'webgl')) window.__gl.created++;
      return original.call(this, type, ...rest);
    };
  });
  page.on('console', (m) => result.console.push({ type: m.type(), text: m.text() }));
  page.on('pageerror', (e) => result.pageErrors.push(e.message));
  page.on('request', (r) => result.requests.push({ t: Date.now(), url: r.url() }));
  page.setDefaultTimeout(30000);
  await page.reload();
  await page.waitForFunction(() => typeof window.hairuiboAPI?.readAssetVersionBytes === 'function');

  const call = (method, arg) =>
    page.evaluate(
      async ({ method, arg }) => window.hairuiboAPI[method](...(arg === undefined ? [] : [arg])),
      { method, arg },
    );
  const choose = (file) =>
    app.evaluate(({ dialog }, f) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] });
    }, file);
  note('native open dialogs answered by the driver (dialog.showOpenDialog override in Main)');
  const q = (id) => page.locator(`[data-testid="${id}"]`);
  const canvases = () => page.evaluate(() => document.querySelectorAll('canvas').length);
  const glState = () =>
    page.evaluate(() => ({
      canvases: document.querySelectorAll('canvas').length,
      created: window.__gl.created,
    }));
  const csp = () => page.evaluate(() => window.__csp);
  const bodyText = () => page.evaluate(() => document.body.innerText);
  const focusEvent = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));

  // ---- Main-side analysis helpers (pixel statistics + sha256 of the canvas screenshot) -------
  const stats = (file) =>
    app.evaluate(({ nativeImage }, f) => {
      const { createHash } = process.getBuiltinModule('node:crypto');
      const image = nativeImage.createFromPath(f);
      const { width, height } = image.getSize();
      const bitmap = image.toBitmap();
      let content = 0,
        green = 0;
      let minX = width,
        minY = height,
        maxX = -1,
        maxY = -1;
      const shades = new Set();
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4;
          const b = bitmap[i],
            g = bitmap[i + 1],
            r = bitmap[i + 2];
          if (Math.abs(r - 17) + Math.abs(g - 28) + Math.abs(b - 42) > 30) {
            content++;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            if (g > 60 && g > r * 1.12 && g > b * 1.08) {
              green++;
              shades.add(g);
            }
          }
        }
      return {
        width,
        height,
        content,
        green,
        shades: shades.size,
        bbox: [minX, minY, maxX, maxY],
        sha: createHash('sha256').update(bitmap).digest('hex'),
      };
    }, file);
  let shotNo = 0;
  const canvasShot = async (name) => {
    const file = join(output, `${String(++shotNo).padStart(2, '0')}-${name}.png`);
    await page.locator('canvas').first().screenshot({ path: file });
    return { file, ...(await stats(file)) };
  };
  /**
   * Number of pixels that differ between two screenshots by more than `tolerance` in any channel (and the largest
   * difference). Two screenshots of the SAME camera are not always bit-identical: CR-08 measured one pixel off by one
   * colour level (1 of 1,261,536) between two captures of an unchanged view. A zoom changes tens of thousands.
   */
  const pictureDiff = (fileA, fileB, tolerance = 2) =>
    app.evaluate(
      ({ nativeImage }, a) => {
        const A = nativeImage.createFromPath(a.fileA);
        const B = nativeImage.createFromPath(a.fileB);
        const sa = A.getSize();
        const sb = B.getSize();
        if (sa.width !== sb.width || sa.height !== sb.height)
          return { changed: Infinity, max: 255, sizeA: sa, sizeB: sb };
        const pa = A.toBitmap();
        const pb = B.toBitmap();
        let changed = 0;
        let max = 0;
        for (let i = 0; i < pa.length; i += 4) {
          const d = Math.max(
            Math.abs(pa[i] - pb[i]),
            Math.abs(pa[i + 1] - pb[i + 1]),
            Math.abs(pa[i + 2] - pb[i + 2]),
          );
          if (d > max) max = d;
          if (d > a.tolerance) changed++;
        }
        return { changed, max };
      },
      { fileA, fileB, tolerance },
    );
  const pageShot = (name) =>
    page.screenshot({
      path: join(output, `${String(++shotNo).padStart(2, '0')}-${name}-page.png`),
    });
  const rendered = async (name, min = 3000) => {
    let last;
    for (let i = 0; i < 60; i++) {
      last = await canvasShot(name);
      if (last.content > min) return last;
      await sleep(250);
    }
    throw new Error(`canvas never rendered content: ${JSON.stringify(last)}`);
  };
  const displayed = async (label) => {
    await page.waitForFunction(
      (l) => document.querySelector('[data-testid="wm3d-displayed"]')?.textContent === l,
      label,
      { timeout: 30000 },
    );
  };
  const gone = (id, timeout = 20000) =>
    page.waitForFunction((t) => !document.querySelector(`[data-testid="${t}"]`), id, { timeout });
  const bannerText = () => q('wm3d-banner-text').innerText();
  const waitBanner = async (text, timeout = 20000) => {
    await page.waitForFunction(
      (t) => document.querySelector('[data-testid="wm3d-banner-text"]')?.textContent === t,
      text,
      { timeout },
    );
  };

  // ---- layout metrics (no-jump evidence) -----------------------------------------------------
  const layout = () =>
    page.evaluate(() => {
      const r = (el) => {
        const b = el.getBoundingClientRect();
        return [
          Math.round(b.x * 100) / 100,
          Math.round(b.y * 100) / 100,
          Math.round(b.width * 100) / 100,
          Math.round(b.height * 100) / 100,
        ];
      };
      const toolbar = document.querySelector('[data-testid="wm3d-toolbar"]');
      const strip = document.querySelector('[data-testid="wm3d-status-strip"]');
      const host = document.querySelector('[data-testid="wm3d-canvas-host"]');
      const slot = document.querySelector('[data-testid="wm3d-slot"]');
      if (!toolbar || !strip || !host || !slot) return null;
      const t = toolbar.getBoundingClientRect();
      const items = [...toolbar.children].map((c) => c.getBoundingClientRect());
      const overlaps = [];
      for (let i = 0; i < items.length; i++)
        for (let j = i + 1; j < items.length; j++) {
          const a = items[i];
          const b = items[j];
          if (
            a.left < b.right - 0.5 &&
            b.left < a.right - 0.5 &&
            a.top < b.bottom &&
            b.top < a.bottom
          )
            overlaps.push([i, j]);
        }
      const canvas = host.querySelector('canvas');
      return {
        toolbar: r(toolbar),
        strip: r(strip),
        canvasHost: r(host),
        slot: r(slot),
        toolbarOverflowX: toolbar.scrollWidth - toolbar.clientWidth,
        clipped: items.filter((b) => b.right > t.right + 0.5 || b.left < t.left - 0.5).length,
        overlaps,
        canvasBox: canvas ? r(canvas) : null,
      };
    });
  const stable = (a, b, what) => {
    assert.ok(a && b, `${what}: layout available`);
    assert.deepEqual(b.toolbar, a.toolbar, `${what}: toolbar moved`);
    assert.deepEqual(b.strip, a.strip, `${what}: status strip moved`);
    assert.deepEqual(b.canvasHost, a.canvasHost, `${what}: canvas region moved/resized`);
    assert.deepEqual(b.slot, a.slot, `${what}: slot moved/resized`);
    assert.deepEqual(b.canvasBox, a.canvasBox, `${what}: canvas element moved/resized`);
  };

  // ---- Main instrumentation: counters, a hold, an injectable failure ---------------------------
  await app.evaluate(({ ipcMain }) => {
    const wrap = (channel, make) => {
      const original = ipcMain._invokeHandlers.get(channel);
      if (!original) throw new Error(`handler not found: ${channel}`);
      ipcMain.removeHandler(channel);
      ipcMain.handle(channel, make(original));
    };
    globalThis.__bytes = { calls: 0, held: [], hold: false, started: 0 };
    wrap('hairuibo:asset:version-bytes-read', (original) => async (event, ...rest) => {
      globalThis.__bytes.calls++;
      if (globalThis.__bytes.hold) {
        globalThis.__bytes.started++;
        await new Promise((resolve) => globalThis.__bytes.held.push(resolve));
      }
      return original(event, ...rest);
    });
    globalThis.__ctx = { calls: 0, fail: false, hold: false, waiters: [] };
    wrap('hairuibo:project:get-current-context', (original) => async (event, ...rest) => {
      globalThis.__ctx.calls++;
      if (globalThis.__ctx.fail) throw new Error('E2E injected: session unreadable');
      // a check that cannot answer (yet): the call waits until holdCtx(false)
      if (globalThis.__ctx.hold)
        await new Promise((release) => globalThis.__ctx.waiters.push(release));
      return original(event, ...rest);
    });
    globalThis.__rl = { calls: 0, last: null };
    wrap('hairuibo:worldmap:renderer-load', (original) => async (event, ...rest) => {
      globalThis.__rl.calls++;
      globalThis.__rl.last = rest[0] ?? null;
      return original(event, ...rest);
    });
    globalThis.__list = { calls: 0 };
    wrap('hairuibo:worldmap:list', (original) => async (event, ...rest) => {
      globalThis.__list.calls++;
      return original(event, ...rest);
    });
  });
  note(
    'Main: version-bytes-read (counter + optional hold), get-current-context (counter + injectable failure) and worldmap:list and worldmap:renderer-load (counters) wrapped; the original handlers still run',
  );
  const bytesCalls = () => app.evaluate(() => globalThis.__bytes.calls);
  const listCalls = () => app.evaluate(() => globalThis.__list.calls);
  const rendererLoads = () => app.evaluate(() => globalThis.__rl.calls);
  const ctxFail = (value) =>
    app.evaluate((_, v) => {
      globalThis.__ctx.fail = v;
    }, value);
  const holdCtx = (value) =>
    app.evaluate((_, v) => {
      globalThis.__ctx.hold = v;
      if (!v) globalThis.__ctx.waiters.splice(0).forEach((release) => release());
    }, value);
  const holdBytes = (value) =>
    app.evaluate((_, v) => {
      globalThis.__bytes.hold = v;
      globalThis.__bytes.started = 0;
      if (!v) globalThis.__bytes.held.splice(0).forEach((release) => release());
    }, value);

  const exposure = await page.evaluate(() => ({
    bytes: typeof window.hairuiboAPI.readAssetVersionBytes,
    rawIpc: typeof window.ipcRenderer,
    node: typeof window.require,
    view3dApi: typeof window.hairuiboAPI.loadWorldMapRendererView,
  }));
  assert.deepEqual(exposure, {
    bytes: 'function',
    rawIpc: 'undefined',
    node: 'undefined',
    view3dApi: 'function',
  });
  record('actual app window, sandboxed Preload, no raw IPC / Node', exposure);
  const cspMeta = await page.evaluate(
    () => document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content ?? null,
  );
  assert.ok(cspMeta && /script-src 'self'/.test(cspMeta) && !/unsafe-eval/.test(cspMeta));
  record('application CSP meta (unchanged)', { cspMeta });

  // ---- Test data via the real Preload (instrumented) ----------------------------------------
  const makeProject = async (name) => {
    const created = await call('createProjectWithDialog', { name, type: 'MOVIE' });
    assert.equal(created.status, 'CREATED');
    const context = await call('getCurrentProjectContext');
    assert.equal(context.projectId, created.project.projectId);
    return { id: created.project.projectId, root: context.projectRoot, name };
  };
  await choose(parent);
  // E: an EMPTY project (no maps). C: another project with its own map and place. A: the main one.
  const E = await makeProject('CR06C-空项目');
  const C = await makeProject('CR06C-其他项目');
  const MC = await call('createWorldMap', { projectId: C.id, name: 'C地图' });
  await call('applyWorldMapEdit', {
    projectId: C.id,
    worldMapId: MC.id,
    edit: { kind: 'PLACE_CREATE', place: { name: 'C地点', position: { x: 120, y: 120 } } },
  });
  const Aproj = await makeProject('CR06C-真实应用三维');
  const P = Aproj.id;
  const rootP = Aproj.root;
  const M = await call('createWorldMap', { projectId: P, name: 'PNG高程历史' });
  const importFile = async (file) => {
    await choose(join(here, file));
    const r = await call('importAsset', { projectId: P });
    assert.equal(r.status, 'IMPORTED');
    return r;
  };
  const imported = await importFile('png-fixtures/hills-8.png');
  const assetId = imported.assetId;
  await call('bindWorldMapTerrainSource', { projectId: P, worldMapId: M.id, assetId });
  const legacy = await call('normalizeWorldMapTerrain', { projectId: P, worldMapId: M.id });
  const T = legacy.terrain.terrainId;
  const v0 = legacy.terrain.currentVersion.terrainVersionId;
  const placementA = {
    contractVersion: '1.0.0',
    origin: { x: 100, y: 200, elevation: 50 },
    rotationDegrees: 37.5,
    scale: 1.25,
  };
  const placementB = {
    contractVersion: '1.0.0',
    origin: { x: 110, y: 180, elevation: 65 },
    rotationDegrees: -90,
    scale: 0.5,
  };
  const mapping8 = {
    minElevationMeters: -4,
    maxElevationMeters: 4,
    heightmapMinValue: 0,
    heightmapMaxValue: 255,
  };
  const mapping16 = {
    minElevationMeters: -10,
    maxElevationMeters: 6,
    heightmapMinValue: 0,
    heightmapMaxValue: 65535,
  };
  const recipe8 = {
    sampleSemantics: 'PIXEL_CENTER',
    spacingX: 0.75,
    spacingZ: 0.8,
    origin: { x: -12, z: -9.6 },
    rowAxis: '+Z',
    elevationMapping: mapping8,
  };
  const recipe16 = {
    sampleSemantics: 'PIXEL_EDGE',
    spacingX: 0.5,
    spacingZ: 1.25,
    origin: { x: 4, z: -6 },
    rowAxis: '-Z',
    elevationMapping: mapping16,
  };
  await call('setWorldMapTerrainPlacement', { projectId: P, terrainId: T, placement: placementA });
  const first = await call('normalizeWorldMapTerrain', {
    projectId: P,
    worldMapId: M.id,
    expectedCurrentVersionId: v0,
    samplingRecipe: recipe8,
  });
  const v1 = first.terrain.currentVersion.terrainVersionId;
  await choose(join(here, 'png-fixtures/hills-16.png'));
  const replaced = await call('replaceAsset', { projectId: P, assetId });
  assert.equal(replaced.status, 'REPLACED');
  const olds = await call('listWorldMapTerrainSources', { projectId: P, worldMapId: M.id });
  await call('unbindWorldMapTerrainSource', {
    projectId: P,
    referenceId: olds.bindings[0].referenceId,
  });
  await call('bindWorldMapTerrainSource', { projectId: P, worldMapId: M.id, assetId });
  await call('setWorldMapTerrainPlacement', { projectId: P, terrainId: T, placement: placementB });
  const second = await call('normalizeWorldMapTerrain', {
    projectId: P,
    worldMapId: M.id,
    expectedCurrentVersionId: v1,
    samplingRecipe: recipe16,
  });
  const v2 = second.terrain.currentVersion.terrainVersionId;
  // A MODEL-only terrain (GLB) and a map without terrain.
  const G = await call('createWorldMap', { projectId: P, name: 'GLB模型地形' });
  const glb = await importFile('fixtures/pyramid.glb');
  await call('bindWorldMapTerrainSource', { projectId: P, worldMapId: G.id, assetId: glb.assetId });
  const glbNorm = await call('normalizeWorldMapTerrain', { projectId: P, worldMapId: G.id });
  await call('createWorldMap', { projectId: P, name: '无地形' });
  record(
    'test data through the official services (3 projects: empty E, other C with a map and a place, main A with 3 TerrainVersions, GLB terrain, empty map)',
    { A: P, C: C.id, E: E.id, versions: [v0, v1, v2] },
  );
  note(
    'test data created with the real Preload API (no UI exists yet for project/asset/terrain creation)',
  );

  // ---- What the real Main process says (through the real Preload and the real handler) ----------
  const NoT = await call('createWorldMap', { projectId: P, name: '无地形-能力检查' });
  const capabilities = {};
  for (const [label, id] of [
    ['PNG', M.id],
    ['GLB', G.id],
    ['no-terrain', NoT.id],
  ]) {
    const view = await call('loadWorldMapRendererView', { projectId: P, worldMapId: id });
    assert.equal(view.capabilities.view3d, EXPECT, `view3d for the ${label} map`);
    assert.equal(view.capabilities.terrainEditing3d, 'NOT_IMPLEMENTED', 'no 3D editing, ever');
    assert.equal(view.capabilities.map2d, 'READY');
    capabilities[label] = {
      view3d: view.capabilities.view3d,
      terrainEditing3d: view.capabilities.terrainEditing3d,
      terrainData: view.capabilities.terrainData,
    };
  }
  record(
    `Main capability via the real renderer-load handler: view3d=${EXPECT}, terrainEditing3d=NOT_IMPLEMENTED`,
    {
      capabilities,
    },
  );
  const loadsBeforePage = await rendererLoads();

  // ---- Reach the real WorldMap page through real navigation ----------------------------------
  if (EXPECT === 'NOT_IMPLEMENTED') {
    await page.getByRole('button', { name: '世界地图' }).click();
    await q('world-map-page').waitFor();
    await page.locator('[aria-label="Active world map"]').selectOption({ label: 'PNG高程历史' });
    await q('toolbar').waitFor();
    // the page asks Main for the capability once the map is active ...
    for (let i = 0; i < 100 && (await rendererLoads()) <= loadsBeforePage; i++) await sleep(100);
    assert.ok((await rendererLoads()) > loadsBeforePage, 'the page asked Main for the capability');
    await sleep(1500); // ... and, hearing NOT_IMPLEMENTED, offers nothing
    assert.equal(await q('wm3d-mode-bar').count(), 0);
    assert.equal(await q('wm3d-page').count(), 0);
    assert.equal(await q('wm3d-3d-pane').count(), 0);
    assert.equal(await page.locator('[role=tab]').count(), 0);
    assert.equal(await canvases(), 0);
    assert.ok(!/3D 预览|三维预览/.test(await bodyText()));
    const chunkRequests = result.requests.filter((r) =>
      devServerUrl ? /world-map-3d-host\/index/.test(r.url) : /assets\/index-.*\.js/.test(r.url),
    );
    assert.equal(chunkRequests.length, 0, 'no host chunk requested');
    assert.equal((await glState()).created, 0, 'no WebGL context');
    await pageShot('not-implemented-worldmap-2d');
    assert.deepEqual(await csp(), []);
    record(
      'Main says NOT_IMPLEMENTED: real WorldMap page works in 2D, no 3D switch, no host chunk, no canvas',
      {
        rendererLoadsByPage: (await rendererLoads()) - loadsBeforePage,
        requests: result.requests.length,
      },
    );
    result.status = 'PASS';
    throw Object.assign(new Error('done'), { done: true });
  }

  await page.getByRole('button', { name: '世界地图' }).click();
  await q('world-map-page').waitFor();
  await q('wm3d-mode-bar').waitFor();
  await page.locator('[aria-label="Active world map"]').selectOption({ label: 'PNG高程历史' });
  await q('map-canvas').waitFor();
  assert.equal(await canvases(), 0);
  const dev = Boolean(devServerUrl);
  const hostChunk = () =>
    result.requests
      .filter((r) =>
        dev ? /world-map-3d-host\/index/.test(r.url) : /assets\/index-.*\.js/.test(r.url),
      )
      .map((r) => r.url);
  assert.deepEqual(hostChunk(), [], 'host chunk requested before 3D mode');
  assert.equal((await glState()).created, 0);
  assert.ok(
    (await rendererLoads()) > loadsBeforePage,
    'the page asked Main for the capability before offering the switch',
  );
  await pageShot('worldmap-2d-public');
  record(
    'real WorldMap page (public, no developer flag, Main READY): 2D mode first, switch visible, no chunk, no WebGL context',
    { tabs: await page.locator('[role=tab]').allInnerTexts() },
  );

  // A persisted 2D place (a real UI edit) and a 2D draft that must survive preview sessions.
  const box0 = await q('map-canvas').boundingBox();
  await page.getByRole('button', { name: 'Add place' }).click();
  await page.mouse.click(box0.x + 120, box0.y + 100);
  await page.waitForFunction(() => /Places \(1\)/.test(document.body.innerText));
  await page.getByRole('button', { name: 'Draw route' }).click();
  const box = await q('map-canvas').boundingBox();
  await page.mouse.click(box.x + 60, box.y + 60);
  await page.mouse.click(box.x + 200, box.y + 160);
  const draftBefore = await q('draft-line').count();
  assert.ok(draftBefore > 0, 'a 2D draft exists');

  // ---- Tabs pattern in the real app ---------------------------------------------------------
  const tabAttrs = await page.evaluate(() => {
    const t2 = document.getElementById('wm3d-tab-2d');
    const t3 = document.getElementById('wm3d-tab-3d');
    return {
      roles: [t2.getAttribute('role'), t3.getAttribute('role')],
      selected: [t2.getAttribute('aria-selected'), t3.getAttribute('aria-selected')],
      tabindex: [t2.tabIndex, t3.tabIndex],
      panels: [t2, t3].map((t) => {
        const p = document.getElementById(t.getAttribute('aria-controls'));
        return [p?.getAttribute('role'), p?.getAttribute('aria-labelledby') === t.id];
      }),
    };
  });
  assert.deepEqual(tabAttrs, {
    roles: ['tab', 'tab'],
    selected: ['true', 'false'],
    tabindex: [0, -1],
    panels: [
      ['tabpanel', true],
      ['tabpanel', true],
    ],
  });
  await page.locator('#wm3d-tab-2d').focus();
  await page.keyboard.press('ArrowRight'); // keyboard-only switch into 3D
  await displayed('显示：当前版本（实时）');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'wm3d-tab-3d');
  record('tabs pattern in the real app: keyboard (ArrowRight) switches to 3D and moves focus', {
    tabAttrs,
  });

  // ---- 3D: current live, lazy chunk, StrictMode counts ---------------------------------------
  const live1 = await rendered('3d-current-live', 5000);
  assert.ok(live1.green > 3000 && live1.shades > 15, JSON.stringify(live1));
  const chunk = hostChunk();
  assert.ok(
    chunk.length >= 1 && (dev || chunk.length === 1),
    'lazy host chunk requested only after 3D mode',
  );
  assert.ok(chunk[0].startsWith(dev ? devServerUrl : 'file:'), chunk[0]);
  const firstGl = await glState();
  assert.equal(firstGl.canvases, 1);
  assert.equal(firstGl.created, dev ? 2 : 1, 'WebGL contexts created on first 3D entry');
  await pageShot('worldmap-3d-current');
  const base = await layout();
  assert.equal(base.toolbar[3], 40, 'toolbar is 40 px');
  assert.equal(base.strip[3], 32, 'status strip is 32 px');
  assert.ok(base.slot[3] >= 360 && base.slot[2] > 400, JSON.stringify(base.slot));
  assert.equal(base.clipped, 0);
  assert.deepEqual(base.overlaps, []);
  record(
    '3D mode: lazy chunk, exact TerrainVersion + pinned AssetVersion bytes -> non-flat terrain; fixed rows 40/32 px',
    { live1, chunk, base },
  );

  // ---- Historical version + no-jump across states ---------------------------------------------
  const selector = page.locator('[data-testid="wm3d-version-selector"] select');
  const options = await selector.locator('option').allInnerTexts();
  record('version selector lists current + older versions with explicit badges', { options });
  const bytesBefore = await bytesCalls();
  await selector.selectOption(v1);
  await displayed('显示：v2');
  const hist = await rendered('3d-historical-v1', 5000);
  assert.notEqual(hist.sha, live1.sha, 'historical geometry/placement differs from the live one');
  assert.ok(hist.green > 3000);
  assert.ok((await bytesCalls()) > bytesBefore);
  stable(base, await layout(), 'historical ready');
  await pageShot('worldmap-3d-historical');
  await selector.selectOption('');
  await displayed('显示：当前版本（实时）');
  const live2 = await rendered('3d-current-again', 5000);
  assert.equal(live2.sha, live1.sha, 'switching back reproduces the identical live picture');
  record('historical restored, then back to live pixel-identical; layout unchanged', {
    hist: hist.sha,
    live: live2.sha,
  });

  // Legacy version: honest blocker; the previous picture is kept UNCHANGED (same pixels, same size).
  await selector.selectOption(v0);
  await waitBanner('此版本没有记录采样配方，无法还原三维形状');
  assert.ok(await q('wm3d-stale').isVisible());
  const stale = await rendered('3d-legacy-banner', 3000);
  assert.equal(stale.sha, live2.sha, 'the banner does not resize or redraw the canvas');
  assert.equal(await q('wm3d-displayed').innerText(), '显示：当前版本（实时）');
  stable(base, await layout(), 'missing recipe + stale picture');
  await pageShot('worldmap-3d-banner-missing-recipe');
  // details popover: keyboard-operable overlay, no layout change
  const toggle = q('wm3d-details-toggle');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  await toggle.focus();
  await page.keyboard.press('Enter');
  await q('wm3d-details').waitFor();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  const details = await q('wm3d-banner-details').allInnerTexts();
  assert.ok(/采样配方/.test(details.join(' ')), details.join('|'));
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'wm3d-details-popover');
  stable(base, await layout(), 'details popover open');
  const afterPopover = await canvasShot('3d-details-open');
  // the popover is an overlay composited over the canvas region, so pixels differ by design;
  // what must hold is that the terrain is still drawn and the canvas element did not move.
  assert.ok(afterPopover.green > 3000, 'terrain still drawn under the popover');
  await pageShot('worldmap-3d-details-open');
  await page.keyboard.press('Escape');
  await gone('wm3d-details');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'wm3d-details-toggle');
  stable(base, await layout(), 'details popover closed');
  record(
    'legacy version: banner + stale chip; canvas pixel-identical and layout unchanged; popover opens/closes by keyboard',
    { details },
  );
  await selector.selectOption('');
  await displayed('显示：当前版本（实时）');
  await gone('wm3d-banner');
  stable(base, await layout(), 'back to live');

  // Loading with a picture: strip speaks, canvas untouched.
  await holdBytes(true);
  await selector.selectOption(v1);
  await waitBanner('正在读取地形…');
  assert.equal(await q('wm3d-overlay-loading').count(), 0, 'no overlay over an existing picture');
  stable(base, await layout(), 'loading with a picture');
  const loadingShot = await canvasShot('3d-loading-with-picture');
  assert.equal(loadingShot.sha, live2.sha, 'the previous picture stays while loading');
  await holdBytes(false);
  await displayed('显示：v2');
  await selector.selectOption('');
  await displayed('显示：当前版本（实时）');
  record('loading with a picture: strip text only, canvas unchanged and layout stable', {});

  // ---- 2D <-> 3D ownership ---------------------------------------------------------------
  await page.getByRole('tab', { name: '2D 地图' }).click();
  await q('map-canvas').waitFor();
  assert.equal(await canvases(), 0);
  assert.equal(await q('draft-line').count(), draftBefore, '2D draft preserved');
  record('back to 2D: graphics ownership is zero, 2D draft untouched', await glState());
  await page.getByRole('tab', { name: '3D 预览（只读）' }).click();
  await displayed('显示：当前版本（实时）');
  await rendered('3d-reentered', 5000);
  assert.equal((await glState()).canvases, 1);
  record('re-enter 3D: exactly one valid renderer / canvas', await glState());
  await page.getByRole('tab', { name: '2D 地图' }).click();

  // ---- Navigate away and back ------------------------------------------------------------
  await page.getByRole('tab', { name: '3D 预览（只读）' }).click();
  await displayed('显示：当前版本（实时）');
  await page.getByRole('button', { name: '作品集' }).click();
  await gone('world-map-page');
  assert.equal(await canvases(), 0);
  await page.getByRole('button', { name: '世界地图' }).click();
  await q('wm3d-mode-bar').waitFor();
  assert.equal(await q('wm3d-preview').count(), 0, 'returns in 2D mode');
  record('navigate away from WorldMap disposes graphics; return starts in 2D', await glState());

  // ---- Unsupported MODEL-only source and an empty map -------------------------------------
  await page.locator('[aria-label="Active world map"]').selectOption({ label: 'GLB模型地形' });
  await page.getByRole('tab', { name: '3D 预览（只读）' }).click();
  await waitBanner('此地形来源暂不支持三维预览');
  assert.equal(await q('wm3d-banner').getAttribute('data-tone'), 'info');
  record('MODEL-only terrain is information, not an error', {
    sources: glbNorm.terrain?.currentVersion?.sources?.map((s) => s.sourceType),
  });
  await pageShot('worldmap-3d-model-only-unsupported');
  await page.getByRole('tab', { name: '2D 地图' }).click();
  await page.locator('[aria-label="Active world map"]').selectOption({ label: '无地形' });
  await page.getByRole('tab', { name: '3D 预览（只读）' }).click();
  await waitBanner('此地图尚未绑定地形');
  assert.equal(await q('wm3d-overlay-empty').innerText(), '此地图尚未绑定地形');
  await pageShot('worldmap-3d-empty-map');
  await page.getByRole('tab', { name: '2D 地图' }).click();
  await page.locator('[aria-label="Active world map"]').selectOption({ label: 'PNG高程历史' });
  await page.getByRole('tab', { name: '3D 预览（只读）' }).click();
  await displayed('显示：当前版本（实时）');
  const live3 = await rendered('3d-after-maps', 5000);

  // ---- Narrow widths: bounded truncation, fixed rows ------------------------------------------
  const setWindow = async (w, h) => {
    const size = await app.evaluate(
      ({ BrowserWindow }, size) => {
        const win = BrowserWindow.getAllWindows().find(
          (x) => !x.isDestroyed() && /index\.html|localhost/.test(x.webContents.getURL()),
        );
        win.setSize(size.w, size.h);
        return win.getSize();
      },
      { w, h },
    );
    // BrowserWindow.setSize returns before the OS has applied the size to the page. A fixed sleep alone
    // let a measurement (and, worse, the layout baseline) be taken at the previous size now and then
    // (CR-08 diagnosis: toolbar widths 821/821/821 instead of 521/681/821 for 800/960/1100). Wait until
    // the page itself reports the size Main set; the assertions that follow are unchanged.
    await page.waitForFunction(
      ([sw, sh]) => window.outerWidth === sw && window.outerHeight === sh,
      size,
      { timeout: 15000 },
    );
    return size;
  };
  const widths = {};
  for (const w of [1366, 1100, 960, 800]) {
    await setWindow(w, 900);
    await sleep(500);
    const l = await layout();
    widths[w] = {
      toolbarH: l.toolbar[3],
      stripH: l.strip[3],
      toolbarW: l.toolbar[2],
      overflowX: l.toolbarOverflowX,
      clipped: l.clipped,
      overlaps: l.overlaps.length,
    };
    assert.equal(l.toolbar[3], 40, `toolbar height at ${w}`);
    assert.equal(l.strip[3], 32, `strip height at ${w}`);
    assert.deepEqual(l.overlaps, [], `toolbar items overlap at ${w}`);
    if (w >= 960) assert.equal(l.clipped, 0, `toolbar items clipped at ${w}`);
    await pageShot(`worldmap-3d-width-${w}`);
  }
  await setWindow(1366, 900);
  await sleep(400);
  record(
    'window widths 1366/1100/960/800: toolbar 40 px, strip 32 px, no overlap, no clipping at ≥ 960',
    { widths },
  );
  const baseAgain = await layout();

  // ---- Unverified session: input never reaches the controls; fail closed after three ---------
  // The picture to compare after the recovery is the FRAMED picture: a recovery shows the terrain again and frames it
  // again (by design). Frame it now instead of assuming that nothing touched the camera since an earlier step.
  await q('wm3d-focus').click();
  await sleep(400);
  const pre = await rendered('3d-before-unverified', 5000);
  await ctxFail(true);
  note('Main: get-current-context made to fail (injected) to model an unreadable session');
  await focusEvent();
  await waitBanner('正在确认项目会话…');
  assert.equal(await q('wm3d-banner').getAttribute('data-tone'), 'warning');
  stable(baseAgain, await layout(), 'session unverified');
  // Real wheel input over the canvas while the session is unverified. The periodic check may also
  // fail, so we loop: at EVERY observation while the strip still says "unverified" the picture
  // must equal the one from before (the wheel never reached the camera controls).
  const cbox = await q('wm3d-canvas-host').boundingBox();
  await page.mouse.move(cbox.x + cbox.width / 2, cbox.y + cbox.height / 2);
  const readsAtUnverified = await bytesCalls();
  let heldBack = 0;
  for (let i = 0; i < 10; i++) {
    if ((await bannerText()) === '无法确认项目会话') break;
    const shot = await canvasShot(`3d-unverified-${i}`);
    assert.equal(shot.sha, pre.sha, 'unverified: the picture never changed');
    await sleep(1200);
    await page.mouse.wheel(0, -500);
    heldBack++;
    await sleep(400);
  }
  await waitBanner('无法确认项目会话', 10000);
  assert.ok(heldBack >= 1, 'at least one wheel was held back while unverified');
  assert.equal(await q('wm3d-banner').getAttribute('data-tone'), 'error');
  await gone('wm3d-displayed');
  const closedShot = await canvasShot('3d-fail-closed');
  assert.equal(closedShot.green, 0, 'fail-closed: no terrain remains drawn');
  assert.equal(await bytesCalls(), readsAtUnverified, 'no protected read while unverified');
  stable(baseAgain, await layout(), 'fail-closed gate');
  assert.equal((await glState()).canvases, 1, 'the renderer is not torn down by the gate');
  await pageShot('worldmap-3d-fail-closed');
  record(
    'unreadable session: "正在确认项目会话…", real wheel input held back (canvas pixel-identical at every check), fail-closed after three checks, no protected read, layout unchanged',
    { preSha: pre.sha, wheelsHeldBack: heldBack },
  );
  await ctxFail(false);
  await focusEvent();
  await displayed('显示：当前版本（实时）');
  const recovered = await rendered('3d-after-recovery', 5000);
  assert.equal(recovered.sha, pre.sha, 'the preview resumes with the identical picture');
  // after verification the input flows again: the first wheel after idle only verifies
  await sleep(1300);
  await page.mouse.wheel(0, -500);
  await sleep(500);
  await page.mouse.wheel(0, -500);
  await sleep(500);
  const zoomed = await canvasShot('3d-zoomed-after-verification');
  assert.notEqual(zoomed.sha, pre.sha, 'verified: the wheel zooms the terrain again');
  record('session readable again: the preview resumes and real wheel input zooms', {});

  // ---- Deterministic: wheel input while a session check cannot answer ---------------------------------
  // The loop above changes state with every failed check (unverified -> closed). A check that never answers keeps the
  // preview in exactly ONE state - not verified, not closed - until the answer comes, so the outcome does not depend on
  // timing: nothing but the answer can change it.
  // Hold the checks FIRST, then wait out the freshness window: the page's own periodic check (every 5 s) or a hover
  // check may succeed at any moment before the hold and would make the host legitimately fresh for one more second.
  // Once the hold is in place no check can answer, so after one interaction interval nothing can renew the freshness.
  await holdCtx(true);
  note('Main: get-current-context made to wait (held) to model a session check that cannot answer');
  await sleep(1400);
  const held0 = await canvasShot('3d-before-pending-check');
  const through0 = await page.evaluate(() => window.__wheelThrough);
  await focusEvent(); // starts the check; it cannot answer
  const hbox = await q('wm3d-canvas-host').boundingBox();
  await page.mouse.move(hbox.x + hbox.width / 2, hbox.y + hbox.height / 2);
  for (let i = 0; i < 12; i++) {
    await page.mouse.wheel(0, -500);
    await sleep(150);
  }
  const held1 = await canvasShot('3d-pending-check-after-wheels');
  // The deterministic witness first: a wheel that reached the controls passed the guard (bubble phase of window).
  assert.equal(
    await page.evaluate(() => window.__wheelThrough),
    through0,
    'no wheel reached the camera controls while the check was pending',
  );
  const heldDiff = await pictureDiff(held0.file, held1.file);
  assert.equal(
    heldDiff.changed,
    0,
    `a pending session check is not a verification: the picture is untouched (${JSON.stringify(heldDiff)})`,
  );
  await holdCtx(false); // the check answers: readable, same session
  await sleep(400);
  await page.mouse.wheel(0, -500);
  await sleep(500);
  const held2 = await canvasShot('3d-after-pending-check');
  const releasedDiff = await pictureDiff(held0.file, held2.file);
  assert.ok(
    releasedDiff.changed > 1000,
    `verified by the answer: the next wheel is applied and visibly zooms (${JSON.stringify(releasedDiff)})`,
  );
  assert.ok(
    (await page.evaluate(() => window.__wheelThrough)) > through0,
    'the wheel after the answer reached the controls',
  );
  record(
    'a session check that cannot answer: 12 real wheels reach no control and leave the picture unchanged (0 pixels differ by more than 2 levels); after the answer input flows again (zoom changes the picture)',
    { heldDiff, releasedDiff },
  );
  await page.getByRole('button', { name: '重置视角' }).click();
  await sleep(500);

  // ---- 10 consecutive real WebGL context losses ---------------------------------------------------
  const warnings = () => result.console.filter((c) => c.type === 'warning').length;
  const glWarnings = () =>
    result.console.filter((c) => c.type === 'warning' && /^WebGL:/.test(c.text)).length;
  const before10 = await rendered('3d-before-10-cycles', 5000);
  const readsBefore10 = await bytesCalls();
  const warnStart = glWarnings();
  const cycles = [];
  for (let i = 1; i <= 10; i++) {
    await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      window.__ext = canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
      window.__ext.loseContext();
    });
    await q('wm3d-overlay-context-lost').waitFor();
    assert.equal(
      await page.evaluate(() =>
        document.querySelector('canvas').getContext('webgl2').isContextLost(),
      ),
      true,
    );
    stable(baseAgain, await layout(), `context lost #${i}`);
    await page.evaluate(() => window.__ext.restoreContext());
    await gone('wm3d-overlay-context-lost');
    await page.waitForFunction(
      () => document.querySelector('canvas').getContext('webgl2').isContextLost() === false,
    );
    const shot = await rendered(`3d-cycle-${i}`, 5000);
    assert.equal(shot.sha, before10.sha, `cycle ${i}: identical redraw`);
    cycles.push({ cycle: i, sha: shot.sha.slice(0, 12), warningsSoFar: glWarnings() - warnStart });
  }
  assert.equal(await bytesCalls(), readsBefore10, 'no AssetVersion refetch in 10 restorations');
  assert.equal((await glState()).canvases, 1);
  const warnDuring = glWarnings() - warnStart;
  // Leaving 3D disposes the terrain that lived through ten restores: the documented pre-hardening
  // warnings (stale per-epoch dispose listeners) appear here, bounded by the Chromium per-context cap.
  await page.getByRole('tab', { name: '2D 地图' }).click();
  await sleep(500);
  const warnAfterDispose = glWarnings() - warnStart;
  record(
    '10 consecutive real context losses/restores: overlay each time, identical redraw each time, no refetch, layout stable',
    {
      cycles,
      glWarningsDuringCycles: warnDuring,
      glWarningsAfterLeaving3D: warnAfterDispose,
      allWarnings: warnings(),
      note: 'engine unchanged in B1: the stale-listener WebGL warnings at dispose are the documented pre-hardening baseline',
    },
  );
  await page.getByRole('tab', { name: '3D 预览（只读）' }).click();
  await displayed('显示：当前版本（实时）');
  const freshRenderer = await rendered('3d-after-10-cycles', 5000);

  // ---- Context never restored: explicit recreate ---------------------------------------------------
  const createdBefore = (await glState()).created;
  await page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    window.__ext = canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
    window.__ext.loseContext(); // and it is never restored
  });
  await q('wm3d-overlay-context-lost').waitFor();
  assert.equal(
    await q('wm3d-action-recreate').count(),
    0,
    'no recreate offered before the timeout',
  );
  await q('wm3d-action-recreate').waitFor({ timeout: 15000 });
  assert.equal(await bannerText(), '图形上下文未能恢复');
  assert.equal((await glState()).created, createdBefore, 'nothing was recreated automatically');
  stable(baseAgain, await layout(), 'context not restored');
  await pageShot('worldmap-3d-context-not-restored');
  await q('wm3d-action-recreate').click();
  await displayed('显示：当前版本（实时）');
  const recreated = await rendered('3d-after-recreate', 5000);
  assert.equal(recreated.sha, freshRenderer.sha, 'recreated renderer draws what a fresh one draws');
  assert.equal((await glState()).canvases, 1);
  assert.equal((await glState()).created, createdBefore + 1, 'exactly one new renderer');
  await gone('wm3d-banner');
  record(
    'context never restored: after the timeout "重新创建" is offered (no automatic renderer); the click builds exactly one new renderer that draws the identical terrain',
    { createdBefore },
  );

  // ---- Project A -> C (other maps) with a PENDING request: parent re-sync loads only C ---------
  await page.getByRole('tab', { name: '2D 地图' }).click();
  assert.match(await bodyText(), /Places \(1\)/);
  await page.getByRole('tab', { name: '3D 预览（只读）' }).click();
  await displayed('显示：当前版本（实时）');
  await holdBytes(true);
  await selector.selectOption(v1);
  for (let i = 0; i < 50 && (await app.evaluate(() => globalThis.__bytes.started)) < 1; i++)
    await sleep(100);
  assert.ok((await app.evaluate(() => globalThis.__bytes.started)) >= 1, 'a request is pending');
  const listsBefore = await listCalls();
  await call('switchProject', { projectId: C.id, projectRoot: C.root });
  note('project A -> C switched through the real Preload while the bytes request was held in Main');
  await holdBytes(false);
  // the host detects the change by itself (no focus event is sent), tells the page, which re-syncs
  // The identity changed, so the page asks Main again and starts in 2D (the switch comes back because
  // Main says READY for C too); nothing is entered automatically.
  await page.waitForFunction(
    () => document.getElementById('wm3d-tab-2d')?.getAttribute('aria-selected') === 'true',
    null,
    { timeout: 25000 },
  );
  await q('wm3d-mode-bar').waitFor({ timeout: 25000 });
  assert.equal(
    await q('wm3d-preview').count(),
    0,
    'the preview is not auto-entered for the new project',
  );
  assert.equal(await page.locator('#wm3d-tab-2d').getAttribute('aria-selected'), 'true');
  assert.equal(await canvases(), 0);
  const optionsC = await page.locator('[aria-label="Active world map"] option').allInnerTexts();
  assert.deepEqual(optionsC, ['C地图'], "only the new project's maps");
  await page.getByRole('tab', { name: '2D 地图' }).click();
  await page.waitForFunction(() => /Places \(1\)/.test(document.body.innerText));
  const textC = await bodyText();
  assert.ok(/C地点/.test(textC), "the new project's place is listed");
  for (const stale of ['PNG高程历史', 'GLB模型地形', '无地形', 'New place 1'])
    assert.ok(!textC.includes(stale), `old project data visible: ${stale}`);
  await sleep(3000); // a storm would show up as repeated map-list reads
  const listsAfter = (await listCalls()) - listsBefore;
  assert.ok(listsAfter >= 1 && listsAfter <= 2, `map list reads after the switch: ${listsAfter}`);
  assert.equal(await canvases(), 0);
  await pageShot('worldmap-project-switched-to-C');
  // explicit entry into 3D for C: its map has no terrain
  await page.getByRole('tab', { name: '3D 预览（只读）' }).click();
  await q('wm3d-overlay-empty').waitFor({ timeout: 25000 });
  await waitBanner('此地图尚未绑定地形');
  record(
    'project A -> C with a pending request: the host detected it by itself, the page re-synced once through its store, asked Main again, started in 2D and shows ONLY C (maps, places); nothing of A remains; the old reply never populated C; explicit 3D entry shows the empty-map state',
    { optionsC, listReadsAfterSwitch: listsAfter },
  );

  // ---- Project C -> closed: the page falls to the project gate and drops everything -----------
  await page.getByRole('tab', { name: '3D 预览（只读）' }).click();
  await waitBanner('此地图尚未绑定地形');
  await call('closeProject');
  note('project closed through the real Preload (the 2D page has no close control)');
  await q('project-gate').waitFor({ timeout: 25000 });
  assert.equal(await q('wm3d-mode-bar').count(), 0);
  assert.equal(await canvases(), 0);
  const gateText = await bodyText();
  for (const stale of ['C地图', 'C地点']) assert.ok(!gateText.includes(stale), stale);
  await pageShot('worldmap-project-closed-gate');
  record(
    'project closed: the preview closes, the page shows the project gate, no old map data',
    {},
  );

  // ---- Reopen A through the REAL UI (the gate's Open button) -> preview resumes ------------------
  await page.locator(`li:has-text("${Aproj.name}") button`).click();
  await q('wm3d-mode-bar').waitFor({ timeout: 25000 });
  assert.equal(await q('wm3d-preview').count(), 0, 'reopened project starts in 2D');
  await page.getByRole('tab', { name: '3D 预览（只读）' }).click();
  await displayed('显示：当前版本（实时）');
  const reopened = await rendered('3d-project-reopened-via-ui', 5000);
  assert.ok(reopened.green > 3000);
  const reopenedOptions = await page
    .locator('[aria-label="Active world map"] option')
    .allInnerTexts();
  assert.deepEqual(reopenedOptions, ['PNG高程历史', 'GLB模型地形', '无地形', '无地形-能力检查']);
  record("reopening A from the gate (real UI click): maps are A's own, the 3D preview resumes", {
    reopenedOptions,
  });

  // ---- Project A -> E (EMPTY): the old project's data must be gone --------------------------------
  const listsBeforeE = await listCalls();
  await call('switchProject', { projectId: E.id, projectRoot: E.root });
  await q('no-maps').waitFor({ timeout: 25000 });
  assert.equal(await q('wm3d-mode-bar').count(), 0, 'nothing to preview in an empty project');
  assert.equal(await canvases(), 0);
  assert.deepEqual(
    await page.locator('[aria-label="Active world map"] option').allInnerTexts(),
    ['(no maps)'],
    'the selector offers only its empty placeholder',
  );
  const textE = await bodyText();
  for (const stale of ['PNG高程历史', 'GLB模型地形', 'New place 1', 'Places (1)'])
    assert.ok(!textE.includes(stale), `old project data visible in the empty project: ${stale}`);
  await sleep(2500);
  assert.ok((await listCalls()) - listsBeforeE <= 2, 'no re-sync storm');
  await pageShot('worldmap-project-switched-to-empty-E');
  record(
    "project A -> empty project E: the page shows an empty project and none of A's maps, places or terrain",
    {},
  );

  // ---- Back to A and a same-project new session; read-only project ----------------------------------
  await call('switchProject', { projectId: P, projectRoot: rootP });
  await page.getByRole('button', { name: '作品集' }).click();
  await gone('world-map-page');
  await page.getByRole('button', { name: '世界地图' }).click();
  await q('wm3d-mode-bar').waitFor();
  await page.locator('[aria-label="Active world map"]').selectOption({ label: 'PNG高程历史' });
  await page.getByRole('tab', { name: '3D 预览（只读）' }).click();
  await displayed('显示：当前版本（实时）');
  record('returning to A (navigate away and back): the preview works with a fresh session', {});
  const listsBeforeSession = await listCalls();
  await page.evaluate(async () => {
    const ctx = await window.hairuiboAPI.getCurrentProjectContext();
    await window.hairuiboAPI.closeProject();
    await window.hairuiboAPI.openProject({
      projectId: ctx.projectId,
      projectRoot: ctx.projectRoot,
    });
  });
  note('same project closed and reopened back-to-back through the real Preload: a new session id');
  // detection is by the host's own poll; the page re-syncs once and the preview comes back
  await page.waitForFunction(() => document.querySelector('[data-testid="wm3d-displayed"]'), null, {
    timeout: 30000,
  });
  await rendered('3d-new-session', 5000);
  await sleep(2500);
  assert.ok((await listCalls()) - listsBeforeSession <= 3, 'bounded re-syncs for one transition');
  record(
    'same project, new session: detected by the host, one page re-sync, the preview draws again',
    {},
  );
  await page.getByRole('tab', { name: '2D 地图' }).click();
  await call('closeProject');
  await call('openProject', { projectId: P, projectRoot: rootP, readOnly: true });
  await page.getByRole('button', { name: '作品集' }).click();
  await gone('world-map-page');
  await page.getByRole('button', { name: '世界地图' }).click();
  await q('wm3d-mode-bar').waitFor();
  assert.match(await bodyText(), /read-only project/);
  await page.locator('[aria-label="Active world map"]').selectOption({ label: 'PNG高程历史' });
  await page.getByRole('tab', { name: '3D 预览（只读）' }).click();
  await displayed('显示：当前版本（实时）');
  await rendered('3d-read-only-project', 5000);
  record('read-only project: the preview works (reads only)', {});
  await page.getByRole('tab', { name: '2D 地图' }).click();

  // ---- Final integrity -----------------------------------------------------------------------
  assert.equal(await canvases(), 0);
  const violations = (await csp()).filter(
    (v) => !(dev && /^wss?:\/\/localhost:5173/.test(v.blocked)),
  );
  assert.deepEqual(violations, []);
  const nonFile = result.requests.filter(
    (r) =>
      !/^(file|devtools|chrome-extension):/.test(r.url) && !(dev && r.url.startsWith(devServerUrl)),
  );
  assert.deepEqual(nonFile, [], 'no network requests');
  const errors = result.console.filter((c) => c.type === 'error');
  const bad = errors.filter((e) => !/Failed to load resource.*\.map/.test(e.text));
  assert.deepEqual(bad, [], JSON.stringify(bad));
  assert.deepEqual(result.pageErrors, []);
  record(
    'final: no CSP violation, no network request, no console/page error, graphics ownership zero in 2D',
    {
      gl: await glState(),
      requests: result.requests.length,
      consoleTypes: result.console.map((c) => c.type),
      live3: live3.sha.slice(0, 12),
    },
  );
  result.status = 'PASS';
} catch (error) {
  if (error?.done) {
    // NOT_IMPLEMENTED run: finished early on purpose
  } else {
    result.status = 'FAIL';
    result.failure = String(error?.stack ?? error);
    console.error('FAIL', result.failure);
    try {
      if (page) await page.screenshot({ path: join(output, 'failure-page.png') });
    } catch {}
    try {
      result.lifecycle = readFileSync(join(userData, 'lifecycle.log'), 'utf8');
      console.error('LIFECYCLE (Main process events of this run):\n' + result.lifecycle);
    } catch {}
  }
} finally {
  try {
    if (page) {
      result.externalInput = await page.evaluate(() => window.__externalInput);
      if (result.externalInput.length > 0)
        console.error(
          'NOTE: wheel input that did not come from this driver reached the window:',
          JSON.stringify(result.externalInput),
        );
    }
  } catch {}
  writeFileSync(join(output, 'e2e-result.json'), JSON.stringify(result, null, 2));
  if (app) await app.close().catch(() => {});
}
console.log(result.status);
process.exit(result.status === 'PASS' ? 0 : 1);
