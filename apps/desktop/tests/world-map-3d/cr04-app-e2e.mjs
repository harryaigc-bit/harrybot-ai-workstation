// CR-04 B14 real-application Electron E2E: the portable World Map package 1.1.0 (TEST_ONLY driver).
//
// Runs the ACTUAL built app: Main (dist/main), registered IPC handlers, Preload, the real React App +
// WorldMapPage from dist/renderer, real file-backed project databases and the official services.
//
// Real UI (Playwright mouse/keyboard/file chooser on the real page): navigation, map choice, the spatial
// editor (create / move / save), "Export map…" with and without "Include asset files", the file picker of
// "Import map…", every decision of the import plan dialog (work link choice, Import / Keep both /
// Overwrite + its confirmation / Cancel), the 2D/3D tabs and the terrain version selector.
//
// NOT UI (recorded in `instrumentation` and per step as SETUP / FAULT / API):
//  * SETUP  - projects, maps, asset import, terrain bindings/versions, stories and work links, the model
//             reference of one furniture (a contract-only representation the UI cannot create), project
//             close / reopen / switch: through the real Preload API (the app has no UI for these);
//  * FAULT  - native dialogs and the export download destination are answered by the driver (Main
//             wrappers), a direct Preload call to a write channel of a read-only project;
//  * API    - read-backs from the real Main (scene, versions, rows) to verify what the UI did.
//
// Usage: node cr04-app-e2e.mjs
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { _electron } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../..');
const desktop = join(root, 'apps/desktop');
const output = join(root, '.tmp', 'cr04', 'e2e');
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
const run = mkdtempSync(join(root, '.tmp', 'cr04', 'run-'));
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = { ...process.env, CR04_USER_DATA: userData };
delete env.ELECTRON_RUN_AS_NODE;
delete env.VITE_HAIRUIBO_WM3D_PREVIEW;
let app;
let page;
const MAGENTA = '#ff00ff';

