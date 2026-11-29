// M14 数据库 → 表情库 → FACS 系统 → 3D 编辑 Electron runtime smoke: the BUILT app (real Main / Preload /
// sandboxed Renderer, real Global SQLite with the production migrations, the packaged CF01 production head
// GLB and the shipped sealed FACS knowledge bundle read by the main process) on a FIRST launch:
//   1. the knowledge runtime is READY through the normal application resource path — no override variable;
//   2. the title bar carries only the workstation identity and the window controls (no work / project label);
//   3. the entry opens the ONE integrated editor in the 数据库 U3 — no intermediate preview / list page — with the
//      design's layout (top bar, AU selector, 3D stage with the real CF01 head, Active AU panel, phase editor);
//   4. the whole editor is Simplified Chinese (technical identifiers such as AU12 excepted);
//   5. AU12 is added, set to 60 %, saved and found in the 打开表情 menu;
//   6. draft safety: 返回 / 新建表情 with edits ask 保存 / 不保存 / 取消 (each answer exercised) and closing the window
//      with unsaved edits is held until the user decides;
//   7. after closing and relaunching on the same user data the saved expression is still there and the discarded
//      edit is not.
// Screenshots (the visual evidence): .tmp/m14/screenshots/facs-editor-*.png
// Usage (repository root, Electron ABI provisioned, after prepare-shell-runtime.mjs):
//   node scripts/m14/facs-runtime-smoke.mjs
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launchApp, readRuntimeConfig, root } from './launch-app.mjs';

// FACS must work without any development override.
delete process.env.HAIRUIBO_FACS_KNOWLEDGE_BUNDLE_DIR;

const config = readRuntimeConfig();
const shots = resolve(root, '.tmp/m14/screenshots');
mkdirSync(shots, { recursive: true });
const report = { run: config.root, startedAt: new Date().toISOString(), steps: [] };
const step = (name, detail = {}) => {
  report.steps.push({ name, ...detail });
  console.log(JSON.stringify({ step: name, ...detail }));
};

// unique per run, so a re-run on the same user data never mixes expressions
const NAME = `微笑 · 冒烟 ${Date.now().toString(36)}`;
const view = '#view-database';
const editor = `${view} [data-testid="authoring-workspace"]`;
const loaded = `${view} [data-testid="face-preview"] .head-preview-viewport[data-status="loaded"]`;

let application;
let page;
let monitor;

async function launch() {
  ({ application, page, monitor } = await launchApp(config));
  await page.setViewportSize({ width: 1440, height: 900 }).catch(() => undefined);
}
async function openFacsEntry() {
  await page.waitForSelector('#u1 a[data-mod="database"]');
  await page.click('#u1 a[data-mod="database"]');
  await page.waitForSelector(`${view} .u2 .nav-row, ${view} .u2 [data-od-id="facs-3d"]`);
  const entry = page.locator(`${view} .u2 [data-od-id="facs-3d"]`);
  // a restart restores the last position inside 数据库, so the library may already be open
  if (!(await entry.count()))
    await page.locator(`${view} .u2 .nav-row`, { hasText: '表情库' }).first().click();
  await entry.waitFor();
  assert.equal(await entry.isDisabled(), false);
  await entry.click();
  await page.waitForSelector(editor);
}
const userExpressions = () =>
  page.evaluate(async () =>
    (await window.hairuiboAPI.listExpressions({}))
      .filter((e) => !e.isBuiltIn)
      .map((e) => ({ id: e.id, name: e.name })),
  );
