// M14 工作流 Electron runtime smoke: the BUILT app (real Main / Preload / sandboxed Renderer, real
// project SQLite, the real workflow service) drives the 工作流 pages. The adopted generation sources
// and the audited external H3 graph are the M11 authored fixtures (no vendor generation, no ComfyUI):
// import a real graph as a template, read a real source, check, export a local folder package,
// list the record, refuse in a read-only project. Only the two system file / folder dialogs and
// shell.openPath are replaced in the main process (they would otherwise need a person or open Explorer).
// Usage (repository root, Electron ABI provisioned, after prepare-workflow-runtime.mjs):
//   node scripts/m14/workflow-runtime-smoke.mjs
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchApp, root } from './launch-app.mjs';

const config = JSON.parse(
  readFileSync(resolve(root, '.tmp/m14/artifacts/workflow-runtime-config.json'), 'utf8'),
);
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
const view = '#view-workflow';
const u3 = `${view} .u3`;

/** The next system dialog answer: a path, or null for "cancelled". */
const answer = (path) =>
  application.evaluate((_electron, value) => {
    globalThis.__m14Answer = value;
  }, path);
const exportsOf = () => readdirSync(config.exports).filter((name) => name.startsWith('工作流-'));
const nav = (id) => page.click(`${view} [data-od-id="wf-nav-${id}"]`);
const open = async () => {
  await page.waitForSelector('#u1 a[data-mod]');
  await page.click('#u1 a[data-mod="workflow"]');
  await page.waitForSelector(`${view} .u2 .nav-row`);
  await page.waitForSelector(`${u3} .u3-top`);
};
const settled = () => sleep(700);
const tick = async (selector, text) =>
  page.waitForFunction(
    ([sel, expected]) => document.querySelector(sel)?.textContent.includes(expected),
    [selector, text],
  );

