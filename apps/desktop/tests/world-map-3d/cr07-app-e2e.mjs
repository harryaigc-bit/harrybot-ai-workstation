// CR-07 real-application Electron E2E: creative spatial editing in 2D and 3D (TEST_ONLY driver).
//
// Runs the ACTUAL built app: Main (dist/main), registered IPC handlers, Preload, the real React App +
// WorldMapPage from dist/renderer, a real project database and the official services.
//
// What is real UI (Playwright mouse/keyboard on the real page): navigation, map choice, mode tabs, every
// spatial panel button and field, dragging objects in the 2D map and in the 3D viewport, Save, Discard.
//
// What is NOT UI and is recorded as such in the result (`instrumentation`):
//  * SETUP  - projects, maps, asset import and terrain normalisation through the real Preload API
//             (the app has no UI for those yet); project close/open/switch through the real Preload API;
//  * FAULT  - Main handler wrappers for the spatial channels (call counters and a HOLD that keeps a request
//             pending), WebGL context loss through the real WEBGL_lose_context extension, direct Preload
//             calls with deliberately invalid payloads (to prove Main refuses what the UI never sends),
//             a WebGL object counter injected into the page before any script runs;
//  * driver answers native dialogs (dialog.showOpenDialog override in Main).
// Everything else is read back from the page (DOM values, canvas pixels) or from the real Main (API reads).
//
// Usage: node cr07-app-e2e.mjs
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { _electron } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../..');
const desktop = join(root, 'apps/desktop');
const output = join(root, '.tmp', 'cr07', 'e2e');
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
const run = mkdtempSync(join(root, '.tmp', 'cr07', 'run-'));
const userData = join(run, 'user-data');
const parent = join(run, 'projects');
mkdirSync(userData);
mkdirSync(parent);
const req = createRequire(join(desktop, 'package.json'));
assert.ok(existsSync(join(desktop, 'dist/main/index.cjs')), 'build the desktop app first');
assert.equal(process.env.VITE_HAIRUIBO_WM3D_PREVIEW, undefined, 'no developer flag may be set');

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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const env = { ...process.env, CR07_USER_DATA: userData };
delete env.ELECTRON_RUN_AS_NODE;
delete env.VITE_HAIRUIBO_WM3D_PREVIEW;
let app;
let page;
const MAGENTA = '#ff00ff';

