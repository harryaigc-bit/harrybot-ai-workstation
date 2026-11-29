// Pre-M14 G-01 + G-02 — Electron smoke step 2 (Electron ABI). The BUILT app: real Main,
// Preload, sandboxed Renderer, BrowserWindow sender, SQLite. Only the native dialog's RESULT is
// injected (the dialog itself cannot be driven by automation).
//   Launch 1: empty list → legacy error without a project (API + the real React error display)
//             → create validation (no dialog) → cancel → create (Main-chosen folder, opened)
//             → legacy story / invalid-request errors → import asset → bind → normalize
//             → read-only rejection → list with real names → close.
//   Launch 2 (restart, same userData): list → open by id → terrain still pinned → close.
// Usage: node scripts/pre-m14/g0102-runtime-smoke.mjs   (after g0102-prepare-runtime.mjs)
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { _electron } from 'playwright-core';
import { assertRendererSandbox } from '../m09/runtime-error-monitor.mjs';

const root = resolve(import.meta.dirname, '../..');
const req = createRequire(resolve(root, 'apps/desktop/package.json'));
const config = JSON.parse(
  readFileSync(resolve(root, '.tmp/pre-m14-impl/artifacts/g0102-runtime-config.json'), 'utf8'),
);
const result = { run: config.root, startedAt: new Date().toISOString(), steps: [] };
const errors = { pageErrors: [], consoleErrors: [], fatal: [] };
const step = (name, detail = {}) => {
  result.steps.push({ name, ...detail });
  console.log(JSON.stringify({ step: name, ...detail }));
};

async function launch() {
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
  /** Run source in the renderer; `fail(promise)` returns what the Renderer can see of a rejection. */
  const run = (source, arg) =>
    page.evaluate(
      new Function(
        'arg',
        `const api = window.hairuiboAPI;
         const fail = async (promise) => {
           try { await promise; return { resolved: true }; }
           catch (e) {
             const raw = String(e?.message ?? e);
             return { raw, payload: JSON.parse(raw.slice(raw.indexOf('{'))) };
           }
         };
         return (async () => { ${source} })();`,
      ),
      arg,
    );
  /** Inject the native dialog's next result in the main process and count calls. */
  const nextDialog = (outcome) =>
    application.evaluate(({ dialog }, value) => {
      globalThis.__g0102DialogCalls = globalThis.__g0102DialogCalls ?? 0;
      dialog.showOpenDialog = async () => {
        globalThis.__g0102DialogCalls += 1;
        return value;
      };
    }, outcome);
  const dialogCalls = () => application.evaluate(() => globalThis.__g0102DialogCalls ?? 0);
  return { application, page, run, nextDialog, dialogCalls };
}

const noPath = (value, label) => {
  const text = JSON.stringify(value);
  assert.ok(!text.includes(config.root), `${label} must not contain a filesystem path`);
  assert.ok(!text.includes(':\\\\'), `${label} must not contain a Windows path`);
};
const chinese = /[一-鿿]/u;