try {
  step('app-launched');
  await application.evaluate(({ dialog, shell }) => {
    globalThis.__m14Opened = [];
    dialog.showOpenDialog = async () => {
      const value = globalThis.__m14Answer;
      return value ? { canceled: false, filePaths: [value] } : { canceled: true, filePaths: [] };
    };
    shell.openPath = async (path) => {
      globalThis.__m14Opened.push(path);
      return '';
    };
  });

  const movie = config.projects[0];
  await page.evaluate(
    (p) => window.hairuiboAPI.openProject({ projectId: p.id, projectRoot: p.root }),
    movie,
  );
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await open();

  // ---- structure of the frozen design, empty states
  const rows = await page.locator(`${view} .u2 .nav-row .grow`).allTextContents();
  assert.deepEqual(rows, ['工作流导出', '工作流模板', '导出记录']);
  assert.equal(await page.locator(`${u3} [data-od-id="wf-empty"]`).count(), 1);
  assert.equal(await page.locator(`${u3} .pendb`).count(), 3);
  await page.screenshot({ path: resolve(shots, 'workflow-empty.png') });
  step('structure');

  // ---- import the audited external graph as a template (system file dialog replaced)
  await nav('tpl');
  await page.waitForSelector(`${u3} [data-od-id="wf-templates-empty"]`);
  await page.click(`${u3} [data-od-id="wf-template-import"]`);
  await page.waitForSelector('.dialog [data-od-id="wf-import-drop"]');
  await answer(config.templates.t2v);
  await page.click('.dialog .btn-primary:has-text("选择 JSON 文件")');
  await page.waitForSelector('[data-od-id="wf-import-summary"]');
  const summary = await page.locator('[data-od-id="wf-import-summary"]').textContent();
  assert.ok(summary.includes('ComfyUI 界面格式（UI）'), summary);
  await page.screenshot({ path: resolve(shots, 'workflow-import-result.png') });
  // decide every unrecognised input explicitly: not used
  for (const group of await page.locator('.dialog .unk').all()) {
    const choice = group.locator('[data-imp-ch][data-v="none"]');
    if (await choice.count()) await choice.click();
    else await group.locator('select').selectOption('none');
  }
  await page.fill('.dialog #imp-name', '真实 H3 文生视频');
  await page.click('.dialog [data-imp-save]');
  await page.waitForSelector('[data-od-id="wf-saved-dialog"]');
  await page.click('.dialog .foot button:has-text("查看模板")');
  await page.waitForSelector(`${u3} [data-od-id^="wf-tpl-"]`);
  await page.waitForFunction(
    (selector) => document.querySelector(selector)?.textContent.includes('已审计'),
    `${u3} [data-od-id^="wf-tpl-"]`,
  );
  const card = await page.locator(`${u3} [data-od-id^="wf-tpl-"]`).first().textContent();
  assert.ok(card.includes('真实 H3 文生视频') && card.includes('已审计 · 可用于导出'), card);
  await page.click(`${u3} [data-od-id^="wf-tpl-"] button:has-text("模板详情")`);
  await page.waitForSelector('[data-od-id="wf-template-detail"]');
  const detail = await page.locator('[data-od-id="wf-template-detail"]').textContent();
  assert.ok(detail.includes('未测试') && detail.includes('已审计'), detail);
  await page.click('.dialog .foot button:has-text("关闭")');
  step('template-imported', { card: card.slice(0, 60) });

  // ---- a graph without recognised required inputs is refused by the service, in Chinese, and nothing is saved
  const apiGraph = join(config.root, 'external', '接口格式.json');
  writeFileSync(
    apiGraph,
    JSON.stringify({
      3: {
        class_type: 'CLIPTextEncode',
        inputs: { text: '提示词' },
        _meta: { title: '正向提示词' },
      },
    }),
  );
  await page.click(`${u3} [data-od-id="wf-template-import"]`);
  await answer(apiGraph);
  await page.click('.dialog .btn-primary:has-text("选择 JSON 文件")');
  await page.waitForSelector('[data-od-id="wf-import-summary"]');
  assert.ok(
    (await page.locator('[data-od-id="wf-import-summary"]').textContent()).includes(
      '接口格式（API）',
    ),
  );
  for (const group of await page.locator('.dialog .unk').all()) {
    const choice = group.locator('[data-imp-ch][data-v="none"]');
    if (await choice.count()) await choice.click();
  }
  await page.fill('.dialog #imp-name', '接口格式模板');
  await page.click('.dialog [data-imp-save]');
  await page.waitForSelector('[data-od-id="wf-import-error"]');
  const refusal = await page.locator('[data-od-id="wf-import-error"]').textContent();
  assert.ok(/[㐀-鿿]/u.test(refusal), refusal);
  await page.screenshot({ path: resolve(shots, 'workflow-import-refused.png') });
  await page.click('.dialog .foot button:has-text("取消")');
  assert.equal(await page.locator(`${u3} [data-od-id^="wf-tpl-"]`).count(), 1);
  step('unusable-graph-refused', { refusal: refusal.slice(0, 60) });

  // ---- choose the real source, check and export
  await nav('export');
  await page.waitForSelector(`${u3} [data-od-id="wf-empty"]`);
  await page.click(`${u3} .btn-primary:has-text("选择作品集内容")`);
  await page.waitForSelector('.dialog #ds-work');
  await page.selectOption('.dialog #ds-work', movie.selection.workId);
  await page.selectOption('.dialog #ds-ep', movie.selection.actOrEpisodeId);
  await page.screenshot({ path: resolve(shots, 'workflow-source-dialog.png') });
  await page.click('.dialog .foot .btn-primary');
  await page.waitForSelector(`${u3} [data-od-id="wf-content"]`);
  const content = await page.locator(`${u3} [data-od-id="wf-content"]`).textContent();
  assert.ok(content.includes('生成单元') && content.includes('5 个'), content);
  step('source-read', { content: content.slice(0, 80) });

  await page.click(`${u3} [data-od-id="wf-template"] button:has-text("选择模板")`);
  await page.waitForSelector('[data-od-id="wf-template-dialog"]');
  const picks = await page
    .locator('.dialog .pk')
    .evaluateAll((items) => items.map((el) => ({ text: el.textContent, disabled: el.disabled })));
  assert.equal(picks.length, 1);
  assert.equal(picks[0].disabled, false, JSON.stringify(picks));
  await page.click('.dialog .pk');
  await page.click('.dialog .foot .btn-primary');
  step('template-chosen', { picks });

  // model strategy: the frozen options stay visible, the registry decides (D-2)
  await page.click(`${u3} [data-mstrat="override"]`);
  const models = await page
    .locator(`${u3} [data-mpick] option`)
    .evaluateAll((items) => items.map((el) => ({ text: el.textContent, disabled: el.disabled })));
  assert.deepEqual(
    models.map((item) => item.text.split(' ·')[0].split('（')[0]),
    ['Seedance 2.5', 'Kling 3.0', 'Veo 3.1'],
  );
  await page.click(`${u3} [data-mstrat="inherit"]`);
  step('model-options', { models });

  await page.click(`${u3} [data-od-id="wf-check"] button:has-text("开始检查")`);
  await tick(`${u3} [data-od-id="wf-check-state"]`, '检查通过');
  const checkText = await page.locator(`${u3} [data-od-id="wf-check"]`).textContent();
  await page.screenshot({ path: resolve(shots, 'workflow-checked.png') });
  assert.equal(await page.locator(`${u3} [data-od-id="wf-export-cta"]`).isDisabled(), false);
  step('checked', { check: checkText.slice(0, 80) });

  // a cancelled folder choice writes nothing
  await answer(null);
  await page.click(`${u3} [data-od-id="wf-export-cta"]`);
  await page.waitForSelector(`${u3} [data-od-id="wf-export-cancelled"]`);
  assert.equal(exportsOf().length, 0);
  step('export-cancelled');

  await answer(config.exports);
  await page.click(`${u3} [data-od-id="wf-export-cta"]`);
  await page.waitForSelector(`${u3} [data-od-id="wf-export-result"]`, { timeout: 90000 });
  const packages = exportsOf();
  assert.equal(packages.length, 1, String(packages));
  const folder = join(config.exports, packages[0]);
  for (const name of ['manifest.json', 'checksums.json', 'README.txt', 'segments.json']) {
    assert.ok(existsSync(join(folder, name)), name);
  }
  const units = readdirSync(join(folder, 'workflows'));
  assert.equal(units.length, 5, String(units));
  assert.ok(existsSync(join(folder, 'workflows', units[0], 'workflow.json')));
  assert.ok(!readdirSync(config.exports).some((name) => /\.zip$/iu.test(name)), 'no ZIP');
  const result = await page.locator(`${u3} [data-od-id="wf-export-result"]`).textContent();
  assert.ok(result.includes('不代表工作流已在 ComfyUI 中加载或运行'), result);
  await page.screenshot({ path: resolve(shots, 'workflow-exported.png') });
  step('exported', { folder: packages[0], units: units.length });

  // ---- the record, its detail and the folder action
  await page.click(`${u3} [data-od-id="wf-export-result"] button:has-text("打开文件夹")`);
  await settled();
  const opened = await application.evaluate(() => globalThis.__m14Opened);
  assert.equal(opened.length, 1);
  assert.ok(opened[0].startsWith(config.exports), opened[0]);
  await nav('rec');
  await page.waitForSelector(`${u3} [data-od-id^="wf-rec-"]`);
  assert.equal(await page.locator(`${u3} [data-od-id^="wf-rec-"]`).count(), 1);
  assert.ok(
    (await page.locator(`${u3} [data-od-id="wf-records"]`).textContent()).includes('已导出'),
  );
  await page.click(`${u3} [data-od-id^="wf-rec-"] button:has-text("查看详情")`);
  await page.waitForSelector('[data-od-id="wf-record-detail"]');
  assert.ok(
    (await page.locator('[data-od-id="wf-record-detail"]').textContent()).includes('未测试'),
  );
  await page.screenshot({ path: resolve(shots, 'workflow-record.png') });
  await page.click('.dialog .foot button:has-text("关闭")');
  step('record-listed');

  // ---- reload: the record belongs to the project, not to the page
  await page.reload();
  await open();
  await nav('rec');
  await page.waitForSelector(`${u3} [data-od-id^="wf-rec-"]`);
  assert.equal(await page.locator(`${u3} [data-od-id^="wf-rec-"]`).count(), 1);
  step('restored-after-reload');

  // ---- read-only: nothing can be exported or saved
  await page.evaluate(() => window.hairuiboAPI.closeProject());
  await page.evaluate(
    (id) => window.hairuiboAPI.openProjectById({ projectId: id, readOnly: true }),
    movie.id,
  );
  await page.reload();
  await open();
  await nav('tpl');
  assert.equal(await page.locator(`${u3} [data-od-id="wf-template-import"]`).isDisabled(), true);
  await nav('export');
  await page.click(`${u3} .btn-primary:has-text("选择作品集内容")`);
  await page.selectOption('.dialog #ds-work', movie.selection.workId);
  await page.selectOption('.dialog #ds-ep', movie.selection.actOrEpisodeId);
  await page.click('.dialog .foot .btn-primary');
  await page.waitForSelector(`${u3} [data-od-id="wf-content"]`);
  assert.equal(await page.locator(`${u3} [data-od-id="wf-export-cta"]`).isDisabled(), true);
  assert.equal(
    await page.locator(`${u3} [data-od-id="wf-export-reason"]`).textContent(),
    '项目为只读模式，不能导出工作流包。',
  );
  step('read-only');

  const counts = monitor.assertClean();
  report.errors = counts;
  step('runtime-errors', counts);
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL';
  report.failure = String(error?.stack ?? error);
  console.error(report.failure);
  await page.screenshot({ path: resolve(shots, 'workflow-failure.png') }).catch(() => undefined);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  writeFileSync(
    resolve(root, '.tmp/m14/artifacts/workflow-runtime-report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  await application.close().catch(() => undefined);
  process.exit(process.exitCode ?? 0);
}
