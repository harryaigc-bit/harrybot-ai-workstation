// CR-08 L2/L3 finalization real-application Electron E2E (TEST_ONLY driver).
//
//  L2  a multi-file glTF must never be represented as self-contained:
//        - "Export map…" with "Include asset files" for a map whose model is a .gltf with external companion
//          files fails with an actionable message and writes NO file; the export without asset files still
//          works and says it is NOT self-contained;
//        - a .gltf with embedded data: URIs exports and imports as self-contained;
//        - a package that DECLARES itself self-contained but carries a glTF with external references is
//          classified by its content in the import plan (never trusted);
//        - the genuine v1.0.0 fixture still imports.
//  L3  the backup of an overwritten map is a durable package file:
//        - after an OVERWRITE the replaced content is offered as a backup (UNSAVED, with a warning);
//        - the native save dialog is answered by the driver (Main override): cancel, a failing location and
//          a good location are driven through the real "Save backup…" button; "saved" is shown only after
//          Main wrote and read back the file; another overwrite is blocked while the backup is unsaved;
//        - the saved file is exactly the replaced content (same content hash) and imports again completely.
//
// Real UI (Playwright on the real page): navigation, map choice, the spatial editor (create / save), "Export
// map…" with and without "Include asset files", the file picker of "Import map…", the import plan dialog,
// the overwrite confirmation, the backup panel buttons.
// NOT UI (recorded per step as SETUP / FAULT / API): project / asset / terrain / scene-model setup and read
// backs through the real Preload API; the native open / save dialogs and the export download destination are
// answered by the driver in Main; one forged package file written by the driver.
//
// Usage: node cr08-l2l3-e2e.mjs
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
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
const base = join(root, '.tmp', 'cr08-l2l3-e2e');
mkdirSync(base, { recursive: true });
const output = join(base, 'out');
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
const run = mkdtempSync(join(base, 'run-'));
const userData = join(run, 'user-data');
const parent = join(run, 'projects');
const fixtures = join(run, 'fixtures');
const downloads = join(output, 'downloads');
const backups = join(output, 'backups');
for (const dir of [userData, parent, fixtures, downloads, backups]) mkdirSync(dir);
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

// ---- the model files: the controlled multi-file glTF, and the same model with embedded data: URIs ----------
const sha = (data) => createHash('sha256').update(data).digest('hex');
const EXTERNAL_GLTF = join(here, 'fixtures/pyramid.gltf'); // references geometry.bin + color.png
const externalDoc = JSON.parse(readFileSync(EXTERNAL_GLTF, 'utf8'));
assert.deepEqual(
  [externalDoc.buffers[0].uri, externalDoc.images[0].uri],
  ['geometry.bin', 'color.png'],
  'the fixture is a multi-file glTF',
);
const embeddedDoc = JSON.parse(JSON.stringify(externalDoc));
embeddedDoc.buffers[0].uri = `data:application/octet-stream;base64,${readFileSync(join(here, 'fixtures/geometry.bin')).toString('base64')}`;
embeddedDoc.images[0].uri = `data:image/png;base64,${readFileSync(join(here, 'fixtures/color.png')).toString('base64')}`;
const EMBEDDED_GLTF = join(fixtures, 'pyramid-embedded.gltf');
writeFileSync(EMBEDDED_GLTF, JSON.stringify(embeddedDoc, null, 2));

// ---- package re-signing for the forged file (same canonical JSON + SHA-256 as the product) -------------------
function canon(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map((v) => canon(v)).join(',')}]`;
  const members = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canon(value[k])}`);
  return `{${members.join(',')}}`;
}
function resign(pkg) {
  const sectionHashes = {};
  for (const key of Object.keys(pkg.content)) sectionHashes[key] = sha(canon(pkg.content[key]));
  return {
    ...pkg,
    integrity: { algorithm: 'SHA-256', contentHash: sha(canon(pkg.content)), sectionHashes },
  };
}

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
const env = { ...process.env, CR08L2L3_USER_DATA: userData };
delete env.ELECTRON_RUN_AS_NODE;
delete env.VITE_HAIRUIBO_WM3D_PREVIEW;
let app;
let page;
const MAGENTA = '#ff00ff';