let first;
let second;
try {
  // ---------------- Launch 1 ----------------
  first = await launch();
  step('launch-1');
  const { run, page, nextDialog, dialogCalls } = first;

  assert.deepEqual(await run(`return api.listProjects({});`), { projects: [] });
  step('g02-list-empty');

  // G-01: legacy error without an open project, as the Renderer receives it.
  const notOpen = await run(`return fail(api.listStories({ projectId: 'no-project' }));`);
  assert.ok(!notOpen.raw.includes('[object Object]'), notOpen.raw);
  assert.equal(notOpen.payload.code, 'HAIRUIBO_PROJECT_E_0014');
  assert.equal(notOpen.payload.message, '当前没有打开的项目，请先打开项目');
  // ...and through the real React error display (LocationList → useIpcInvoke).
  await page.getByRole('button', { name: '场景位置' }).click();
  await page.waitForSelector('p.error');
  const shown = await page.textContent('p.error');
  assert.equal(shown, '错误：当前没有打开的项目，请先打开项目');
  step('g01-legacy-error-display', { raw: notOpen.raw.slice(0, 160), shown });

  // G-02 create: shape refused before any dialog; a Renderer path is never accepted.
  await nextDialog({ canceled: false, filePaths: [config.parent] });
  const withPath = await run(
    `return fail(api.createProjectWithDialog({ name: '路径注入', type: 'MOVIE', parentDir: arg }));`,
    config.root,
  );
  assert.equal(withPath.payload.code, 'HAIRUIBO_PROJECT_E_0016');
  const legacyPath = await run(
    `return fail(api.createProject({ name: '旧通道路径', type: 'MOVIE', parentDir: arg }));`,
    config.root,
  );
  assert.equal(
    legacyPath.payload.message,
    '不能由界面指定项目保存位置，请通过“新建项目”选择文件夹',
  );
  assert.equal(await dialogCalls(), 0);
  // Cancel.
  await nextDialog({ canceled: true, filePaths: [] });
  assert.deepEqual(
    await run(`return api.createProjectWithDialog({ name: '取消', type: 'MOVIE' });`),
    { status: 'CANCELLED' },
  );
  assert.deepEqual(readdirSync(config.parent), []);
  step('g02-create-refusals-and-cancel', {
    shapeRefusal: withPath.payload.message,
    legacyRefusal: legacyPath.payload.message,
  });

  // Create in the Main-chosen folder.
  await nextDialog({ canceled: false, filePaths: [config.parent] });
  const created = await run(
    `return api.createProjectWithDialog({ name: '电子运行项目', type: 'SERIES', description: '运行时验证' });`,
  );
  assert.equal(created.status, 'CREATED');
  assert.equal(created.opened, true);
  assert.equal(created.project.name, '电子运行项目');
  assert.equal(created.project.availability, 'AVAILABLE');
  noPath(created, 'create-with-dialog response');
  const P = created.project.projectId;
  const folders = readdirSync(config.parent);
  assert.equal(folders.length, 1);
  step('g02-created', { projectId: P, folder: folders[0] });

  // G-01 on the open project.
  const story = await run(`return api.createStory({ projectId: arg, title: '运行时故事' });`, P);
  assert.equal(story.story.title, '运行时故事');
  const missing = await run(
    `return fail(api.getStory({ projectId: arg, storyId: 'missing' }));`,
    P,
  );
  assert.equal(missing.payload.code, 'HAIRUIBO_STORY_E_0001');
  assert.equal(missing.payload.message, '故事不存在');
  const invalid = await run(`return fail(api.createStory(null));`);
  assert.equal(invalid.payload.code, 'IPC_REQUEST_INVALID');
  assert.equal(invalid.payload.message, '请求参数无效');
  const assetMissing = await run(
    `return fail(api.getAsset({ projectId: arg, assetId: 'missing' }));`,
    P,
  );
  assert.equal(assetMissing.payload.message, '素材不存在');
  step('g01-open-project-errors', {
    story: missing.payload.message,
    invalid: invalid.payload.message,
    asset: assetMissing.payload.message,
  });

  // Integration: import real asset → bind → normalize.
  const map = await run(`return api.createWorldMap({ projectId: arg, name: '运行时地图' });`, P);
  await nextDialog({ canceled: false, filePaths: [config.stl] });
  const imported = await run(`return api.importAsset({ projectId: arg });`, P);
  assert.equal(imported.status, 'IMPORTED');
  await run(
    `return api.bindWorldMapTerrainSource({ projectId: arg.P, worldMapId: arg.map, assetId: arg.asset });`,
    { P, map: map.id, asset: imported.assetId },
  );
  const normalized = await run(
    `return api.normalizeWorldMapTerrain({ projectId: arg.P, worldMapId: arg.map });`,
    { P, map: map.id },
  );
  assert.equal(normalized.operation, 'NORMALIZED');
  assert.equal(
    normalized.terrain.currentVersion.sources[0].assetVersionId,
    imported.storedFile.versionId,
  );
  assert.equal(normalized.terrain.currentVersion.sources[0].fileHash, config.stlSha256);
  step('integration-import-bind-normalize', {
    worldMapId: map.id,
    assetVersionId: imported.storedFile.versionId,
  });

  // Read-only: reopen by id read-only; a legacy write is refused in Chinese.
  await run(`await api.closeProject();`);
  const ro = await run(`return api.openProjectById({ projectId: arg, readOnly: true });`, P);
  assert.equal(ro.readOnly, true);
  noPath(ro, 'open-by-id response');
  const roWrite = await run(`return fail(api.createStory({ projectId: arg, title: '只读' }));`, P);
  assert.equal(roWrite.payload.code, 'HAIRUIBO_PROJECT_E_0004');
  assert.equal(roWrite.payload.message, '当前项目以只读方式打开，不能修改');
  const listed = await run(`return api.listProjects({});`);
  assert.equal(listed.projects.length, 1);
  assert.equal(listed.projects[0].name, '电子运行项目');
  assert.equal(listed.projects[0].isCurrent, true);
  noPath(listed, 'list response');
  const recent = await run(`return api.listRecentProjects({});`);
  assert.equal(recent.projects[0].displayName, '电子运行项目');
  await run(`await api.closeProject();`);
  step('g01-read-only-and-g02-list', { readOnly: roWrite.payload.message, list: listed.projects });
  await first.application.close();
  first = undefined;

  // ---------------- Launch 2 (restart) ----------------
  second = await launch();
  step('launch-2-restart');
  const after = await second.run(`return api.listProjects({});`);
  assert.equal(after.projects.length, 1);
  assert.equal(after.projects[0].projectId, P);
  assert.equal(after.projects[0].name, '电子运行项目');
  assert.equal(after.projects[0].availability, 'AVAILABLE');
  const reopened = await second.run(`return api.openProjectById({ projectId: arg });`, P);
  assert.equal(reopened.project.isCurrent, true);
  const sources = await second.run(
    `return api.listWorldMapTerrainSources({ projectId: arg.P, worldMapId: arg.map });`,
    { P, map: map.id },
  );
  assert.equal(sources.bindings[0].pin.state, 'PINNED_CURRENT');
  assert.equal(sources.bindings[0].pin.pinnedAssetVersionId, imported.storedFile.versionId);
  const stories = await second.run(`return api.listStories({ projectId: arg });`, P);
  assert.equal(stories.total, 1);
  await second.run(`await api.closeProject();`);
  step('g02-restart-list-reopen', { pin: sources.bindings[0].pin.state });

  assert.deepEqual(errors, { pageErrors: [], consoleErrors: [], fatal: [] });
  result.status = 'PASS';
  result.ids = {
    projectId: P,
    folder: folders[0],
    worldMapId: map.id,
    assetId: imported.assetId,
    assetVersionId: imported.storedFile.versionId,
  };
  assert.ok(chinese.test(notOpen.payload.message));
} catch (error) {
  result.status = 'FAIL';
  result.error = String(error?.stack ?? error);
  process.exitCode = 1;
} finally {
  result.errors = errors;
  result.finishedAt = new Date().toISOString();
  await first?.application.close().catch(() => undefined);
  await second?.application.close().catch(() => undefined);
  writeFileSync(
    resolve(root, '.tmp/pre-m14-impl/artifacts/g0102-electron-runtime-result.json'),
    JSON.stringify(result, null, 2) + '\n',
  );
  console.log(JSON.stringify({ status: result.status, errors, error: result.error }));
}
