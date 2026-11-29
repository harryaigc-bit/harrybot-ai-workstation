// Pre-M14 terrain binding bridge — Electron smoke step 2 (Electron ABI). The BUILT app, real
// Main / Preload / sandboxed Renderer / BrowserWindow sender / project SQLite:
//   importAsset (dialog RESULT injected) → inspect → bind → normalize → list → replace →
//   PINNED_OLDER (never moved) → conflict → re-bind → re-normalize → version history,
//   GLTF dependency status, read-only refusals, 2D World Map still working.
// Usage: node scripts/pre-m14/bridge-runtime-smoke.mjs   (after bridge-prepare-runtime.mjs)
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { _electron } from 'playwright-core';
import { assertRendererSandbox } from '../m09/runtime-error-monitor.mjs';

const root = resolve(import.meta.dirname, '../..');
const req = createRequire(resolve(root, 'apps/desktop/package.json'));
const config = JSON.parse(
  readFileSync(resolve(root, '.tmp/pre-m14-impl/artifacts/bridge-runtime-config.json'), 'utf8'),
);
const result = { run: config.root, startedAt: new Date().toISOString(), steps: [] };
const errors = { pageErrors: [], consoleErrors: [], fatal: [] };
const step = (name, detail = {}) => {
  result.steps.push({ name, ...detail });
  console.log(JSON.stringify({ step: name, ...detail }));
};

const application = await _electron.launch({
  executablePath: req('electron'),
  args: [resolve(root, 'scripts/pre-m14/electron-bootstrap.cjs')],
  env: {
    ...process.env,
    HAIRUIBO_ELECTRON_DEV_SERVER_URL: '',
    PRE_M14_RUNTIME_USER_DATA: config.userData,
  },
});
application.process().stderr.on('data', (chunk) => {
  if (/FATAL ERROR|uncaught exception/iu.test(String(chunk))) errors.fatal.push(String(chunk));
});
const nextDialog = (path) =>
  application.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chosen] });
  }, path);