try {
  app = await _electron.launch({
    executablePath: req('electron'),
    args: [join(here, 'cr08-l2l3-electron.cjs')],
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
  await page.waitForFunction(() => typeof window.hairuiboAPI?.saveWorldMapBackup === 'function');

  // ---- Main instrumentation: downloads land where the driver says; counters on the package channels ----------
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
    globalThis.__pkg = { commits: 0, stages: 0, exports: 0, backupSaves: 0 };
    const wrap = (channel, make) => {
      const original = ipcMain._invokeHandlers.get(channel);
      if (!original) throw new Error(`handler not found: ${channel}`);
      ipcMain.removeHandler(channel);
      ipcMain.handle(channel, make(original));
    };
    const counting = (channel, key) =>
      wrap(channel, (original) => async (event, ...rest) => {
        globalThis.__pkg[key]++;
        return original(event, ...rest);
      });
    counting('hairuibo:worldmap:import-commit', 'commits');
    counting('hairuibo:worldmap:import-stage', 'stages');
    counting('hairuibo:worldmap:export', 'exports');
    counting('hairuibo:worldmap:backup-save', 'backupSaves');
  }, downloads);
  note(
    'FAULT: Main answers the export download (will-download -> setSavePath into .tmp/cr08-l2l3-e2e/out/downloads) and counts import-stage / import-commit / export / backup-save calls; the original handlers still run',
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
  const downloadCount = () => app.evaluate(() => globalThis.__downloads.length);

  const call = (method, arg) =>
    page.evaluate(
      async ({ method, arg }) => window.hairuiboAPI[method](...(arg === undefined ? [] : [arg])),
      { method, arg },
    );
  const choose = (file) =>
    app.evaluate(({ dialog }, f) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] });
    }, file);
  note(
    'FAULT: native open dialogs are answered by the driver (dialog.showOpenDialog override in Main)',
  );
  /** Answer the native SAVE dialog: null = the user cancels; a path = the user picks it. Calls are recorded. */
  const answerSave = (answer) =>
    app.evaluate(({ dialog }, a) => {
      globalThis.__saveCalls = globalThis.__saveCalls ?? [];
      dialog.showSaveDialog = async (...args) => {
        const options = args[args.length - 1];
        globalThis.__saveCalls.push({
          title: options.title,
          defaultPath: options.defaultPath,
          filters: options.filters,
          properties: options.properties,
          hadOwnerWindow: args.length > 1,
        });
        return a === null ? { canceled: true } : { canceled: false, filePath: a };
      };
    }, answer);
  const saveCalls = () => app.evaluate(() => globalThis.__saveCalls ?? []);
  note(
    'FAULT: the native save dialog of the backup (dialog.showSaveDialog) is answered by the driver in Main: cancel, an unwritable location, a good location; the options Main passes are recorded',
  );
  const q = (id) => page.locator(`[data-testid="${id}"]`);
  const p2 = (id) => page.locator(`[data-testid="wm3d-2d-pane"] [data-testid="${id}"]`);
  const click = async (loc) => {
    result.uiActions++;
    await loc.click();
  };
  const fillNum = async (loc, value) => {
    result.uiActions++;
    await loc.fill(String(value));
    await loc.press('Enter');
  };
  const csp = () => page.evaluate(() => window.__csp);
  let shotNo = 0;
  // Evidence screenshots capture the ELEMENT that proves a step (scrolled into view), never a bare viewport.
  const shot = async (locator, name) => {
    await locator.scrollIntoViewIfNeeded();
    const file = join(output, `${String(++shotNo).padStart(2, '0')}-${name}.png`);
    await locator.screenshot({ path: file });
    return file;
  };

  // ---- navigation ---------------------------------------------------------------------------------------
  const MAP_NAME = 'CR08 L2L3 地图';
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
  const panelText = (id) => q(id).innerText();
  const planDialog = () => q('import-plan');
  const importByPicker = async (file) => {
    result.uiActions++;
    await page.locator('input[type="file"]').setInputFiles(file);
    await planDialog().waitFor();
  };
  const buttonInPlan = (name) => planDialog().getByRole('button', { name });
  const waitSpatialSaved = () =>
    page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="wm3d-2d-pane"] [data-testid="spatial-dirty"]')
          ?.getAttribute('data-dirty') === 'false',
    );
  const backupStatus = async (status) => {
    await page.waitForFunction(
      (s) =>
        document.querySelector('[data-testid="backup-panel"]')?.getAttribute('data-status') === s,
      status,
    );
  };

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
  const S = await makeProject('L2L3-源项目');
  const D = await makeProject('L2L3-目标项目');
  const E = await makeProject('L2L3-伪造包项目');
  const L = await makeProject('L2L3-旧版项目');
  const use = (p) => call('switchProject', { projectId: p.id, projectRoot: p.root });
  const mapsOf = (p) => call('listWorldMaps', { projectId: p.id });
  record('SETUP: four projects (source S, destination D, forged-package E, legacy L)', 'SETUP', {});

  // ---- project S: terrain with a 2-version history, two glTF assets -------------------------------------------
  await use(S);
  const M = await call('createWorldMap', { projectId: S.id, name: MAP_NAME });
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
  await call('setWorldMapTerrainPlacement', {
    projectId: S.id,
    terrainId: T,
    placement: {
      contractVersion: '1.0.0',
      origin: { x: 100, y: 200, elevation: 50 },
      rotationDegrees: 37.5,
      scale: 1.25,
    },
  });
  await call('normalizeWorldMapTerrain', {
    projectId: S.id,
    worldMapId: M.id,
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
  await choose(EXTERNAL_GLTF);
  const extModel = await call('importAsset', { projectId: S.id });
  assert.equal(extModel.status, 'IMPORTED', JSON.stringify(extModel));
  await choose(EMBEDDED_GLTF);
  const embModel = await call('importAsset', { projectId: S.id });
  assert.equal(embModel.status, 'IMPORTED', JSON.stringify(embModel));
  record(
    'SETUP: project S has a terrain with a 2-version history, the multi-file glTF (geometry.bin + color.png) and the same model with embedded data: URIs as assets',
    'SETUP',
    { externalGltf: extModel.assetId, embeddedGltf: embModel.assetId },
  );

  // ---- the scene of S through the REAL spatial editor ----------------------------------------------------------
  await openWorldMap(MAP_NAME);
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
  await waitSpatialSaved();
  const saved1 = await call('loadWorldMapSpatialScene', { projectId: S.id, worldMapId: M.id });
  assert.equal(saved1.objects.length, 5);
  // SETUP: the furniture references a model asset version (a contract-only representation the UI cannot create)
  const setModel = async (asset, expectedRevision) => {
    const detail = await call('getAsset', { projectId: S.id, assetId: asset.assetId });
    const scene = await call('loadWorldMapSpatialScene', { projectId: S.id, worldMapId: M.id });
    const objects = JSON.parse(JSON.stringify(scene.objects));
    objects.find((o) => o.kind === 'FURNITURE').representation = {
      type: 'ASSET_MODEL',
      assetId: asset.assetId,
      assetVersionId: detail.currentVersionId,
      fallbackShape: 'BOX',
      color: MAGENTA,
    };
    return call('saveWorldMapSpatialScene', {
      projectId: S.id,
      worldMapId: M.id,
      expectedRevision: expectedRevision ?? scene.revision,
      objects,
    });
  };
  await setModel(extModel);
  await leaveWorldMap();
  record(
    'S01 the scene of S built in the real 2D editor (building > floor > room > furniture, obstacle); the furniture then references the MULTI-FILE glTF',
    'UI+SETUP',
    { objects: saved1.objects.length },
  );

  // ======================================================================================================
  // L2-1  export of a map whose model is a multi-file glTF
  // ======================================================================================================
  await openWorldMap(MAP_NAME);
  const exportsBefore = (await counters()).exports;
  await click(q('export-include-bytes'));
  await click(page.getByRole('button', { name: /Export map/ }));
  await q('error-banner').waitFor();
  const refusal = await panelText('error-banner');
  assert.match(refusal, /pyramid\.gltf/);
  assert.match(refusal, /geometry\.bin/);
  assert.match(refusal, /color\.png/);
  assert.match(refusal, /\.glb/, 'the message says what to do instead');
  assert.equal((await counters()).exports, exportsBefore + 1);
  assert.equal(await downloadCount(), 0, 'no package file was produced');
  assert.equal(readdirSync(downloads).length, 0);
  await shot(q('error-banner'), 'l2-export-refused-banner');
  await click(q('error-banner').getByRole('button', { name: 'Dismiss' }));
  record(
    'L2-01 "Export map…" with "Include asset files" for a map whose model references geometry.bin + color.png fails with an actionable message naming the model and its companions; NO file is written',
    'UI',
    { refusal: refusal.slice(0, 200) },
  );

  await click(q('export-include-bytes')); // off: references only
  await click(page.getByRole('button', { name: /Export map/ }));
  const dlRefs = await downloaded(1);
  const refsOnly = JSON.parse(readFileSync(dlRefs.path, 'utf8'));
  assert.equal(refsOnly.manifest.schemaVersion, '1.1.0');
  assert.equal(JSON.parse(refsOnly.manifest.metadata).selfContained, false);
  assert.equal(refsOnly.content.assetBytes.length, 0);
  await page
    .getByText(/NOT self-contained: \d+ asset/)
    .first()
    .waitFor();
  record(
    'L2-02 the export WITHOUT asset files of the same map still works and says it is NOT self-contained (never a false self-contained claim)',
    'UI',
    { bytes: statSync(dlRefs.path).size },
  );
  await leaveWorldMap();

  // ======================================================================================================
  // L2-2  the same model with embedded data: URIs exports and imports as self-contained
  // ======================================================================================================
  await setModel(embModel);
  await openWorldMap(MAP_NAME);
  await click(q('export-include-bytes'));
  await click(page.getByRole('button', { name: /Export map/ }));
  const dlEmb = await downloaded(2);
  const embPackage = JSON.parse(readFileSync(dlEmb.path, 'utf8'));
  assert.equal(JSON.parse(embPackage.manifest.metadata).selfContained, true);
  assert.equal(
    embPackage.content.assetBytes.length,
    embPackage.content.assetDependencies.length,
    'every dependency carries verified bytes',
  );
  assert.equal(embPackage.content.spatialObjects.length, 5);
  assert.equal(embPackage.content.terrainVersions.length, 2);
  await page
    .getByText(/self-contained: \d+ asset file/)
    .first()
    .waitFor();
  await click(q('export-include-bytes')); // off again
  await leaveWorldMap();
  const embFile = dlEmb.path;
  record(
    'L2-03 a .gltf with embedded data: URIs exports with asset files as a self-contained package (every dependency carries its verified bytes)',
    'UI',
    { dependencies: embPackage.content.assetDependencies.length },
  );

  await use(D);
  await openWorldMap(null);
  await importByPicker(embFile);
  assert.equal(await q('import-schema').innerText(), '1.1.0');
  assert.equal(await q('import-completeness').count(), 0, 'nothing to warn about');
  assert.doesNotMatch(await panelText('import-dependencies'), /NOT self-contained/);
  if ((await q('import-worklink').count()) > 0) await click(q('worklink-NONE'));
  await click(buttonInPlan(/^Import$/));
  await q('import-result').waitFor();
  assert.match(
    await panelText('import-result-details'),
    /asset file\(s\) imported from the package/,
  );
  assert.equal(
    await q('backup-panel').count(),
    0,
    'an import that overwrote nothing has no backup',
  );
  await click(q('import-result').getByRole('button', { name: 'Close' }));
  const dMap = (await mapsOf(D)).records[0];
  assert.equal(
    (await call('loadWorldMapSpatialScene', { projectId: D.id, worldMapId: dMap.id })).objects
      .length,
    5,
  );
  record(
    'L2-04 the self-contained embedded-glTF package imports into D: no completeness warning, assets arrive from the package, no backup panel (nothing was overwritten)',
    'UI',
    { map: dMap.name },
  );
  await leaveWorldMap();

  // ======================================================================================================
  // L2-3  a package that DECLARES itself self-contained but carries a multi-file glTF (forged file)
  // ======================================================================================================
  const forged = JSON.parse(readFileSync(embFile, 'utf8'));
  const gltfDep = forged.content.assetDependencies.find(
    (d) => d.mime_type === 'model/gltf+json' || String(d.name).endsWith('.gltf'),
  );
  assert.ok(gltfDep, 'the package has the glTF dependency');
  const gltfBytes = forged.content.assetBytes.find((b) => b.id === gltfDep.id);
  const externalBytes = readFileSync(EXTERNAL_GLTF);
  gltfDep.sha256 = sha(externalBytes);
  gltfDep.size_bytes = externalBytes.length;
  gltfBytes.data = externalBytes.toString('base64');
  const FORGED = join(fixtures, 'declares-self-contained-but-multi-file.hairuibo-map.json');
  writeFileSync(FORGED, JSON.stringify(resign(forged)));
  assert.equal(JSON.parse(forged.manifest.metadata).selfContained, true, 'the false claim is kept');
  note(
    'FAULT: the driver writes one forged package (the self-contained one with the multi-file glTF bytes substituted and the integrity re-signed) into .tmp/cr08-l2l3-e2e/run-*/fixtures',
  );

  await use(E);
  await openWorldMap(null);
  const eBefore = await mapsOf(E);
  await importByPicker(FORGED);
  const completeness = await panelText('import-completeness');
  assert.match(completeness, /Not fully self-contained/);
  assert.match(completeness, /declares itself self-contained/);
  assert.match(completeness, /geometry\.bin/);
  assert.match(completeness, /color\.png/);
  assert.match(await panelText('import-dependencies'), /NOT self-contained/);
  assert.equal(await q('import-blockers').count(), 0, 'classified, not rejected');
  assert.equal(await buttonInPlan(/^Import$/).count(), 1);
  await shot(planDialog(), 'l2-forged-plan-dialog');
  await click(buttonInPlan(/^Cancel$/));
  await planDialog().waitFor({ state: 'detached' });
  assert.equal((await mapsOf(E)).records.length, eBefore.records.length);
  record(
    'L2-05 a package that declares itself self-contained but carries a glTF with external references is classified by its content: the plan lists the contradiction and the missing companion files, still never trusting the claim',
    'UI+FAULT',
    { completeness: completeness.slice(0, 300) },
  );
  await leaveWorldMap();

  // ======================================================================================================
  // L2-4  the genuine v1.0.0 package still imports
  // ======================================================================================================
  await use(L);
  await openWorldMap(null);
  await importByPicker(LEGACY_FIXTURE);
  assert.equal(await q('import-schema').innerText(), '1.0.0');
  assert.equal(
    await q('import-completeness').count(),
    0,
    'a legacy package gets no completeness claim',
  );
  assert.equal(await q('import-dependencies').count(), 0);
  await click(buttonInPlan(/^Import$/));
  await q('import-result').waitFor();
  await click(q('import-result').getByRole('button', { name: 'Close' }));
  const lMap = (await mapsOf(L)).records[0];
  assert.equal(
    (await call('listWorldMapPlaces', { projectId: L.id, worldMapId: lMap.id })).records.length,
    2,
  );
  record(
    'L2-06 the genuine v1.0.0 fixture still imports (no completeness claim, places arrive)',
    'UI',
    { map: lMap.name },
  );
  await leaveWorldMap();

  // ======================================================================================================
  // L3  S edits the map; the new version overwrites D's copy; the replaced content becomes a backup file
  // ======================================================================================================
  await use(S);
  await openWorldMap(MAP_NAME);
  await p2('spatial-panel').waitFor();
  await page.waitForFunction(() => !document.querySelector('[data-testid="spatial-loading"]'));
  await click(p2('spatial-create-OBSTACLE'));
  await p2('spatial-field-color').fill(MAGENTA);
  await fillNum(p2('spatial-field-pos-x'), 130);
  await fillNum(p2('spatial-field-pos-y'), 230);
  await click(p2('spatial-save'));
  await waitSpatialSaved();
  assert.equal(
    (await call('loadWorldMapSpatialScene', { projectId: S.id, worldMapId: M.id })).objects.length,
    6,
  );
  await click(q('export-include-bytes'));
  await click(page.getByRole('button', { name: /Export map/ }));
  const dlV2 = await downloaded(3);
  const v2Package = JSON.parse(readFileSync(dlV2.path, 'utf8'));
  assert.equal(v2Package.content.spatialObjects.length, 6);
  await click(q('export-include-bytes'));
  await leaveWorldMap();
  record(
    'L3-01 S gets a sixth object through the real editor and exports the new version (6 objects) with asset files',
    'UI',
    {},
  );

  await use(D);
  const preScene = await call('loadWorldMapSpatialScene', { projectId: D.id, worldMapId: dMap.id });
  const preExport = await call('exportWorldMap', { projectId: D.id, worldMapId: dMap.id });
  const preJson = JSON.parse(preExport.json);
  assert.equal(preScene.objects.length, 5);
  assert.equal(preJson.content.terrainVersions.length, 2);
  await openWorldMap(null);
  await importByPicker(dlV2.path);
  assert.match(await panelText('import-conflicts'), /Same/);
  if ((await q('import-worklink').count()) > 0) await click(q('worklink-NONE'));
  await click(buttonInPlan(/Overwrite/));
  await q('overwrite-confirmation').waitFor();
  assert.match(await panelText('overwrite-confirmation'), /package file you can save/);
  await click(q('overwrite-confirmation').getByRole('button', { name: /Yes, overwrite/ }));
  await q('import-result').waitFor();
  assert.match(await panelText('import-result-backup'), /backup/);
  await backupStatus('UNSAVED');
  assert.match(await panelText('backup-warning'), /NOT been saved/);
  assert.match(await panelText('backup-contents'), /5 spatial object\(s\)/);
  assert.match(await panelText('backup-contents'), /2 terrain version\(s\)/);
  assert.equal(await q('backup-saved').count(), 0);
  assert.equal((await counters()).backupSaves, 0, 'nothing is saved by itself');
  assert.equal(readdirSync(backups).length, 0);
  await shot(q('import-export-panel'), 'l3-backup-unsaved-with-result');
  await click(q('import-result').getByRole('button', { name: 'Close' }));
  await backupStatus('UNSAVED'); // closing the result does not drop the backup
  assert.equal(
    (await call('loadWorldMapSpatialScene', { projectId: D.id, worldMapId: dMap.id })).objects
      .length,
    6,
    'the overwrite really replaced the content',
  );
  record(
    'L3-02 an OVERWRITE leaves the replaced content as an UNSAVED backup: a visible warning with what it holds (5 objects, 2 terrain versions); nothing is written by itself; closing the result keeps it',
    'UI',
    {},
  );

  // ---- a second overwrite is blocked while the backup is unsaved ----------------------------------------------
  await importByPicker(dlV2.path);
  assert.equal(await buttonInPlan(/Overwrite/).isDisabled(), true);
  assert.equal(await q('overwrite-blocked-by-backup').count(), 1);
  await shot(planDialog(), 'l3-overwrite-blocked-plan');
  await click(buttonInPlan(/^Cancel$/));
  await planDialog().waitFor({ state: 'detached' });
  record(
    'L3-03 while the backup is unsaved another overwrite is disabled with an explanation',
    'UI',
    {},
  );

  // ---- the unsaved backup survives sidebar navigation and belongs to its project only -------------------------
  await leaveWorldMap();
  assert.equal(await q('backup-panel').count(), 0, 'the World Map page is gone');
  await use(E);
  await openWorldMap(null);
  assert.equal(await q('backup-panel').count(), 0, "another project never shows D's backup");
  await shot(q('import-export-panel'), 'l3-other-project-no-backup');
  await leaveWorldMap();
  await use(D);
  await openWorldMap(null);
  await backupStatus('UNSAVED');
  assert.match(await panelText('backup-warning'), /NOT been saved/);
  assert.match(await panelText('backup-warning'), /kept in memory while the application/);
  assert.match(await panelText('backup-contents'), /5 spatial object\(s\)/);
  assert.match(await panelText('backup-contents'), /2 terrain version\(s\)/);
  assert.equal((await counters()).backupSaves, 0, 'navigating saved nothing');
  await shot(q('backup-panel'), 'l3-backup-after-navigation');
  await importByPicker(dlV2.path);
  assert.equal(await buttonInPlan(/Overwrite/).isDisabled(), true, 'the guard survives navigation');
  assert.equal(await q('overwrite-blocked-by-backup').count(), 1);
  await click(buttonInPlan(/^Cancel$/));
  await planDialog().waitFor({ state: 'detached' });
  record(
    'L3-03b leaving the World Map page (sidebar) and coming back keeps the unsaved backup with its full contents; another project shows no backup; D gets it back; the overwrite guard still holds',
    'UI+SETUP',
    {},
  );

  // ---- cancel the save dialog --------------------------------------------------------------------------------
  await answerSave(null);
  await click(q('backup-save'));
  await backupStatus('CANCELLED');
  assert.match(await panelText('backup-message'), /NOT been saved/);
  assert.match(await panelText('backup-warning'), /NOT been saved/);
  assert.equal(await q('backup-saved').count(), 0);
  assert.equal(await q('notice-banner').count(), 0, 'no success notice');
  assert.equal(readdirSync(backups).length, 0);
  const firstCall = (await saveCalls())[0];
  assert.match(firstCall.title, /备份/);
  assert.match(firstCall.defaultPath, /-backup-\d{8}-\d{6}\.hairuibo-map\.json$/);
  assert.ok(firstCall.properties.includes('showOverwriteConfirmation'));
  assert.deepEqual(firstCall.filters[0].extensions, ['json']);
  assert.equal(await q('backup-save').innerText(), 'Try saving again…');
  await shot(q('backup-panel'), 'l3-backup-cancelled');
  record(
    'L3-04 cancelling the save dialog keeps the backup: it says NOT saved, nothing is written, no success notice; the dialog asks for a .json with the overwrite confirmation and a time-stamped default name',
    'UI+FAULT',
    { dialog: firstCall },
  );

  // ---- a location that cannot be written ---------------------------------------------------------------------
  await answerSave(join(backups, 'missing-folder', 'backup.hairuibo-map.json'));
  await click(q('backup-save'));
  await backupStatus('FAILED');
  const failedMessage = await panelText('backup-message');
  assert.match(failedMessage, /备份尚未保存|NOT been saved/);
  assert.equal(await q('backup-saved').count(), 0);
  assert.equal(await q('notice-banner').count(), 0);
  assert.equal(readdirSync(backups).length, 0);
  await shot(q('backup-panel'), 'l3-backup-failed');
  record(
    'L3-05 a location that cannot be written fails with a message saying the backup is NOT saved; the backup stays in the window and can be saved again',
    'UI+FAULT',
    { failedMessage },
  );

  // ---- a good location ---------------------------------------------------------------------------------------
  const BACKUP_FILE = join(backups, 'saved-backup.hairuibo-map.json');
  await answerSave(BACKUP_FILE);
  await click(q('backup-save'));
  await backupStatus('SAVED');
  assert.match(await panelText('backup-saved'), /saved-backup\.hairuibo-map\.json/);
  assert.equal(await q('backup-warning').count(), 0);
  assert.equal(await q('backup-save').count(), 0);
  assert.match(
    await panelText('notice-banner'),
    /Backup saved as saved-backup\.hairuibo-map\.json/,
  );
  assert.ok(existsSync(BACKUP_FILE));
  assert.equal((await counters()).backupSaves, 3);
  await shot(q('backup-panel'), 'l3-backup-saved');
  const backup = JSON.parse(readFileSync(BACKUP_FILE, 'utf8'));
  assert.equal(backup.manifest.schemaVersion, '1.1.0');
  assert.equal(
    backup.integrity.contentHash,
    preExport.contentHash,
    'the file holds exactly the content that was replaced',
  );
  assert.equal(backup.content.spatialObjects.length, 5);
  assert.equal(backup.content.terrainVersions.length, 2);
  assert.equal(
    backup.content.terrainVersionRecipes.length,
    preJson.content.terrainVersionRecipes.length,
  );
  assert.equal(
    backup.content.terrainVersionPlacements.length,
    preJson.content.terrainVersionPlacements.length,
  );
  assert.equal(backup.content.assetDependencies.length, preJson.content.assetDependencies.length);
  assert.ok(statSync(BACKUP_FILE).size > 1000);
  record(
    'L3-06 saving to a good location: "saved" appears only now; the file is a 1.1.0 package with exactly the replaced content (same content hash; 5 objects, 2 terrain versions with recipes and placements, asset dependencies)',
    'UI+FAULT',
    { bytes: statSync(BACKUP_FILE).size, contentHash: backup.integrity.contentHash },
  );

  // ---- the saved backup imports again, completely ------------------------------------------------------------
  await click(q('backup-discard')); // "Dismiss" after a confirmed save
  await q('backup-panel').waitFor({ state: 'detached' });
  await importByPicker(BACKUP_FILE);
  assert.equal(await q('import-schema').innerText(), '1.1.0');
  assert.match(await panelText('import-conflicts'), /Same/);
  assert.doesNotMatch(await panelText('import-dependencies'), /blocked/);
  assert.equal(await q('import-blockers').count(), 0);
  if ((await q('import-worklink').count()) > 0) await click(q('worklink-NONE'));
  await click(buttonInPlan(/Keep both/));
  await q('import-result').waitFor();
  await click(q('import-result').getByRole('button', { name: 'Close' }));
  const dMaps = await mapsOf(D);
  assert.equal(dMaps.records.length, 2);
  const restored = dMaps.records.find((m) => m.id !== dMap.id);
  const restoredScene = await call('loadWorldMapSpatialScene', {
    projectId: D.id,
    worldMapId: restored.id,
  });
  assert.equal(restoredScene.objects.length, 5, 'the replaced scene is back');
  assert.deepEqual(
    restoredScene.objects.map((o) => o.kind).sort(),
    preScene.objects.map((o) => o.kind).sort(),
  );
  const restoredJson = JSON.parse(
    (await call('exportWorldMap', { projectId: D.id, worldMapId: restored.id })).json,
  );
  assert.equal(restoredJson.content.terrainVersions.length, 2, 'the terrain history is back');
  assert.equal(await q('backup-panel').count(), 0, 'importing a copy leaves no backup');
  record(
    'L3-07 the saved backup file imports again through the normal import flow: the replaced scene (5 objects) and the 2-version terrain history are back',
    'UI',
    { restoredMap: restored.name },
  );
  await leaveWorldMap();
  await openWorldMap(null);
  assert.equal(await q('backup-panel').count(), 0, 'a saved backup does not come back');

  // ---- only an explicit discard ends an unsaved backup ---------------------------------------------------------
  await importByPicker(dlV2.path);
  assert.match(await panelText('import-conflicts'), /Same/);
  if ((await q('import-worklink').count()) > 0) await click(q('worklink-NONE'));
  await click(buttonInPlan(/Overwrite/));
  await q('overwrite-confirmation').waitFor();
  await click(q('overwrite-confirmation').getByRole('button', { name: /Yes, overwrite/ }));
  await q('import-result').waitFor();
  await backupStatus('UNSAVED');
  assert.match(await panelText('backup-contents'), /6 spatial object\(s\)/);
  await click(q('import-result').getByRole('button', { name: 'Close' }));
  await shot(q('backup-panel'), 'l3-backup-before-discard');
  const savesBeforeDiscard = (await counters()).backupSaves;
  await click(q('backup-discard'));
  await q('backup-panel').waitFor({ state: 'detached' });
  assert.equal((await counters()).backupSaves, savesBeforeDiscard, 'discarding saves nothing');
  await leaveWorldMap();
  await openWorldMap(null);
  assert.equal(await q('backup-panel').count(), 0, 'a discarded backup does not come back');
  record(
    'L3-08 a second overwrite (allowed once the first backup was saved) leaves a new unsaved backup (6 objects); the explicit "Discard the backup without saving" ends it: nothing is saved and it does not return after navigation',
    'UI',
    {},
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
  writeFileSync(join(output, 'cr08-l2l3-e2e-result.json'), JSON.stringify(result, null, 2));
  if (app) await app.close().catch(() => {});
}
console.log(result.status, `steps=${result.steps.length}`, `uiActions=${result.uiActions}`);
process.exit(result.status === 'PASS' ? 0 : 1);
