// M12 A10 runtime driver: the actual built Electron app, genuine Windows dialogs, and (live phase)
// the real ComfyUI at 127.0.0.1:8188 started by the user. Never starts, installs or changes ComfyUI.
// Usage (repository root, Electron ABI provisioned):
//   node scripts/m12/runtime-driver.mjs offline
//   node scripts/m12/runtime-driver.mjs live
//   node scripts/m12/runtime-driver.mjs interactive   (keeps the app open until <run>/release exists)
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { _electron } from 'playwright-core';
import { assertRendererSandbox } from '../m09/runtime-error-monitor.mjs';

const phase = process.argv[2] ?? 'offline';
assert.ok(
  ['offline', 'live', 'interactive'].includes(phase),
  'phase: offline | live | interactive',
);
const root = resolve(import.meta.dirname, '../..');
const req = createRequire(resolve(root, 'apps/desktop/package.json'));
// Target chosen by the user: local Comfy Desktop by default, or M12_COMFY_ENDPOINT (e.g. remote).
const ENDPOINT = (process.env.M12_COMFY_ENDPOINT || 'http://127.0.0.1:8188').replace(/\/+$/u, '');
const M11_EXPORTS = resolve(root, '../hairuibo-m11/.tmp/m11/electron-runtime/run-2lzcOR/exports');
const T2V = '工作流-5e0274b2-a5de-48ed-abbf-9f5e7df0bf08';
const I2V = '工作流-6eb81a86-c1d9-4478-b29e-6f21ed380aca';
const run = join(root, '.tmp/m12/electron-runtime', `${phase}-${Date.now()}`);
const userData = join(run, 'user-data');
const inputs = join(run, 'inputs');
mkdirSync(userData, { recursive: true });
mkdirSync(inputs, { recursive: true });
const artifacts = join(root, '.tmp/m12/artifacts/a10');
mkdirSync(artifacts, { recursive: true });

const result = {
  phase,
  run,
  startedAt: new Date().toISOString(),
  steps: [],
  mirrorConsoleErrors: [],
};
const errors = { pageErrors: [], consoleErrors: [], fatal: [] };
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
function step(name, detail = {}) {
  result.steps.push({ name, ...detail });
  console.log(JSON.stringify({ step: name, ...detail }));
}
function save(pass) {
  result.pass = pass;
  result.finishedAt = new Date().toISOString();
  result.errors = errors;
  writeFileSync(join(artifacts, `${phase}-result.json`), JSON.stringify(result, null, 2) + '\n');
}

function nativeDialog(title, path) {
  return new Promise((done, reject) => {
    const child = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-File',
        resolve(root, 'scripts/m12/native-dialog.ps1'),
        '-Title',
        title,
        '-SelectedPath',
        path,
      ],
      { windowsHide: true },
    );
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0
        ? done(output.trim())
        : reject(new Error('Native dialog automation failed: ' + output)),
    );
  });
}