try {
  await application.firstWindow();
  let page;
  const deadline = Date.now() + 30000;
  while (!page || !/\/renderer\/index\.html$/u.test(page.url())) {
    page = application.windows().find((item) => /\/renderer\/index\.html$/u.test(item.url()));
    if (Date.now() > deadline) throw new Error('main window not found');
    await new Promise((done) => setTimeout(done, 250));
  }
  page.setDefaultTimeout(60000);
  page.on('pageerror', (error) => errors.pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.consoleErrors.push(message.text());
  });
  await page.waitForSelector('h1');
  await assertRendererSandbox(page);
  step('app-launched');

  const { id: P, root: projectRoot } = config.project;
  /** Run fn(api, P) in the renderer; IPC rejections come back as their decoded payload. */
  const run = (source, arg) =>
    page.evaluate(
      new Function(
        'arg',
        `const api = window.hairuiboAPI; const P = ${JSON.stringify(P)};
         const decode = async (promise) => { try { return { ok: await promise }; } catch (e) { const t = String(e?.message ?? e); return { error: JSON.parse(t.slice(t.indexOf('{'))) }; } };
         return (async () => { ${source} })();`,
      ),
      arg,
    );
  await run(`await api.openProject({ projectId: P, projectRoot: arg });`, projectRoot);

  await nextDialog(config.external.v1.path);
  const imported = await run(`return api.importAsset({ projectId: P });`);
  assert.equal(imported.status, 'IMPORTED');
  const inspected = await run(
    `return api.inspectWorldMapTerrainSource({ projectId: P, assetId: arg });`,
    imported.assetId,
  );
  assert.equal(inspected.format, 'STL');
  assert.equal(inspected.content.hashSha256, config.external.v1.sha256);
  assert.equal(inspected.currentAssetVersion.versionNumber, 1);
  assert.equal(inspected.package.completeness, 'SELF_CONTAINED');

  const bound = await run(
    `return api.bindWorldMapTerrainSource({ projectId: P, worldMapId: 'bridge-map', assetId: arg });`,
    imported.assetId,
  );
  assert.equal(bound.pin.state, 'NOT_NORMALIZED');
  const first = await run(
    `return api.normalizeWorldMapTerrain({ projectId: P, worldMapId: 'bridge-map' });`,
  );
  assert.equal(first.operation, 'NORMALIZED');
  assert.equal(first.validation.state, 'READY');
  assert.equal(first.validation.sourceProtection, 'PINNED');
  assert.equal(
    first.terrain.currentVersion.sources[0].assetVersionId,
    imported.storedFile.versionId,
  );
  const v1 = first.terrain.currentVersion.terrainVersionId;

  // replace the Asset through the real asset IPC: the terrain must NOT move
  await nextDialog(config.external.v2.path);
  const replaced = await run(
    `return api.replaceAsset({ projectId: P, assetId: arg });`,
    imported.assetId,
  );
  assert.equal(replaced.status, 'REPLACED');
  let list = await run(
    `return api.listWorldMapTerrainSources({ projectId: P, worldMapId: 'bridge-map' });`,
  );
  assert.equal(list.bindings[0].pin.state, 'PINNED_OLDER');
  assert.equal(list.bindings[0].pin.pinnedAssetVersionNumber, 1);
  assert.equal(list.bindings[0].currentAssetVersion.versionNumber, 2);
  const conflict = await run(
    `return decode(api.normalizeWorldMapTerrain({ projectId: P, worldMapId: 'bridge-map', expectedCurrentVersionId: arg }));`,
    v1,
  );
  assert.equal(conflict.error.message, '源素材在绑定之后已被替换，请重新绑定后再标准化');

  await run(
    `await api.unbindWorldMapTerrainSource({ projectId: P, referenceId: arg.ref });
             await api.bindWorldMapTerrainSource({ projectId: P, worldMapId: 'bridge-map', assetId: arg.asset });`,
    { ref: list.bindings[0].referenceId, asset: imported.assetId },
  );
  const second = await run(
    `return api.normalizeWorldMapTerrain({ projectId: P, worldMapId: 'bridge-map', expectedCurrentVersionId: arg });`,
    v1,
  );
  assert.equal(second.operation, 'RENORMALIZED');
  assert.deepEqual(
    second.terrain.versions.map((v) => v.versionNumber),
    [1, 2],
  );
  assert.equal(second.terrain.versions[0].sources[0].assetVersionId, imported.storedFile.versionId);
  assert.equal(second.terrain.versions[1].sources[0].assetVersionId, replaced.storedFile.versionId);
  const terrain = await run(
    `return api.getWorldMapTerrain({ projectId: P, terrainId: arg });`,
    second.terrain.terrainId,
  );
  assert.equal(terrain.versions.length, 2);
  const validated = await run(
    `return api.validateWorldMapTerrain({ projectId: P, worldMapId: 'bridge-map' });`,
  );
  assert.equal(validated.contentVerified, true);
  assert.equal(validated.state, 'READY');

  // GLTF with a missing external buffer: a standalone record, not a complete package
  await nextDialog(config.external.gltf.path);
  const gltf = await run(`return api.importAsset({ projectId: P });`);
  const gltfInspect = await run(
    `return api.inspectWorldMapTerrainSource({ projectId: P, assetId: arg });`,
    gltf.assetId,
  );
  assert.equal(gltfInspect.package.completeness, 'HAS_EXTERNAL_DEPENDENCIES');
  assert.deepEqual(gltfInspect.package.dependencies, [
    { kind: 'BUFFER', uri: 'mesh.bin', status: 'MISSING' },
  ]);

  // 2D World Map + existing channels
  const maps = await run(`return api.listWorldMaps({ projectId: P });`);
  const places = await run(
    `return api.listWorldMapPlaces({ projectId: P, worldMapId: 'bridge-map' });`,
  );
  const view = await run(
    `return api.loadWorldMapRendererView({ projectId: P, worldMapId: 'bridge-map' });`,
  );
  assert.deepEqual(
    maps.records.map((m) => m.id),
    ['bridge-map'],
  );
  assert.deepEqual(
    places.records.map((p) => p.name),
    ['灯塔'],
  );
  assert.equal(view.capabilities.view3d, 'READY');
  assert.equal(view.capabilities.terrainData, 'READY');

  // read-only: bind / unbind / normalize refused, list still answers
  await run(
    `await api.closeProject(); await api.openProject({ projectId: P, projectRoot: arg, readOnly: true });`,
    projectRoot,
  );
  const readOnly = await run(
    `return decode(api.normalizeWorldMapTerrain({ projectId: P, worldMapId: 'bridge-map', expectedCurrentVersionId: arg }));`,
    second.terrain.currentVersion.terrainVersionId,
  );
  assert.equal(readOnly.error.message, '当前项目为只读，无法修改世界地图');
  const readOnlyBind = await run(
    `return decode(api.bindWorldMapTerrainSource({ projectId: P, worldMapId: 'bridge-map', assetId: arg }));`,
    gltf.assetId,
  );
  assert.equal(readOnlyBind.error.code, 'HAIRUIBO_WORLDMAP_E_1607');
  list = await run(
    `return api.listWorldMapTerrainSources({ projectId: P, worldMapId: 'bridge-map' });`,
  );
  assert.equal(list.bindings[0].pin.state, 'PINNED_CURRENT');
  await run(`await api.closeProject();`);

  step('bridge-ipc-verified', {
    versions: second.terrain.versions.map((v) => ({
      n: v.versionNumber,
      assetVersion: v.sources[0].assetVersionId,
    })),
    pinAfterReplace: 'PINNED_OLDER',
    conflict: conflict.error.message,
    gltf: gltfInspect.package,
    readOnly: readOnly.error.message,
  });
  assert.deepEqual(errors, { pageErrors: [], consoleErrors: [], fatal: [] });
  result.status = 'PASS';
  result.ids = {
    assetId: imported.assetId,
    v1AssetVersion: imported.storedFile.versionId,
    v2AssetVersion: replaced.storedFile.versionId,
    terrainId: second.terrain.terrainId,
  };
} catch (error) {
  result.status = 'FAIL';
  result.error = String(error?.stack ?? error);
  process.exitCode = 1;
} finally {
  result.errors = errors;
  result.finishedAt = new Date().toISOString();
  await application.close().catch(() => undefined);
  writeFileSync(
    resolve(root, '.tmp/pre-m14-impl/artifacts/bridge-electron-runtime-result.json'),
    JSON.stringify(result, null, 2) + '\n',
  );
  console.log(JSON.stringify({ status: result.status, errors, error: result.error }));
}
