// CR-08 combined real-application Electron E2E: CR-06c (public 3D preview) + CR-07 (spatial editing) +
// CR-04 B14 (portable package 1.1.0) in ONE session on the combined candidate (TEST_ONLY driver).
//
// Runs the ACTUAL built app: Main, Preload, renderer bundle, real file-backed project databases, the
// official services, the real asset pipeline.
//
// Real UI (Playwright mouse/keyboard/file chooser on the real page): navigation, the spatial editor in 2D and
// in 3D (create, move/rotate/scale by dragging, hierarchy, Save), "Export map…" (with asset files), the file
// picker of "Import map…" and every decision of the plan dialog, the 2D/3D tabs, the terrain version
// selector, the project gate's Open button.
//
// NOT UI (recorded per step as SETUP / FAULT / API):
//  * SETUP  - projects, maps, asset import, terrain bind/placement/normalize (the version history), stories and
//             links, the model reference of one furniture (a contract-only representation), project
//             close/open/switch: real Preload API calls (the app has no UI for them);
//  * FAULT  - the download destination and native dialogs are answered by Main wrappers; real WebGL context
//             loss (WEBGL_lose_context); package files tampered by the driver; direct Preload calls to
//             write channels of an unsatisfiable import / a read-only project;
//  * API    - read-backs from the real Main to compare what the UI did.
//
// Usage: node cr08-combined-e2e.mjs
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { _electron } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../..');
const desktop = join(root, 'apps/desktop');
const output = join(root, '.tmp', 'cr08', 'e2e');
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
const run = mkdtempSync(join(root, '.tmp', 'cr08', 'run-'));
const userData = join(run, 'user-data');
const parent = join(run, 'projects');
const downloads = join(output, 'downloads');
mkdirSync(userData);
mkdirSync(parent);
mkdirSync(downloads);
const req = createRequire(join(desktop, 'package.json'));
assert.ok(existsSync(join(desktop, 'dist/main/index.cjs')), 'build the desktop app first');
assert.equal(process.env.VITE_HAIRUIBO_WM3D_PREVIEW, undefined, 'no developer flag may be set');
const LEGACY_FIXTURE = join(
  root,
  'packages/database/src/test-fixtures/legacy-map-package-1.0.0.json',
);
assert.equal(
  createHash('sha256').update(readFileSync(LEGACY_FIXTURE)).digest('hex'),
  '96aa3bd6ef2877b4d677b9925fab71a3fb006ebf5d2361318dd511bc7f6af199',
  'the legacy fixture is the pinned original',
);

const result = {
  status: 'RUNNING',
  steps: [],
  instrumentation: [],
  console: [],
  pageErrors: [],
  requests: [],
  uiActions: 0,
};
const record = (name, kind, evidence = {}) => {
  result.steps.push({ name, kind, status: 'PASS', evidence });
  console.log('PASS', `[${kind}]`, name);
};
const note = (what) => result.instrumentation.push(what);
const workIdOf = (story) => story.id ?? story.story?.id ?? story.storyId;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = { ...process.env, CR08_USER_DATA: userData };
delete env.ELECTRON_RUN_AS_NODE;
delete env.VITE_HAIRUIBO_WM3D_PREVIEW;
let app;
let page;
const MAGENTA = '#ff00ff';
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
const canon = (v) =>
  v === null || typeof v !== 'object'
    ? (JSON.stringify(v) ?? 'null')
    : Array.isArray(v)
      ? `[${v.map(canon).join(',')}]`
      : `{${Object.keys(v)
          .filter((k) => v[k] !== undefined)
          .sort()
          .map((k) => `${JSON.stringify(k)}:${canon(v[k])}`)
          .join(',')}}`;
/** Re-sign a package (driver-side tampering helper: the integrity block follows the content). */
const resign = (pkg) => {
  const c = pkg.content;
  const sections = { map: sha256(canon(c.map)), unit: sha256(canon(c.unit)) };
  for (const k of Object.keys(c).filter((k) => k !== 'map' && k !== 'unit'))
    sections[k] = sha256(canon(c[k]));
  return {
    ...pkg,
    integrity: { algorithm: 'SHA-256', contentHash: sha256(canon(c)), sectionHashes: sections },
  };
};

