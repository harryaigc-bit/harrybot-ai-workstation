// M14 提示词 Electron runtime smoke: the BUILT app (real Main / Preload / sandboxed Renderer, real
// project SQLite and the real Director Core registry) drives the 提示词 page. No model is called: the
// page is checked up to the point of generation (which needs a configured Prompt API) — the model
// availability states, the draft being saved and restored, reference materials as real Assets,
// platform independence and the read-only protection.
// Usage (repository root, Electron ABI provisioned, after prepare-shell-runtime.mjs):
//   node scripts/m14/prompts-runtime-smoke.mjs
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launchApp, readRuntimeConfig, root } from './launch-app.mjs';

const config = readRuntimeConfig();
const shots = resolve(root, '.tmp/m14/screenshots');
mkdirSync(shots, { recursive: true });
const report = { run: config.root, startedAt: new Date().toISOString(), steps: [] };
const step = (name, detail = {}) => {
  report.steps.push({ name, ...detail });
  console.log(JSON.stringify({ step: name, ...detail }));
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const { application, page, monitor } = await launchApp(config);
// The application restores the last workspace by itself; the smoke picks its own project explicitly.
await page.evaluate(() => window.hairuiboAPI.closeProject());
const view = '#view-prompts';
const loadWorkspace = () =>
  page.evaluate(async () => {
    const api = window.hairuiboAPI;
    const ctx = await api.getCurrentProjectContext();
    return api.promptWorkspace.LOAD({
      projectId: ctx.projectId,
      sessionId: ctx.sessionId,
      revision: 0,
      requestId: crypto.randomUUID(),
    });
  });
const open = async () => {
  await page.waitForSelector('#u1 a[data-mod]');
  await page.click('#u1 a[data-mod="prompts"]');
  await page.waitForSelector(`${view} #brief`);
};
const settled = () => sleep(2600); // the draft is saved a moment after the last change

try {
  step('app-launched');
  const project = config.projects[1];
  await page.evaluate(
    (p) => window.hairuiboAPI.openProject({ projectId: p.id, projectRoot: p.root }),
    project,
  );
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await open();

  // ---- structure of the frozen design
  const u2 = await page.locator(`${view} .u2`).textContent();
  assert.ok(
    u2.includes('电影台') &&
      u2.includes('短剧台') &&
      u2.includes('短视频') &&
      u2.includes('创意广告'),
  );
  assert.equal(await page.locator(`${view} .u2 .nav-row.soon`).count(), 2);
  for (const id of ['ref-materials', 'creative-brief', 'control-bar', 'output-area']) {
    assert.equal(await page.locator(`${view} [data-od-id="${id}"]`).count(), 1, id);
  }
  assert.equal(await page.locator(`${view} .u3-top .tag`).first().textContent(), '默认画幅 21:9');
  await page.screenshot({ path: resolve(shots, 'prompts-initial.png') });
  step('structure');

  // ---- D-2: the five models; the real registry decides; Runway / Luma are not offered
  const models = await page
    .locator(`${view} #model option`)
    .evaluateAll((items) =>
      items.map((item) => ({ text: item.textContent, disabled: item.disabled })),
    );
  assert.deepEqual(
    models.map((item) => item.text.split('（')[0]),
    ['MiniMax H3', 'Seedance 2.5', 'Seedance 2.0', 'Kling 3.0', 'Veo 3.1'],
  );
  assert.ok(!models.some((item) => /Runway|Luma/.test(item.text)));
  step('models', { models });

  // ---- no Prompt API yet: generation says what is missing and nothing is generated
  const generate = page.locator(`${view} #gen`);
  assert.equal(await generate.isDisabled(), true);
  assert.ok((await generate.getAttribute('title')).includes('请先填写创作需求'));
  await page.fill(`${view} #brief`, '清晨的渡轮站，林见月走下舷梯。');
  assert.equal(await generate.isDisabled(), true);
  assert.ok((await generate.getAttribute('title')).includes('调用 API'));
  await page.click(`${view} #btn-papi`);
  await page.waitForSelector('.dialog');
  assert.ok((await page.locator('.dialog').textContent()).includes('API'));
  await page.keyboard.press('Escape');
  step('generate-needs-api');

  // ---- the draft is saved in the background and comes back after a reload
  await settled();
  let saved = (await loadWorkspace()).state;
  assert.equal(saved.input.text, '清晨的渡轮站，林见月走下舷梯。');
  await page.reload();
  await open();
  assert.equal(await page.inputValue(`${view} #brief`), '清晨的渡轮站，林见月走下舷梯。');
  step('draft-saved-and-restored');

  // ---- reference materials are real Assets: import through the main-process dialog, i2v accepts it
  const picture = resolve(root, '.tmp/m14/artifacts/ref-image.png');
  writeFileSync(
    picture,
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    ),
  );
  await application.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, picture);
  assert.equal(
    await page.locator(`${view} .rtile.empty:not(.dis)`).count(),
    0,
    't2v takes no material',
  );
  await page.selectOption(`${view} [data-od-id="generation-mode"]`, 'i2v');
  assert.equal(
    await page.locator(`${view} [data-od-id="ref-video"] .rtile.empty:not(.dis)`).count(),
    0,
  );
  await page.click(`${view} [data-add="image"]`);
  await page.click('.menu button:has-text("上传新图片…")');
  await page.waitForSelector(`${view} .rtile.filled`);
  assert.equal(await page.locator(`${view} .rtile.filled .rnum`).textContent(), '图1');
  // a role from the material's own menu
  await page.locator(`${view} .rtile.filled`).click({ button: 'right' });
  await page.click('.menu button:has-text("基础图")');
  assert.equal(await page.locator(`${view} .rtile.filled .rnum`).textContent(), '基础图');
  await page.screenshot({ path: resolve(shots, 'prompts-materials.png') });
  await settled();
  saved = (await loadWorkspace()).state;
  assert.equal(saved.assetSelections.length, 1);
  assert.equal(saved.materialPlacements[0].slot, 'inputImage');
  assert.equal(saved.configuration.generationMode, 'i2v');
  step('reference-materials', { slot: saved.materialPlacements[0].slot });

  // ---- switching to a mode that cannot keep it asks first
  await page.fill(`${view} #brief`, '@图片1 走下舷梯');
  await page.selectOption(`${view} [data-od-id="generation-mode"]`, 'v2v');
  await page.waitForSelector('.dialog');
  assert.ok((await page.locator('.dialog').textContent()).includes('将被清空'));
  await page.click('.dialog .foot button:has-text("取消")');
  assert.equal(await page.locator(`${view} .rtile.filled`).count(), 1);
  step('mode-switch-confirm');

  // ---- platforms are independent and remembered
  await page.click(`${view} [data-od-id="platform-drama"]`);
  await page.waitForFunction(
    (selector) => document.querySelector(`${selector} .u3-top h1`)?.textContent === '短剧台',
    view,
  );
  assert.equal(await page.inputValue(`${view} #brief`), '');
  assert.equal(await page.locator(`${view} .rtile.filled`).count(), 0);
  await page.fill(`${view} #brief`, '短剧台的需求');
  await settled();
  await page.click(`${view} [data-od-id="platform-film"]`);
  assert.equal(await page.inputValue(`${view} #brief`), '@图片1 走下舷梯');
  assert.equal(await page.locator(`${view} .rtile.filled`).count(), 1);
  await page.reload();
  await open();
  await page.click(`${view} [data-od-id="platform-drama"]`);
  assert.equal(await page.inputValue(`${view} #brief`), '短剧台的需求');
  step('platforms-independent');

  // ---- 设置: real token strategy; the unconnected items stay visibly disabled
  await page.click(`${view} #btn-params`);
  await page.waitForSelector('.dialog');
  assert.equal(await page.locator('.dialog select[aria-label="画幅比例"]:disabled').count(), 1);
  assert.equal(await page.locator('.dialog input[aria-label="智能分段"]:disabled').count(), 1);
  await page.selectOption('.dialog select[aria-label="Token 策略"]', 'economy');
  await page.click('.dialog .foot button:has-text("完成")');
  await settled();
  assert.equal((await loadWorkspace()).state.configuration.tokenMode, 'economy');
  step('settings');

  // ---- 输出区: empty states are honest
  assert.ok((await page.locator(`${view} #opane`).textContent()).includes('填写创作需求后'));
  assert.equal(await page.locator(`${view} [data-od-id="btn-export"]:disabled`).count(), 1);

  // ---- read-only: nothing can be changed
  await page.evaluate(() => window.hairuiboAPI.closeProject());
  await page.evaluate(
    (id) => window.hairuiboAPI.openProjectById({ projectId: id, readOnly: true }),
    project.id,
  );
  await page.reload();
  await open();
  assert.equal(await page.locator(`${view} #brief[readonly]`).count(), 1);
  assert.equal(await page.locator(`${view} #model:disabled`).count(), 1);
  assert.ok((await page.locator(`${view} #gen`).getAttribute('title')).includes('只读'));
  step('read-only');

  const counts = monitor.assertClean();
  report.errors = counts;
  step('runtime-errors', counts);
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL';
  report.failure = String(error?.stack ?? error);
  console.error(report.failure);
  await page.screenshot({ path: resolve(shots, 'prompts-failure.png') }).catch(() => undefined);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  writeFileSync(
    resolve(root, '.tmp/m14/artifacts/prompts-runtime-report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  await application.close().catch(() => undefined);
  process.exit(process.exitCode ?? 0);
}
