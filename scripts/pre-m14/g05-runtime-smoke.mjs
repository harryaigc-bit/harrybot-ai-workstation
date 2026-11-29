// Pre-M14 G-05 Electron runtime smoke — step 2 (Electron ABI): the BUILT app imports REAL external
// files through window.hairuiboAPI (real Main / Preload / sandboxed Renderer, real BrowserWindow
// sender, real project SQLite). A native dialog cannot be clicked by automation: only the RESULT
// of dialog.showOpenDialog is set in the main process; the handler still opens it for the window.
// Usage: node scripts/pre-m14/g05-runtime-smoke.mjs   (after g05-prepare-runtime.mjs)
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { _electron } from 'playwright-core';
import { assertRendererSandbox } from '../m09/runtime-error-monitor.mjs';

const root = resolve(import.meta.dirname, '../..');
const req = createRequire(resolve(root, 'apps/desktop/package.json'));
const configPath = resolve(root, '.tmp/pre-m14-impl/artifacts/g05-runtime-config.json');
const config = JSON.parse(readFileSync(configPath, 'utf8'));
const result = { run: config.root, startedAt: new Date().toISOString(), steps: [] };
const errors = { pageErrors: [], consoleErrors: [], fatal: [] };
const step = (name, detail = {}) => {
  result.steps.push({ name, ...detail });
  console.log(JSON.stringify({ step: name, ...detail }));
};
const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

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

