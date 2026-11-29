// Pre-M14 CR-01 integration — Electron smoke step 2 (Electron ABI). The BUILT app: real Main,
// Preload, sandboxed Renderer, BrowserWindow sender, SQLite. Only the native dialog's RESULT is
// injected. Exercises the secure byte method through the real contextBridge / ipcRenderer.invoke
// / structured clone path, next to the Writing Desk and workspace Preload methods, with the strict
// project path boundary active (registerIpcHandlers configures it).
// Usage: node scripts/pre-m14/cr01-runtime-smoke.mjs   (after cr01-prepare-runtime.mjs)
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { _electron } from 'playwright-core';
import { assertRendererSandbox } from '../m09/runtime-error-monitor.mjs';

const root = resolve(import.meta.dirname, '../..');
const req = createRequire(resolve(root, 'apps/desktop/package.json'));
const artifacts = resolve(root, '.tmp/cr01-integration/artifacts');
const config = JSON.parse(readFileSync(resolve(artifacts, 'runtime-config.json'), 'utf8'));
const result = { run: config.root, startedAt: new Date().toISOString(), steps: [] };
const errors = { pageErrors: [], consoleErrors: [], fatal: [] };
const step = (name, detail = {}) => {
  result.steps.push({ name, ...detail });
  console.log(JSON.stringify({ step: name, ...detail }));
};
const chinese = /[一-鿿]/u;
const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const v1 = readFileSync(config.file1);
const v2 = readFileSync(config.file2);