let application;
const pages = {};
async function launch() {
  application = await _electron.launch({
    executablePath: req('electron'),
    args: [resolve(root, 'scripts/m12/electron-bootstrap.cjs')],
    env: { ...process.env, HAIRUIBO_ELECTRON_DEV_SERVER_URL: '', M12_SMOKE_USER_DATA: userData },
  });
  application.process().stderr.on('data', (chunk) => {
    if (/FATAL ERROR|uncaught exception/iu.test(String(chunk))) errors.fatal.push(String(chunk));
  });
  await application.firstWindow();
  pages.main = await findPage((url) => /\/renderer\/index\.html$/u.test(url));
  pages.main.setDefaultTimeout(60000);
  for (const page of [pages.main]) {
    page.on('pageerror', (error) => errors.pageErrors.push(`main: ${error.message}`));
    page.on(
      'console',
      (message) =>
        message.type() === 'error' && errors.consoleErrors.push(`main: ${message.text()}`),
    );
  }
  await pages.main.waitForSelector('h1');
  await assertRendererSandbox(pages.main);
  step('app-launched', { url: pages.main.url().slice(0, 8) });
}
async function findPage(predicate, timeout = 30000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const page = application.windows().find((item) => predicate(item.url()));
    if (page) return page;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error('page not found');
}
async function overlayPage() {
  if (!pages.overlay) {
    pages.overlay = await findPage((url) => url.endsWith('comfy-overlay.html'));
    pages.overlay.on('pageerror', (error) => errors.pageErrors.push(`overlay: ${error.message}`));
    pages.overlay.on(
      'console',
      (m) => m.type() === 'error' && errors.consoleErrors.push(`overlay: ${m.text()}`),
    );
  }
  return pages.overlay;
}
async function mirrorPage() {
  if (!pages.mirror || pages.mirror.isClosed()) {
    pages.mirror = await findPage((url) => url.startsWith(ENDPOINT));
    pages.mirror.on(
      'console',
      (m) => m.type() === 'error' && result.mirrorConsoleErrors.push(m.text().slice(0, 300)),
    );
  }
  return pages.mirror;
}
/** HTTP through the application's own mirror session (Chromium network stack, system proxy). */
const mainFetch = (url) =>
  application.evaluate(async ({ session }, target) => {
    const response = await session.fromPartition('hairuibo-comfyui-mirror').fetch(target);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return {
      status: response.status,
      text: new TextDecoder().decode(bytes.slice(0, 200000)),
      sha256: [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join(''),
    };
  }, url);
const state = () => pages.main.evaluate(() => window.hairuiboAPI.comfyui.STATE({}));
async function waitState(predicate, timeout = 60000) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    last = await state();
    if (predicate(last)) return last;
    await new Promise((done) => setTimeout(done, 300));
  }
  throw new Error('state wait timeout: ' + JSON.stringify(last));
}
const views = () =>
  application.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    return {
      content: window.getContentSize(),
      children: window.contentView.children.map((view) => {
        const prefs = view.webContents.getLastWebPreferences() ?? {};
        return {
          url: view.webContents.getURL().replace(/^file:.*\//u, 'file:///…/'),
          bounds: view.getBounds(),
          sandbox: prefs.sandbox,
          contextIsolation: prefs.contextIsolation,
          nodeIntegration: prefs.nodeIntegration,
        };
      }),
    };
  });

const MODAL_SELECTOR = '[role="dialog"][aria-modal="true"], [role="alertdialog"]';
/** 'hidden' = the overlay view occupies no area (Main collapses it while ComfyUI shows a modal). */
async function overlayVisibility(expected, timeout = 10000) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    const bounds = (await views()).children[1].bounds;
    last = bounds.width > 0 && bounds.height > 0 ? 'visible' : 'hidden';
    if (last === expected) return last;
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Error(`overlay visibility ${last}, expected ${expected}`);
}
/** Dismiss ComfyUI's own modal dialogs like a user would (Escape), then wait for the ball to return. */
async function dismissComfyModals() {
  const mirror = await mirrorPage();
  for (let i = 0; i < 5; i++) {
    const open = await mirror.evaluate(
      (selector) => !!document.querySelector(selector),
      MODAL_SELECTOR,
    );
    if (!open) break;
    await mirror.keyboard.press('Escape');
    await new Promise((done) => setTimeout(done, 500));
  }
  await overlayVisibility('visible');
}
async function openComfyPage() {
  await pages.main.getByRole('button', { name: 'ComfyUI', exact: true }).click();
  await pages.main.locator('.comfy-page').waitFor();
}
async function connect(address) {
  const card = pages.main.locator('.comfy-card');
  const input = card.getByLabel('ComfyUI 地址');
  if (!(await input.count()))
    await card.getByRole('button', { name: '更换地址', exact: true }).click();
  await card.getByLabel('ComfyUI 地址').fill(address);
  await card.getByRole('button', { name: '连接 ComfyUI', exact: true }).click();
}