/** Set what the next native file dialog returns (null = the user cancels). Records each call. */
async function nextDialog(path) {
  await application.evaluate(({ dialog }, chosen) => {
    globalThis.__g05DialogCalls ??= [];
    dialog.showOpenDialog = async (...args) => {
      const options = args.length > 1 ? args[1] : args[0];
      globalThis.__g05DialogCalls.push({ title: options.title, withWindow: args.length > 1 });
      return chosen === null
        ? { canceled: true, filePaths: [] }
        : { canceled: false, filePaths: [chosen] };
    };
  }, path);
}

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

  const { id: projectId, root: projectRoot } = config.project;
  const api = (fn, arg) => page.evaluate(fn, arg);
  const decode = `(async (promise) => { try { await promise; return null; } catch (error) { const t = String(error?.message ?? error); return JSON.parse(t.slice(t.indexOf('{'))); } })`;
  await api(
    async ({ projectId, projectRoot }) =>
      window.hairuiboAPI.openProject({ projectId, projectRoot }),
    { projectId, projectRoot },
  );

  // cancel
  await nextDialog(null);
  const cancelled = await api(
    async (p) => window.hairuiboAPI.importAsset({ projectId: p }),
    projectId,
  );
  assert.deepEqual(cancelled, { status: 'CANCELLED' });

  // real import of an external 3D source and an image
  await nextDialog(config.external.terrainV1.path);
  const terrain = await api(
    async (p) => window.hairuiboAPI.importAsset({ projectId: p }),
    projectId,
  );
  assert.equal(terrain.status, 'IMPORTED');
  assert.equal(terrain.storedFile.hashSha256, config.external.terrainV1.sha256);
  assert.equal(terrain.storedFile.sizeBytes, config.external.terrainV1.size);
  assert.equal(terrain.storedFile.dependencyReport.completeness, 'SELF_CONTAINED');
  assert.equal(
    sha(join(projectRoot, terrain.storedFile.storagePath)),
    config.external.terrainV1.sha256,
  );
  assert.ok(!JSON.stringify(terrain).includes('external-user-files'));
  await nextDialog(config.external.cover.path);
  const cover = await api(
    async (p) => window.hairuiboAPI.importAsset({ projectId: p, name: '封面' }),
    projectId,
  );
  assert.equal(cover.status, 'IMPORTED');
  assert.equal(cover.storedFile.width, 48);

  // duplicate → staged decision → SKIP (no second dialog)
  await nextDialog(config.external.cover.path);
  const pending = await api(
    async (p) => window.hairuiboAPI.importAsset({ projectId: p }),
    projectId,
  );
  assert.equal(pending.status, 'DUPLICATE_DECISION_REQUIRED');
  const skipped = await api(
    async ({ p, s }) =>
      window.hairuiboAPI.importAsset({ projectId: p, stagingId: s, duplicateDecision: 'SKIP' }),
    { p: projectId, s: pending.stagingId },
  );
  assert.equal(skipped.status, 'SKIPPED_DUPLICATE');

  // unsupported type → structured Chinese error
  await nextDialog(config.external.unsupported.path);
  const unsupported = await page.evaluate(
    new Function('p', `return ${decode}(window.hairuiboAPI.importAsset({ projectId: p }))`),
    projectId,
  );
  assert.deepEqual(
    { code: unsupported.code, message: unsupported.message },
    { code: 'HAIRUIBO_ASSET_E_0021', message: '不支持的文件类型：.exe' },
  );
  // invalid request
  const invalid = await page.evaluate(
    new Function('p', `return ${decode}(window.hairuiboAPI.replaceAsset({ projectId: p }))`),
    projectId,
  );
  assert.equal(invalid.message, '请求无效：缺少字段 assetId');

  // replace → version 2 under a new file; version 1 bytes stay
  await nextDialog(config.external.terrainV2.path);
  const replaced = await api(
    async ({ p, a }) => window.hairuiboAPI.replaceAsset({ projectId: p, assetId: a }),
    { p: projectId, a: terrain.assetId },
  );
  assert.equal(replaced.status, 'REPLACED');
  assert.equal(replaced.storedFile.versionNumber, 2);
  assert.equal(replaced.previousVersionId, terrain.storedFile.versionId);
  assert.equal(
    sha(join(projectRoot, terrain.storedFile.storagePath)),
    config.external.terrainV1.sha256,
  );
  assert.equal(
    sha(join(projectRoot, replaced.storedFile.storagePath)),
    config.external.terrainV2.sha256,
  );

  // health of an imported asset resolves the project-relative path
  const health = await api(
    async ({ p, a }) =>
      window.hairuiboAPI.getAssetHealth({ projectId: p, assetId: a, deepVerify: true }),
    { p: projectId, a: cover.assetId },
  );
  assert.equal(health.healthState, 'HEALTHY');

  // the existing World Map channels keep working in the same session
  const view = await api(
    async (p) =>
      window.hairuiboAPI.loadWorldMapRendererView({ projectId: p, worldMapId: 'g05-map' }),
    projectId,
  );
  assert.equal(view.capabilities.view3d, 'READY');
  assert.equal(view.capabilities.terrainData, 'NOT_CONFIGURED');

  // read-only project: imports refused before any dialog
  const dialogCallsBefore = await application.evaluate(() => globalThis.__g05DialogCalls.length);
  await api(
    async ({ projectId, projectRoot }) => {
      await window.hairuiboAPI.closeProject();
      await window.hairuiboAPI.openProject({ projectId, projectRoot, readOnly: true });
    },
    { projectId, projectRoot },
  );
  await nextDialog(config.external.terrainV1.path);
  const readOnly = await page.evaluate(
    new Function('p', `return ${decode}(window.hairuiboAPI.importAsset({ projectId: p }))`),
    projectId,
  );
  assert.deepEqual(
    { code: readOnly.code, message: readOnly.message },
    { code: 'HAIRUIBO_ASSET_E_0023', message: '当前项目为只读，无法修改素材' },
  );
  const dialogCalls = await application.evaluate(() => globalThis.__g05DialogCalls);
  assert.equal(dialogCalls.length, dialogCallsBefore);
  assert.ok(
    dialogCalls.every((call) => call.withWindow),
    'every dialog is owned by the requesting window',
  );
  await api(async () => window.hairuiboAPI.closeProject());

  const stagingDir = join(projectRoot, 'temp/asset-staging');
  assert.deepEqual(
    existsSync(stagingDir) ? readdirSync(stagingDir) : [],
    [],
    'no staged file left behind',
  );
  step('g05-ipc-verified', {
    imported: { terrain: terrain.storedFile.storagePath, cover: cover.storedFile.storagePath },
    replacedVersion: replaced.storedFile.versionNumber,
    dialogs: dialogCalls.map((c) => c.title),
    errors: {
      unsupported: unsupported.message,
      invalid: invalid.message,
      readOnly: readOnly.message,
    },
  });
  assert.deepEqual(errors, { pageErrors: [], consoleErrors: [], fatal: [] });
  result.status = 'PASS';
  result.imported = {
    terrainAssetId: terrain.assetId,
    coverAssetId: cover.assetId,
    terrainV1: terrain.storedFile,
    terrainV2: replaced.storedFile,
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
    resolve(root, '.tmp/pre-m14-impl/artifacts/g05-electron-runtime-result.json'),
    JSON.stringify(result, null, 2) + '\n',
  );
  console.log(JSON.stringify({ status: result.status, errors, error: result.error }));
}