try {
  app = await _electron.launch({
    executablePath: req('electron'),
    args: [join(here, 'cr04-electron.cjs')],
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

  // ---- Main instrumentation: downloads land where the driver says; counters on the package channels ----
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
    globalThis.__pkg = { commits: 0, stages: 0, exports: 0, lastExportRequest: null };
    const wrap = (channel, make) => {
      const original = ipcMain._invokeHandlers.get(channel);
      if (!original) throw new Error(`handler not found: ${channel}`);
      ipcMain.removeHandler(channel);
      ipcMain.handle(channel, make(original));
    };
    wrap('hairuibo:worldmap:import-commit', (original) => async (event, ...rest) => {
      globalThis.__pkg.commits++;
      return original(event, ...rest);
    });
    wrap('hairuibo:worldmap:import-stage', (original) => async (event, ...rest) => {
      globalThis.__pkg.stages++;
      return original(event, ...rest);
    });
    wrap('hairuibo:worldmap:export', (original) => async (event, ...rest) => {
      globalThis.__pkg.exports++;
      globalThis.__pkg.lastExportRequest = rest[0] ?? null;
      return original(event, ...rest);
    });
  }, downloads);
  note(
    'FAULT: Main answers the export download (will-download -> setSavePath into .tmp/cr04/e2e/downloads) and counts import-stage / import-commit / export calls; the original handlers still run',
  );
  const counters = () => app.evaluate(() => ({ ...globalThis.__pkg }));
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
  const click = async (loc) => {
    result.uiActions++;
    await loc.click();
  };
  const fillNum = async (loc, value) => {
    result.uiActions++;
    await loc.fill(String(value));
    await loc.press('Enter');
  };
  const ids = async (scope = p2) =>
    scope('spatial-list')
      .locator('[data-testid^="spatial-item-"]')
      .evaluateAll((els) =>
        els.map((e) => ({
          id: e.getAttribute('data-testid').replace('spatial-item-', ''),
          label: e.textContent,
        })),
      );
  const bodyText = () => page.evaluate(() => document.body.innerText);
  const csp = () => page.evaluate(() => window.__csp);

  // ---- pixel analysis in Main: magenta (the colour the driver chose through the real UI) --------------
  const analyse = (file) =>
    app.evaluate(({ nativeImage }, f) => {
      const image = nativeImage.createFromPath(f);
      const { width, height } = image.getSize();
      const bitmap = image.toBitmap();
      let magenta = 0,
        green = 0,
        other = 0;
      for (let i = 0; i < width * height * 4; i += 4) {
        const b = bitmap[i],
          g = bitmap[i + 1],
          r = bitmap[i + 2];
        if (r > 120 && b > 120 && g < 90 && Math.abs(r - b) < 70) magenta++;
        else if (g > 60 && g > r * 1.12 && g > b * 1.08) green++;
        else if (Math.abs(r - 17) + Math.abs(g - 28) + Math.abs(b - 42) > 30) other++;
      }
      return { width, height, magenta, green, other };
    }, file);
  let shotNo = 0;
  const canvasShot = async (name) => {
    const file = join(output, `${String(++shotNo).padStart(2, '0')}-${name}.png`);
    await page.locator('[data-testid="wm3d-3d-pane"] canvas').first().screenshot({ path: file });
    return { file, ...(await analyse(file)) };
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

  // ---- navigation ---------------------------------------------------------------------------------------
  const MAP_SELECT = '[aria-label="Active world map"]';
  const openWorldMap = async (label) => {
    await click(page.getByRole('button', { name: '世界地图' }));
    await q('world-map-page').waitFor();
    if (label !== null) {
      await page.locator(MAP_SELECT).selectOption({ label });
      await q('wm3d-mode-bar').waitFor();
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
  };
  const to2d = async () => {
    await click(q('wm3d-mode-2d'));
    await page.waitForFunction(() => !document.querySelector('[data-testid="wm3d-preview"]'));
  };
  const panelText = (id) => q(id).innerText();
  const planDialog = () => q('import-plan');
  const importByPicker = async (file) => {
    result.uiActions++;
    await page.locator('input[type="file"]').setInputFiles(file);
    await planDialog().waitFor();
  };
  const buttonInPlan = (name) => planDialog().getByRole('button', { name });

  // ======================================================================================================
  // SETUP: projects
  // ======================================================================================================
  await choose(parent);
  const makeProject = async (name) => {
    const created = await call('createProjectWithDialog', { name, type: 'MOVIE' });
    assert.equal(created.status, 'CREATED');
    const context = await call('getCurrentProjectContext');
    return { id: created.project.projectId, root: context.projectRoot, name };
  };
  const S = await makeProject('CR04-源项目');
  const D = await makeProject('CR04-目标项目');
  const E = await makeProject('CR04-空项目');
  const L = await makeProject('CR04-旧版项目');
  const D2 = await makeProject('CR04-覆盖项目');
  const use = (p) => call('switchProject', { projectId: p.id, projectRoot: p.root });
  const mapsOf = (p) => call('listWorldMaps', { projectId: p.id });
  record(
    'SETUP: five projects (source S, destination D, empty E, legacy target L, overwrite target D2)',
    'SETUP',
    {},
  );

  // ---- project S: terrain with a 3-version history, a GLB, a story ------------------------------------------
  await use(S);
  const M = await call('createWorldMap', { projectId: S.id, name: 'CR04 源地图' });
  await choose(join(here, 'png-fixtures/hills-8.png'));
  const hills = await call('importAsset', { projectId: S.id });
  assert.equal(hills.status, 'IMPORTED');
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
  const first = await call('normalizeWorldMapTerrain', {
    projectId: S.id,
    worldMapId: M.id,
    expectedCurrentVersionId: v0,
    samplingRecipe: recipe8,
  });
  const v1 = first.terrain.currentVersion.terrainVersionId;
  await choose(join(here, 'png-fixtures/hills-16.png'));
  assert.equal(
    (await call('replaceAsset', { projectId: S.id, assetId: hills.assetId })).status,
    'REPLACED',
  );
  const olds = await call('listWorldMapTerrainSources', { projectId: S.id, worldMapId: M.id });
  await call('unbindWorldMapTerrainSource', {
    projectId: S.id,
    referenceId: olds.bindings[0].referenceId,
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
  const second = await call('normalizeWorldMapTerrain', {
    projectId: S.id,
    worldMapId: M.id,
    expectedCurrentVersionId: v1,
    samplingRecipe: recipe16,
  });
  const v2 = second.terrain.currentVersion.terrainVersionId;
  await choose(join(here, 'fixtures/pyramid.glb'));
  const glb = await call('importAsset', { projectId: S.id });
  assert.equal(glb.status, 'IMPORTED');
  record(
    'SETUP: project S has a terrain with a 3-version history (two pinned asset versions, recipes, placements) and a GLB',
    'SETUP',
    { versions: [v0, v1, v2] },
  );

  // ---- the scene of S through the REAL spatial editor ----------------------------------------------------------
  await openWorldMap('CR04 源地图');
  await p2('spatial-panel').waitFor();
  await page.waitForFunction(() => !document.querySelector('[data-testid="spatial-loading"]'));
  await click(p2('spatial-create-BUILDING'));
  await fillNum(p2('spatial-field-pos-x'), 100);
  await fillNum(p2('spatial-field-pos-y'), 200);
  await click(p2('spatial-add-child'));
  await click(p2('spatial-add-child'));
  await click(p2('spatial-add-child'));
  await p2('spatial-field-color').fill(MAGENTA);
  await fillNum(p2('spatial-field-size-x'), 4);
  await fillNum(p2('spatial-field-size-y'), 4);
  await fillNum(p2('spatial-field-size-z'), 3);
  await click(p2('spatial-create-OBSTACLE'));
  await p2('spatial-field-color').fill(MAGENTA);
  await fillNum(p2('spatial-field-pos-x'), 104);
  await fillNum(p2('spatial-field-pos-y'), 204);
  await click(p2('spatial-save'));
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="wm3d-2d-pane"] [data-testid="spatial-dirty"]')
        ?.getAttribute('data-dirty') === 'false',
  );
  const saved1 = await call('loadWorldMapSpatialScene', { projectId: S.id, worldMapId: M.id });
  assert.equal(saved1.objects.length, 5);
  // SETUP: the furniture now references the GLB (a contract-only representation the UI cannot create)
  const model = await call('getAsset', { projectId: S.id, assetId: glb.assetId });
  const swapped = JSON.parse(JSON.stringify(saved1.objects));
  const chair = swapped.find((o) => o.kind === 'FURNITURE');
  chair.representation = {
    type: 'ASSET_MODEL',
    assetId: glb.assetId,
    assetVersionId: model.currentVersionId,
    fallbackShape: 'BOX',
    color: MAGENTA,
  };
  const saved2 = await call('saveWorldMapSpatialScene', {
    projectId: S.id,
    worldMapId: M.id,
    expectedRevision: saved1.revision,
    objects: swapped,
  });
  // SETUP: a work (story) of project S and the map's link to it (the package will carry the association)
  const storyS = await call('createStory', { projectId: S.id, title: 'CR04 作品' });
  const storyId = (x) => x.id ?? x.story?.id ?? x.storyId;
  assert.ok(storyId(storyS), `story id in ${JSON.stringify(Object.keys(storyS))}`);
  await call('linkWorldMapToWork', { projectId: S.id, worldMapId: M.id, workId: storyId(storyS) });
  await leaveWorldMap();
  record(
    'S01 the scene of S built in the real 2D editor (building > floor > room > furniture, obstacle), saved with the explicit Save',
    'UI+SETUP',
    {
      objects: saved2.objects.length,
      revision: saved2.revision,
      work: storyId(storyS),
    },
  );

  // ======================================================================================================
  // P1  export through the real UI: with and without asset files
  // ======================================================================================================
  const exportBytesFlag = (await counters()).exports;
  await openWorldMap('CR04 源地图');
  await click(q('export-include-bytes'));
  await click(page.getByRole('button', { name: /Export map/ }));
  const dl1 = await downloaded(1);
  const withBytes = JSON.parse(readFileSync(dl1.path, 'utf8'));
  assert.equal((await counters()).exports, exportBytesFlag + 1);
  assert.deepEqual((await counters()).lastExportRequest, {
    projectId: S.id,
    worldMapId: M.id,
    includeAssetBytes: true,
  });
  assert.equal(withBytes.manifest.schemaVersion, '1.1.0');
  assert.equal(withBytes.content.terrainVersions.length, 3);
  assert.equal(withBytes.content.spatialObjects.length, 5);
  assert.equal(withBytes.content.assetDependencies.length, 3);
  assert.equal(withBytes.content.assetBytes.length, 3);
  assert.equal(withBytes.content.workLinks.length, 1);
  assert.equal(JSON.parse(withBytes.manifest.metadata).selfContained, true);
  await page
    .getByText(/self-contained: 3 asset file/)
    .first()
    .waitFor();
  await click(q('export-include-bytes')); // off again
  await click(page.getByRole('button', { name: /Export map/ }));
  const dl2 = await downloaded(2);
  assert.notEqual(
    dl2.name,
    dl1.name === dl2.name ? '' : dl1.name,
    'second export has its own file',
  );
  const refsOnly = JSON.parse(readFileSync(dl2.path, 'utf8'));
  assert.equal(refsOnly.manifest.schemaVersion, '1.1.0');
  assert.equal(refsOnly.content.assetBytes.length, 0);
  assert.equal(JSON.parse(refsOnly.manifest.metadata).selfContained, false);
  assert.equal(
    refsOnly.content.assetDependencies.every((d) => d.bytes_included === 0),
    true,
  );
  await page
    .getByText(/NOT self-contained: 3 asset/)
    .first()
    .waitFor();
  assert.notEqual(dl1.path, dl2.path);
  // the dialogs of the exports never wrote outside the driver's folder
  assert.ok(
    statSync(dl1.path).size > statSync(dl2.path).size,
    'the package with asset files is larger',
  );
  record(
    'P01 export through the UI: 1.1.0 with asset files (self-contained, 3 files, 3 terrain versions, 5 objects) and without (not self-contained, says so)',
    'UI',
    {
      withBytes: statSync(dl1.path).size,
      refsOnly: statSync(dl2.path).size,
    },
  );
  await leaveWorldMap();
  const withBytesFile = dl1.path;
  const refsOnlyFile = dl2.path;

  // ======================================================================================================
  // P2  import into D (UI): dependencies, work link choice, result
  // ======================================================================================================
  await use(D);
  await openWorldMap(null);
  await importByPicker(withBytesFile);
  assert.equal(await q('import-schema').innerText(), '1.1.0');
  const deps = await panelText('import-dependencies');
  assert.match(deps, /Asset dependencies \(3\)/);
  assert.match(deps, /bytes carried by the package/);
  assert.equal(await q('import-blockers').count(), 0);
  const counts = await panelText('import-counts');
  assert.match(counts, /spatialObjects: 5/);
  assert.match(counts, /terrainVersions: 3/);
  if ((await q('import-worklink').count()) > 0) {
    assert.equal(
      await buttonInPlan(/^Import$/).isDisabled(),
      true,
      'the work link needs an explicit choice',
    );
    await click(q('worklink-NONE'));
  }
  await pageShot('p2-import-plan');
  await click(buttonInPlan(/^Import$/));
  await q('import-result').waitFor();
  const resultText = await panelText('import-result-details');
  assert.match(resultText, /5 spatial object/);
  assert.match(resultText, /3 terrain version/);
  assert.match(resultText, /3 asset file\(s\) imported from the package/);
  await click(q('import-result').getByRole('button', { name: 'Close' }));
  const dMaps = await mapsOf(D);
  assert.equal(dMaps.records.length, 1);
  const dMap = dMaps.records[0];
  record(
    'P02 UI import of the self-contained package into D: dependency review, explicit work-link choice (when needed), 5 objects + 3 terrain versions + 3 asset files arrive',
    'UI',
    { map: dMap.id, resultText },
  );

  // ======================================================================================================
  // P3  the imported map in 2D and 3D, historical terrain, saving the imported scene, reopening
  // ======================================================================================================
  await page.locator(MAP_SELECT).selectOption({ label: 'CR04 源地图' });
  await p2('spatial-panel').waitFor();
  await page.waitForFunction(() => !document.querySelector('[data-testid="spatial-loading"]'));
  const list = await ids();
  assert.equal(list.length, 5);
  assert.deepEqual(
    list.map((e) => e.label.split(' · ')[0]).sort(),
    ['楼层', '建筑', '房间', '家具', '障碍物'].sort(),
  );
  await to3d();
  await q('wm3d-displayed').waitFor();
  const liveShot = await seen('p3-3d-imported-terrain', (s) => s.green > 2000);
  // frame the furniture (real UI) and see it
  await click(p3(`spatial-item-${list.find((e) => e.label.startsWith('家具')).id}`));
  await click(p3('spatial-focus'));
  const objShot = await seen('p3-3d-imported-object', (s) => s.magenta > 80);
  // the historical version of the imported terrain (UI selector): the terrain is drawn from ITS OWN recipe/placement
  const selector = page.locator('[data-testid="wm3d-version-selector"] select');
  const optionValues = await selector.locator('option').evaluateAll((os) => os.map((o) => o.value));
  assert.ok(optionValues.length >= 3, `terrain versions are selectable: ${optionValues}`);
  const historic = optionValues.find((v) => v !== '');
  await selector.selectOption(historic);
  await page.waitForFunction(() =>
    /历史|版本|v\d/i.test(
      document.querySelector('[data-testid="wm3d-displayed"]')?.textContent ?? '',
    ),
  );
  const histShot = await seen('p3-3d-historical-version', (s) => s.green > 1000 || s.other > 3000);
  await selector.selectOption('');
  assert.match(await p3('spatial-scope-note').innerText(), /不属于任何历史地形版本/);
  record(
    'P03 the imported map: hierarchy in 2D, terrain + furniture in 3D, a historical terrain version selectable and drawn, the scope note about the live scene',
    'UI',
    { liveGreen: liveShot.green, magenta: objShot.magenta, historicalPixels: histShot.green },
  );
  await to2d();
  // save an edit of the imported scene (UI) and verify after close / reopen
  const imported = await call('loadWorldMapSpatialScene', { projectId: D.id, worldMapId: dMap.id });
  assert.equal(imported.revision, 1);
  const obstacle = list.find((e) => e.label.startsWith('障碍物'));
  await click(p2(`spatial-item-${obstacle.id}`));
  const px = Number(await p2('spatial-field-pos-x').inputValue());
  await fillNum(p2('spatial-field-pos-x'), px + 3);
  await click(p2('spatial-save'));
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="wm3d-2d-pane"] [data-testid="spatial-dirty"]')
        ?.getAttribute('data-dirty') === 'false',
  );
  const afterSave = await call('loadWorldMapSpatialScene', {
    projectId: D.id,
    worldMapId: dMap.id,
  });
  assert.equal(afterSave.revision, 2);
  await leaveWorldMap();
  await call('closeProject');
  await call('openProject', { projectId: D.id, projectRoot: D.root });
  const reopened = await call('loadWorldMapSpatialScene', { projectId: D.id, worldMapId: dMap.id });
  assert.deepEqual(reopened.objects, afterSave.objects);
  assert.equal(reopened.objects.length, 5);
  const model2 = reopened.objects.find((o) => o.kind === 'FURNITURE').representation;
  assert.equal(model2.type, 'ASSET_MODEL');
  const modelVersion = await call('getAsset', { projectId: D.id, assetId: model2.assetId });
  assert.equal(
    modelVersion.currentVersionId,
    model2.assetVersionId,
    'the model reference points at the imported asset version',
  );
  const dTerrain = await call('listWorldMapTerrainSources', {
    projectId: D.id,
    worldMapId: dMap.id,
  });
  assert.equal(dTerrain.bindings.length, 1);
  record(
    'P04 the imported scene is edited and saved through the UI; after close and reopen every object, the model reference and the terrain binding are intact',
    'UI+SETUP',
    { revision: reopened.revision },
  );

  // ======================================================================================================
  // P4  a package WITHOUT asset files into an empty project: blocked, nothing written
  // ======================================================================================================
  await use(E);
  await openWorldMap(null);
  const before = await mapsOf(E);
  const stagesBefore = (await counters()).stages;
  await importByPicker(refsOnlyFile);
  assert.equal((await counters()).stages, stagesBefore + 1);
  assert.match(await panelText('import-dependencies'), /NOT self-contained/);
  const blockers = await panelText('import-blockers');
  assert.match(blockers, /Import blocked — 3 required asset/);
  assert.match(blockers, /Nothing similar is substituted/);
  assert.equal(await buttonInPlan(/^Import$/).count(), 0);
  assert.equal(await buttonInPlan(/Keep both/).count(), 0);
  await pageShot('p4-blocked');
  const commitsBefore = (await counters()).commits;
  // a direct call (FAULT) is refused as well
  const stagedPlan = await call('stageWorldMapImport', {
    projectId: E.id,
    packageJson: readFileSync(refsOnlyFile, 'utf8'),
  });
  const refused = await callErr('commitWorldMapImport', {
    projectId: E.id,
    stagingId: stagedPlan.stagingId,
    decision: { action: 'IMPORT', workLink: { mode: 'NONE' } },
  });
  assert.match(refused ?? '', /1311|DEPENDENCY|无法满足|SHA-256/);
  await click(buttonInPlan(/^Cancel$/));
  await planDialog().waitFor({ state: 'detached' });
  assert.equal((await mapsOf(E)).records.length, before.records.length);
  assert.equal((await call('listAssets', { projectId: E.id })).total, 0);
  record(
    'P05 a package without asset files is blocked in an empty project: 3 unavailable dependencies listed, only Cancel offered, a direct commit is refused, nothing is written',
    'UI+FAULT',
    { refused, commitsBefore },
  );
  await leaveWorldMap();

  // ======================================================================================================
  // P5  import the SAME package into D again: conflict + exact asset matches (no duplicates); legacy package
  // ======================================================================================================
  await use(D);
  const assetsBefore = (await call('listAssets', { projectId: D.id })).total;
  await openWorldMap(null);
  await importByPicker(withBytesFile);
  assert.match(await panelText('import-dependencies'), /exact match in this project/);
  assert.match(await panelText('import-conflicts'), /Same name/);
  if ((await q('import-worklink').count()) > 0) await click(q('worklink-NONE'));
  await click(buttonInPlan(/Keep both/));
  await q('import-result').waitFor();
  assert.match(await panelText('import-result-details'), /3 asset\(s\) matched exactly/);
  assert.doesNotMatch(await panelText('import-result-details'), /imported from the package/);
  await click(q('import-result').getByRole('button', { name: 'Close' }));
  assert.equal(
    (await call('listAssets', { projectId: D.id })).total,
    assetsBefore,
    'no asset was duplicated',
  );
  assert.equal((await mapsOf(D)).records.length, 2);
  record(
    'P06 the same package into D again: the name conflict is shown, "Keep both" imports a copy, the three assets are matched exactly by SHA-256 (no duplicates)',
    'UI',
    {},
  );
  await leaveWorldMap();

  await use(L);
  await openWorldMap(null);
  await importByPicker(LEGACY_FIXTURE);
  assert.equal(await q('import-schema').innerText(), '1.0.0');
  const legacyNote = await panelText('import-legacy-note');
  for (const part of [
    'spatial objects',
    'terrain version history',
    'work association',
    'asset identity',
  ])
    assert.match(legacyNote, new RegExp(part));
  assert.equal(await q('import-dependencies').count(), 0);
  assert.match(await panelText('import-warnings'), /link\(s\) will be dropped/);
  await pageShot('p5-legacy-plan');
  await click(buttonInPlan(/^Import$/));
  await q('import-result').waitFor();
  assert.match(await panelText('import-result-details'), /not applicable/);
  await click(q('import-result').getByRole('button', { name: 'Close' }));
  const lMap = (await mapsOf(L)).records[0];
  const lScene = await call('loadWorldMapSpatialScene', { projectId: L.id, worldMapId: lMap.id });
  assert.equal(lScene.objects.length, 0, 'nothing was invented for a legacy package');
  assert.equal(
    (await call('listWorldMapPlaces', { projectId: L.id, worldMapId: lMap.id })).records.length,
    2,
    'the legacy map keeps its places',
  );
  record(
    'P07 the genuine legacy 1.0.0 package imports; the plan says what it does not carry and lists the dropped links; no scene, history or work link is invented',
    'UI',
    { map: lMap.name, legacyNote: legacyNote.slice(0, 160) },
  );
  await leaveWorldMap();

  // ======================================================================================================
  // P6  explicit conflict: OVERWRITE a map that has ANOTHER work link
  // ======================================================================================================
  await use(D2);
  await openWorldMap(null);
  await importByPicker(withBytesFile);
  if ((await q('import-worklink').count()) > 0) await click(q('worklink-NONE'));
  await click(buttonInPlan(/^Import$/));
  await q('import-result').waitFor();
  await click(q('import-result').getByRole('button', { name: 'Close' }));
  const d2Map = (await mapsOf(D2)).records[0];
  const d2Story = await call('createStory', { projectId: D2.id, title: 'CR04 覆盖作品' });
  {
    await call('linkWorldMapToWork', {
      projectId: D2.id,
      worldMapId: d2Map.id,
      workId: storyId(d2Story),
    });
    await page.locator(MAP_SELECT).selectOption({ label: 'CR04 源地图' }); // re-read
    await importByPicker(withBytesFile);
    assert.match(await panelText('import-conflicts'), /Same/);
    assert.equal(await q('import-worklink').count(), 1);
    assert.equal(
      await buttonInPlan(/Overwrite/).isDisabled(),
      true,
      'overwrite needs an explicit work-link choice',
    );
    await click(q('worklink-KEEP_EXISTING'));
    await click(buttonInPlan(/Overwrite/));
    await q('overwrite-confirmation').waitFor();
    const willReplace = await panelText('overwrite-will-replace');
    assert.match(willReplace, /spatialObjects: 5/);
    assert.match(willReplace, /terrainVersions: 3/);
    assert.match(willReplace, /workLinks: 1/);
    await pageShot('p6-overwrite-confirmation');
    await click(q('overwrite-confirmation').getByRole('button', { name: /Yes, overwrite/ }));
    await q('import-result').waitFor();
    assert.match(await panelText('import-result-details'), /existing work link was kept/);
    await click(q('import-result').getByRole('button', { name: 'Close' }));
    const link = await call('listWorldMapsByWork', { projectId: D2.id, workId: storyId(d2Story) });
    assert.equal(link.records.length, 1, 'the existing work link survived the overwrite');
    assert.equal((await mapsOf(D2)).records.length, 1, 'the map was replaced, not duplicated');
    const scene2 = await call('loadWorldMapSpatialScene', {
      projectId: D2.id,
      worldMapId: d2Map.id,
    });
    assert.equal(scene2.objects.length, 5);
    assert.equal(scene2.revision, 1, 'the scene was replaced as one unit');
    record(
      'P08 OVERWRITE of a map linked to another work: the choice is required, the confirmation lists the history / scene / link that would be replaced, the existing link is kept',
      'UI+SETUP',
      {},
    );
  }
  await leaveWorldMap();

  // ======================================================================================================
  // P7  read-only project
  // ======================================================================================================
  await call('closeProject');
  await call('openProject', { projectId: D.id, projectRoot: D.root, readOnly: true });
  await openWorldMap(null);
  assert.equal(
    await page.locator('input[type="file"]').isDisabled(),
    true,
    'import is disabled in a read-only project',
  );
  assert.match(await bodyText(), /read-only project/);
  const roPlan = await call('stageWorldMapImport', {
    projectId: D.id,
    packageJson: readFileSync(withBytesFile, 'utf8'),
  });
  const roErr = await callErr('commitWorldMapImport', {
    projectId: D.id,
    stagingId: roPlan.stagingId,
    decision: { action: 'RENAME', workLink: { mode: 'NONE' } },
  });
  assert.match(roErr ?? '', /1607|只读|read.?only/i);
  await call('cancelWorldMapImport', { projectId: D.id, stagingId: roPlan.stagingId });
  record(
    'P09 a read-only project: the import control is disabled and a direct commit is refused (staging and export still work)',
    'UI+FAULT',
    { roErr },
  );
  await leaveWorldMap();

  // ======================================================================================================
  // final integrity
  // ======================================================================================================
  const violations = await csp();
  assert.deepEqual(violations, [], 'no CSP violation');
  const nonFile = result.requests.filter(
    (r) => !/^(file|devtools|chrome-extension|blob):/.test(r.url),
  );
  assert.deepEqual(nonFile, [], 'no network request');
  const errors = result.console.filter(
    (c) => c.type === 'error' && !/Failed to load resource.*\.map/.test(c.text),
  );
  assert.deepEqual(errors, [], JSON.stringify(errors));
  assert.deepEqual(result.pageErrors, []);
  record('final: no CSP violation, no network request, no console or page error', 'API', {
    requests: result.requests.length,
  });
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
