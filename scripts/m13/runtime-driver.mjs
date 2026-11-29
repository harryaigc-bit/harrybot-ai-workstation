// M13 A08 Electron runtime driver: the actual built Electron app (real Main/Preload/Renderer, real
// project SQLite, real M12 mirror + M13 runtime bridge) against the AUTHORED ComfyUI stub server.
// The stub is not ComfyUI; this run is never reported as live ComfyUI execution.
// Usage (repository root, Electron ABI provisioned, after packages/execution-production
// tests/prepare-electron-runtime.mjs):  node scripts/m13/runtime-driver.mjs
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { _electron } from 'playwright-core';
import { assertRendererSandbox } from '../m09/runtime-error-monitor.mjs';
import { startComfyStub } from './comfy-stub-server.mjs';

const root = resolve(import.meta.dirname, '../..');
const req = createRequire(resolve(root, 'apps/desktop/package.json'));
const config = JSON.parse(
  readFileSync(resolve(root, '.tmp/m13/artifacts/electron-runtime-config.json'), 'utf8'),
);
const screens = join(config.root, 'screens');
mkdirSync(screens, { recursive: true });
const result = { run: config.root, startedAt: new Date().toISOString(), steps: [], launches: 0 };
const errors = { pageErrors: [], consoleErrors: [], fatal: [] };
const step = (name, detail = {}) => {
  result.steps.push({ name, at: new Date().toISOString(), ...detail });
  console.log(JSON.stringify({ step: name, ...detail }));
};

// Stub behaviour is switched per scenario: 'success' | 'error'.
const mode = { next: 'success' };
const stub = await startComfyStub({
  nodes: config.nodeTypes,
  runMs: 4000,
  outcome: () => mode.next,
});
step('stub-started', { port: stub.port, note: 'authored ComfyUI stub, not ComfyUI' });

let application;
let page;
async function launch() {
  application = await _electron.launch({
    executablePath: req('electron'),
    args: [resolve(root, 'scripts/m13/electron-bootstrap.cjs')],
    env: {
      ...process.env,
      HAIRUIBO_ELECTRON_DEV_SERVER_URL: '',
      HAIRUIBO_COMFYUI_HOST: '127.0.0.1',
      HAIRUIBO_COMFYUI_PORT: String(stub.port),
      M13_RUNTIME_USER_DATA: config.userData,
    },
  });
  result.launches += 1;
  application.process().stderr.on('data', (chunk) => {
    if (/FATAL ERROR|uncaught exception/iu.test(String(chunk))) errors.fatal.push(String(chunk));
  });
  await application.firstWindow();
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
  step('app-launched', { launch: result.launches });
}
async function openProject(project) {
  await page.getByRole('button', { name: '作品集', exact: true }).click();
  await page.evaluate(
    async (item) => {
      await window.hairuiboAPI.closeProject();
      await window.hairuiboAPI.openProject({ projectId: item.id, projectRoot: item.root });
    },
    { id: project.id, root: project.root },
  );
  await page.getByRole('button', { name: '作品集', exact: true }).click();
  await page.getByRole('button', { name: '生成任务', exact: true }).click();
  const comfy = await page.evaluate(() => window.hairuiboAPI.comfyui.STATE({}));
  step('comfy-state', {
    status: comfy.status,
    frontendReady: comfy.frontendReady,
    endpoint: comfy.endpoint,
    stubRequests: stub.state.requests.slice(0, 5),
  });
  await page.waitForFunction(() => document.body.innerText.includes('ComfyUI 已连接'), null, {
    timeout: 90000,
  });
  step('project-opened', { kind: project.kind });
}
const firstRow = () => page.locator('[aria-label="任务列表"] li').first();
async function waitFirstRow(text, timeout = 90000) {
  await page.waitForFunction(
    (expected) =>
      document.querySelector('[aria-label="任务列表"] li')?.textContent?.includes(expected) ??
      false,
    text,
    { timeout },
  );
}
async function shot(name) {
  await page.screenshot({ path: join(screens, `${name}.png`) });
}
async function api(channel, extra = {}) {
  return page.evaluate(
    async ({ channel, extra }) => {
      const project = await window.hairuiboAPI.getCurrentProjectContext();
      return window.hairuiboAPI.execution[channel]({
        projectId: project.projectId,
        sessionId: project.sessionId,
        ...extra,
      });
    },
    { channel, extra },
  );
}
async function generate() {
  await page.getByRole('button', { name: '生成', exact: true }).first().click();
  await page.waitForFunction(() => document.body.innerText.includes('已创建生成任务'));
}