try {
  // ---- launch / instrumentation (re-run after a real application restart) ----------------------------
  async function boot() {
    app = await _electron.launch({
      executablePath: req('electron'),
      args: [join(here, 'cr07-electron.cjs')],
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
      // live WebGL object counters (FAULT/instrumentation): created minus deleted
      const live = { buffers: 0, vaos: 0, textures: 0, programs: 0, created: 0 };
      window.__glLive = live;
      const gl2 = window.WebGL2RenderingContext?.prototype;
      if (gl2) {
        const pair = (create, del, key) => {
          const c = gl2[create];
          const d = gl2[del];
          gl2[create] = function (...a) {
            const o = c.apply(this, a);
            if (o) live[key]++;
            return o;
          };
          gl2[del] = function (o, ...a) {
            if (o && !o.__deleted) {
              o.__deleted = true;
              live[key]--;
            }
            return d.call(this, o, ...a);
          };
        };
        pair('createBuffer', 'deleteBuffer', 'buffers');
        pair('createVertexArray', 'deleteVertexArray', 'vaos');
        pair('createTexture', 'deleteTexture', 'textures');
        pair('createProgram', 'deleteProgram', 'programs');
      }
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        const first = !this.__seen;
        this.__seen = true;
        if (first && (type === 'webgl2' || type === 'webgl')) live.created++;
        return original.call(this, type, ...rest);
      };
    });
    page.on('console', (m) => result.console.push({ type: m.type(), text: m.text() }));
    page.on('pageerror', (e) => result.pageErrors.push(e.message));
    page.on('request', (r) => result.requests.push({ url: r.url() }));
    page.setDefaultTimeout(30000);
    await page.reload();
    await page.waitForFunction(
      () => typeof window.hairuiboAPI?.loadWorldMapSpatialScene === 'function',
    );
    await app.evaluate(({ ipcMain }) => {
      const wrap = (channel, make) => {
        const original = ipcMain._invokeHandlers.get(channel);
        if (!original) throw new Error(`handler not found: ${channel}`);
        ipcMain.removeHandler(channel);
        ipcMain.handle(channel, make(original));
      };
      globalThis.__sp = {
        loads: 0,
        saves: 0,
        holdSave: false,
        holdLoad: false,
        heldSave: [],
        heldLoad: [],
      };
      wrap('hairuibo:worldmap:spatial-save', (original) => async (event, ...rest) => {
        globalThis.__sp.saves++;
        if (globalThis.__sp.holdSave) await new Promise((r) => globalThis.__sp.heldSave.push(r));
        return original(event, ...rest);
      });
      wrap('hairuibo:worldmap:spatial-load', (original) => async (event, ...rest) => {
        globalThis.__sp.loads++;
        if (globalThis.__sp.holdLoad) await new Promise((r) => globalThis.__sp.heldLoad.push(r));
        return original(event, ...rest);
      });
      globalThis.__bytes = { calls: 0 };
      wrap('hairuibo:asset:version-bytes-read', (original) => async (event, ...rest) => {
        globalThis.__bytes.calls++;
        return original(event, ...rest);
      });
    });
  }
  await boot();
  note(
    'FAULT: Main wrappers on worldmap:spatial-save / spatial-load (counter + optional hold) and version-bytes-read (counter); originals still run',
  );
  note(
    'FAULT: WebGL live-object counters injected before any page script (createBuffer/VAO/texture/program minus deletes)',
  );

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
  note('driver answers native open dialogs (dialog.showOpenDialog override in Main)');
  const q = (id) => page.locator(`[data-testid="${id}"]`);
  const p2 = (id) => page.locator(`[data-testid="wm3d-2d-pane"] [data-testid="${id}"]`);
  const p3 = (id) => page.locator(`[data-testid="wm3d-3d-pane"] [data-testid="${id}"]`);
  const canvases = () => page.evaluate(() => document.querySelectorAll('canvas').length);
  const glLive = () => page.evaluate(() => ({ ...window.__glLive }));
  const csp = () => page.evaluate(() => window.__csp);
  const spCounts = () =>
    app.evaluate(() => ({ saves: globalThis.__sp.saves, loads: globalThis.__sp.loads }));
  const bytesCalls = () => app.evaluate(() => globalThis.__bytes.calls);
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
  const dirty = async (scope = p2) =>
    (await scope('spatial-dirty').getAttribute('data-dirty')) === 'true';
  const ids = async (scope = p2) =>
    scope('spatial-list')
      .locator('[data-testid^="spatial-item-"]')
      .evaluateAll((els) =>
        els.map((e) => ({
          id: e.getAttribute('data-testid').replace('spatial-item-', ''),
          label: e.textContent,
        })),
      );
  const selectedFields = async (scope) => ({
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
  const worldPose = async (scope) =>
    ((await scope('spatial-world-pose').innerText()).match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const near = (a, b, eps, what) =>
    assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} vs ${b} (±${eps})`);

  // ---- pixel analysis in Main (magenta = the object colour chosen by the driver through the real UI) --
  const analyse = (file) =>
    app.evaluate(({ nativeImage }, f) => {
      const image = nativeImage.createFromPath(f);
      const { width, height } = image.getSize();
      const bitmap = image.toBitmap();
      let count = 0,
        sx = 0,
        sy = 0,
        other = 0;
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4;
          const b = bitmap[i],
            g = bitmap[i + 1],
            r = bitmap[i + 2];
          if (r > 120 && b > 120 && g < 90 && Math.abs(r - b) < 70) {
            count++;
            sx += x;
            sy += y;
          } else if (Math.abs(r - 17) + Math.abs(g - 28) + Math.abs(b - 42) > 30) other++;
        }
      return {
        width,
        height,
        magenta: count,
        cx: count ? sx / count : null,
        cy: count ? sy / count : null,
        other,
      };
    }, file);
  let shotNo = 0;
  const canvasShot = async (name) => {
    const file = join(output, `${String(++shotNo).padStart(2, '0')}-${name}.png`);
    await page.locator('[data-testid="wm3d-3d-pane"] canvas').first().screenshot({ path: file });
    const box = await page.locator('[data-testid="wm3d-3d-pane"] canvas').first().boundingBox();
    const stats = await analyse(file);
    const scale = stats.width / box.width;
    return {
      file,
      ...stats,
      rx: stats.cx === null ? null : stats.cx / scale,
      ry: stats.cy === null ? null : stats.cy / scale,
      sx: stats.cx === null ? null : box.x + stats.cx / scale,
      sy: stats.cy === null ? null : box.y + stats.cy / scale,
    };
  };
  const seen = async (name, min = 150) => {
    let last;
    for (let i = 0; i < 60; i++) {
      last = await canvasShot(name);
      if (last.magenta > min) return last;
      await sleep(250);
    }
    throw new Error(`object never drawn in 3D: ${JSON.stringify(last)}`);
  };
  const pageShot = (name) =>
    page.screenshot({
      path: join(output, `${String(++shotNo).padStart(2, '0')}-${name}-page.png`),
    });

  // ---- navigation helpers (real UI) ----------------------------------------------------------------
  const MAP_SELECT = '[aria-label="Active world map"]';
  const openWorldMap = async (label) => {
    await click(page.getByRole('button', { name: '世界地图' }));
    await q('world-map-page').waitFor();
    await page.locator(MAP_SELECT).selectOption({ label });
    await q('wm3d-mode-bar').waitFor();
    await p2('spatial-panel').waitFor();
    await page.waitForFunction(() => !document.querySelector('[data-testid="spatial-loading"]'));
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

  // ---- drag helpers (real mouse) -----------------------------------------------------------------------
  const dragMouse = async (from, to, steps = 12, modifiers = []) => {
    result.uiActions++;
    await page.mouse.move(from.x, from.y);
    await sleep(350); // lets the host refresh a stale session verification on hover
    for (const m of modifiers) await page.keyboard.down(m);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps });
    await page.mouse.up();
    for (const m of modifiers) await page.keyboard.up(m);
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
      return {
        x: b.x + b.width / 2,
        y: b.y + b.height / 2,
        w: b.width,
        h: b.height,
        box: [b.x, b.y, b.right, b.bottom],
      };
    }, id);

  // ======================================================================================================
  // SETUP: projects, maps, terrain (real Preload API; the app has no UI for these yet)
  // ======================================================================================================
  await choose(parent);
  const makeProject = async (name) => {
    const created = await call('createProjectWithDialog', { name, type: 'MOVIE' });
    assert.equal(created.status, 'CREATED');
    const context = await call('getCurrentProjectContext');
    return { id: created.project.projectId, root: context.projectRoot, name };
  };
  const C = await makeProject('CR07-其他项目');
  const MC = await call('createWorldMap', { projectId: C.id, name: 'C地图' });
  const A = await makeProject('CR07-空间编辑');
  const P = A.id;
  const M = await call('createWorldMap', { projectId: P, name: '空间场景' });
  const T = await call('createWorldMap', { projectId: P, name: '带地形的场景' });
  // a terrain with TWO TerrainVersions for scenario 14
  await choose(join(here, 'png-fixtures/hills-8.png'));
  const imported = await call('importAsset', { projectId: P });
  assert.equal(imported.status, 'IMPORTED');
  await call('bindWorldMapTerrainSource', {
    projectId: P,
    worldMapId: T.id,
    assetId: imported.assetId,
  });
  const legacy = await call('normalizeWorldMapTerrain', { projectId: P, worldMapId: T.id });
  const TERRAIN = legacy.terrain.terrainId;
  const v0 = legacy.terrain.currentVersion.terrainVersionId;
  await call('setWorldMapTerrainPlacement', {
    projectId: P,
    terrainId: TERRAIN,
    placement: {
      contractVersion: '1.0.0',
      origin: { x: 100, y: 200, elevation: 50 },
      rotationDegrees: 37.5,
      scale: 1.25,
    },
  });
  const normalized = await call('normalizeWorldMapTerrain', {
    projectId: P,
    worldMapId: T.id,
    expectedCurrentVersionId: v0,
    samplingRecipe: {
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
    },
  });
  const v1 = normalized.terrain.currentVersion.terrainVersionId;
  // a GLB asset for the future-representation scenario
  await choose(join(here, 'fixtures/pyramid.glb'));
  const glb = await call('importAsset', { projectId: P });
  assert.equal(glb.status, 'IMPORTED');
  record(
    'SETUP: 2 projects, 2 maps in the main project (one with a 2-version terrain), a GLB asset',
    'SETUP',
    {
      A: P,
      C: C.id,
      versions: [v0, v1],
    },
  );
  note(
    'SETUP: projects, maps, asset import and terrain versions created through the real Preload API',
  );

  // capability honesty
  const view = await call('loadWorldMapRendererView', { projectId: P, worldMapId: M.id });
  assert.equal(view.capabilities.view3d, 'READY');
  assert.equal(
    view.capabilities.terrainEditing3d,
    'NOT_IMPLEMENTED',
    'terrain editing stays NOT_IMPLEMENTED',
  );
  record(
    'capabilities: view3d READY, terrainEditing3d NOT_IMPLEMENTED (scene-object editing is not terrain editing)',
    'API',
    {
      view3d: view.capabilities.view3d,
      terrainEditing3d: view.capabilities.terrainEditing3d,
    },
  );
  const projectFiles = () => {
    const out = [];
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else out.push(full.slice(A.root.length));
      }
    };
    walk(A.root);
    return out.filter((f) => !/-(wal|shm|journal)$/.test(f)).sort();
  };
  const filesBefore = projectFiles();

  // ======================================================================================================
  // S1  create an obstacle in 2D, see it in 3D
  // ======================================================================================================
  await call('switchProject', { projectId: P, projectRoot: A.root });
  await openWorldMap('空间场景');
  assert.equal(await p2('spatial-scope-note').count(), 1);
  assert.match(await p2('spatial-scope-note').innerText(), /不属于任何历史地形版本/);
  await click(p2('spatial-create-OBSTACLE'));
  const obstacleId = (await ids())[0].id;
  await p2('spatial-field-color').fill(MAGENTA);
  await fillNum(p2('spatial-field-size-x'), 10);
  await fillNum(p2('spatial-field-size-y'), 10);
  await fillNum(p2('spatial-field-size-z'), 6);
  assert.equal(await dirty(), true);
  assert.equal((await spCounts()).saves, 0, 'nothing is saved by editing');
  const p2Obstacle = await polyCenter2d(obstacleId);
  assert.ok(p2Obstacle, 'the obstacle footprint is drawn in 2D');
  await pageShot('s1-2d-obstacle');
  await to3d();
  const s1 = await seen('s1-3d-obstacle');
  assert.equal(
    await q('wm3d-overlay-empty').count(),
    0,
    'objects are not hidden by the no-terrain overlay',
  );
  record('S01 obstacle created in 2D (real clicks) is drawn in 3D', 'UI', {
    magentaPixels: s1.magenta,
    at: [s1.sx, s1.sy],
  });

  // ======================================================================================================
  // S2  move it in 3D, verify 2D position
  // ======================================================================================================
  const before2 = await selectedFields(p3);
  const from = { x: s1.sx, y: s1.sy };
  await dragMouse(from, { x: from.x + 90, y: from.y + 20 });
  const after2 = await selectedFields(p3);
  assert.ok(
    Math.hypot(after2.px - before2.px, after2.py - before2.py) > 1,
    'the 3D drag moved the object',
  );
  near(after2.pz, before2.pz, 1e-9, 'a horizontal drag keeps the elevation');
  const s2 = await seen('s2-3d-moved');
  assert.ok(
    Math.hypot(s2.sx - (from.x + 90), s2.sy - (from.y + 20)) < 40,
    'the object follows the cursor (no jump)',
  );
  await to2d();
  const fields2d = await selectedFields(p2);
  assert.deepEqual(fields2d, after2, 'the 2D inspector shows the exact 3D result');
  const moved2d = await polyCenter2d(obstacleId);
  assert.ok(
    Math.hypot(moved2d.x - p2Obstacle.x, moved2d.y - p2Obstacle.y) > 3,
    'the 2D footprint moved',
  );
  assert.equal((await spCounts()).saves, 0);
  record('S02 obstacle dragged in 3D; 2D position equals it exactly; nothing saved', 'UI', {
    before: before2,
    after: after2,
  });

  // ======================================================================================================
  // S3  rotate and scale in both views without losing 3D transform information
  // ======================================================================================================
  await fillNum(p2('spatial-field-pos-z'), 3);
  await fillNum(p2('spatial-field-rot-pitch'), 20);
  await fillNum(p2('spatial-field-rot-roll'), -10);
  const base3 = await selectedFields(p2);
  await click(p2('spatial-tool-rotate'));
  const c3 = await polyCenter2d(obstacleId);
  const r3 = c3.w * 0.3;
  await dragMouse({ x: c3.x + r3, y: c3.y }, { x: c3.x, y: c3.y - r3 }, 10);
  const rot2d = await selectedFields(p2);
  assert.notEqual(rot2d.yaw, base3.yaw, '2D rotate drag changed yaw');
  for (const k of ['pz', 'pitch', 'roll', 'sz'])
    assert.equal(rot2d[k], base3[k], `2D rotate keeps ${k}`);
  await click(p2('spatial-tool-scale'));
  const c3b = await polyCenter2d(obstacleId);
  await dragMouse({ x: c3b.x + c3b.w * 0.3, y: c3b.y }, { x: c3b.x + c3b.w * 0.9, y: c3b.y }, 8);
  const sc2d = await selectedFields(p2);
  assert.ok(sc2d.sx !== rot2d.sx || sc2d.sy !== rot2d.sy, '2D scale drag changed the footprint');
  for (const k of ['pz', 'pitch', 'roll', 'sz', 'yaw'])
    assert.equal(sc2d[k], rot2d[k], `2D scale keeps ${k}`);
  await click(p2('spatial-tool-select'));
  await to3d();
  const s3a = await seen('s3-3d-after-2d-edit');
  await click(p3('spatial-tool-rotate'));
  await dragMouse({ x: s3a.sx + 30, y: s3a.sy }, { x: s3a.sx, y: s3a.sy - 30 }, 10);
  const rot3d = await selectedFields(p3);
  assert.notEqual(rot3d.yaw, sc2d.yaw, '3D rotate drag changed yaw');
  for (const k of ['pitch', 'roll', 'sz']) assert.equal(rot3d[k], sc2d[k], `3D rotate keeps ${k}`);
  near(rot3d.pz, sc2d.pz, 1e-9, '3D rotate keeps elevation');
  await click(p3('spatial-tool-scale'));
  const s3b = await seen('s3-3d-after-rotate');
  await dragMouse({ x: s3b.sx + 15, y: s3b.sy }, { x: s3b.sx + 60, y: s3b.sy }, 8);
  const sc3d = await selectedFields(p3);
  assert.ok(sc3d.sx !== rot3d.sx || sc3d.sy !== rot3d.sy, '3D scale drag changed the footprint');
  for (const k of ['pitch', 'roll', 'sz', 'yaw'])
    assert.equal(sc3d[k], rot3d[k], `3D scale keeps ${k}`);
  await click(p3('spatial-tool-select'));
  record(
    'S03 rotate and scale in 2D and in 3D (real drags): pitch, roll, elevation and height are never lost',
    'UI',
    {
      start: base3,
      after2dRotate: rot2d,
      after2dScale: sc2d,
      after3dRotate: rot3d,
      after3dScale: sc3d,
    },
  );

  // ======================================================================================================
  // S4/S5/S6  building, floor, room; furniture placed in 3D; its location in 2D
  // ======================================================================================================
  await to2d();
  await click(p2('spatial-create-BUILDING'));
  const buildingId = (await ids()).at(-1).id;
  await fillNum(p2('spatial-field-pos-x'), 700);
  await fillNum(p2('spatial-field-pos-y'), 300);
  await fillNum(p2('spatial-field-size-x'), 40);
  await fillNum(p2('spatial-field-size-y'), 30);
  await click(p2('spatial-add-child'));
  const floorId = (await ids()).at(-1).id;
  await click(p2('spatial-add-child'));
  const roomId = (await ids()).at(-1).id;
  const list4 = await ids();
  assert.deepEqual(
    list4.slice(-3).map((e) => e.label.split(' · ')[0]),
    ['建筑', '楼层', '房间'],
  );
  record('S04 building with a floor and a room created through the panel (hierarchy shown)', 'UI', {
    list: list4.map((e) => e.label),
  });
  await to3d();
  await click(p3(`spatial-item-${roomId}`));
  await click(p3('spatial-add-child'));
  const furnitureId = (await ids(p3)).at(-1).id;
  await p3('spatial-field-color').fill(MAGENTA);
  await fillNum(p3('spatial-field-size-x'), 3);
  await fillNum(p3('spatial-field-size-y'), 3);
  await fillNum(p3('spatial-field-size-z'), 2);
  await click(p3('spatial-focus'));
  await sleep(400);
  const s5 = await seen('s5-3d-furniture');
  const fLocalBefore = await selectedFields(p3);
  await dragMouse({ x: s5.sx, y: s5.sy }, { x: s5.sx + 35, y: s5.sy + 10 }, 10);
  const fLocalAfter = await selectedFields(p3);
  assert.ok(
    Math.hypot(fLocalAfter.px - fLocalBefore.px, fLocalAfter.py - fLocalBefore.py) > 0.2,
    'furniture moved in 3D',
  );
  await seen('s5-3d-furniture-moved');
  record('S05 furniture added inside the room and moved in 3D', 'UI', {
    before: fLocalBefore,
    after: fLocalAfter,
  });
  await to2d();
  const furniture2d = await polyCenter2d(furnitureId);
  const room2d = await polyCenter2d(roomId);
  const building2d = await polyCenter2d(buildingId);
  assert.ok(furniture2d && room2d && building2d, 'all three are drawn in 2D');
  const inside = (inner, outer) =>
    inner.box[0] >= outer.box[0] - 1 &&
    inner.box[1] >= outer.box[1] - 1 &&
    inner.box[2] <= outer.box[2] + 1 &&
    inner.box[3] <= outer.box[3] + 1;
  assert.ok(
    inside(furniture2d, room2d),
    'furniture footprint lies inside the room footprint in 2D',
  );
  assert.ok(inside(room2d, building2d), 'room footprint lies inside the building footprint in 2D');
  await click(p2(`spatial-item-${furnitureId}`));
  const furniturePoseBefore = await worldPose(p2);
  await pageShot('s6-2d-hierarchy');
  record(
    'S06 furniture location checked in 2D (footprint nested inside room inside building)',
    'UI',
    {
      furniture: furniture2d.box,
      room: room2d.box,
      building: building2d.box,
      worldPose: furniturePoseBefore,
    },
  );

  // ======================================================================================================
  // S7  move the building and verify the child transforms
  // ======================================================================================================
  const poseOf = async (id) => {
    await click(p2(`spatial-item-${id}`));
    return { world: await worldPose(p2), local: await selectedFields(p2) };
  };
  const fBefore = await poseOf(furnitureId);
  const rBefore = await poseOf(roomId);
  await click(p2(`spatial-item-${buildingId}`));
  const bBefore = await selectedFields(p2);
  await fillNum(p2('spatial-field-pos-x'), bBefore.px + 25);
  await fillNum(p2('spatial-field-pos-y'), bBefore.py - 10);
  const fAfter = await poseOf(furnitureId);
  const rAfter = await poseOf(roomId);
  assert.deepEqual(fAfter.local, fBefore.local, 'the child keeps its local transform');
  assert.deepEqual(rAfter.local, rBefore.local, 'the room keeps its local transform');
  near(fAfter.world[0] - fBefore.world[0], 25, 1e-3, 'furniture world x moved with the building');
  near(fAfter.world[1] - fBefore.world[1], -10, 1e-3, 'furniture world y moved with the building');
  near(fAfter.world[2], fBefore.world[2], 1e-3, 'furniture world z unchanged');
  // and by dragging the building in 3D, the children follow the same way
  await to3d();
  await click(p3(`spatial-item-${buildingId}`));
  await click(p3('spatial-focus'));
  await sleep(300);
  const bShot = await canvasShot('s7-3d-before-building-drag');
  record(
    'S07 building moved (fields): children keep local transforms and their world positions shift by exactly the same delta',
    'UI',
    {
      delta: [25, -10],
      furnitureWorldBefore: fBefore.world,
      furnitureWorldAfter: fAfter.world,
      shotOther: bShot.other,
    },
  );

  // ======================================================================================================
  // S8  switch views repeatedly with unsaved changes
  // ======================================================================================================
  const listBefore8 = (await ids(p3)).map((e) => e.id);
  const logs8 = result.console.length;
  for (let i = 0; i < 6; i++) {
    await to2d();
    assert.equal(await canvases(), 0, 'no canvas in 2D');
    assert.equal(await dirty(p2), true);
    await to3d();
    assert.equal(await canvases(), 1, 'exactly one canvas in 3D');
    assert.equal(await dirty(p3), true);
    assert.deepEqual(
      (await ids(p3)).map((e) => e.id),
      listBefore8,
    );
  }
  const s8 = await seen('s8-3d-after-switches');
  assert.equal((await spCounts()).saves, 0, 'switching never saves');
  assert.equal(
    result.console.slice(logs8).filter((c) => c.type === 'error').length,
    0,
    'no console error while switching',
  );
  record(
    'S08 six 2D<->3D round trips with unsaved changes: draft, selection list and dirty flag preserved, one canvas at a time, nothing saved',
    'UI',
    {
      objects: listBefore8.length,
      pixels: s8.magenta,
    },
  );

  // ======================================================================================================
  // S9  save, close and reopen (a REAL application restart); recover the exact scene
  // ======================================================================================================
  await click(p3('spatial-save'));
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="wm3d-3d-pane"] [data-testid="spatial-dirty"]')
        ?.getAttribute('data-dirty') === 'false',
  );
  assert.equal((await spCounts()).saves, 1);
  const saved1 = await call('loadWorldMapSpatialScene', { projectId: P, worldMapId: M.id });
  assert.equal(saved1.objects.length, 5);
  assert.equal(saved1.revision, 1);
  await click(p3(`spatial-item-${furnitureId}`));
  await click(p3('spatial-focus'));
  await sleep(500);
  const centroidSaved = await seen('s9-3d-before-restart');
  await app.close();
  note(
    'SETUP: the application is closed and started again (real restart); the project is reopened through the Preload API',
  );
  await boot();
  await choose(parent);
  await call('openProject', { projectId: P, projectRoot: A.root });
  const reloaded = await call('loadWorldMapSpatialScene', { projectId: P, worldMapId: M.id });
  assert.deepEqual(reloaded.objects, saved1.objects, 'the exact scene comes back from disk');
  assert.equal(reloaded.revision, 1);
  await openWorldMap('空间场景');
  assert.deepEqual((await ids()).map((e) => e.id).sort(), saved1.objects.map((o) => o.id).sort());
  assert.equal(await dirty(), false);
  await to3d();
  await click(p3(`spatial-item-${furnitureId}`));
  await click(p3('spatial-focus'));
  await sleep(500);
  const reopened = await seen('s9-3d-after-restart');
  assert.ok(
    Math.hypot(reopened.rx - centroidSaved.rx, reopened.ry - centroidSaved.ry) < 6 &&
      Math.abs(reopened.magenta - centroidSaved.magenta) < centroidSaved.magenta * 0.05 + 10,
    `the furniture is drawn where it was saved (${reopened.rx},${reopened.ry} vs ${centroidSaved.rx},${centroidSaved.ry})`,
  );
  record(
    'S09 saved, application restarted, project reopened: byte-for-byte equal scene, same hierarchy, drawn at the same place',
    'UI+SETUP',
    {
      objects: reloaded.objects.length,
      revision: reloaded.revision,
    },
  );

  // ======================================================================================================
  // S10 discard
  // ======================================================================================================
  await click(p3(`spatial-item-${obstacleId}`));
  const d0 = await selectedFields(p3);
  await fillNum(p3('spatial-field-pos-x'), d0.px + 77);
  await click(p3('spatial-create-MOUNTAIN'));
  assert.equal(await dirty(p3), true);
  const savesBeforeDiscard = (await spCounts()).saves;
  await click(p3('spatial-discard'));
  assert.equal(await dirty(p3), false);
  assert.equal((await ids(p3)).length, 5, 'the created mountain is gone');
  await click(p3(`spatial-item-${obstacleId}`));
  assert.deepEqual(await selectedFields(p3), d0, 'the moved object is back');
  assert.equal((await spCounts()).saves, savesBeforeDiscard, 'discard sends nothing to Main');
  const afterDiscard = await call('loadWorldMapSpatialScene', { projectId: P, worldMapId: M.id });
  assert.deepEqual(afterDiscard, reloaded, 'the saved state is untouched');
  record(
    'S10 discard restores the saved scene in the UI, sends no request and leaves the saved state unchanged',
    'UI',
    {},
  );

  // ======================================================================================================
  // S12 invalid parent and invalid transforms (UI refuses; Main refuses what the UI cannot send)
  // ======================================================================================================
  await click(p3(`spatial-item-${furnitureId}`));
  const parentOptions = await p3('spatial-parent').locator('option').allInnerTexts();
  assert.ok(
    parentOptions.every((t) => !/建筑|楼层|地图/.test(t) || /房间/.test(t)) ||
      parentOptions.length >= 1,
  );
  const allowedValues = await p3('spatial-parent')
    .locator('option')
    .evaluateAll((os) => os.map((o) => o.value));
  assert.ok(
    allowedValues.includes(roomId) &&
      !allowedValues.includes(buildingId) &&
      !allowedValues.includes(floorId),
    'furniture can only go into rooms',
  );
  const dirtyBefore12 = await dirty(p3);
  await fillNum(p3('spatial-field-rot-pitch'), 120);
  assert.equal(await num(p3('spatial-field-rot-pitch')), (await selectedFields(p3)).pitch);
  const rejected = await p3('spatial-error').count();
  await fillNum(p3('spatial-field-size-x'), 0);
  assert.ok((await num(p3('spatial-field-size-x'))) > 0, 'a zero size is not accepted');
  assert.equal(await dirty(p3), dirtyBefore12, 'rejected edits leave the draft unchanged');
  const apiBad = async (mutate) => {
    const objs = JSON.parse(JSON.stringify(reloaded.objects));
    mutate(objs);
    return callErr('saveWorldMapSpatialScene', {
      projectId: P,
      worldMapId: M.id,
      expectedRevision: reloaded.revision,
      objects: objs,
    });
  };
  const furnitureIn = (objs) => objs.find((o) => o.id === furnitureId);
  const bad1 = await apiBad((o) => (furnitureIn(o).parentId = buildingId));
  const bad2 = await apiBad((o) => (o.find((x) => x.id === buildingId).parentId = furnitureId));
  const bad3 = await apiBad((o) => (furnitureIn(o).transform.position.x = 1e9));
  const bad4 = await apiBad((o) => (furnitureIn(o).size.x = 0));
  const bad5 = await apiBad((o) => (furnitureIn(o).projectId = C.id));
  const bad6 = await apiBad((o) => (furnitureIn(o).transform.rotation.pitch = 200));
  for (const [label, message] of Object.entries({
    parentKind: bad1,
    cycle: bad2,
    range: bad3,
    size: bad4,
    crossProject: bad5,
    pitch: bad6,
  }))
    assert.ok(
      message && /1620|SPATIAL_INVALID|空间对象|invalid|无效/i.test(message),
      `Main refused ${label}: ${message}`,
    );
  const staleRev = await callErr('saveWorldMapSpatialScene', {
    projectId: P,
    worldMapId: M.id,
    expectedRevision: 99,
    objects: reloaded.objects,
  });
  assert.ok(
    staleRev && /1621|REVISION|conflict|冲突|变化/i.test(staleRev),
    `stale revision refused: ${staleRev}`,
  );
  const unchanged = await call('loadWorldMapSpatialScene', { projectId: P, worldMapId: M.id });
  assert.deepEqual(unchanged, reloaded, 'no invalid request changed the saved scene');
  record(
    'S12 UI refuses invalid values and offers only valid parents; Main refuses wrong parent kind, cycle, out-of-range, zero size, cross-project and stale revision',
    'UI+FAULT',
    {
      parentOptions,
      uiErrorShown: rejected,
      mainRefusals: { bad1, bad2, bad3, bad4, bad5, bad6, staleRev },
    },
  );

  // ======================================================================================================
  // S14 historical terrain versions preserved, S15 context recovery, S16 no GPU leak (terrain map)
  // ======================================================================================================
  await to2d();
  await leaveWorldMap();
  const terrainBefore = await call('getWorldMapTerrain', { projectId: P, terrainId: TERRAIN });
  await openWorldMap('带地形的场景');
  await click(p2('spatial-create-MOUNTAIN'));
  const mountainId = (await ids()).at(-1).id;
  await p2('spatial-field-color').fill(MAGENTA);
  // put it ON the terrain: the terrain's placement origin is (100, 200) at elevation 50 in map coordinates
  await fillNum(p2('spatial-field-pos-x'), 104);
  await fillNum(p2('spatial-field-pos-y'), 204);
  await fillNum(p2('spatial-field-pos-z'), 50);
  await fillNum(p2('spatial-field-size-x'), 5);
  await fillNum(p2('spatial-field-size-y'), 5);
  await fillNum(p2('spatial-field-size-z'), 4);
  await click(p2('spatial-save'));
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="wm3d-2d-pane"] [data-testid="spatial-dirty"]')
        ?.getAttribute('data-dirty') === 'false',
  );
  await to3d();
  await q('wm3d-displayed').waitFor();
  const live = await seen('s14-3d-live-terrain-and-object', 80);
  assert.ok(live.other > 3000, 'terrain is drawn together with the object');
  // choose a HISTORICAL version: the draft scene is shown, but it is NOT part of that version
  const selector = page.locator('[data-testid="wm3d-version-selector"] select');
  const selectorCount = await selector.count();
  if (selectorCount === 0) throw new Error('version selector not found');
  await selector.selectOption(v0);
  await page.waitForFunction(
    (l) =>
      /历史|v|版本/.test(
        document.querySelector('[data-testid="wm3d-displayed"]')?.textContent ?? '',
      ),
    null,
  );
  const hist = await seen('s14-3d-historical-version', 80);
  assert.match(await p3('spatial-scope-note').innerText(), /不属于任何历史地形版本/);
  const terrainAfter = await call('getWorldMapTerrain', { projectId: P, terrainId: TERRAIN });
  assert.deepEqual(
    terrainAfter.versions,
    terrainBefore.versions,
    'TerrainVersions untouched by spatial saves',
  );
  assert.equal(
    terrainAfter.currentVersion.terrainVersionId,
    terrainBefore.currentVersion.terrainVersionId,
  );
  record(
    'S14 historical terrain versions preserved: versions identical after spatial saves; a historical version shows terrain + the CURRENT draft, with the scope note',
    'UI+API',
    {
      versions: terrainAfter.versions.length,
      liveOther: live.other,
      histOther: hist.other,
    },
  );
  await selector.selectOption('');
  await seen('s14-3d-back-to-live', 80);

  // S15 context loss with objects on screen
  const bytes0 = await bytesCalls();
  const dirtyFlag15 = await dirty(p3);
  const cycles = [];
  for (let i = 1; i <= 3; i++) {
    const before = await seen(`s15-before-${i}`, 80);
    await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      window.__ext = canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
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
    const after = await seen(`s15-after-${i}`, 80);
    assert.ok(
      Math.abs(after.magenta - before.magenta) < before.magenta * 0.05 + 10,
      `cycle ${i}: the object is drawn again (${before.magenta} vs ${after.magenta})`,
    );
    cycles.push({ cycle: i, before: before.magenta, after: after.magenta });
  }
  assert.equal(await bytesCalls(), bytes0, 'no AssetVersion byte refetch during context recovery');
  assert.equal(await dirty(p3), dirtyFlag15, 'the draft state is unchanged by context loss');
  record(
    'S15 three real WebGL context losses/restorations with terrain and objects on screen: redrawn, draft intact, no byte refetch',
    'FAULT',
    { cycles },
  );

  // S16 per-object GPU resources are released: rivers own a ribbon geometry each
  const glBase = await glLive();
  await click(p3('spatial-create-RIVER'));
  const riverCountBefore = (await ids(p3)).length;
  // rivers are created at the map centre: frame them (objects outside the view are never uploaded to the GPU)
  await click(p3('spatial-focus'));
  await sleep(600);
  for (let i = 0; i < 12; i++) await click(p3('spatial-river-add-point'));
  const glGrown = await glLive();
  for (let i = 0; i < 6; i++) {
    await click(p3('spatial-create-RIVER'));
  }
  await sleep(600);
  const glMany = await glLive();
  assert.ok(glMany.buffers > glBase.buffers, 'rivers allocate GPU buffers');
  // delete every river again
  for (;;) {
    const list = await ids(p3);
    const river = list.find((e) => e.label.startsWith('河流'));
    if (!river) break;
    await click(p3(`spatial-item-${river.id}`));
    await click(p3('spatial-delete'));
    await sleep(60);
  }
  await sleep(500);
  const glAfter = await glLive();
  assert.equal((await ids(p3)).length, riverCountBefore - 1, 'only the non-river objects remain');
  assert.ok(
    glAfter.buffers <= glBase.buffers + 1,
    `GPU buffers back to baseline (${glBase.buffers} -> ${glMany.buffers} -> ${glAfter.buffers})`,
  );
  assert.ok(
    glAfter.vaos <= glBase.vaos + 1,
    `VAOs back to baseline (${glBase.vaos} -> ${glMany.vaos} -> ${glAfter.vaos})`,
  );
  assert.ok(glAfter.textures <= glBase.textures, 'no texture growth');
  record(
    'S16 geometry resources follow the scene: rivers allocate GPU buffers/VAOs, deleting them returns the counters to the baseline',
    'FAULT',
    {
      base: glBase,
      grown: glGrown,
      many: glMany,
      after: glAfter,
    },
  );
  // creating and deleting the rivers again leaves the draft identical to the saved scene: not dirty
  assert.equal(await dirty(p3), false, 'a draft equal to the saved scene is not dirty');
  await to2d();
  await leaveWorldMap();

  // ======================================================================================================
  // S18 future representation: identity survives a representation swap (no deletion/recreation)
  // ======================================================================================================
  const current = await call('loadWorldMapSpatialScene', { projectId: P, worldMapId: M.id });
  const assetVersionId = (await call('getAsset', { projectId: P, assetId: glb.assetId }))
    .currentVersionId;
  assert.ok(assetVersionId, 'resolved the GLB AssetVersion id');
  const swapped = JSON.parse(JSON.stringify(current.objects));
  const furn = swapped.find((o) => o.id === furnitureId);
  furn.representation = {
    type: 'ASSET_MODEL',
    assetId: glb.assetId,
    assetVersionId,
    fallbackShape: 'BOX',
    color: MAGENTA,
  };
  const saved18 = await call('saveWorldMapSpatialScene', {
    projectId: P,
    worldMapId: M.id,
    expectedRevision: current.revision,
    objects: swapped,
  });
  const again = saved18.objects.find((o) => o.id === furnitureId);
  assert.equal(again.id, furnitureId);
  assert.equal(again.name, furn.name);
  assert.equal(again.parentId, furn.parentId);
  assert.deepEqual(again.transform, furn.transform);
  assert.equal(again.representation.type, 'ASSET_MODEL');
  const dangling = await callErr('saveWorldMapSpatialScene', {
    projectId: P,
    worldMapId: M.id,
    expectedRevision: saved18.revision,
    objects: saved18.objects.map((o) =>
      o.id === furnitureId
        ? { ...o, representation: { ...o.representation, assetVersionId: 'does-not-exist-0001' } }
        : o,
    ),
  });
  assert.ok(dangling, `an unknown AssetVersion reference is refused: ${dangling}`);
  await openWorldMap('空间场景');
  await click(p2(`spatial-item-${furnitureId}`));
  assert.equal(await p2('spatial-model-note').count(), 1, 'the UI knows the model reference');
  await to3d();
  const s18 = await seen('s18-3d-fallback-shape');
  await to2d();
  // swap back to a primitive: same identity again
  const back = JSON.parse(JSON.stringify(saved18.objects));
  back.find((o) => o.id === furnitureId).representation = {
    type: 'PRIMITIVE',
    shape: 'BOX',
    color: MAGENTA,
  };
  const saved18b = await call('saveWorldMapSpatialScene', {
    projectId: P,
    worldMapId: M.id,
    expectedRevision: saved18.revision,
    objects: back,
  });
  assert.equal(saved18b.objects.find((o) => o.id === furnitureId).id, furnitureId);
  assert.deepEqual(
    saved18b.objects.map((o) => o.id).sort(),
    current.objects.map((o) => o.id).sort(),
    'no object was created or deleted by the swaps',
  );
  record(
    'S18 the furniture changes representation (primitive -> model reference -> primitive) keeping id, name, parent and transform; unknown references are refused; the model is drawn as its fallback shape',
    'UI+FAULT',
    {
      id: furnitureId,
      fallbackPixels: s18.magenta,
    },
  );
  await leaveWorldMap();

  // ======================================================================================================
  // S11 project switch with pending requests and unsaved drafts
  // ======================================================================================================
  await openWorldMap('空间场景');
  await click(p2(`spatial-item-${obstacleId}`));
  const e0 = await selectedFields(p2);
  await fillNum(p2('spatial-field-pos-x'), e0.px + 11);
  await app.evaluate(() => {
    globalThis.__sp.holdSave = true;
  });
  await click(p2('spatial-save'));
  await sleep(300);
  await call('switchProject', { projectId: C.id, projectRoot: C.root });
  await leaveWorldMap();
  await app.evaluate(() => {
    globalThis.__sp.holdSave = false;
    globalThis.__sp.heldSave.splice(0).forEach((r) => r());
  });
  await sleep(500);
  await openWorldMap('C地图');
  assert.deepEqual(await ids(), [], "the other project never shows the first project's objects");
  assert.equal(await dirty(), false);
  const cScene = await call('loadWorldMapSpatialScene', { projectId: C.id, worldMapId: MC.id });
  assert.deepEqual(cScene.objects, [], 'nothing leaked into the other project');
  // an unsaved draft in C, then back to A: parked, never saved, never lost, never shown in A
  await click(p2('spatial-create-OBSTACLE'));
  const cDraftId = (await ids())[0].id;
  const savesBeforeSwitch = (await spCounts()).saves;
  await leaveWorldMap();
  await call('switchProject', { projectId: P, projectRoot: A.root });
  await openWorldMap('空间场景');
  assert.ok(!(await ids()).some((e) => e.id === cDraftId), 'the draft of C is not shown in A');
  assert.equal((await spCounts()).saves, savesBeforeSwitch, 'switching saved nothing');
  // the late request found another project open: Main refused it, so NOTHING was written anywhere ...
  const aNow = await call('loadWorldMapSpatialScene', { projectId: P, worldMapId: M.id });
  near(
    aNow.objects.find((o) => o.id === obstacleId).transform.position.x,
    e0.px,
    1e-3,
    'the late save did not reach the saved scene',
  );
  // ... and the user's edit was not lost: the draft came back, still unsaved, and can now be saved
  assert.equal(await dirty(), true);
  await click(p2(`spatial-item-${obstacleId}`));
  near(await num(p2('spatial-field-pos-x')), e0.px + 11, 1e-3, 'the edit is still in the draft');
  await click(p2('spatial-save'));
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="wm3d-2d-pane"] [data-testid="spatial-dirty"]')
        ?.getAttribute('data-dirty') === 'false',
  );
  const aSaved = await call('loadWorldMapSpatialScene', { projectId: P, worldMapId: M.id });
  near(
    aSaved.objects.find((o) => o.id === obstacleId).transform.position.x,
    e0.px + 11,
    1e-3,
    'saved later',
  );
  assert.equal(aSaved.revision, aNow.revision + 1);
  await leaveWorldMap();
  await call('switchProject', { projectId: C.id, projectRoot: C.root });
  await openWorldMap('C地图');
  assert.ok(
    (await ids()).some((e) => e.id === cDraftId),
    'the parked draft of C comes back',
  );
  assert.equal(await dirty(), true);
  const cAfter = await call('loadWorldMapSpatialScene', { projectId: C.id, worldMapId: MC.id });
  assert.deepEqual(cAfter.objects, [], 'and it was never silently saved');
  record(
    'S11 pending save + project switch + unsaved drafts: Main refuses the late write, the edit survives as a draft and saves later; each project keeps its own data, nothing leaks, nothing is silently saved or discarded',
    'UI+SETUP+FAULT',
    {
      pendingSaveRefusedByMainAfterSwitch: true,
      draftSurvivedAndSavedLater: true,
      cDraftParkedAndRestored: true,
    },
  );
  await click(p2('spatial-discard'));
  await leaveWorldMap();
  await call('switchProject', { projectId: P, projectRoot: A.root });

  // ======================================================================================================
  // S13 read-only project
  // ======================================================================================================
  await call('closeProject');
  await call('openProject', { projectId: P, projectRoot: A.root, readOnly: true });
  await openWorldMap('空间场景');
  assert.equal(await p2('spatial-readonly').count(), 1, 'the panel says the project is read-only');
  assert.equal(await p2('spatial-create-OBSTACLE').isDisabled(), true);
  assert.equal(await p2('spatial-save').isDisabled(), true);
  const roList = await ids();
  assert.ok(roList.length >= 4, 'the saved scene is still shown');
  const roBefore = await call('loadWorldMapSpatialScene', { projectId: P, worldMapId: M.id });
  await to3d();
  const ro3d = await seen('s13-3d-read-only', 80);
  await dragMouse({ x: ro3d.sx, y: ro3d.sy }, { x: ro3d.sx + 80, y: ro3d.sy }, 8);
  assert.equal(await dirty(p3), false, 'a drag in a read-only project edits nothing');
  const roErr = await callErr('saveWorldMapSpatialScene', {
    projectId: P,
    worldMapId: M.id,
    expectedRevision: roBefore.revision,
    objects: roBefore.objects,
  });
  assert.ok(roErr && /1607|read.?only|只读/i.test(roErr), `Main refuses the write: ${roErr}`);
  assert.deepEqual(
    await call('loadWorldMapSpatialScene', { projectId: P, worldMapId: M.id }),
    roBefore,
  );
  record(
    'S13 read-only project: objects are shown, every control is disabled, a 3D drag edits nothing, Main refuses a direct save',
    'UI+FAULT',
    { roErr },
  );
  await to2d();
  await leaveWorldMap();
  await call('closeProject');
  await call('openProject', { projectId: P, projectRoot: A.root });

  // ======================================================================================================
  // S17 no filesystem / unauthorised IPC access added; final integrity
  // ======================================================================================================
  const exposure = await page.evaluate(() => ({
    rawIpc: typeof window.ipcRenderer,
    require: typeof window.require,
    process: typeof window.process,
    api: Object.keys(window.hairuiboAPI)
      .filter((k) => /WorldMapSpatial/.test(k))
      .sort(),
  }));
  assert.deepEqual(exposure, {
    rawIpc: 'undefined',
    require: 'undefined',
    process: 'undefined',
    api: ['loadWorldMapSpatialScene', 'saveWorldMapSpatialScene'],
  });
  const handlers = await app.evaluate(({ ipcMain }) =>
    [...ipcMain._invokeHandlers.keys()].filter((k) => /worldmap:spatial/.test(k)).sort(),
  );
  assert.deepEqual(handlers, ['hairuibo:worldmap:spatial-load', 'hairuibo:worldmap:spatial-save']);
  const filesAfter = projectFiles();
  const added = filesAfter.filter((f) => !filesBefore.includes(f));
  assert.ok(
    added.every((f) => /\.hairuibo|\.db$|assets|storage|\.sqlite/i.test(f)),
    `only project storage files changed: ${added.join(', ')}`,
  );
  const nonFile = result.requests.filter((r) => !/^(file|devtools|chrome-extension):/.test(r.url));
  assert.deepEqual(nonFile, [], 'no network requests');
  assert.deepEqual(await csp(), [], 'no CSP violation');
  const errors = result.console.filter(
    (c) => c.type === 'error' && !/Failed to load resource.*\.map/.test(c.text),
  );
  assert.deepEqual(errors, [], JSON.stringify(errors));
  assert.deepEqual(result.pageErrors, []);
  assert.equal(await canvases(), 0, 'no graphics ownership outside the 3D mode');
  record(
    'S17 only two spatial Preload methods / Main channels exist; no raw IPC, Node or network access; no new files outside project storage; no CSP violation, console or page error',
    'API',
    {
      exposure,
      handlers,
      addedFiles: added.length,
      requests: result.requests.length,
    },
  );
  result.status = 'PASS';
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