/** Opens the saved expression through the editor's own 打开表情 menu. */
async function openSaved() {
  const id = (await userExpressions()).find((e) => e.name === NAME)?.id;
  assert.ok(id, 'the saved expression exists');
  await page.click(`${view} [data-testid="facs-open-menu"]`);
  await page.click(`${view} [data-od-id="facs-3d-open-${id}"]`);
  await page.waitForSelector(`${editor} [data-testid="active-AU12"]`);
  await page.waitForSelector(loaded, { timeout: 90000 });
  return id;
}
const selectAu12 = async () => {
  const header = page.locator(`${view} [data-testid="active-AU12"] .fa-au-select`);
  if ((await header.getAttribute('aria-expanded')) !== 'true') await header.click();
};
const intensity = async () => {
  await selectAu12();
  return page.inputValue(`${view} [data-testid="intensity-number"]`);
};
const setIntensity = async (value) => {
  await selectAu12();
  await page.fill(`${view} [data-testid="intensity-number"]`, value);
};
async function addAu(code) {
  await page.fill(`${view} [aria-label="搜索 AU"]`, code);
  await page.click(`${view} [data-testid="add-${code}"]`);
  await page.fill(`${view} [aria-label="搜索 AU"]`, '');
}
const windowCount = () =>
  application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
const closeWindow = () =>
  application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
const leaveDialog = '[data-od-id="facs-leave-dialog"]';