let application;
try {
  application = await _electron.launch({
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
         const hex = async (bytes) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
         return (async () => { ${source} })();`,
      ),
      arg,
    );
  const nextDialog = (outcome) =>
    application.evaluate(({ dialog }, value) => {
      dialog.showOpenDialog = async () => value;
    }, outcome);

  // ---- exposure -------------------------------------------------------------------------
  const exposure = await run(
    `return {
       bytes: typeof api.readAssetVersionBytes,
       writing: typeof api.listWritingWorld,
       workspace: typeof api.getWritingWorkspaceState,
       pick: typeof api.pickProjectPath,
       rawIpc: typeof window.ipcRenderer,
       require: typeof window.require,
       keysWithPath: Object.keys(api).filter((k) => /readFile|readPath|readAny/i.test(k)),
     };`,
  );
  assert.deepEqual(exposure, {
    bytes: 'function',
    writing: 'function',
    workspace: 'function',
    pick: 'function',
    rawIpc: 'undefined',
    require: 'undefined',
    keysWithPath: [],
  });
  step(
    'exposure: byte method + Writing Desk + workspace + picker present; no raw ipcRenderer',
    exposure,
  );

  // ---- project + asset with two versions -------------------------------------------------
  await nextDialog({ canceled: false, filePaths: [config.parent] });
  const created = await run(
    `return api.createProjectWithDialog({ name: arg, type: 'MOVIE' });`,
    '字节烟测',
  );
  assert.equal(created.status, 'CREATED');
  const P = created.project.projectId;
  await nextDialog({ canceled: false, filePaths: [config.file1] });
  const imported = await run(`return api.importAsset({ projectId: arg });`, P);
  assert.equal(imported.status, 'IMPORTED');
  const assetId = imported.assetId;
  const version1 = imported.storedFile.versionId;
  await nextDialog({ canceled: false, filePaths: [config.file2] });
  const replaced = await run(`return api.replaceAsset({ projectId: arg.P, assetId: arg.a });`, {
    P,
    a: assetId,
  });
  assert.equal(replaced.status, 'REPLACED');
  const version2 = replaced.storedFile.versionId;
  assert.notEqual(version1, version2);
  step('project created, asset imported (v1) and replaced (v2)', { version1, version2 });

  // ---- exact bytes through the real bridge ------------------------------------------------
  const readInPage = (versionId) =>
    run(
      `const r = await api.readAssetVersionBytes({ projectId: arg.P, assetId: arg.a, assetVersionId: arg.v });
       return {
         keys: Object.keys(r).sort(),
         isUint8Array: r.bytes instanceof Uint8Array,
         ownBuffer: r.bytes.buffer.byteLength === r.bytes.byteLength && r.bytes.byteOffset === 0,
         length: r.bytes.byteLength,
         sizeBytes: r.sizeBytes,
         hashField: r.hashSha256,
         hashOfBytes: await hex(r.bytes),
         mimeType: r.mimeType,
         assetId: r.assetId,
         assetVersionId: r.assetVersionId,
       };`,
      { P, a: assetId, v: versionId },
    );
  for (const [label, versionId, expected] of [
    ['historical v1', version1, v1],
    ['current v2', version2, v2],
  ]) {
    const r = await readInPage(versionId);
    assert.deepEqual(r.keys, [
      'assetId',
      'assetVersionId',
      'bytes',
      'hashSha256',
      'mimeType',
      'sizeBytes',
    ]);
    assert.equal(r.isUint8Array, true);
    assert.equal(r.ownBuffer, true);
    assert.equal(r.length, expected.byteLength);
    assert.equal(r.sizeBytes, expected.byteLength);
    assert.equal(r.hashField, sha256(expected));
    assert.equal(r.hashOfBytes, sha256(expected));
    assert.equal(r.assetVersionId, versionId);
    assert.equal(r.assetId, assetId);
    step(`exact ${label} bytes verified in the Renderer`, { length: r.length, mime: r.mimeType });
  }

  // ---- structured, Chinese, path-free rejections ------------------------------------------
  const rejections = await run(
    `const base = { projectId: arg.P, assetId: arg.a, assetVersionId: arg.v };
     return {
       extraPath: (await fail(api.readAssetVersionBytes({ ...base, path: 'C:\\\\Windows\\\\win.ini' }))).payload,
       extraLimit: (await fail(api.readAssetVersionBytes({ ...base, maxBytes: 1e9 }))).payload,
       unknownVersion: (await fail(api.readAssetVersionBytes({ ...base, assetVersionId: 'does-not-exist' }))).payload,
       wrongProject: (await fail(api.readAssetVersionBytes({ ...base, projectId: 'other-project' }))).payload,
     };`,
    { P, a: assetId, v: version2 },
  );
  for (const payload of Object.values(rejections)) {
    assert.match(payload.message, chinese);
    assert.doesNotMatch(JSON.stringify(payload), /[A-Za-z]:\\|\/Users\/|win\.ini/u);
  }
  assert.match(rejections.extraPath.code, /PROJECT_E_/u);
  assert.match(rejections.unknownVersion.code, /ASSET_E_0011/u);
  assert.match(rejections.wrongProject.code, /PROJECT_E_/u);
  step('rejections are structured, Chinese and path-free', {
    codes: Object.fromEntries(Object.entries(rejections).map(([k, v]) => [k, v.code])),
  });

  // ---- lifecycle: recycle withdraws, close ends the session --------------------------------
  await run(`return api.recycleAsset({ projectId: arg.P, assetId: arg.a });`, { P, a: assetId });
  const recycled = await run(
    `return (await fail(api.readAssetVersionBytes({ projectId: arg.P, assetId: arg.a, assetVersionId: arg.v }))).payload;`,
    { P, a: assetId, v: version2 },
  );
  assert.match(recycled.code, /ASSET_E_0008/u);
  step('recycled asset: bytes refused', { code: recycled.code });
  await run(`return api.restoreAssetFromRecycle({ projectId: arg.P, assetId: arg.a });`, {
    P,
    a: assetId,
  });
  const again = await readInPage(version1);
  assert.equal(again.hashOfBytes, sha256(v1));
  step('restored asset: historical bytes readable again');
  await run(`return api.closeProject();`);
  const closed = await run(
    `return (await fail(api.readAssetVersionBytes({ projectId: arg.P, assetId: arg.a, assetVersionId: arg.v }))).payload;`,
    { P, a: assetId, v: version2 },
  );
  assert.match(closed.code, /PROJECT_E_0014/u);
  step('project closed: bytes refused (PROJECT_NOT_OPEN)', { code: closed.code });

  assert.deepEqual(errors.fatal, []);
  assert.deepEqual(errors.pageErrors, []);
  result.status = 'PASS';
} catch (error) {
  result.status = 'FAIL';
  result.error = String(error?.stack ?? error);
  process.exitCode = 1;
} finally {
  result.errors = errors;
  result.finishedAt = new Date().toISOString();
  await application?.close().catch(() => undefined);
  writeFileSync(
    resolve(artifacts, 'electron-runtime-result.json'),
    JSON.stringify(result, null, 2) + '\n',
  );
  console.log(JSON.stringify({ status: result.status, errors, error: result.error }));
}
