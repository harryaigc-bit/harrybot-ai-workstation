// Pre-M14 Electron runtime smoke: the BUILT app (real Main / Preload / sandboxed Renderer, real
// BrowserWindow sender, real project SQLite) calls the nine World Map integration methods through
// window.hairuiboAPI. No UI is added or driven beyond opening the project; no 3D is involved.
// Usage (repository root, Electron ABI provisioned, after prepare-runtime-project.mjs):
//   node scripts/pre-m14/runtime-smoke.mjs
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { _electron } from 'playwright-core';
import { assertRendererSandbox } from '../m09/runtime-error-monitor.mjs';

const root = resolve(import.meta.dirname, '../..');
const req = createRequire(resolve(root, 'apps/desktop/package.json'));
const config = JSON.parse(
  readFileSync(resolve(root, '.tmp/pre-m14-impl/artifacts/electron-runtime-config.json'), 'utf8'),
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

  const { id: projectId, root: projectRoot, terrainId } = config.project;
  const out = await page.evaluate(
    async ({ projectId, projectRoot, terrainId }) => {
      const api = window.hairuiboAPI;
      const decode = async (promise) => {
        try {
          await promise;
          return null;
        } catch (error) {
          const text = String(error?.message ?? error);
          return JSON.parse(text.slice(text.indexOf('{')));
        }
      };
      await api.openProject({ projectId, projectRoot });
      const r = {};
      r.methods = [
        'loadWorldMapRendererView',
        'getWorldMapTerrain',
        'validateWorldMapTerrain',
        'setWorldMapTerrainPlacement',
        'resolveWorldMapFeature',
        'getWorldMapLocationTransform',
        'linkWorldMapToWork',
        'unlinkWorldMapFromWork',
        'listWorldMapsByWork',
      ].map((name) => [name, typeof api[name]]);
      r.load = await api.loadWorldMapRendererView({ projectId, worldMapId: 'rt-map' });
      r.terrain = await api.getWorldMapTerrain({ projectId, terrainId });
      r.validate = await api.validateWorldMapTerrain({ projectId, worldMapId: 'rt-map' });
      r.placement = await api.setWorldMapTerrainPlacement({
        projectId,
        terrainId,
        placement: {
          contractVersion: '1.0.0',
          origin: { x: 30, y: 40, elevation: 0 },
          rotationDegrees: 0,
          scale: 1,
        },
      });
      r.feature = await api.resolveWorldMapFeature({ projectId, featureId: 'rt-place' });
      r.transform = await api.getWorldMapLocationTransform({
        projectId,
        locationId: 'rt-location',
      });
      r.link = await api.linkWorldMapToWork({
        projectId,
        worldMapId: 'rt-map',
        workId: 'rt-story',
      });
      r.byWork = await api.listWorldMapsByWork({ projectId, workId: 'rt-story' });
      r.unlink = await api.unlinkWorldMapFromWork({ projectId, worldMapId: 'rt-map' });
      r.notFound = await decode(api.resolveWorldMapFeature({ projectId, featureId: 'missing' }));
      r.crossProject = await decode(
        api.loadWorldMapRendererView({ projectId: 'other-project', worldMapId: 'rt-map' }),
      );
      r.existingList = await api.listWorldMaps({ projectId });
      r.invalid = await decode(api.resolveWorldMapFeature({ projectId, featureId: '  ' }));
      r.invalidPlacement = await decode(
        api.setWorldMapTerrainPlacement({
          projectId,
          terrainId,
          placement: {
            contractVersion: '1.0.0',
            origin: { x: 0, y: 0, elevation: 0 },
            rotationDegrees: 0,
            scale: 0,
          },
        }),
      );
      r.legacy = await api.validateWorldMapTerrain({ projectId, worldMapId: 'rt-legacy-map' });

      // persistence across a project close / reopen (new session, new service instance)
      await api.linkWorldMapToWork({ projectId, worldMapId: 'rt-map', workId: 'rt-story' });
      await api.closeProject();
      await api.openProject({ projectId, projectRoot });
      r.reopenedByWork = await api.listWorldMapsByWork({ projectId, workId: 'rt-story' });
      r.reopenedTerrain = await api.getWorldMapTerrain({ projectId, terrainId });

      // read-only project: writes refused, reads answer, nothing changes
      await api.closeProject();
      await api.openProject({ projectId, projectRoot, readOnly: true });
      r.readOnlyLink = await decode(
        api.unlinkWorldMapFromWork({ projectId, worldMapId: 'rt-map' }),
      );
      r.readOnlyPlacement = await decode(
        api.setWorldMapTerrainPlacement({ projectId, terrainId, placement: null }),
      );
      r.readOnlyLoad = await api.loadWorldMapRendererView({ projectId, worldMapId: 'rt-map' });
      await api.closeProject();
      return r;
    },
    { projectId, projectRoot, terrainId },
  );

  assert.ok(out.methods.every(([, type]) => type === 'function'));
  assert.equal(out.load.capabilities.view3d, 'READY');
  assert.equal(out.load.capabilities.terrainEditing3d, 'NOT_IMPLEMENTED');
  assert.equal(out.load.capabilities.terrainData, 'READY');
  assert.equal(out.load.terrain.currentVersion.versionNumber, 1);
  assert.equal(out.terrain.sources[0].format, 'STL');
  assert.equal(out.validate.state, 'READY');
  assert.equal(out.validate.contentVerified, true);
  assert.equal(out.validate.sourceProtection, 'PINNED');
  assert.equal(out.placement.placementIsDefault, false);
  assert.deepEqual(out.feature.terrainPoint, { x: 0, y: null, z: 0 });
  assert.equal(out.transform.anchors[0].sourceId, 'rt-place');
  assert.equal(out.link.workId, 'rt-story');
  assert.deepEqual(
    out.byWork.records.map((m) => m.id),
    ['rt-map'],
  );
  assert.deepEqual(out.unlink, { removed: true });
  assert.equal(out.notFound.message, '地图要素不存在');
  assert.equal(out.crossProject.code, 'HAIRUIBO_WORLDMAP_E_1309');
  assert.deepEqual(out.existingList.records.map((m) => m.id).sort(), ['rt-legacy-map', 'rt-map']);
  assert.equal(out.terrain.versions.length, 1);
  assert.equal(out.terrain.sources[0].sourceVersion, 1);
  assert.ok(out.terrain.sources[0].assetVersionId);
  assert.deepEqual(
    { code: out.invalid.code, message: out.invalid.message },
    { code: 'HAIRUIBO_WORLDMAP_E_1500', message: '请求无效：缺少字段 featureId' },
  );
  assert.equal(out.invalidPlacement.code, 'HAIRUIBO_WORLDMAP_E_1602');
  assert.equal(out.invalidPlacement.message, '地形放置参数无效：原点、旋转或缩放超出允许范围');
  assert.equal(out.legacy.sourceProtection, 'LEGACY_UNPINNED');
  assert.ok(out.legacy.issues.some((i) => i.reason === 'SOURCE_NOT_PINNED'));
  assert.deepEqual(
    out.reopenedByWork.records.map((m) => m.id),
    ['rt-map'],
  );
  assert.equal(out.reopenedTerrain.placementIsDefault, false);
  assert.equal(out.readOnlyLink.code, 'HAIRUIBO_WORLDMAP_E_1607');
  assert.equal(out.readOnlyLink.message, '当前项目为只读，无法修改世界地图');
  assert.equal(out.readOnlyPlacement.code, 'HAIRUIBO_WORLDMAP_E_1607');
  assert.equal(out.readOnlyLoad.workId, 'rt-story');
  step('integration-methods-verified', {
    capabilities: out.load.capabilities,
    validation: {
      state: out.validate.state,
      sourceProtection: out.validate.sourceProtection,
      contentVerified: out.validate.contentVerified,
    },
    notFound: out.notFound,
    invalid: out.invalid.message,
    legacy: out.legacy.sourceProtection,
    readOnly: out.readOnlyLink.message,
    persistedAfterReopen: out.reopenedByWork.records.map((m) => m.id),
    senderCheck: 'real BrowserWindow webContents accepted by the default isTrustedSender',
  });
  assert.deepEqual(errors, { pageErrors: [], consoleErrors: [], fatal: [] });
  result.status = 'PASS';
} catch (error) {
  result.status = 'FAIL';
  result.error = String(error?.stack ?? error);
  process.exitCode = 1;
} finally {
  result.errors = errors;
  result.finishedAt = new Date().toISOString();
  await application.close().catch(() => undefined);
  writeFileSync(
    resolve(root, '.tmp/pre-m14-impl/artifacts/electron-runtime-result.json'),
    JSON.stringify(result, null, 2) + '\n',
  );
  console.log(JSON.stringify({ status: result.status, errors, error: result.error }));
}
