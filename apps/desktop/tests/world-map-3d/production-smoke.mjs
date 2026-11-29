// TEST_ONLY: unmodified production Main + Preload + SQLite + Asset pipeline -> WebGL2.
// Only native dialog outcomes and disposable-project fault injection are controlled by driver.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join, dirname, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { build } from 'vite';
import { _electron } from 'playwright-core';
const here = dirname(fileURLToPath(import.meta.url)),
  root = resolve(here, '../../../..');
const output = join(root, '.tmp/3d-worldmap/wm-r02b-2b-production-binding');
mkdirSync(join(output, 'logs'), { recursive: true });
await build({
  configFile: false,
  root: here,
  base: './',
  build: {
    outDir: join(output, 'production-harness'),
    emptyOutDir: true,
    rollupOptions: { input: join(here, 'production.html') },
  },
});
if (process.argv.includes('--build-only')) process.exit(0);
const run = mkdtempSync(join(output, 'runtime-')),
  userData = join(run, 'user-data'),
  parent = join(run, 'projects');
mkdirSync(userData);
mkdirSync(parent);
const req = createRequire(join(root, 'apps/desktop/package.json'));
const result = { status: 'RUNNING', run, steps: [], errors: [] },
  versions = {};
const record = (name, evidence = {}) => {
  result.steps.push({ name, status: 'PASS', evidence });
  console.log('PASS', name);
};
const env = {
  ...process.env,
  WM_BINDING_USER_DATA: userData,
  HAIRUIBO_ELECTRON_DEV_SERVER_URL: '',
};
delete env.ELECTRON_RUN_AS_NODE;
let app, page;
try {
  app = await _electron.launch({
    executablePath: req('electron'),
    args: [join(here, 'production-electron.cjs')],
    env,
  });
  result.stderr = [];
  app.process().stderr.on('data', (chunk) => result.stderr.push(String(chunk)));
  // Production Main also creates ComfyUI WebContentsViews. Playwright's first
  // page can be an overlay without the application Preload, so select the REAL
  // application document just as the sealed CR-01 runtime smoke does.
  await app.firstWindow();
  const until = Date.now() + 20000;
  while (!(page = app.windows().find((w) => /\/renderer\/index\.html(?:$|[?#])/.test(w.url())))) {
    if (Date.now() > until) throw new Error('Production main application window missing');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  result.startup = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().map((w) => ({
      url: w.webContents.getURL(),
      preferences: w.webContents.getLastWebPreferences(),
    })),
  );
  result.console = [];
  page.on('console', (message) =>
    result.console.push({ type: message.type(), text: message.text() }),
  );
  page.setDefaultTimeout(20000);
  await page.waitForFunction(() => typeof window.hairuiboAPI?.readAssetVersionBytes === 'function');
  await page.goto(pathToFileURL(join(output, 'production-harness/production.html')).href);
  await page.waitForFunction(() => window.wmProductionBinding?.diagnostics().frames > 2);
  page.on('pageerror', (e) => result.errors.push(e.message));
  const call = (method, arg) =>
    page.evaluate(
      async ({ method, arg }) => window.hairuiboAPI[method](...(arg === undefined ? [] : [arg])),
      { method, arg },
    );
  const failure = async (method, arg) => {
    try {
      await call(method, arg);
      throw new Error('unexpected success');
    } catch (e) {
      assert.notEqual(e.message, 'unexpected success');
      return String(e);
    }
  };
  const choose = (file) =>
    app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    }, file);
  const clear = () => page.evaluate(() => window.wmProductionBinding.clear());
  const paint = async () => {
    const frame = await page.evaluate(() => window.wmProductionBinding.diagnostics().frames);
    await page.waitForFunction(
      (n) => window.wmProductionBinding.diagnostics().frames > n + 1,
      frame,
    );
  };
  const shot = async (name) => {
    const filename = join(output, name + '.png');
    await page.locator('canvas').screenshot({ path: filename });
    await page.screenshot({ path: join(output, name + '-with-state.png') });
    return app.evaluate(({ nativeImage }, file) => {
      const bitmap = nativeImage.createFromPath(file).toBitmap();
      let green = 0,
        orange = 0;
      const shades = new Set();
      for (let i = 0; i < bitmap.length; i += 4) {
        const [b, g, r] = bitmap.subarray(i, i + 3);
        if (g > 60 && g > r * 1.12 && g > b * 1.08) {
          green++;
          shades.add(g);
        }
        if (r > b * 2 && r > 140 && g > 60) orange++;
      }
      return { green, orange, shades: shades.size };
    }, filename);
  };
  const exposure = await page.evaluate(() => ({
    bytes: typeof window.hairuiboAPI.readAssetVersionBytes,
    terrain: typeof window.hairuiboAPI.getWorldMapTerrain,
    rawIpc: typeof window.ipcRenderer,
    node: typeof window.require,
    webgl2: document.querySelector('canvas').getContext('webgl2') instanceof WebGL2RenderingContext,
  }));
  assert.deepEqual(exposure, {
    bytes: 'function',
    terrain: 'function',
    rawIpc: 'undefined',
    node: 'undefined',
    webgl2: true,
  });
  Object.assign(versions, await app.evaluate(() => process.versions));
  record('actual sandboxed production Preload and WebGL2, no raw IPC or Node', exposure);
  await choose(parent);
  const created = await call('createProjectWithDialog', {
    name: 'Terrain生产绑定验证',
    type: 'MOVIE',
  });
  assert.equal(created.status, 'CREATED');
  const P = created.project.projectId;
  const context = await call('getCurrentProjectContext');
  assert.equal(context.projectId, P);
  assert.ok(!relative(output, context.projectRoot).startsWith('..'));
  const M = await call('createWorldMap', { projectId: P, name: '正式PNG高程历史' });
  const importFile = async (name) => {
    await choose(join(here, name));
    const r = await call('importAsset', { projectId: P });
    assert.equal(r.status, 'IMPORTED');
    return r;
  };
  const imported = await importFile('png-fixtures/hills-8.png'),
    assetId = imported.assetId,
    version8 = imported.storedFile.versionId;
  await call('bindWorldMapTerrainSource', { projectId: P, worldMapId: M.id, assetId });
  const legacy = await call('normalizeWorldMapTerrain', { projectId: P, worldMapId: M.id });
  const T = legacy.terrain.terrainId,
    v0 = legacy.terrain.currentVersion.terrainVersionId;
  const A = {
    contractVersion: '1.0.0',
    origin: { x: 100, y: 200, elevation: 50 },
    rotationDegrees: 37.5,
    scale: 1.25,
  };
  const B = {
    contractVersion: '1.0.0',
    origin: { x: 110, y: 180, elevation: 65 },
    rotationDegrees: -90,
    scale: 0.5,
  };
  const C = {
    contractVersion: '1.0.0',
    origin: { x: 90, y: 210, elevation: 30 },
    rotationDegrees: 90,
    scale: 0.25,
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
  await call('setWorldMapTerrainPlacement', { projectId: P, terrainId: T, placement: A });
  const first = await call('normalizeWorldMapTerrain', {
      projectId: P,
      worldMapId: M.id,
      expectedCurrentVersionId: v0,
      samplingRecipe: recipe8,
    }),
    v1 = first.terrain.currentVersion.terrainVersionId;
  const selection = {
    projectId: P,
    worldMapId: M.id,
    terrainId: T,
    viewMode: 'HISTORICAL_VERSION',
    terrainVersionId: v1,
    displayOrigin: { east: 100, north: 200, elevation: 50 },
  };
  const select = async (options) => {
    const status = await page.evaluate((s) => window.wmProductionBinding.select(s), {
      ...selection,
      ...options,
    });
    if (status.state === 'ready') await paint();
    return status;
  };
  const state1 = await select({});
  assert.equal(state1.state, 'ready');
  assert.equal(state1.displayed.assetVersionId, version8);
  assert.deepEqual(state1.displayed.placement, A);
  const bounds1 = await page.evaluate(() => window.wmProductionBinding.terrain().bounds),
    cam1 = await page.evaluate(() => window.wmProductionBinding.camera());
  assert.deepEqual(cam1.target, bounds1.center);
  const pixels1 = await shot('production-png8-v1');
  assert.ok(pixels1.green > 5000 && pixels1.shades > 20, JSON.stringify(pixels1));
  record(
    'real Project -> Asset import PNG8 -> TerrainVersion recipe/snapshot -> exact IPC bytes -> placed terrain actual draw',
    {
      P,
      worldMapId: M.id,
      terrainId: T,
      version: v1,
      state: state1,
      bounds: bounds1,
      camera: cam1,
      pixels: pixels1,
    },
  );
  await choose(join(here, 'png-fixtures/hills-16.png'));
  const replaced = await call('replaceAsset', { projectId: P, assetId });
  assert.equal(replaced.status, 'REPLACED');
  const version16 = replaced.storedFile.versionId;
  const oldBindings = await call('listWorldMapTerrainSources', { projectId: P, worldMapId: M.id });
  assert.equal(oldBindings.bindings.length, 1);
  assert.deepEqual(
    await call('unbindWorldMapTerrainSource', {
      projectId: P,
      referenceId: oldBindings.bindings[0].referenceId,
    }),
    { removed: true },
  );
  await call('bindWorldMapTerrainSource', { projectId: P, worldMapId: M.id, assetId });
  await call('setWorldMapTerrainPlacement', { projectId: P, terrainId: T, placement: B });
  const second = await call('normalizeWorldMapTerrain', {
      projectId: P,
      worldMapId: M.id,
      expectedCurrentVersionId: v1,
      samplingRecipe: recipe16,
    }),
    v2 = second.terrain.currentVersion.terrainVersionId;
  const state2 = await select({ terrainVersionId: v2 });
  assert.equal(state2.state, 'ready');
  assert.equal(state2.displayed.assetVersionId, version16);
  assert.deepEqual(state2.displayed.placement, B);
  const bounds2 = await page.evaluate(() => window.wmProductionBinding.terrain().bounds);
  assert.notDeepEqual(bounds2, bounds1);
  const pixels2 = await shot('production-png16-v2');
  assert.ok(pixels2.green > 5000 && pixels2.shades > 20);
  record(
    'replacement PNG16 gets distinct exact AssetVersion and version-owned -Z recipe/Placement',
    { version: v2, state: state2, bounds: bounds2, pixels: pixels2 },
  );
  const raced = await page.evaluate(
    async ({ selection, oldVersion, newVersion }) => {
      const old = window.wmProductionBinding.select({ ...selection, terrainVersionId: oldVersion });
      const latest = window.wmProductionBinding.select({
        ...selection,
        terrainVersionId: newVersion,
      });
      const outcomes = await Promise.all([old, latest]);
      return { outcomes, state: window.wmProductionBinding.state() };
    },
    { selection, oldVersion: v1, newVersion: v2 },
  );
  assert.equal(raced.outcomes[0].state, 'cancelled');
  assert.equal(raced.outcomes[1].state, 'ready');
  assert.equal(raced.state.displayed.terrainVersionId, v2);
  record(
    'real Preload requests race: old selection settles cancelled and cannot replace latest TerrainVersion',
    raced,
  );
  // Independent sampling truth and world-space vertex bounds, using approved formulas.
  const truth = JSON.parse(readFileSync(join(here, 'png-fixtures/truth.json')));
  const checkBounds = (bounds, samples, r, p) => {
    const theta = (p.rotationDegrees * Math.PI) / 180,
      points = samples.map((q, i) => {
        const x = Math.fround(r.origin.x + (i % 33) * r.spacingX),
          z = Math.fround(
            r.origin.z + (r.rowAxis === '+Z' ? 1 : -1) * Math.floor(i / 33) * r.spacingZ,
          ),
          y = Math.fround(
            r.elevationMapping.minElevationMeters +
              (q / r.elevationMapping.heightmapMaxValue) *
                (r.elevationMapping.maxElevationMeters - r.elevationMapping.minElevationMeters),
          );
        return [
          p.origin.x - 100 + p.scale * (Math.cos(theta) * x + Math.sin(theta) * z),
          p.origin.elevation - 50 + p.scale * y,
          200 - p.origin.y + p.scale * (-Math.sin(theta) * x + Math.cos(theta) * z),
        ];
      });
    for (let axis = 0; axis < 3; axis++) {
      const all = points.map((p) => p[axis]);
      assert.ok(Math.abs(bounds.min[axis] - Math.min(...all)) < 1e-5);
      assert.ok(Math.abs(bounds.max[axis] - Math.max(...all)) < 1e-5);
    }
    assert.equal(bounds.vertexCount, 825);
    assert.equal(bounds.triangleCount, 1536);
  };
  checkBounds(bounds1, truth.png8, recipe8, A);
  checkBounds(bounds2, truth.png16, recipe16, B);
  const secure = await page.evaluate(
    async ({ P, assetId, version16 }) => {
      const r = await window.hairuiboAPI.readAssetVersionBytes({
        projectId: P,
        assetId,
        assetVersionId: version16,
      });
      return {
        ...r,
        bytes: undefined,
        actualHash: Array.from(
          new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(r.bytes).buffer)),
          (v) => v.toString(16).padStart(2, '0'),
        ).join(''),
      };
    },
    { P, assetId, version16 },
  );
  assert.equal(
    secure.actualHash,
    createHash('sha256')
      .update(readFileSync(join(here, 'png-fixtures/hills-16.png')))
      .digest('hex'),
  );
  assert.equal(secure.hashSha256, secure.actualHash);
  record(
    'real source hashes and PNG8/16 elevation/row-direction/placed bounds match every fixture value',
    { secure, bounds1, bounds2, png16TruthFirst: truth.png16.slice(0, 9) },
  );
  await call('setWorldMapTerrainPlacement', { projectId: P, terrainId: T, placement: C });
  await call('setWorldMapElevationMapping', {
    projectId: P,
    terrainId: T,
    mapping: { ...mapping16, minElevationMeters: 300, maxElevationMeters: 900 },
  });
  for (let i = 0; i < 4; i++) {
    await select({ terrainVersionId: v1 });
    assert.deepEqual(
      await page.evaluate(() => window.wmProductionBinding.terrain().bounds),
      bounds1,
    );
    await select({ terrainVersionId: v2 });
    assert.deepEqual(
      await page.evaluate(() => window.wmProductionBinding.terrain().bounds),
      bounds2,
    );
  }
  const restored = await select({ terrainVersionId: v1 });
  assert.deepEqual(restored.displayed, state1.displayed);
  const live = await call('getWorldMapTerrain', { projectId: P, terrainId: T });
  assert.equal(live.currentVersion.terrainVersionId, v2);
  assert.deepEqual(live.placement, C);
  record(
    'old geometry + origin/rotation/scale restored after live edits, repeat switching no drift or current-pointer writes',
    { restored, liveVersion: live.currentVersion.terrainVersionId, livePlacement: live.placement },
  );
  const current = await select({ viewMode: 'CURRENT_LIVE', terrainVersionId: undefined });
  assert.equal(current.state, 'ready');
  assert.equal(current.displayed.terrainVersionId, v2);
  assert.deepEqual(current.displayed.placement, C);
  const currentBounds = await page.evaluate(() => window.wmProductionBinding.terrain().bounds);
  checkBounds(currentBounds, truth.png16, recipe16, C);
  record('CURRENT_LIVE uses exact current version recipe with latest live Placement', {
    current,
    bounds: currentBounds,
  });
  const missing = await select({ terrainVersionId: v0 });
  assert.equal(missing.state, 'failed');
  assert.ok(missing.error.code.includes('SAMPLING_RECIPE_MISSING'));
  assert.equal(missing.stale, true);
  assert.equal(missing.displayed.terrainVersionId, v2);
  const legacyView = (
    await call('getWorldMapTerrain', {
      projectId: P,
      terrainId: T,
      viewMode: 'HISTORICAL_VERSION',
      terrainVersionId: v0,
    })
  ).historicalView;
  assert.equal(legacyView.placement.status, 'RECORDED');
  assert.equal(legacyView.placement.snapshot.capturedAsDefaultIdentity, true);
  record(
    'legacy recipe absent: explicitly failed and previous display labelled stale, never fabricated',
    missing,
  );
  await clear();
  await call('closeProject');
  await call('openProjectById', { projectId: P });
  await select({ terrainVersionId: v1 });
  assert.deepEqual(await page.evaluate(() => window.wmProductionBinding.terrain().bounds), bounds1);
  record(
    'real Project close/reopen reconstructs historical geometry and Placement from authoritative records',
  );
  await clear();
  await call('closeProject');
  await choose(parent);
  const other = await call('createProjectWithDialog', { name: '隔离项目', type: 'MOVIE' });
  assert.equal(other.status, 'CREATED');
  assert.equal((await select({ terrainVersionId: v1 })).state, 'failed');
  assert.match(
    await failure('readAssetVersionBytes', { projectId: P, assetId, assetVersionId: version8 }),
    /HAIRUIBO_PROJECT_E_0008/,
  );
  await clear();
  await call('closeProject');
  await call('openProjectById', { projectId: P, readOnly: true });
  assert.equal((await select({ terrainVersionId: v1 })).state, 'ready');
  assert.deepEqual(await page.evaluate(() => window.wmProductionBinding.terrain().bounds), bounds1);
  assert.match(
    await failure('normalizeWorldMapTerrain', {
      projectId: P,
      worldMapId: M.id,
      expectedCurrentVersionId: v2,
      samplingRecipe: recipe8,
    }),
    /HAIRUIBO_WORLDMAP_E_1607/,
  );
  assert.match(
    await failure('setWorldMapTerrainPlacement', { projectId: P, terrainId: T, placement: A }),
    /HAIRUIBO_WORLDMAP_E_1607/,
  );
  record(
    'cross-Project refused; read-only Project renders history but refuses Recipe/version/Placement writes',
  );
  assert.equal(
    (await call('getWorldMapTerrain', { projectId: P, terrainId: T })).versions.length,
    3,
  );
  await clear();
  await call('closeProject');
  await call('openProjectById', { projectId: P });
  await select({ terrainVersionId: v1 });
  const model = await importFile('fixtures/pyramid.glb');
  const modelSource = {
    projectId: P,
    assetId: model.assetId,
    assetVersionId: model.storedFile.versionId,
    sha256: model.storedFile.hashSha256,
    sizeBytes: model.storedFile.sizeBytes,
  };
  assert.equal(
    (await page.evaluate((s) => window.wmProductionBinding.loadGlb(s), modelSource)).state,
    'ready',
  );
  await paint();
  const both = await shot('production-png8-glb-coexist');
  assert.ok(
    both.green > 5000 && both.orange > 100 && both.orange > pixels1.orange + 100,
    JSON.stringify(both),
  );
  assert.equal(await page.locator('canvas').count(), 1);
  assert.deepEqual(await page.evaluate(() => window.wmProductionBinding.diagnostics().resources), {
    geometries: 2,
    textures: 1,
  });
  record(
    'formally imported self-contained GLB exact bytes coexist with production terrain in ONE Renderer',
    { modelSource, pixels: both },
  );
  // Fault injection stays in a disposable CLOSED project, performed by test driver/Main,
  // never through Renderer file/SQL access, no schema or production contract changes.
  const mutate = async (action, arg) => {
    await clear();
    await call('closeProject');
    const value = await app.evaluate(
      (_electron, { module, dbPath, action, arg }) => {
        // Playwright evaluates Main functions outside CommonJS lexical scope.
        // Node 20.18's built-in module access creates a real require; no fake DB.
        const Database = process.getBuiltinModule('module').createRequire(module)(module),
          db = new Database(dbPath);
        try {
          if (action === 'assetRow')
            return db.prepare('SELECT * FROM t_asset_version WHERE id=?').get(arg);
          if (action === 'deleteAsset') {
            db.pragma('foreign_keys=OFF');
            return db.prepare('DELETE FROM t_asset_version WHERE id=?').run(arg);
          }
          if (action === 'deletePlacement')
            return db
              .prepare(
                'DELETE FROM t_terrain_version_placement_snapshot WHERE terrain_version_id=?',
              )
              .run(arg);
          if (action === 'restoreAsset') {
            const keys = Object.keys(arg);
            return db
              .prepare(
                `INSERT INTO t_asset_version (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
              )
              .run(...keys.map((k) => arg[k]));
          }
          throw new Error('Unknown TEST_ONLY mutation');
        } finally {
          db.close();
        }
      },
      { module: req.resolve('better-sqlite3'), dbPath: context.projectDbPath, action, arg },
    );
    await call('openProjectById', { projectId: P });
    return value;
  };
  const assetRow = await mutate('assetRow', version8),
    assetFile = resolve(context.projectRoot, assetRow.storage_path);
  assert.ok(!relative(output, assetFile).startsWith('..'));
  const original = readFileSync(assetFile);
  const corrupt = Buffer.from(original);
  corrupt[corrupt.length - 1] ^= 1;
  writeFileSync(assetFile, corrupt);
  const corrupted = await select({ terrainVersionId: v1 });
  assert.equal(corrupted.state, 'failed');
  assert.notEqual(corrupted.displayed?.terrainVersionId, v1);
  writeFileSync(assetFile, original);
  assert.equal((await select({ terrainVersionId: v1 })).state, 'ready');
  record(
    'actual stored file corruption / hash mismatch rejected by secure reader, exact old bytes restored for fixture cleanup',
    corrupted,
  );
  await mutate('deleteAsset', version8);
  const gone = await select({ terrainVersionId: v1 });
  assert.equal(gone.state, 'failed');
  assert.match(gone.error.code, /SOURCE_VERSION_GONE|SOURCE_RECORD_MISMATCH/);
  await mutate('restoreAsset', assetRow);
  record(
    'actual pinned AssetVersion row missing is unavailable; never fall back to current AssetVersion',
    gone,
  );
  await mutate('deletePlacement', v1);
  const absent = await select({ terrainVersionId: v1 });
  assert.equal(absent.state, 'failed');
  assert.equal(absent.error.code, 'HISTORICAL_SNAPSHOT_MISSING');
  record(
    'legacy missing historical Placement is distinct from recorded identity; no live substitution',
    absent,
  );
  await select({ terrainVersionId: v2 });
  const memories = [];
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => window.wmProductionBinding.remount());
    await select({ terrainVersionId: v2 });
    memories.push(await page.evaluate(() => window.wmProductionBinding.diagnostics().resources));
  }
  assert.ok(memories.every((r) => r.geometries === 1 && r.textures === 0));
  await page.evaluate(() => window.wmProductionBinding.destroy());
  const retired = await page.evaluate(() => window.wmProductionBinding.retired());
  assert.ok(
    retired.every(
      (r) =>
        r.state === 'destroyed' &&
        !r.pendingFrame &&
        r.resources.geometries === 0 &&
        r.resources.textures === 0,
    ),
  );
  await page.waitForTimeout(100);
  assert.deepEqual(await page.evaluate(() => window.wmProductionBinding.retired()), retired);
  record(
    'production terrain repeated remount frees geometry/material/group and RAF, model owner isolated',
    { memories, retired },
  );
  result.trace = await page.evaluate(() => window.wmProductionBinding.trace());
  assert.ok(
    result.trace.some((t) => t.method === 'readAssetVersionBytes' && t.assetVersionId === version8),
  );
  assert.ok(
    result.trace.some(
      (t) => t.method === 'readAssetVersionBytes' && t.assetVersionId === version16,
    ),
  );
  await call('closeProject');
  assert.deepEqual(result.errors, []);
  result.status = 'PASS';
} catch (error) {
  if (app)
    result.windows = await Promise.all(
      app.windows().map(async (w) => ({
        url: w.url(),
        exposure: await w
          .evaluate(() => ({
            api: typeof window.hairuiboAPI,
            keys: Object.keys(window.hairuiboAPI ?? {}),
            text: document.body?.innerText.slice(0, 600),
          }))
          .catch((e) => String(e)),
      })),
    ).catch((e) => String(e));
  result.status = 'FAIL';
  result.error = String(error.stack ?? error);
  process.exitCode = 1;
  console.error(result.error);
} finally {
  result.versions = versions;
  result.finishedAt = new Date().toISOString();
  await app?.close().catch(() => {});
  writeFileSync(
    join(output, 'logs/production-electron-e2e.json'),
    JSON.stringify(result, null, 2) + '\n',
  );
  console.log(
    JSON.stringify({
      status: result.status,
      passed: result.steps.length,
      failed: result.status === 'PASS' ? 0 : 1,
      skipped: 0,
    }),
  );
}
