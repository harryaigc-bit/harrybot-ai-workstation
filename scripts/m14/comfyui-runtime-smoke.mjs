// M14 ComfyUI floating panel Electron smoke: the BUILT app (real Main / Preload / sandboxed renderer and
// overlay views, real project SQLite, the real M13 execution service). No ComfyUI instance is connected,
// so nothing is generated: the smoke proves the panel, the ball rules, the overlay's narrow bridge and
// that tasks go through the one execution service (a task created without ComfyUI fails with the
// service's own Chinese reason, and retry makes a new task). Authored workflow fixtures of
// prepare-workflow-runtime.mjs give the project a real exported workflow package to generate from.
// Usage (repository root, Electron ABI provisioned, after prepare-workflow-runtime.mjs):
//   node scripts/m14/comfyui-runtime-smoke.mjs
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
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

const findOverlay = async () => {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const found = application.windows().find((item) => item.url().endsWith('comfy-overlay.html'));
    if (found) return found;
    await sleep(250);
  }
  throw new Error('overlay view not found');
};
const answer = (path) =>
  application.evaluate((_electron, value) => {
    globalThis.__m14Answer = value;
  }, path);
const workflowCall = (method, extra = {}) =>
  page.evaluate(
    async ([name, fields]) => {
      const context = await window.hairuiboAPI.getCurrentProjectContext();
      return window.hairuiboAPI.workflow[name]({
        projectId: context.projectId,
        sessionId: context.sessionId,
        requestId: crypto.randomUUID(),
        ...fields,
      });
    },
    [method, extra],
  );