async function clickBall(options = {}) {
  const overlay = await overlayPage();
  await overlay.locator('.ov-ball').click(options);
}
async function runImport(kind, path) {
  const overlay = await overlayPage();
  await clickBall();
  const item = overlay.getByRole('menuitem', {
    name: kind === 'JSON' ? /导入工作流 JSON/u : /导入完整工作流包/u,
  });
  const title = kind === 'JSON' ? '导入工作流 JSON' : '导入完整工作流包（选择工作流导出文件夹）';
  const dialog = nativeDialog(title, path);
  await item.click();
  const confirmation = await dialog;
  await overlay
    .locator('.ov-panel h2')
    .filter({ hasText: /导入成功|导入失败|部分导入失败/u })
    .waitFor({ timeout: 180000 });
  const outcome = {
    title: await overlay.locator('.ov-panel h2').textContent(),
    text: (await overlay.locator('.ov-panel').textContent())?.replace(/\s+/gu, ' ').trim(),
    nativeDialog: confirmation,
  };
  const close = overlay.locator('.ov-close');
  if (await close.count()) await close.click();
  return outcome;
}
const openTabs = async () =>
  (await mirrorPage()).evaluate(() =>
    window.app.extensionManager.workflow.openWorkflows.map((workflow) => workflow.filename),
  );

async function offline() {
  await openComfyPage();
  await pages.main.locator('.comfy-card').getByText('尚未配置 ComfyUI').waitFor();
  const initialViews = await views();
  assert.equal(initialViews.children.length, 2);
  assert.ok(
    initialViews.children.every(
      (view) => view.sandbox && view.contextIsolation && !view.nodeIntegration,
    ),
  );
  // Bridge surfaces as seen from inside each page: only the overlay has its narrow bridge.
  const blank = await findPage((url) => url === 'about:blank');
  assert.deepEqual(
    await blank.evaluate(() => [
      typeof window.hairuiboAPI,
      typeof window.hairuiboComfyOverlay,
      typeof window.require,
    ]),
    ['undefined', 'undefined', 'undefined'],
  );
  const overlaySurface = await (
    await overlayPage()
  ).evaluate(() => [
    typeof window.hairuiboComfyOverlay,
    typeof window.hairuiboAPI,
    typeof window.require,
  ]);
  assert.deepEqual(overlaySurface, ['object', 'undefined', 'undefined']);
  const u3 = await pages.main.evaluate(() => {
    const rect = document.querySelector('.comfy-page').getBoundingClientRect();
    return {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    };
  });
  assert.deepEqual(initialViews.children[0].bounds, u3, 'mirror bounds equal the U3 element');
  step('unconfigured-card', { views: initialViews });
  await pages.main.screenshot({ path: join(artifacts, `${phase}-unconfigured.png`) });

  await connect('http://example.com:8188');
  await pages.main.locator('.comfy-error').getByText('公网 ComfyUI 地址必须使用 https。').waitFor();
  step('invalid-endpoint-refused');

  await connect('127.0.0.1:9');
  const unreachable = await waitState((view) => view.status === 'UNREACHABLE');
  await pages.main.locator('.comfy-card').getByText('无法连接到 ComfyUI').waitFor();
  const overlay = await overlayPage();
  await overlay.locator('.ov-ball.is-disabled').waitFor();
  // The disabled ball is still clickable by design: a click explains why import is unavailable.
  await clickBall({ force: true });
  await overlay.locator('.ov-panel').getByText('未连接 ComfyUI，暂时无法导入').waitFor();
  step('unreachable-card-and-disabled-ball', { state: unreachable, views: await views() });
  await pages.main.screenshot({ path: join(artifacts, `${phase}-unreachable.png`) });
  await resizeChecks();
}