try {
  await launch();
  step('app-launched');
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();

  // ---- 1. knowledge runtime through the normal resource path (no override variable)
  const override = await application.evaluate(
    () => process.env.HAIRUIBO_FACS_KNOWLEDGE_BUNDLE_DIR ?? null,
  );
  assert.equal(override, null, 'the development override variable must not be set');
  const status = await page.evaluate(() => window.hairuiboAPI.facsKnowledgeGetStatus({}));
  assert.ok(status.ok, JSON.stringify(status));
  assert.equal(status.data.state, 'READY', JSON.stringify(status.data));
  step('knowledge-ready-without-override', { state: status.data.state });

  // ---- 2. the title bar: identity and window controls only
  await page.waitForSelector('.titlebar');
  const bar = await page.evaluate(() => ({
    text: document.querySelector('.titlebar').innerText.replace(/\s+/g, ' ').trim(),
    project: document.querySelectorAll('.titlebar .proj, .titlebar .projbtn, .titlebar .pro')
      .length,
    controls: document.querySelectorAll('.titlebar .ctl button').length,
  }));
  assert.equal(bar.text, 'H 哈睿波特 AI 工作站');
  assert.equal(
    bar.project,
    0,
    'no work / project label, genre or editability badge in the title bar',
  );
  assert.equal(bar.controls, 3, 'the window controls stay');
  step('title-bar-identity-only', bar);

  // ---- 3. one integrated editor, no intermediate page
  await openFacsEntry();
  assert.equal(
    await page.locator(`${view} [data-od-id="facs-3d-preview"]`).count(),
    0,
    'no preview page',
  );
  assert.equal(
    await page.locator(`${view} .u3-top`).count(),
    0,
    'the editor replaces the breadcrumb row',
  );
  const modules = await page
    .locator('#u1 a[data-mod]')
    .evaluateAll((a) => a.map((x) => x.dataset.mod));
  assert.ok(!modules.some((m) => /facs/i.test(m)), 'FACS is not a top-level module');
  await page.waitForSelector(loaded, { timeout: 90000 });
  assert.ok(
    await page.locator(`${view} [data-od-id="model-viewport"] canvas`).count(),
    'real head canvas',
  );
  assert.equal(
    await page.locator(`${view} [data-od-id="facs-3d-unavailable"]`).count(),
    0,
    'no "3D preview unavailable" placeholder',
  );
  const layout = await page.evaluate((selector) => {
    const box = (q) => {
      const r = document.querySelector(`${selector} ${q}`)?.getBoundingClientRect();
      return r
        ? {
            x: Math.round(r.x),
            y: Math.round(r.y),
            w: Math.round(r.width),
            h: Math.round(r.height),
          }
        : null;
    };
    return {
      root: box('') ?? box('[data-testid="authoring-workspace"]'),
      top: box('[data-od-id="authoring-topbar"]'),
      left: box('[data-od-id="au-selector"]'),
      stage: box('[data-od-id="model-viewport"]'),
      right: box('[data-od-id="param-panel"]'),
      phase: box('[data-od-id="phase-editor"]'),
      readout: box('[data-od-id="binding-readout"]'),
    };
  }, view);
  const { top, left, stage, right, phase } = layout;
  assert.ok(top && left && stage && right && phase, JSON.stringify(layout));
  assert.equal(top.h, 52, 'top bar 52 px (design)');
  assert.ok(Math.abs(left.w - 252) <= 2, `AU selector 252 px, got ${left.w}`);
  assert.ok(Math.abs(right.w - 316) <= 2, `right panel 316 px, got ${right.w}`);
  assert.ok(Math.abs(phase.h - 172) <= 2, `phase editor 172 px, got ${phase.h}`);
  assert.ok(
    left.x < stage.x && stage.x + stage.w <= right.x + 1,
    'AU selector | stage | Active AU',
  );
  assert.ok(
    stage.y + stage.h <= phase.y + 1 && phase.w >= left.w + stage.w + right.w - 2,
    'phase editor spans the bottom',
  );
  assert.ok(stage.w > 500 && stage.h > 400, 'the 3D stage is the large central viewport');
  step('integrated-editor-layout', layout);
  await page.screenshot({ path: resolve(shots, 'facs-editor-1-empty.png') });

  // ---- the AU selector works from the shipped bundle: no manual workspace set-up
  await page.waitForSelector(`${view} [data-testid="au-browser-list"] [data-testid^="add-"]`, {
    timeout: 60000,
  });
  assert.equal(await page.locator(`${view} [data-testid="au-browser-unavailable"]`).count(), 0);

  // ---- 4. Simplified Chinese
  const english = await page.evaluate((selector) => {
    const host = document.querySelector(selector);
    const texts = [];
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push(node.textContent);
    for (const el of host.querySelectorAll('*'))
      for (const name of ['aria-label', 'placeholder', 'title']) texts.push(el.getAttribute(name));
    const text = texts.filter(Boolean).join(' | ');
    const allowed =
      /\b(AU\d*|ONSET|PEAK|HOLD|RECOVERY|FACS|AUTHORING|CF01|GLB|GLTF|WebGL|3D|STATIC|DYNAMIC|ms|Active)\b/gu;
    return [...new Set(text.replace(allowed, '').match(/[A-Za-z]{3,}/gu) ?? [])];
  }, editor);
  assert.deepEqual(english, [], `English words left in the editor: ${english.join(', ')}`);
  const visible = await page.locator(editor).innerText();
  for (const text of ['AU 选择', '阶段编辑', '表情信息', '保存', '静态', '动态'])
    assert.ok(visible.includes(text), `shows ${text}`);
  step('editor-is-chinese');

  // ---- 5. edit and save through the real authoring flow (Global database of the isolated user data)
  await page.fill(`${view} [data-testid="expression-name"]`, NAME);
  await addAu('AU12');
  await addAu('AU4');
  await page.waitForSelector(`${view} [data-testid="active-AU12"]`);
  await setIntensity('60');
  await page.waitForTimeout(600);
  await page.screenshot({ path: resolve(shots, 'facs-editor-2-static.png') });
  // dynamic: define PEAK and ONSET so the phase editor shows real bars
  await page.click(`${view} [data-testid="mode-dynamic"]`);
  await page.click(`${view} [data-testid="phase-add-ONSET"]`);
  await page.click(`${view} [data-testid="phase-add-PEAK"]`);
  await page.fill(`${view} [data-testid="phase-duration-PEAK"]`, '600');
  await page.waitForTimeout(600);
  await page.screenshot({ path: resolve(shots, 'facs-editor-3-dynamic.png') });
  await page.click(`${view} [data-testid="mode-static"]`);
  await page.click(`${view} [data-testid="save-expression"]`);
  await page.waitForSelector(`${view} [data-testid="save-ok"]`, { timeout: 30000 });
  assert.ok((await userExpressions()).some((e) => e.name === NAME));
  step('au-edited-and-saved');
  // a saved new expression is done: 新建表情 starts blank again (and asks nothing, nothing is unsaved)
  await page.click(`${view} [data-testid="facs-new"]`);
  await page.waitForFunction(
    (selector) => document.querySelector(selector)?.value === '',
    `${view} [data-testid="expression-name"]`,
  );
  assert.equal(await page.locator(`${view} [data-testid^="chip-AU"]`).count(), 0);
  assert.equal(await page.locator(leaveDialog).count(), 0);
  step('new-after-save-is-blank');

  // ---- 6. draft safety
  const id = await openSaved();
  assert.equal(await intensity(), '60');
  await setIntensity('85');
  await page.click(`${view} [data-testid="authoring-back"]`);
  await page.waitForSelector(leaveDialog);
  await page.screenshot({ path: resolve(shots, 'facs-editor-4-leave-dialog.png') });
  await page.click('[data-testid="leave-cancel"]');
  await page.waitForSelector(editor); // still in the editor with the edit
  assert.equal(await intensity(), '85');
  step('leave-cancel-keeps-the-draft');
  // switching to a new expression asks the same question; 不保存 drops the edit for good
  await page.click(`${view} [data-testid="facs-new"]`);
  await page.waitForSelector(leaveDialog);
  await page.click('[data-testid="leave-discard"]');
  await page.waitForFunction(
    (selector) => document.querySelector(selector)?.value === '',
    `${view} [data-testid="expression-name"]`,
  );
  await openSaved();
  assert.equal(await intensity(), '60', '不保存 discarded the edit for good');
  step('leave-discard-drops-the-draft');
  await setIntensity('70');
  await page.click(`${view} [data-testid="authoring-back"]`);
  await page.click('[data-testid="leave-save"]');
  await page.waitForSelector(`${view} .u3-top`); // back in the 表情库 directory
  await openFacsEntry();
  await openSaved();
  assert.equal(await intensity(), '70', '保存 wrote the edit');
  step('leave-save-persists');

  // ---- closing the window with unsaved edits is held until the user decides
  await setIntensity('95');
  await closeWindow();
  await page.waitForSelector(leaveDialog);
  await page.click('[data-testid="leave-cancel"]');
  await page.waitForTimeout(500);
  assert.equal(await windowCount(), 1);
  assert.equal(await intensity(), '95');
  step('window-close-held-and-cancelled');
  report.firstLaunchErrors = monitor.assertClean();
  await closeWindow();
  await page.waitForSelector(leaveDialog);
  const closed = application.waitForEvent('close', { timeout: 30000 });
  await page.click('[data-testid="leave-discard"]');
  await closed;
  step('window-close-with-discard-quits');

  // ---- 7. restart: the saved expression survived, the discarded edit did not
  await launch();
  await openFacsEntry();
  await openSaved();
  assert.equal(await intensity(), '70', 'the saved value survived the restart');
  assert.equal(await page.locator(leaveDialog).count(), 0);
  await page.waitForTimeout(600);
  await page.screenshot({ path: resolve(shots, 'facs-editor-5-restart.png') });
  step('saved-expression-survives-restart', { intensity: 70 });

  // ---- 2D 资料 and the other libraries still work next to it
  await page.click(`${view} [data-od-id="facs-2d"]`);
  await page.waitForSelector(`${view} [data-od-id="facs-2d-page"]`);
  step('2d-reference-still-reachable');

  const counts = monitor.assertClean();
  report.secondLaunchErrors = counts;
  step('runtime-errors', counts);
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL';
  report.failure = String(error?.stack ?? error);
  console.error(report.failure);
  await page
    ?.screenshot({ path: resolve(shots, 'facs-editor-failure.png') })
    .catch(() => undefined);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  writeFileSync(
    resolve(root, '.tmp/m14/artifacts/facs-runtime-report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  await application?.close().catch(() => undefined);
  process.exit(process.exitCode ?? 0);
}