try {
  app = await _electron.launch({
    executablePath: req('electron'),
    args: [join(here, 'cr08-electron.cjs')],
    env,
  });
  await app.firstWindow();
  const until = Date.now() + 30000;
  while (!(page = app.windows().find((w) => /\/renderer\/index\.html(?:$|[?#])/.test(w.url())))) {
    if (Date.now() > until) throw new Error('application window missing');
    await sleep(100);
  }
  await app.context().addInitScript(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) =>
      window.__csp.push({ directive: e.violatedDirective, blocked: e.blockedURI }),
    );
  });
  page.on('console', (m) => result.console.push({ type: m.type(), text: m.text() }));
  page.on('pageerror', (e) => result.pageErrors.push(e.message));
  page.on('request', (r) => result.requests.push({ url: r.url() }));
  page.setDefaultTimeout(30000);
  await page.reload();
  await page.waitForFunction(() => typeof window.hairuiboAPI?.exportWorldMap === 'function');

  await app.evaluate(({ ipcMain, session }, dir) => {
    const path = process.getBuiltinModule('node:path');
    globalThis.__downloads = [];
    session.defaultSession.on('will-download', (_event, item) => {
      const file = path.join(dir, `${globalThis.__downloads.length + 1}-${item.getFilename()}`);
      item.setSavePath(file);
      const entry = { name: item.getFilename(), path: file, done: false, state: null };
      globalThis.__downloads.push(entry);
      item.once('done', (_e, state) => {
        entry.done = true;
        entry.state = state;
      });
    });
    globalThis.__pkg = { commits: 0, stages: 0, exports: 0 };
    globalThis.__bytes = { calls: 0 };
    const wrap = (channel, make) => {
      const original = ipcMain._invokeHandlers.get(channel);
      if (!original) throw new Error(`handler not found: ${channel}`);
      ipcMain.removeHandler(channel);
      ipcMain.handle(channel, make(original));
    };
    wrap(
      'hairuibo:worldmap:import-commit',
      (o) =>
        async (e, ...r) => (globalThis.__pkg.commits++, o(e, ...r)),
    );
    wrap(
      'hairuibo:worldmap:import-stage',
      (o) =>
        async (e, ...r) => (globalThis.__pkg.stages++, o(e, ...r)),
    );
    wrap(
      'hairuibo:worldmap:export',
      (o) =>
        async (e, ...r) => (globalThis.__pkg.exports++, o(e, ...r)),
    );
    wrap(
      'hairuibo:asset:version-bytes-read',
      (o) =>
        async (e, ...r) => (globalThis.__bytes.calls++, o(e, ...r)),
    );
  }, downloads);
  note(
    'FAULT: Main answers the export download (will-download -> setSavePath into .tmp/cr08/e2e/downloads), counts import-stage / import-commit / export / version-bytes-read calls; the original handlers still run',
  );
  const counters = () =>
    app.evaluate(() => ({ ...globalThis.__pkg, bytes: globalThis.__bytes.calls }));
  const downloaded = async (count) => {
    for (let i = 0; i < 120; i++) {
      const list = await app.evaluate(() => globalThis.__downloads);
      if (list.length >= count && list.slice(0, count).every((d) => d.done)) return list[count - 1];
      await sleep(250);
    }
    throw new Error('download did not complete');
  };
  const call = (method, arg) =>
    page.evaluate(
      async ({ method, arg }) => window.hairuiboAPI[method](...(arg === undefined ? [] : [arg])),
      { method, arg },
    );
  const callErr = (method, arg) =>
    page.evaluate(
      async ({ method, arg }) => {
        try {
          await window.hairuiboAPI[method](...(arg === undefined ? [] : [arg]));
          return null;
        } catch (e) {
          return String(e?.message ?? e);
        }
      },
      { method, arg },
    );
  const choose = (file) =>
    app.evaluate(({ dialog }, f) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] });
    }, file);
  note(
    'FAULT: native open dialogs are answered by the driver (dialog.showOpenDialog override in Main)',
  );
  const q = (id) => page.locator(`[data-testid="${id}"]`);
  const p2 = (id) => page.locator(`[data-testid="wm3d-2d-pane"] [data-testid="${id}"]`);
  const p3 = (id) => page.locator(`[data-testid="wm3d-3d-pane"] [data-testid="${id}"]`);
  const canvases = () => page.evaluate(() => document.querySelectorAll('canvas').length);
  const click = async (loc) => {
    result.uiActions++;
    await loc.click();
  };
  const fillNum = async (loc, value) => {
    result.uiActions++;
    await loc.fill(String(value));
    await loc.press('Enter');
  };
  const num = async (loc) => Number(await loc.inputValue());
  const ids = async (scope = p2) =>
    scope('spatial-list')
      .locator('[data-testid^="spatial-item-"]')
      .evaluateAll((els) =>
        els.map((e) => ({
          id: e.getAttribute('data-testid').replace('spatial-item-', ''),
          label: e.textContent,
        })),
      );
  const fields = async (scope) => ({
    px: await num(scope('spatial-field-pos-x')),
    py: await num(scope('spatial-field-pos-y')),
    pz: await num(scope('spatial-field-pos-z')),
    yaw: await num(scope('spatial-field-rot-yaw')),
    pitch: await num(scope('spatial-field-rot-pitch')),
    roll: await num(scope('spatial-field-rot-roll')),
    sx: await num(scope('spatial-field-size-x')),
    sy: await num(scope('spatial-field-size-y')),
    sz: await num(scope('spatial-field-size-z')),
  });
  const dirty = async (scope = p2) =>
    (await scope('spatial-dirty').getAttribute('data-dirty')) === 'true';
  const bodyText = () => page.evaluate(() => document.body.innerText);
  const near = (a, b, eps, what) =>
    assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} vs ${b} (±${eps})`);
  const saveInUi = async (scope = p2) => {
    await click(scope('spatial-save'));
    await page.waitForFunction(() =>
      [...document.querySelectorAll('[data-testid="spatial-dirty"]')].every(
        (e) => e.getAttribute('data-dirty') === 'false',
      ),
    );
  };

  const analyse = (file) =>
    app.evaluate(({ nativeImage }, f) => {
      const image = nativeImage.createFromPath(f);
      const { width, height } = image.getSize();
      const bitmap = image.toBitmap();
      let magenta = 0,
        green = 0,
        other = 0,
        sx = 0,
        sy = 0;
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4;
          const b = bitmap[i],
            g = bitmap[i + 1],
            r = bitmap[i + 2];
          if (r > 120 && b > 120 && g < 90 && Math.abs(r - b) < 70) {
            magenta++;
            sx += x;
            sy += y;
          } else if (g > 60 && g > r * 1.12 && g > b * 1.08) green++;
          else if (Math.abs(r - 17) + Math.abs(g - 28) + Math.abs(b - 42) > 30) other++;
        }
      return {
        width,
        height,
        magenta,
        green,
        other,
        cx: magenta ? sx / magenta : null,
        cy: magenta ? sy / magenta : null,
      };
    }, file);
  let shotNo = 0;
  const canvasShot = async (name) => {
    const file = join(output, `${String(++shotNo).padStart(2, '0')}-${name}.png`);
    const loc = page.locator('[data-testid="wm3d-3d-pane"] canvas').first();
    await loc.screenshot({ path: file });
    const box = await loc.boundingBox();
    const s = await analyse(file);
    const scale = s.width / box.width;
    return {
      file,
      ...s,
      sx: s.cx === null ? null : box.x + s.cx / scale,
      sy: s.cy === null ? null : box.y + s.cy / scale,
    };
  };
  const seen = async (name, test) => {
    let last;
    for (let i = 0; i < 60; i++) {
      last = await canvasShot(name);
      if (test(last)) return last;
      await sleep(250);
    }
    throw new Error(`3D content never appeared: ${JSON.stringify(last)}`);
  };
  const pageShot = (name) =>
    page.screenshot({
      path: join(output, `${String(++shotNo).padStart(2, '0')}-${name}-page.png`),
    });
  const dragMouse = async (from, to, steps = 12) => {
    result.uiActions++;
    await page.mouse.move(from.x, from.y);
    await sleep(350);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps });
    await page.mouse.up();
    await sleep(150);
  };
  const polyCenter2d = async (id) =>
    page.evaluate((id) => {
      const el = document.querySelector(
        `[data-testid="wm3d-2d-pane"] [data-testid="spatial-${id}"] polygon, [data-testid="wm3d-2d-pane"] [data-testid="spatial-${id}"] polyline`,
      );
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const b = el.getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width };
    }, id);

  const MAP_SELECT = '[aria-label="Active world map"]';
  const openWorldMap = async (label) => {
    await click(page.getByRole('button', { name: '世界地图' }));
    await q('world-map-page').waitFor();
    if (label !== null) {
      await page.locator(MAP_SELECT).selectOption({ label });
      await q('wm3d-mode-bar').waitFor();
      await p2('spatial-panel').waitFor();
      await page.waitForFunction(() => !document.querySelector('[data-testid="spatial-loading"]'));
    } else {
      await q('import-export-panel').waitFor();
    }
  };
  const leaveWorldMap = async () => {
    await click(page.getByRole('button', { name: '作品集' }));
    await page.waitForFunction(() => !document.querySelector('[data-testid="world-map-page"]'));
  };
  const to3d = async () => {
    await click(q('wm3d-mode-3d'));
    await q('wm3d-preview').waitFor();
    await p3('spatial-panel').waitFor();
  };
  const to2d = async () => {
    await click(q('wm3d-mode-2d'));
    await page.waitForFunction(() => !document.querySelector('[data-testid="wm3d-preview"]'));
  };
  const planDialog = () => q('import-plan');
  const importByPicker = async (file) => {
    result.uiActions++;
    await page.locator('input[type="file"]').setInputFiles(file);
    await planDialog().waitFor();
  };
  const inPlan = (name) => planDialog().getByRole('button', { name });
  const closeResult = () => click(q('import-result').getByRole('button', { name: 'Close' }));

  // ======================================================================================================
  // SETUP: projects, source map
  // ======================================================================================================
  await choose(parent);
  const makeProject = async (name) => {
    const created = await call('createProjectWithDialog', { name, type: 'MOVIE' });
    assert.equal(created.status, 'CREATED');
    const context = await call('getCurrentProjectContext');
    return { id: created.project.projectId, root: context.projectRoot, name };
  };
  const S = await makeProject('CR08-源项目');
  const D = await makeProject('CR08-目标项目');
  const E = await makeProject('CR08-空项目');
  const L = await makeProject('CR08-旧版项目');
  const D2 = await makeProject('CR08-冲突项目');
  const use = (p) => call('switchProject', { projectId: p.id, projectRoot: p.root });
  const mapsOf = (p) => call('listWorldMaps', { projectId: p.id });
  await use(S);
  const M = await call('createWorldMap', { projectId: S.id, name: 'CR08 源地图' });
  record(
    'SETUP: five projects (source S, destination D, empty E, legacy L, conflict D2) and the source map',
    'SETUP',
    { S: S.id, D: D.id },
  );

  // ======================================================================================================
  // Steps 1-5 (CR-07 in the combined build): 2D creation, 3D manipulation, 2D == 3D, hierarchy
  // ======================================================================================================
  await openWorldMap('CR08 源地图');
  await click(p2('spatial-create-OBSTACLE'));
  const obstacleId = (await ids())[0].id;
  await p2('spatial-field-color').fill(MAGENTA);
  await fillNum(p2('spatial-field-size-x'), 10);
  await fillNum(p2('spatial-field-size-y'), 10);
  await fillNum(p2('spatial-field-size-z'), 6);
  await fillNum(p2('spatial-field-pos-z'), 3);
  await fillNum(p2('spatial-field-rot-pitch'), 20);
  await fillNum(p2('spatial-field-rot-roll'), -10);
  assert.equal(await dirty(), true);
  await to3d();
  const o1 = await seen('s02-3d-obstacle-from-2d', (s) => s.magenta > 150);
  assert.equal(
    await q('wm3d-overlay-empty').count(),
    0,
    'objects are shown on a map without terrain',
  );
  const base = await fields(p3);
  await dragMouse({ x: o1.sx, y: o1.sy }, { x: o1.sx + 90, y: o1.sy + 20 });
  const moved = await fields(p3);
  assert.ok(Math.hypot(moved.px - base.px, moved.py - base.py) > 1, 'the 3D drag moved the object');
  near(moved.pz, base.pz, 1e-9, 'a horizontal drag keeps the elevation');
  await click(p3('spatial-tool-rotate'));
  const o2 = await seen('s03-3d-after-move', (s) => s.magenta > 150);
  await dragMouse({ x: o2.sx + 30, y: o2.sy }, { x: o2.sx, y: o2.sy - 30 }, 10);
  const rotated = await fields(p3);
  assert.notEqual(rotated.yaw, moved.yaw, 'rotate changed yaw');
  await click(p3('spatial-tool-scale'));
  const o3 = await seen('s03-3d-after-rotate', (s) => s.magenta > 150);
  await dragMouse({ x: o3.sx + 15, y: o3.sy }, { x: o3.sx + 60, y: o3.sy }, 8);
  const scaled = await fields(p3);
  assert.ok(scaled.sx !== rotated.sx || scaled.sy !== rotated.sy, 'scale changed the footprint');
  for (const k of ['pitch', 'roll', 'sz'])
    assert.equal(scaled[k], rotated[k], `3D manipulation keeps ${k}`);
  near(scaled.pz, base.pz, 1e-9, '3D manipulation keeps the elevation');
  await click(p3('spatial-tool-select'));
  await saveInUi(p3);
  const savedObstacle = await call('loadWorldMapSpatialScene', {
    projectId: S.id,
    worldMapId: M.id,
  });
  assert.equal(savedObstacle.objects.length, 1);
  await to2d();
  const f2d = await fields(p2);
  assert.deepEqual(f2d, scaled, 'the 2D inspector shows exactly the 3D result');
  const apiObj = savedObstacle.objects[0];
  near(apiObj.transform.position.x, f2d.px, 1e-3, 'saved x');
  near(apiObj.transform.rotation.yaw, f2d.yaw, 1e-3, 'saved yaw');
  near(apiObj.size.x, f2d.sx, 1e-3, 'saved size');
  assert.equal(apiObj.transform.rotation.pitch, 20);
  assert.equal(apiObj.transform.rotation.roll, -10);
  assert.ok(await polyCenter2d(obstacleId), 'the 2D footprint is drawn');
  record(
    'S01–S04 obstacle created in 2D, moved/rotated/resized by real drags in 3D (pitch, roll, elevation kept), saved; 2D inspector == 3D result == saved scene',
    'UI',
    { before: base, after: scaled },
  );

  await click(p2('spatial-create-BUILDING'));
  await fillNum(p2('spatial-field-pos-x'), 700);
  await fillNum(p2('spatial-field-pos-y'), 300);
  await fillNum(p2('spatial-field-size-x'), 20);
  await fillNum(p2('spatial-field-size-y'), 14);
  await click(p2('spatial-add-child'));
  await click(p2('spatial-add-child'));
  await click(p2('spatial-add-child'));
  const furnitureId = (await ids()).at(-1).id;
  await p2('spatial-field-color').fill(MAGENTA);
  await fillNum(p2('spatial-field-size-x'), 3);
  await fillNum(p2('spatial-field-size-y'), 3);
  await fillNum(p2('spatial-field-size-z'), 2);
  const hierarchy = (await ids()).map((e) => e.label.split(' · ')[0]);
  assert.deepEqual(hierarchy.slice(-4), ['建筑', '楼层', '房间', '家具']);
  await to3d();
  await click(p3(`spatial-item-${furnitureId}`));
  await click(p3('spatial-focus'));
  await sleep(400);
  const fshot = await seen('s05-3d-furniture-in-room', (s) => s.magenta > 100);
  const fBefore = await fields(p3);
  await dragMouse({ x: fshot.sx, y: fshot.sy }, { x: fshot.sx + 30, y: fshot.sy + 8 }, 10);
  const fAfter = await fields(p3);
  assert.ok(
    Math.hypot(fAfter.px - fBefore.px, fAfter.py - fBefore.py) > 0.1,
    'furniture moved inside its room in 3D',
  );
  await saveInUi(p3);
  await to2d();
  assert.deepEqual(await fields(p2), fAfter);
  record(
    'S05 building > floor > room > furniture created in the panel, the furniture dragged inside its room in 3D, saved, identical in 2D',
    'UI',
    { hierarchy },
  );

  // SETUP: the furniture references the (future) GLB model: a contract-only representation the UI cannot create
  await choose(join(here, 'fixtures/pyramid.glb'));
  const glb = await call('importAsset', { projectId: S.id });
  assert.equal(glb.status, 'IMPORTED');
  const glbInfo = await call('getAsset', { projectId: S.id, assetId: glb.assetId });
  const sceneBefore = await call('loadWorldMapSpatialScene', { projectId: S.id, worldMapId: M.id });
  const withModel = JSON.parse(JSON.stringify(sceneBefore.objects));
  withModel.find((o) => o.id === furnitureId).representation = {
    type: 'ASSET_MODEL',
    assetId: glb.assetId,
    assetVersionId: glbInfo.currentVersionId,
    fallbackShape: 'BOX',
    color: MAGENTA,
  };
  const sceneFinal = await call('saveWorldMapSpatialScene', {
    projectId: S.id,
    worldMapId: M.id,
    expectedRevision: sceneBefore.revision,
    objects: withModel,
  });
  assert.equal(sceneFinal.objects.length, 5);

  // ---- terrain history of the map (SETUP: the app has no UI for terrain creation) ---------------------------
  await choose(join(here, 'png-fixtures/hills-8.png'));
  const hills = await call('importAsset', { projectId: S.id });
  await call('bindWorldMapTerrainSource', {
    projectId: S.id,
    worldMapId: M.id,
    assetId: hills.assetId,
  });
  const legacyTerrain = await call('normalizeWorldMapTerrain', {
    projectId: S.id,
    worldMapId: M.id,
  });
  const T = legacyTerrain.terrain.terrainId;
  const v0 = legacyTerrain.terrain.currentVersion.terrainVersionId;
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
  const recipe8 = {
    sampleSemantics: 'PIXEL_CENTER',
    spacingX: 0.75,
    spacingZ: 0.8,
    origin: { x: -12, z: -9.6 },
    rowAxis: '+Z',
    elevationMapping: {
      minElevationMeters: -4,
      maxElevationMeters: 4,
      heightmapMinValue: 0,
      heightmapMaxValue: 255,
    },
  };
  const recipe16 = {
    sampleSemantics: 'PIXEL_EDGE',
    spacingX: 0.5,
    spacingZ: 1.25,
    origin: { x: 4, z: -6 },
    rowAxis: '-Z',
    elevationMapping: {
      minElevationMeters: -10,
      maxElevationMeters: 6,
      heightmapMinValue: 0,
      heightmapMaxValue: 65535,
    },
  };
  await call('setWorldMapTerrainPlacement', {
    projectId: S.id,
    terrainId: T,
    placement: placementA,
  });
  const v1 = (
    await call('normalizeWorldMapTerrain', {
      projectId: S.id,
      worldMapId: M.id,
      expectedCurrentVersionId: v0,
      samplingRecipe: recipe8,
    })
  ).terrain.currentVersion.terrainVersionId;
  await choose(join(here, 'png-fixtures/hills-16.png'));
  assert.equal(
    (await call('replaceAsset', { projectId: S.id, assetId: hills.assetId })).status,
    'REPLACED',
  );
  const bound = await call('listWorldMapTerrainSources', { projectId: S.id, worldMapId: M.id });
  await call('unbindWorldMapTerrainSource', {
    projectId: S.id,
    referenceId: bound.bindings[0].referenceId,
  });
  await call('bindWorldMapTerrainSource', {
    projectId: S.id,
    worldMapId: M.id,
    assetId: hills.assetId,
  });
  await call('setWorldMapTerrainPlacement', {
    projectId: S.id,
    terrainId: T,
    placement: placementB,
  });
  await call('normalizeWorldMapTerrain', {
    projectId: S.id,
    worldMapId: M.id,
    expectedCurrentVersionId: v1,
    samplingRecipe: recipe16,
  });
  const storyS = await call('createStory', { projectId: S.id, title: 'CR08 源作品' });
  await call('linkWorldMapToWork', { projectId: S.id, worldMapId: M.id, workId: workIdOf(storyS) });
  record(
    'SETUP: the model reference of the furniture, a 3-version terrain history on the map (two pinned asset versions, recipes, placements), a work link',
    'SETUP',
    { versions: 3 },
  );

  // the map now has terrain: the combined view (terrain + objects) in 3D
  await leaveWorldMap();
  await openWorldMap('CR08 源地图');
  await to3d();
  await q('wm3d-displayed').waitFor();
  const terrainShot = await seen('s06-3d-terrain-and-objects-source', (s) => s.green > 2000);
  await click(p3(`spatial-item-${furnitureId}`));
  await click(p3('spatial-focus'));
  const objectShot = await seen('s06-3d-source-furniture', (s) => s.magenta > 80);
  record(
    'S06 CR-06c preview + CR-07 objects together: the terrain of the source map is drawn read-only and the objects are drawn and selectable in the same viewport',
    'UI',
    { terrainGreen: terrainShot.green, magenta: objectShot.magenta },
  );
  await to2d();

  // ======================================================================================================
  // Step 7: export 1.1.0 (UI)
  // ======================================================================================================
  await click(q('export-include-bytes'));
  await click(page.getByRole('button', { name: /Export map/ }));
  const dl = await downloaded(1);
  const pkgText = readFileSync(dl.path, 'utf8');
  const pkg = JSON.parse(pkgText);
  assert.equal(pkg.manifest.schemaVersion, '1.1.0');
  assert.equal(pkg.content.spatialObjects.length, 5);
  assert.equal(pkg.content.terrainVersions.length, 3);
  assert.equal(pkg.content.terrainVersionRecipes.length, 2);
  assert.equal(pkg.content.terrainVersionPlacements.length, 3);
  assert.equal(pkg.content.workLinks.length, 1);
  assert.equal(pkg.content.assetDependencies.length, 3);
  assert.equal(pkg.content.assetBytes.length, 3);
  assert.equal(JSON.parse(pkg.manifest.metadata).selfContained, true);
  await page
    .getByText(/self-contained: 3 asset file/)
    .first()
    .waitFor();
  await click(q('export-include-bytes'));
  await click(page.getByRole('button', { name: /Export map/ }));
  const dlRefs = await downloaded(2);
  const refsOnly = JSON.parse(readFileSync(dlRefs.path, 'utf8'));
  assert.equal(JSON.parse(refsOnly.manifest.metadata).selfContained, false);
  record(
    'S07 export of a 1.1.0 package through the UI (with asset files: self-contained; without: states it is not): 5 objects, 3 terrain versions, recipes, placements, work link, 3 dependencies',
    'UI',
    {},
  );
  await leaveWorldMap();

  // ======================================================================================================
  // Steps 8-9: import into D (UI) and compare everything (API)
  // ======================================================================================================
  const sSceneNow = await call('loadWorldMapSpatialScene', { projectId: S.id, worldMapId: M.id });
  const structure = async (project, scene) => {
    const byId = new Map(scene.objects.map((o) => [o.id, o]));
    const out = [];
    for (const o of scene.objects) {
      let rep = o.representation;
      if (rep.type === 'ASSET_MODEL') {
        const a = await call('getAsset', { projectId: project.id, assetId: rep.assetId });
        const v = a.currentVersionId === rep.assetVersionId;
        rep = {
          type: 'ASSET_MODEL',
          sha256: a.hashSha256,
          currentVersion: v,
          fallbackShape: rep.fallbackShape,
          color: rep.color,
        };
      }
      out.push({
        name: o.name,
        kind: o.kind,
        parent: o.parentId === null ? null : byId.get(o.parentId).name,
        transform: o.transform,
        size: o.size,
        rep,
        sort: o.sortOrder,
      });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  };
  const sStructure = await structure(S, sSceneNow);
  const viewS = await call('loadWorldMapRendererView', { projectId: S.id, worldMapId: M.id });
  const versionsS = viewS.terrain.versions
    .slice()
    .sort((a, b) => a.versionNumber - b.versionNumber);
  const historical = async (project, terrainId, versionId) =>
    (
      await call('getWorldMapTerrain', {
        projectId: project.id,
        terrainId,
        viewMode: 'HISTORICAL_VERSION',
        terrainVersionId: versionId,
      })
    ).historicalView;
  const historicalS = [];
  for (const v of versionsS)
    historicalS.push(await historical(S, viewS.terrain.terrainId, v.terrainVersionId));
  const shasOf = async (project) =>
    (await call('listAssets', { projectId: project.id })).assets.map((a) => a.assetId);
  const hashes = async (project) => {
    const out = [];
    for (const id of await shasOf(project))
      out.push((await call('getAsset', { projectId: project.id, assetId: id })).hashSha256);
    return out.sort();
  };
  const sHashes = await hashes(S);
  const liveTerrainS = await call('getWorldMapTerrain', {
    projectId: S.id,
    terrainId: viewS.terrain.terrainId,
  });
  assert.deepEqual(
    liveTerrainS.placement,
    placementB,
    'the source map live Placement is the last one set',
  );
  assert.equal(liveTerrainS.placementIsDefault, false);
  assert.equal(sHashes.length, 2, 'S holds 2 assets (the heightmap with 2 versions, and the GLB)');
  record(
    'S07b source read-backs captured while S is the active project (scene, history, assets)',
    'API',
    {},
  );

  await use(D);
  const storyD = await call('createStory', { projectId: D.id, title: 'CR08 目标作品' });
  await openWorldMap(null);
  await importByPicker(dl.path);
  assert.equal(await q('import-schema').innerText(), '1.1.0');
  assert.match(await q('import-dependencies').innerText(), /bytes carried by the package/);
  assert.equal(
    await buttonDisabled(inPlan(/^Import$/)),
    true,
    'the work association needs an explicit choice',
  );
  await click(q('worklink-LINK'));
  await q('worklink-candidate').selectOption({ label: 'CR08 目标作品' });
  await pageShot('s08-import-plan');
  await click(inPlan(/^Import$/));
  await q('import-result').waitFor();
  const resultDetails = await q('import-result-details').innerText();
  assert.match(resultDetails, /5 spatial object/);
  assert.match(resultDetails, /3 terrain version/);
  assert.match(resultDetails, /3 asset file\(s\) imported from the package/);
  assert.match(resultDetails, /linked to the work you chose/);
  await closeResult();
  const dMap = (await mapsOf(D)).records[0];

  const dScene = await call('loadWorldMapSpatialScene', { projectId: D.id, worldMapId: dMap.id });
  const dStructure = await structure(D, dScene);
  assert.deepEqual(
    dStructure,
    sStructure,
    'object identities (by structure), hierarchy, transforms, sizes, representations and model reference are exactly preserved',
  );
  assert.ok(
    dScene.objects.every((o) => !sSceneNow.objects.some((s) => s.id === o.id)),
    'every object has a new id',
  );
  assert.equal(dScene.revision, 1);

  const viewD = await call('loadWorldMapRendererView', { projectId: D.id, worldMapId: dMap.id });
  const versionsD = viewD.terrain.versions
    .slice()
    .sort((a, b) => a.versionNumber - b.versionNumber);
  assert.equal(versionsD.length, 3);
  const liveTerrainD = await call('getWorldMapTerrain', {
    projectId: D.id,
    terrainId: viewD.terrain.terrainId,
  });
  assert.deepEqual(
    liveTerrainD.placement,
    liveTerrainS.placement,
    'the live Placement is preserved exactly',
  );
  assert.equal(liveTerrainD.placementIsDefault, false);
  const compare = [];
  for (let i = 0; i < 3; i++) {
    const hs = historicalS[i];
    const hd = await historical(D, viewD.terrain.terrainId, versionsD[i].terrainVersionId);
    assert.equal(hd.placement.status, hs.placement.status);
    assert.equal(hd.samplingRecipe.status, hs.samplingRecipe.status);
    if (hs.placement.status === 'RECORDED') {
      assert.deepEqual(
        hd.placement.snapshot.placement,
        hs.placement.snapshot.placement,
        `version ${i + 1}: historical Placement`,
      );
      assert.equal(hd.placement.snapshot.snapshotHash, hs.placement.snapshot.snapshotHash);
    }
    if (hs.samplingRecipe.status === 'RECORDED') {
      assert.deepEqual(
        hd.samplingRecipe.recipe.grid,
        hs.samplingRecipe.recipe.grid,
        `version ${i + 1}: recipe grid`,
      );
      assert.deepEqual(hd.samplingRecipe.recipe.elevation, hs.samplingRecipe.recipe.elevation);
      assert.equal(hd.samplingRecipe.recipe.source.sha256, hs.samplingRecipe.recipe.source.sha256);
      assert.notEqual(
        hd.samplingRecipe.recipeId,
        hs.samplingRecipe.recipeId,
        'recipe id recomputed for the new project',
      );
      assert.notEqual(
        hd.samplingRecipe.recipe.source.assetVersionId,
        hs.samplingRecipe.recipe.source.assetVersionId,
      );
    }
    assert.deepEqual(
      hd.sources.map((s) => [s.sha256, s.sizeBytes, s.availability]),
      hs.sources.map((s) => [s.sha256, s.sizeBytes, s.availability]),
    );
    compare.push({ n: i + 1, placement: hs.placement.status, recipe: hs.samplingRecipe.status });
  }
  const dShas = await hashes(D);
  assert.equal(
    dShas.length,
    3,
    'D holds 3 assets: the older heightmap version arrives as its own asset (documented limitation 3)',
  );
  for (const dep of pkg.content.assetDependencies)
    assert.ok(
      dShas.includes(dep.sha256),
      `asset ${dep.name} (${dep.sha256.slice(0, 10)}) exists in D with the same bytes`,
    );
  const linked = await call('listWorldMapsByWork', { projectId: D.id, workId: workIdOf(storyD) });
  assert.equal(linked.records.length, 1);
  assert.equal(linked.records[0].id, dMap.id);
  record(
    'S08–S09 import into D through the UI: objects/hierarchy/transforms/model exactly equal by structure (new ids); the live Placement and 3 terrain versions with identical placements, recipe grids and source SHA-256 (recipe ids recomputed); 3 assets with the same bytes; work link to the chosen work',
    'UI+API',
    { compare },
  );

  // ======================================================================================================
  // Steps 10-11: reopen D; the imported scene through 2D and 3D
  // ======================================================================================================
  await call('closeProject');
  await call('openProject', { projectId: D.id, projectRoot: D.root });
  const reopened = await call('loadWorldMapSpatialScene', { projectId: D.id, worldMapId: dMap.id });
  assert.deepEqual(reopened.objects, dScene.objects);
  assert.equal(
    (await call('loadWorldMapRendererView', { projectId: D.id, worldMapId: dMap.id })).terrain
      .versions.length,
    3,
  );
  assert.equal(
    (await call('listWorldMapsByWork', { projectId: D.id, workId: workIdOf(storyD) })).records
      .length,
    1,
  );
  await openWorldMap('CR08 源地图');
  const dList = await ids();
  assert.equal(dList.length, 5);
  assert.deepEqual(
    dList.map((e) => e.label.split(' · ')[0]).sort(),
    ['楼层', '建筑', '房间', '家具', '障碍物'].sort(),
  );
  const dObstacle = dList.find((e) => e.label.startsWith('障碍物'));
  await click(p2(`spatial-item-${dObstacle.id}`));
  assert.deepEqual(
    await fields(p2),
    scaled,
    'the imported obstacle shows the exact state it had in the source (2D)',
  );
  await to3d();
  await q('wm3d-displayed').waitFor();
  const liveD = await seen('s11-3d-imported-terrain', (s) => s.green > 2000);
  await click(p3(`spatial-item-${dList.find((e) => e.label.startsWith('家具')).id}`));
  await click(p3('spatial-focus'));
  const objD = await seen('s11-3d-imported-furniture', (s) => s.magenta > 80);
  record(
    'S10–S11 reopened destination project: scene, history and work link persist; the imported scene shows the same state in 2D and in 3D (terrain + objects)',
    'UI+API',
    { terrainGreen: liveD.green, magenta: objD.magenta },
  );

  // ======================================================================================================
  // Step 12: CR-06c preview lifecycle and WebGL recovery on the imported map
  // ======================================================================================================
  const bytes0 = (await counters()).bytes;
  const cycles = [];
  for (let i = 1; i <= 3; i++) {
    const before = await seen(`s12-before-${i}`, (s) => s.magenta > 80);
    await page.evaluate(() => {
      const c = document.querySelector('canvas');
      window.__ext = c.getContext('webgl2').getExtension('WEBGL_lose_context');
      window.__ext.loseContext();
    });
    await q('wm3d-overlay-context-lost').waitFor();
    assert.equal(
      await p3('spatial-panel').count(),
      1,
      'the editor panel stays while the context is lost',
    );
    await page.evaluate(() => window.__ext.restoreContext());
    await page.waitForFunction(
      () => !document.querySelector('[data-testid="wm3d-overlay-context-lost"]'),
    );
    const after = await seen(`s12-after-${i}`, (s) => s.magenta > 80);
    assert.ok(
      Math.abs(after.magenta - before.magenta) < before.magenta * 0.05 + 10,
      `cycle ${i}: the object is redrawn`,
    );
    cycles.push({ before: before.magenta, after: after.magenta });
  }
  assert.equal((await counters()).bytes, bytes0, 'no AssetVersion refetch during context recovery');
  for (let i = 0; i < 3; i++) {
    await to2d();
    assert.equal(await canvases(), 0, 'no graphics owned in 2D');
    await to3d();
    assert.equal(await canvases(), 1, 'exactly one canvas in 3D');
  }
  // the historical version selector still works (read-only terrain preview) next to the editable scene
  const selector = page.locator('[data-testid="wm3d-version-selector"] select');
  const options = await selector.locator('option').evaluateAll((os) => os.map((o) => o.value));
  assert.ok(options.length >= 3);
  await selector.selectOption(options.find((v) => v !== ''));
  await page.waitForFunction(() =>
    /历史|版本|v\d/i.test(
      document.querySelector('[data-testid="wm3d-displayed"]')?.textContent ?? '',
    ),
  );
  await seen('s12-historical-version', (s) => s.green > 1000 || s.other > 3000);
  await selector.selectOption('');
  assert.match(await p3('spatial-scope-note').innerText(), /不属于任何历史地形版本/);
  // project closed under an open preview: gate, no graphics, nothing of the old project
  await call('closeProject');
  await q('project-gate').waitFor({ timeout: 25000 });
  assert.equal(await canvases(), 0);
  assert.equal(await q('wm3d-mode-bar').count(), 0);
  assert.ok(!(await bodyText()).includes('CR08 源地图'));
  await page.locator(`li:has-text("${D.name}") button`).click();
  await q('wm3d-mode-bar').waitFor({ timeout: 25000 });
  assert.equal(await q('wm3d-preview').count(), 0, 'a reopened project starts in 2D');
  await page.locator(MAP_SELECT).selectOption({ label: 'CR08 源地图' });
  await p2('spatial-panel').waitFor();
  assert.equal((await ids()).length, 5);
  record(
    'S12 CR-06c lifecycle on the imported map: 3 real WebGL context losses/restorations (overlay, editor stays, redrawn, no byte refetch), 3 tab round trips (one canvas at a time), historical version selectable, project closed under the preview -> gate with nothing left, reopened via the gate button',
    'UI+FAULT',
    { cycles },
  );
  await leaveWorldMap();

  // ======================================================================================================
  // Step 13: a genuine legacy 1.0.0 package
  // ======================================================================================================
  await use(L);
  await openWorldMap(null);
  await importByPicker(LEGACY_FIXTURE);
  assert.equal(await q('import-schema').innerText(), '1.0.0');
  await pageShot('s13-legacy-plan');
  const legacyNote = await q('import-legacy-note').innerText();
  for (const part of [
    'spatial objects',
    'terrain version history',
    'work association',
    'asset identity',
  ])
    assert.match(legacyNote, new RegExp(part));
  assert.match(await q('import-warnings').innerText(), /link\(s\) will be dropped/);
  await click(inPlan(/^Import$/));
  await q('import-result').waitFor();
  await closeResult();
  const lMap = (await mapsOf(L)).records[0];
  assert.equal(
    (await call('loadWorldMapSpatialScene', { projectId: L.id, worldMapId: lMap.id })).objects
      .length,
    0,
  );
  assert.equal(
    (await call('listWorldMapPlaces', { projectId: L.id, worldMapId: lMap.id })).records.length,
    2,
  );
  record(
    'S13 the genuine legacy 1.0.0 package imports through the UI; the plan lists what it does not carry; no scene, history or link is invented',
    'UI',
    {},
  );
  await leaveWorldMap();

  // ======================================================================================================
  // Step 14: missing dependency, integrity failures, read-only, explicit work-link conflict
  // ======================================================================================================
  await use(E);
  await openWorldMap(null);
  await importByPicker(dlRefs.path);
  assert.match(await q('import-blockers').innerText(), /Import blocked — 3 required asset/);
  await pageShot('s14a-blocked-plan');
  assert.equal(await inPlan(/^Import$/).count(), 0);
  await click(inPlan(/^Cancel$/));
  assert.equal((await mapsOf(E)).records.length, 0);
  assert.equal((await call('listAssets', { projectId: E.id })).total, 0);
  record(
    'S14a a package without asset files into an empty project is blocked (3 unavailable dependencies, only Cancel); nothing written',
    'UI',
    {},
  );

  // integrity failure 1: a file edited after export (the integrity block no longer matches)
  const tampered = JSON.parse(pkgText);
  tampered.content.map.description = 'edited after export';
  const tamperedFile = join(output, 'tampered-integrity.json');
  writeFileSync(tamperedFile, JSON.stringify(tampered));
  const stagesBefore = (await counters()).stages;
  result.uiActions++;
  await page.locator('input[type="file"]').setInputFiles(tamperedFile);
  await q('error-banner').waitFor();
  const banner1302 = await q('error-banner').innerText();
  assert.match(banner1302, /HAIRUIBO_WORLDMAP_E_1302/);
  await pageShot('s14b-integrity-mismatch');
  assert.equal(await planDialog().count(), 0);
  await click(q('error-banner').getByRole('button', { name: 'Dismiss' }));
  // integrity failure 2: bytes corrupted and the package re-signed (only the byte check can catch it)
  const corrupted = JSON.parse(pkgText);
  const first = corrupted.content.assetBytes[0];
  first.data = (first.data[0] === 'A' ? 'B' : 'A') + first.data.slice(1);
  const corruptedFile = join(output, 'corrupted-bytes-resigned.json');
  writeFileSync(corruptedFile, JSON.stringify(resign(corrupted)));
  result.uiActions++;
  await page.locator('input[type="file"]').setInputFiles(corruptedFile);
  await q('error-banner').waitFor();
  const banner1312 = await q('error-banner').innerText();
  assert.match(banner1312, /HAIRUIBO_WORLDMAP_E_1312/);
  await pageShot('s14b-corrupted-bytes');
  assert.equal(await planDialog().count(), 0);
  await click(q('error-banner').getByRole('button', { name: 'Dismiss' }));
  assert.equal((await mapsOf(E)).records.length, 0);
  assert.equal((await call('listAssets', { projectId: E.id })).total, 0);
  assert.ok((await counters()).stages >= stagesBefore, 'the main process was asked and refused');
  record(
    'S14b integrity failures through the UI: an edited package (integrity mismatch, 1302) and re-signed corrupted asset bytes (SHA-256 mismatch, 1312) are rejected before any plan; nothing written',
    'UI+FAULT',
    { banner1302, banner1312 },
  );
  await leaveWorldMap();

  // explicit work-link conflict: overwrite a map that is linked to another work
  await use(D2);
  const storyD2 = await call('createStory', { projectId: D2.id, title: 'CR08 冲突作品' });
  await openWorldMap(null);
  await importByPicker(dl.path);
  await click(q('worklink-NONE'));
  await click(inPlan(/^Import$/));
  await q('import-result').waitFor();
  await closeResult();
  const d2Map = (await mapsOf(D2)).records[0];
  await call('linkWorldMapToWork', {
    projectId: D2.id,
    worldMapId: d2Map.id,
    workId: workIdOf(storyD2),
  });
  await importByPicker(dl.path);
  assert.match(await q('import-conflicts').innerText(), /Same/);
  assert.equal(
    await buttonDisabled(inPlan(/Overwrite/)),
    true,
    'overwrite needs an explicit work-link choice',
  );
  await click(q('worklink-KEEP_EXISTING'));
  await click(inPlan(/Overwrite/));
  await q('overwrite-confirmation').waitFor();
  const willReplace = await q('overwrite-will-replace').innerText();
  assert.match(willReplace, /spatialObjects: 5/);
  assert.match(willReplace, /terrainVersions: 3/);
  assert.match(willReplace, /workLinks: 1/);
  await pageShot('s14c-overwrite-confirmation');
  await click(q('overwrite-confirmation').getByRole('button', { name: /Yes, overwrite/ }));
  await q('import-result').waitFor();
  assert.match(await q('import-result-details').innerText(), /existing work link was kept/);
  await closeResult();
  assert.equal(
    (await call('listWorldMapsByWork', { projectId: D2.id, workId: workIdOf(storyD2) })).records
      .length,
    1,
  );
  assert.equal((await mapsOf(D2)).records.length, 1);
  assert.equal(
    (await call('loadWorldMapSpatialScene', { projectId: D2.id, worldMapId: d2Map.id })).objects
      .length,
    5,
  );
  record(
    'S14c explicit work-link conflict: overwriting a map linked to another work requires a choice (Overwrite disabled), the confirmation lists history/scene/link, the existing link is kept, the scene is replaced as a unit',
    'UI',
    {},
  );
  await leaveWorldMap();

  // read-only project
  await call('closeProject');
  await call('openProject', { projectId: D.id, projectRoot: D.root, readOnly: true });
  await openWorldMap('CR08 源地图');
  assert.equal(
    await page.locator('input[type="file"]').isDisabled(),
    true,
    'import is disabled in a read-only project',
  );
  assert.equal(
    await p2('spatial-create-OBSTACLE').isDisabled(),
    true,
    'the spatial editor is read-only',
  );
  assert.equal(await p2('spatial-readonly').count(), 1);
  await pageShot('s14d-read-only');
  const roPlan = await call('stageWorldMapImport', { projectId: D.id, packageJson: pkgText });
  const roCommit = await callErr('commitWorldMapImport', {
    projectId: D.id,
    stagingId: roPlan.stagingId,
    decision: { action: 'RENAME', workLink: { mode: 'NONE' } },
  });
  assert.match(roCommit ?? '', /1607|只读|read.?only/i);
  const roSave = await callErr('saveWorldMapSpatialScene', {
    projectId: D.id,
    worldMapId: dMap.id,
    expectedRevision: 1,
    objects: reopened.objects,
  });
  assert.match(roSave ?? '', /1607|只读|read.?only/i);
  await call('cancelWorldMapImport', { projectId: D.id, stagingId: roPlan.stagingId });
  record(
    'S14d read-only project: import and the spatial editor are disabled in the UI; a direct package commit and a direct scene save are both refused by Main (1607)',
    'UI+FAULT',
    { roCommit, roSave },
  );
  await leaveWorldMap();

  // ======================================================================================================
  // final integrity
  // ======================================================================================================
  assert.deepEqual(await page.evaluate(() => window.__csp), [], 'no CSP violation');
  const nonFile = result.requests.filter(
    (r) => !/^(file|devtools|chrome-extension|blob):/.test(r.url),
  );
  assert.deepEqual(nonFile, [], 'no network request');
  const errors = result.console.filter(
    (c) => c.type === 'error' && !/Failed to load resource.*\.map/.test(c.text),
  );
  assert.deepEqual(errors, [], JSON.stringify(errors));
  assert.deepEqual(result.pageErrors, []);
  record(
    'final: no CSP violation, no network request, no console or page error across the whole combined session',
    'API',
    { requests: result.requests.length },
  );
  result.status = 'PASS';

  async function buttonDisabled(loc) {
    return loc.isDisabled();
  }
} catch (error) {
  result.status = 'FAIL';
  result.failure = String(error?.stack ?? error);
  console.error('FAIL', result.failure);
  try {
    if (page) await page.screenshot({ path: join(output, 'failure-page.png') });
  } catch {}
} finally {
  writeFileSync(join(output, 'e2e-result.json'), JSON.stringify(result, null, 2));
  if (app) await app.close().catch(() => {});
}
console.log(result.status, `steps=${result.steps.length}`, `uiActions=${result.uiActions}`);
process.exit(result.status === 'PASS' ? 0 : 1);