async function live() {
  const stats = JSON.parse((await mainFetch(`${ENDPOINT}/system_stats`)).text);
  result.comfyui = { endpoint: ENDPOINT, system: stats.system ?? null };
  step('comfyui-reachable', { version: stats.system?.comfyui_version ?? null });

  await openComfyPage();
  await connect(ENDPOINT);
  const connected = await waitState(
    (view) => view.status === 'CONNECTED' && view.frontendReady,
    120000,
  );
  const mirror = await mirrorPage();
  result.comfyui.frontendVersion = connected.frontendVersion;
  const layout = await views();
  assert.equal(await mirror.evaluate(() => document.visibilityState), 'visible');
  step('mirror-connected', { state: connected, views: layout });

  // The unmoved ball must not cover a ComfyUI control: under its centre and corners the real page
  // exposes only its graph canvas.
  const ballBounds = layout.children[1].bounds;
  const u3Bounds = layout.children[0].bounds;
  assert.equal(ballBounds.width, 48, JSON.stringify(ballBounds));
  const probes = [
    [24, 24],
    [4, 4],
    [44, 4],
    [4, 44],
    [44, 44],
  ].map(([dx, dy]) => [ballBounds.x - u3Bounds.x + dx, ballBounds.y - u3Bounds.y + dy]);
  const underBall = await mirror.evaluate(
    (points) =>
      points.map(([x, y]) => {
        const element = document.elementFromPoint(x, y);
        return element ? `${element.tagName.toLowerCase()}#${element.id || ''}` : 'none';
      }),
    probes,
  );
  assert.ok(
    underBall.every((item) => item.startsWith('canvas')),
    `ball covers ComfyUI controls: ${JSON.stringify(underBall)}`,
  );
  step('ball-does-not-cover-controls', { ballBounds, underBall });
  await mirror.screenshot({ path: join(artifacts, 'live-mirror-page.png') });

  // Real page is ComfyUI and has no workstation authority.
  const surface = await mirror.evaluate(() => ({
    app: typeof window.app?.loadGraphData,
    require: typeof window.require,
    process: typeof window.process,
    hairuiboAPI: typeof window.hairuiboAPI,
    overlay: typeof window.hairuiboComfyOverlay,
  }));
  assert.deepEqual(surface, {
    app: 'function',
    require: 'undefined',
    process: 'undefined',
    hairuiboAPI: 'undefined',
    overlay: 'undefined',
  });
  step('mirror-sandbox', surface);

  const before = mirror.url();
  await mirror.evaluate(() => {
    location.href = 'https://example.com/';
  });
  await new Promise((done) => setTimeout(done, 1500));
  assert.equal((await mirrorPage()).url(), before);
  const windowsBefore = application.windows().length;
  await mirror.evaluate(() => void window.open('https://example.com/', '_blank'));
  await new Promise((done) => setTimeout(done, 1000));
  assert.equal(application.windows().length, windowsBefore);
  step('navigation-and-window-blocked', { url: before });

  // Reload keeps a working mirror and readiness is re-established.
  await application.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.reload(),
  );
  await waitState(
    (view) =>
      view.status === 'CONNECTED' && view.frontendReady && view.revision > connected.revision,
    120000,
  );
  pages.mirror = null;
  step('reload-reconnected');

  // Target capability: does the real instance have the H3 node the M11 packages need?
  const h3Info = await mainFetch(`${ENDPOINT}/object_info/MiniMaxH3ImageToVideo`);
  const targetHasH3 = h3Info.status === 200 && h3Info.text.includes('MiniMaxH3ImageToVideo');
  result.comfyui.hasH3Node = targetHasH3;
  step('target-capability', { hasH3Node: targetHasH3 });

  // JSON import: a core-node UI graph (authored), the real M11 H3 graph, invalid JSON, API JSON.
  const coreJson = join(inputs, '核心节点测试.json');
  writeFileSync(
    coreJson,
    JSON.stringify({
      last_node_id: 2,
      last_link_id: 1,
      nodes: [
        {
          id: 1,
          type: 'LoadImage',
          pos: [100, 100],
          size: [315, 314],
          flags: {},
          order: 0,
          mode: 0,
          inputs: [],
          outputs: [
            { name: 'IMAGE', type: 'IMAGE', links: [1] },
            { name: 'MASK', type: 'MASK', links: [] },
          ],
          properties: { 'Node name for S&R': 'LoadImage' },
          widgets_values: ['example.png', 'image'],
        },
        {
          id: 2,
          type: 'PreviewImage',
          pos: [500, 100],
          size: [210, 246],
          flags: {},
          order: 1,
          mode: 0,
          inputs: [{ name: 'images', type: 'IMAGE', link: 1 }],
          outputs: [],
          properties: { 'Node name for S&R': 'PreviewImage' },
          widgets_values: [],
        },
      ],
      links: [[1, 1, 0, 2, 0, 'IMAGE']],
      groups: [],
      config: {},
      extra: {},
      version: 0.4,
    }),
  );
  const t2vSource = join(M11_EXPORTS, T2V);
  const unit = readdirSync(join(t2vSource, 'workflows')).sort()[0];
  const h3Json = join(inputs, 'H3文生视频-测试.json');
  writeFileSync(h3Json, readFileSync(join(t2vSource, 'workflows', unit, 'workflow.json')));
  const invalidJson = join(inputs, '无效.json');
  writeFileSync(invalidJson, '{ "nodes": [');
  const apiJson = join(inputs, '接口格式.json');
  writeFileSync(apiJson, JSON.stringify({ 1: { class_type: 'KSampler', inputs: { seed: 1 } } }));

  const tabs0 = await openTabs();
  const core = await runImport('JSON', coreJson);
  const tabs1 = await openTabs();
  assert.equal(core.title, '导入成功', core.text);
  assert.ok(tabs1.includes('核心节点测试'), JSON.stringify(tabs1));
  assert.equal(tabs1.length, tabs0.length + 1);
  step('json-import-core', { outcome: core, tabsBefore: tabs0, tabsAfter: tabs1 });
  await (
    await mirrorPage()
  )
    .screenshot({ path: join(artifacts, 'live-json-core-imported.png') })
    .catch(() => undefined);

  const h3 = await runImport('JSON', h3Json);
  const tabsH3 = await openTabs();
  assert.equal(h3.title, '导入成功', h3.text);
  assert.ok(tabsH3.includes('H3文生视频-测试'));
  if (!targetHasH3) assert.ok(h3.text.includes('缺少'), 'missing H3 nodes must be reported');
  step('json-import-h3-graph', { outcome: h3, missingNodesReported: h3.text.includes('缺少') });

  // ComfyUI shows its own modal (e.g. missing nodes); the ball must step aside, then return.
  const modalOpen = await (
    await mirrorPage()
  ).evaluate((selector) => !!document.querySelector(selector), MODAL_SELECTOR);
  if (modalOpen) {
    await overlayVisibility('hidden');
    await dismissComfyModals();
  }
  step('ball-yields-to-comfyui-modal', { modalOpen, ballVisibleAfterDismiss: true });

  const invalid = await runImport('JSON', invalidJson);
  assert.equal(invalid.title, '导入失败');
  assert.ok(invalid.text.includes('工作流文件无效，请检查 JSON 格式。'));
  const api = await runImport('JSON', apiJson);
  assert.equal(api.title, '导入失败');
  assert.ok(api.text.includes('接口格式（API）'));
  assert.deepEqual(await openTabs(), tabsH3);
  step('json-import-invalid-and-api-refused', { invalid, api });

  // Complete packages: copies of the physical M11 exports (bytes verified by the M11 verifier).
  const t2v = join(inputs, T2V);
  const i2v = join(inputs, I2V);
  cpSync(join(M11_EXPORTS, T2V), t2v, { recursive: true });
  cpSync(join(M11_EXPORTS, I2V), i2v, { recursive: true });
  const names = (prefix) =>
    Array.from({ length: 5 }, (_, i) => `哈睿波特 ${prefix} · ${String(i + 1).padStart(2, '0')}`);
  const manifest = JSON.parse(readFileSync(join(i2v, 'manifest.json'), 'utf8'));
  const material = manifest.materials[0];
  const stagedUrl = (reference) => {
    const slash = reference.lastIndexOf('/');
    const url = new URL('api/view', ENDPOINT + '/');
    url.search = new URLSearchParams({
      filename: reference.slice(slash + 1),
      subfolder: reference.slice(0, slash),
      type: 'input',
    }).toString();
    return url.toString();
  };

  const tabsBeforeT2v = await openTabs();
  const t2vOutcome = await runImport('PACKAGE', t2v);
  const tabsAfterT2v = await openTabs();
  const t2vOpened = names('5e0274b2').filter((name) => tabsAfterT2v.includes(name));
  if (targetHasH3) {
    assert.equal(t2vOutcome.title, '导入成功', t2vOutcome.text);
    assert.equal(t2vOpened.length, 5);
  } else {
    assert.equal(t2vOutcome.title, '导入失败');
    assert.ok(t2vOutcome.text.includes('缺少工作流所需的节点'), t2vOutcome.text);
    assert.deepEqual(tabsAfterT2v, tabsBeforeT2v);
  }
  step('package-t2v', { outcome: t2vOutcome, opened: t2vOpened, targetHasH3 });

  const imageBefore = await mainFetch(stagedUrl(material.comfyUIInput));
  const tabsBeforeI2v = await openTabs();
  const i2vOutcome = await runImport('PACKAGE', i2v);
  const tabsAfterI2v = await openTabs();
  const i2vOpened = names('6eb81a86').filter((name) => tabsAfterI2v.includes(name));
  const loadImageValues = await (
    await mirrorPage()
  ).evaluate(
    (wanted) =>
      window.app.extensionManager.workflow.openWorkflows
        .filter((workflow) => wanted.includes(workflow.filename))
        .map((workflow) => {
          const graph = workflow.activeState ?? workflow.changeTracker?.activeState ?? null;
          const node = graph?.nodes?.find((item) => item.type === 'LoadImage');
          return { name: workflow.filename, image: node?.widgets_values?.[0] ?? null };
        }),
    names('6eb81a86'),
  );
  const stagedChecks = [];
  for (const reference of new Set(loadImageValues.map((item) => item.image).filter(Boolean))) {
    const staged = await mainFetch(stagedUrl(reference));
    stagedChecks.push({
      reference,
      status: staged.status,
      matches: staged.sha256 === material.hashSha256,
    });
  }
  if (targetHasH3) {
    assert.equal(i2vOutcome.title, '导入成功', i2vOutcome.text);
    assert.equal(i2vOpened.length, 5);
    assert.ok(stagedChecks.length >= 1 && stagedChecks.every((item) => item.matches));
  } else {
    assert.equal(i2vOutcome.title, '导入失败');
    assert.ok(i2vOutcome.text.includes('缺少工作流所需的节点'), i2vOutcome.text);
    assert.deepEqual(tabsAfterI2v, tabsBeforeI2v);
  }
  const imageAfter = await mainFetch(stagedUrl(material.comfyUIInput));
  step('package-i2v', {
    outcome: i2vOutcome,
    opened: i2vOpened,
    loadImageValues,
    stagedChecks,
    imageStatusBefore: imageBefore.status,
    imageStatusAfter: imageAfter.status,
    targetHasH3,
  });

  // Tampered copy must be refused before anything is uploaded or opened.
  const tampered = join(inputs, 'tampered-' + T2V);
  cpSync(join(M11_EXPORTS, T2V), tampered, { recursive: true });
  writeFileSync(
    join(tampered, 'segments.json'),
    readFileSync(join(tampered, 'segments.json'), 'utf8') + ' ',
  );
  const tabs4 = await openTabs();
  const tamperedOutcome = await runImport('PACKAGE', tampered);
  assert.equal(tamperedOutcome.title, '导入失败');
  assert.ok(tamperedOutcome.text.includes('缺失、已被修改或校验信息无效'), tamperedOutcome.text);
  assert.deepEqual(await openTabs(), tabs4);
  step('package-tampered-refused', { outcome: tamperedOutcome });

  await resizeChecks();
  result.tabsAtEnd = await openTabs();
}