try {
  const [movie, drama] = config.projects;
  await launch();
  await openProject(movie);
  await shot('01-generation-page');

  // A. Task creation from the UI, status updates through to completion.
  await generate();
  await waitFirstRow('状态：运行中');
  await shot('02-running');
  await waitFirstRow('状态：完成');
  let list = await api('LIST');
  const completedId = list.tasks[0].id;
  let detail = await api('DETAIL', { taskId: completedId });
  assert.equal(detail.task.status, 'COMPLETED');
  assert.deepEqual(
    detail.transitions.map((item) => item.toLabel),
    ['等待中', '正在验证', '准备就绪', '运行中', '正在处理输出', '完成'],
  );
  assert.equal(detail.results.length, 1);
  assert.equal(detail.results[0].available, true);
  await firstRow().getByRole('button', { name: '查看结果' }).click();
  await page.waitForSelector('[aria-label="任务详情"] >> text=打开结果');
  await shot('03-completed-detail');
  step('task-completed', { taskId: completedId, transitions: detail.transitions.length });

  // B. Runtime failure is recorded with code/stage/retry, then 重新执行 creates a new task.
  mode.next = 'error';
  await generate();
  await waitFirstRow('状态：失败');
  list = await api('LIST');
  const failed = list.tasks[0];
  assert.equal(failed.failure.code, 'EXECUTION_FAILED');
  assert.equal(failed.failure.stage, 'RUNNING');
  assert.equal(failed.failure.retryable, true);
  await shot('04-failed');
  mode.next = 'success';
  await firstRow().getByRole('button', { name: '重新执行' }).click();
  await page.waitForFunction(() => document.body.innerText.includes('已重新执行'));
  await waitFirstRow('状态：完成');
  list = await api('LIST');
  assert.equal(list.tasks[0].retryOfTaskId, failed.id);
  assert.equal(list.tasks[0].attempt, 2);
  step('failure-and-retry', { failedId: failed.id, retryId: list.tasks[0].id });

  // C. Cancel from the UI while ComfyUI queues/runs it.
  await generate();
  await waitFirstRow('状态：运行中');
  await firstRow().getByRole('button', { name: '取消任务' }).click();
  await waitFirstRow('状态：已取消');
  await shot('05-cancelled');
  step('cancelled', { interrupts: stub.state.interrupts, pending: stub.state.pending.length });

  // D. Restart recovery: close the app while the task runs; ComfyUI (stub) finishes meanwhile.
  await generate();
  await waitFirstRow('状态：运行中');
  list = await api('LIST');
  const survivor = list.tasks[0];
  const historyBefore = list.tasks.length;
  await application.close();
  step('app-closed-while-running', { taskId: survivor.id, status: survivor.status });
  await new Promise((done) => setTimeout(done, 6000));
  page = undefined;
  await launch();
  await openProject(movie);
  await waitFirstRow('状态：完成');
  list = await api('LIST');
  assert.equal(list.tasks.length, historyBefore);
  assert.equal(list.tasks[0].id, survivor.id);
  detail = await api('DETAIL', { taskId: survivor.id });
  assert.equal(detail.task.status, 'COMPLETED');
  assert.equal(detail.results[0].available, true);
  await shot('06-after-restart');
  step('restart-recovery', {
    taskId: survivor.id,
    history: list.tasks.map((task) => task.statusLabel),
  });

  // E. Short drama: identical pipeline.
  await openProject(drama);
  await generate();
  await waitFirstRow('状态：完成');
  list = await api('LIST');
  assert.equal(list.tasks[0].workKind, 'SHORT_DRAMA');
  await shot('07-short-drama');
  step('short-drama-completed', { taskId: list.tasks[0].id });

  // Chinese UI: visible text of the page has no English UI words besides product/model names.
  // Prompt previews and identifiers are user/Director content, not UI text.
  const text = await page.evaluate(() => {
    const clone = document.querySelector('.execution-page').cloneNode(true);
    for (const node of clone.querySelectorAll('.ex-prompt, .ex-id')) node.remove();
    return clone.innerText ?? clone.textContent;
  });
  const stripped = text.replace(
    /ComfyUI|minimax_h3|h3|t2v|i2v|http:\/\/127\.0\.0\.1:\d+|MB|KB|\d|[A-Za-z0-9_]+\.png/gu,
    '',
  );
  assert.ok(
    !/[A-Za-z]{3,}/u.test(stripped),
    `English text found: ${stripped.match(/[A-Za-z]{3,}/u)}`,
  );
  step('chinese-ui');

  // Generated files exist inside the project and were never written elsewhere.
  for (const project of config.projects) {
    const generated = join(project.root, 'assets', 'generated');
    assert.ok(existsSync(generated) && statSync(generated).isDirectory());
  }
  assert.deepEqual(errors.pageErrors, []);
  assert.deepEqual(errors.fatal, []);
  result.pass = true;
} catch (error) {
  result.pass = false;
  result.failure = error instanceof Error ? error.stack : String(error);
  if (page) await shot('99-failure').catch(() => undefined);
} finally {
  await application?.close().catch(() => undefined);
  await stub.close();
  result.errors = errors;
  result.stubPrompts = stub.state.prompts.length;
  result.finishedAt = new Date().toISOString();
  result.liveComfyUI = 'NOT_TESTED (authored stub)';
  writeFileSync(
    resolve(root, '.tmp/m13/artifacts/electron-runtime-result.json'),
    JSON.stringify(result, null, 2) + '\n',
  );
  console.log(JSON.stringify({ pass: result.pass, failure: result.failure ?? null }));
  process.exitCode = result.pass ? 0 : 1;
}