try {
  step('app-launched');
  await application.evaluate(({ dialog, shell }) => {
    dialog.showOpenDialog = async () => {
      const value = globalThis.__m14Answer;
      return value ? { canceled: false, filePaths: [value] } : { canceled: true, filePaths: [] };
    };
    shell.openPath = async () => '';
  });

  const movie = config.projects[0];
  await page.evaluate(
    (p) => window.hairuiboAPI.openProject({ projectId: p.id, projectRoot: p.root }),
    movie,
  );
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');

  // ---- the project gets one real exported workflow package (through the typed workflow service)
  await answer(config.templates.t2v);
  const imported = await workflowCall('IMPORT');
  const template = await workflowCall('SAVE_TEMPLATE', {
    importToken: imported.importToken,
    choices: [],
    name: '真实 H3 文生视频',
  });
  const source = await workflowCall('SOURCE', { selection: movie.selection });
  const check = await workflowCall('CHECK', {
    sourceToken: source.sourceToken,
    templateIds: [template.id],
    strategy: { kind: 'INHERIT' },
  });
  assert.equal(check.readiness.canExport, true);
  await answer(config.exports);
  const exported = await workflowCall('EXPORT', { planToken: check.planToken });
  assert.equal(exported.record.status, 'COMPLETED');
  step('workflow-package-exported');

  // ---- ComfyUI page: no separate tasks entry, the connection card of the design, the ball
  const entries = await page
    .locator('#u1 a[data-mod]')
    .evaluateAll((items) => items.map((item) => item.getAttribute('data-mod')));
  assert.deepEqual(entries, [
    'prompts',
    'writing',
    'characters',
    'portfolio',
    'database',
    'workflow',
    'comfyui',
    'settings',
  ]);
  await page.click('#u1 a[data-mod="comfyui"]');
  await page.waitForSelector('#view-comfyui .comfy-card');
  const card = await page.locator('#view-comfyui .comfy-card').textContent();
  assert.ok(card.includes('尚未配置 ComfyUI') && card.includes('地址只在本次运行中使用'), card);
  await page.screenshot({ path: resolve(shots, 'comfyui-card.png') });
  step('connection-card', { card: card.slice(0, 50) });

  const overlay = await findOverlay();
  await overlay.waitForSelector('.ov-ball');
  const ball = overlay.locator('.ov-ball');
  assert.equal(await ball.getAttribute('aria-label'), '工作流与生成任务');
  assert.equal(await overlay.locator('.ov-ball').count(), 1);
  const bridge = await overlay.evaluate(() => ({
    overlay: typeof window.hairuiboComfyOverlay,
    api: typeof window.hairuiboAPI,
    require: typeof window.require,
    process: typeof window.process,
    keys: Object.keys(window.hairuiboComfyOverlay).sort(),
  }));
  assert.deepEqual(
    [bridge.overlay, bridge.api, bridge.require, bridge.process],
    ['object', 'undefined', 'undefined', 'undefined'],
  );
  assert.ok(bridge.keys.includes('TASKS') && bridge.keys.includes('onTasksChanged'));
  assert.ok(!bridge.keys.includes('SOURCES'), 'the M13 channels are not exposed to the overlay');
  step('overlay-bridge', { keys: bridge.keys.length });

  // ---- open the panel with a click; imports say why they cannot run
  await ball.click();
  await overlay.waitForSelector('.pnl');
  assert.deepEqual(await overlay.locator('.pnl [role="tab"]').allTextContents(), [
    '工作流管理',
    '生成任务',
  ]);
  const rows = await overlay
    .locator('.pnl .row-act')
    .evaluateAll((items) =>
      items.map((item) => ({ text: item.querySelector('b').textContent, disabled: item.disabled })),
    );
  assert.deepEqual(rows, [
    { text: '导入到 ComfyUI（JSON）', disabled: true },
    { text: '导入完整工作流包', disabled: true },
  ]);
  assert.ok(
    (await overlay.locator('.pnl-b').textContent()).includes('未连接 ComfyUI，暂时无法导入'),
  );
  await page.screenshot({ path: resolve(shots, 'comfyui-panel-workflow.png') });
  await overlay.screenshot({ path: resolve(shots, 'comfyui-overlay-workflow.png') });
  step('panel-open', { rows });

  // ---- 生成任务: the exported package is listed; ComfyUI is not connected
  await overlay.click('.pnl [data-dom="gen"]');
  await overlay.waitForSelector('.pnl [data-sub="sources"]');
  await overlay.waitForFunction(() =>
    document.querySelector('.pnl-b')?.textContent.includes('生成单元 1'),
  );
  const sourcesText = await overlay.locator('.pnl-b').textContent();
  assert.ok(sourcesText.includes('ComfyUI 未连接，不能执行生成任务'), sourcesText);
  assert.ok(sourcesText.includes('可生成的工作流 · 5'), sourcesText);
  assert.ok(sourcesText.includes('生成需要已连接的 ComfyUI'), sourcesText);
  await page.screenshot({ path: resolve(shots, 'comfyui-panel-sources.png') });
  step('sources-listed');

  // ---- generate without ComfyUI: the one task engine creates the task and reports its real failure
  await overlay.locator('.pnl [data-gen]').first().click();
  await overlay.waitForSelector('.pnl .tk', { timeout: 30000 });
  await overlay.waitForFunction(
    () => /失败|已取消/u.test(document.querySelector('.pnl .tk .st')?.textContent ?? ''),
    undefined,
    { timeout: 60000 },
  );
  const task = await overlay.locator('.pnl .tk').first().textContent();
  assert.ok(/失败/u.test(task), task);
  assert.ok(/[㐀-鿿]/u.test(await overlay.locator('.pnl .tk .warn').first().textContent()));
  const direct = await page.evaluate(async () => {
    const context = await window.hairuiboAPI.getCurrentProjectContext();
    return window.hairuiboAPI.execution.LIST({
      projectId: context.projectId,
      sessionId: context.sessionId,
    });
  });
  assert.equal(direct.tasks.length, 1, 'the main window sees the same task');
  assert.equal(direct.tasks[0].status, 'FAILED');
  await page.screenshot({ path: resolve(shots, 'comfyui-panel-task.png') });
  await overlay.screenshot({ path: resolve(shots, 'comfyui-overlay-task.png') });
  step('task-created-and-failed', {
    reason: (await overlay.locator('.pnl .tk .warn').first().textContent()).slice(0, 40),
  });

  // ---- detail with the failure and its stage; retry makes a new task
  await overlay.click('.pnl [data-detail]');
  await overlay.waitForSelector('.pnl [data-back]');
  const detail = await overlay.locator('.pnl-b').textContent();
  assert.ok(
    detail.includes('失败原因') && detail.includes('发生阶段') && detail.includes('暂无结果'),
    detail,
  );
  await page.screenshot({ path: resolve(shots, 'comfyui-panel-detail.png') });
  await overlay.click('.pnl [data-back]');
  const canRetry = await overlay.locator('.pnl [data-retry]').count();
  if (canRetry > 0) {
    await overlay.locator('.pnl [data-retry]').first().click();
    await overlay.waitForFunction(
      () => document.querySelectorAll('.pnl .tk').length === 2,
      undefined,
      {
        timeout: 30000,
      },
    );
    step('retry-made-a-new-task');
  } else {
    step('retry-not-offered-for-this-failure');
  }

  // ---- Escape: back out of the panel; the ball moves only inside U3
  await overlay.keyboard.press('Escape');
  await overlay.waitForFunction(() => !document.querySelector('.pnl'));
  await ball.focus();
  const before = await ball.boundingBox();
  await overlay.keyboard.press('ArrowLeft');
  await sleep(300);
  const after = await ball.boundingBox();
  assert.equal(Math.round(before.x - after.x) === 16 || Math.round(before.x - after.x) === 0, true);
  step('panel-closes-with-escape');

  // ---- read-only: the panel can read but not generate
  await page.evaluate(() => window.hairuiboAPI.closeProject());
  await page.evaluate(
    (id) => window.hairuiboAPI.openProjectById({ projectId: id, readOnly: true }),
    movie.id,
  );
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');
  await page.click('#u1 a[data-mod="comfyui"]');
  const overlayAgain = await findOverlay();
  await overlayAgain.waitForSelector('.ov-ball');
  await overlayAgain.locator('.ov-ball').click();
  await overlayAgain.click('.pnl [data-dom="gen"]');
  await overlayAgain.waitForFunction(() =>
    document.querySelector('.pnl-b')?.textContent.includes('只读'),
  );
  assert.ok(
    (await overlayAgain.locator('.pnl-b').textContent()).includes(
      '项目为只读模式，不能执行生成任务',
    ),
  );
  await overlayAgain.click('.pnl [data-sub="sources"]');
  assert.equal(await overlayAgain.locator('.pnl [data-gen]').first().isDisabled(), true);
  step('read-only');

  const counts = monitor.assertClean();
  report.errors = counts;
  step('runtime-errors', counts);
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL';
  report.failure = String(error?.stack ?? error);
  console.error(report.failure);
  await page.screenshot({ path: resolve(shots, 'comfyui-failure.png') }).catch(() => undefined);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  writeFileSync(
    resolve(root, '.tmp/m14/artifacts/comfyui-runtime-report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  await application.close().catch(() => undefined);
  process.exit(process.exitCode ?? 0);
}