/** Resize the REAL window and require the mirror to equal U3 and the ball to stay inside it. */
async function resizeChecks(anchoredDefault = true) {
  for (const [width, height] of [
    [1024, 768],
    [1366, 768],
    [1920, 1080],
  ]) {
    await application.evaluate(
      ({ BrowserWindow }, size) => {
        const window = BrowserWindow.getAllWindows()[0];
        if (window.isMaximized()) window.unmaximize();
        window.setContentSize(size[0], size[1]);
      },
      [width, height],
    );
    // Pointer off the ball and transient notes expired, so the overlay frame is the ball alone.
    await (await overlayPage()).mouse.move(1, 1).catch(() => undefined);
    await new Promise((done) => setTimeout(done, 3500));
    if (phase === 'live') await dismissComfyModals();
    const layout = await views();
    const u3 = await pages.main.evaluate(() => {
      const rect = document.querySelector('.comfy-page').getBoundingClientRect();
      return {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
    });
    const [mirrorView, overlayView] = layout.children;
    const ball = overlayView.bounds;
    const inside =
      ball.x >= u3.x + 16 &&
      ball.y >= u3.y + 16 &&
      ball.x + ball.width <= u3.x + u3.width - 16 &&
      ball.y + ball.height <= u3.y + u3.height - 16;
    assert.deepEqual(mirrorView.bounds, u3, `mirror = U3 at ${width}x${height}`);
    if (anchoredDefault)
      assert.deepEqual(
        ball,
        { x: u3.x + u3.width - 24 - 48, y: u3.y + u3.height - 104 - 48, width: 48, height: 48 },
        `unmoved ball anchored lower-right at ${width}x${height}`,
      );
    assert.ok(inside, `ball inside U3 at ${width}x${height}: ${JSON.stringify({ ball, u3 })}`);
    let underBall = null;
    if (phase === 'live') {
      underBall = await (
        await mirrorPage()
      ).evaluate(
        ([x, y]) =>
          [
            [24, 24],
            [4, 4],
            [44, 4],
            [4, 44],
            [44, 44],
          ].map(([dx, dy]) => {
            const element = document.elementFromPoint(x + dx, y + dy);
            const control = element?.closest(
              'button, a[href], input, select, textarea, [role="button"], [role="menu"], [role="menubar"], [role="menuitem"], [role="toolbar"], [role="tablist"], [role="tab"], [role="dialog"], [role="alertdialog"], [contenteditable="true"]',
            );
            return {
              hit:
                element?.id === 'graph-canvas' ? 'graph-canvas' : element?.tagName?.toLowerCase(),
              control: control ? control.tagName.toLowerCase() : null,
            };
          }),
        [ball.x - u3.x, ball.y - u3.y],
      );
      assert.ok(
        underBall.every((point) => point.control === null),
        JSON.stringify(underBall),
      );
    }
    step(`resize-${width}x${height}`, { content: layout.content, u3, ball, underBall });
    await pages.main
      .screenshot({ path: join(artifacts, `${phase}-${width}x${height}-renderer.png`) })
      .catch(() => undefined);
  }
}

async function hold() {
  await openComfyPage();
  await connect(ENDPOINT);
  await waitState((view) => view.status === 'CONNECTED' && view.frontendReady, 120000);
  step('interactive-ready', { release: join(run, 'release'), views: await views() });
  writeFileSync(join(run, 'READY'), new Date().toISOString());
  const deadline = Date.now() + 30 * 60 * 1000;
  while (!existsSync(join(run, 'release')) && Date.now() < deadline)
    await new Promise((done) => setTimeout(done, 1000));
  step('interactive-final-views', { views: await views(), state: await state() });
}

try {
  await launch();
  if (phase === 'offline') await offline();
  else if (phase === 'live') await live();
  else await hold();
  assert.equal(errors.pageErrors.length + errors.fatal.length, 0, JSON.stringify(errors));
  save(true);
  console.log('RESULT PASS');
} catch (error) {
  result.failure = String(error?.stack ?? error).slice(0, 4000);
  save(false);
  console.log('RESULT FAIL', result.failure);
  process.exitCode = 1;
} finally {
  await application?.close().catch(() => undefined);
}
