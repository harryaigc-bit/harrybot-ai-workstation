import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { _electron } from 'playwright-core';
import { startRuntimeTransport } from '../m09/runtime-transport.mjs';
import { createRuntimeErrorMonitor, assertRendererSandbox } from '../m09/runtime-error-monitor.mjs';
import { action, ready, chooseSources, generate, view as promptView } from '../m09/runtime-ui.mjs';
import {
  portfolioView,
  workspaceView,
  portfolioReady,
  createWork,
  bindFromPromptPage,
} from './runtime-portfolio-ui.mjs';
import { seedDecodedVideo } from './runtime-media.mjs';
import { produceSegment } from './runtime-production.mjs';
import { exerciseTimeline } from './runtime-timeline.mjs';
import { exerciseManualRestore } from './runtime-restoration.mjs';
import { exerciseSecurity } from './runtime-security.mjs';
const config = JSON.parse(
  readFileSync(resolve('.tmp/m10/artifacts/a13-runtime-config.json'), 'utf8'),
);
const req = createRequire(resolve('apps/desktop/package.json'));
const transport = await startRuntimeTransport(config),
  errors = createRuntimeErrorMonitor(),
  steps = [],
  productions = [];
let application, page;
const step = (name) => {
  steps.push(name);
  console.log(JSON.stringify({ step: name }));
};
async function launch() {
  application = await _electron.launch({
    executablePath: req('electron'),
    args: [resolve('scripts/m10/electron-bootstrap.cjs')],
    env: {
      ...process.env,
      HAIRUIBO_ELECTRON_DEV_SERVER_URL: '',
      M10_SMOKE_USER_DATA: config.userData,
    },
  });
  errors.watch(application);
  application
    .process()
    .stderr.on('data', (chunk) => console.log(`[electron] ${chunk.toString().trim()}`));
  page = await application.firstWindow();
  await page.waitForSelector('h1');
  await assertRendererSandbox(page);
  page.on('dialog', (dialog) => dialog.accept());
  assert.ok(page.url().startsWith('file://'));
}
async function openPrompt() {
  await page.getByRole('button', { name: '提示词工作区', exact: true }).click();
  const current = await page.evaluate(async () => window.hairuiboAPI.getCurrentProjectContext());
  if (current?.projectId !== config.project.id)
    await page.getByLabel('项目', { exact: true }).selectOption(config.project.id);
  await page.getByLabel('规划模型', { exact: true }).waitFor();
  await ready(page);
}
try {
  await launch();
  const media = await seedDecodedVideo(application, page, config);
  config.video = media;
  step(
    'production Electron records decoded browser WebM and existing public Asset owner registers an exact local Version',
  );
  await openPrompt();
  for (const [kind, model, duration] of [
    ['MOVIE', 'minimax_h3', 600],
    ['SHORT_DRAMA', 'seedance_2_0', 1200],
  ]) {
    const title = kind === 'MOVIE' ? 'M10 Movie Runtime' : 'M10 Drama Runtime',
      division = kind === 'MOVIE' ? '第一幕 · 等待' : '第一集 · 消息';
    const initial = await createWork(page, kind, title, division, duration);
    const segment = await exerciseTimeline(page, initial);
    await openPrompt();
    await chooseSources(page, config, true);
    await generate(page, kind, 'SCRIPT', config.execution.minimax_h3, config);
    await action(page, '保存工作区');
    if (kind === 'MOVIE') {
      const manual = `${await page.getByLabel('最终提示词', { exact: true }).inputValue()}\n人工保留：完成等候动作后再切换。`;
      await page.getByLabel('最终提示词', { exact: true }).fill(manual);
      await action(page, '保存人工编辑为新版本');
      await action(page, '保存工作区');
      assert.equal(
        (await promptView(page)).state.history.core.versions.at(-1).legacyVersion.creation
          .userEdited,
        true,
      );
    }
    const version = (await promptView(page)).state.history.core.versions.at(-1);
    await bindFromPromptPage(page, title, division, version.id);
    productions.push(await produceSegment(page, config, segment, model, media));
    step(
      `${kind} real hierarchy ${duration}s, Prompt exact binding, Character, Director Shot, capability generations, package, adopted decoded video`,
    );
  }
  const manualRestore = await exerciseManualRestore(page, config);
  for (const size of [
    { width: 1366, height: 768 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ]) {
    await application.evaluate(
      ({ BrowserWindow }, size) =>
        BrowserWindow.getAllWindows()[0].setSize(size.width, size.height),
      size,
    );
    await page.waitForTimeout(100);
    const layout = await page.evaluate(() => ({
      body: document.documentElement.scrollWidth <= innerWidth,
      panelWidths: [...document.querySelectorAll('.pf-three-panels > section')].map(
        (item) => item.getBoundingClientRect().width,
      ),
      video: document.querySelector('.pf-video-preview').getBoundingClientRect().width,
      scroll: getComputedStyle(document.querySelector('.pf-u3')).overflowY,
    }));
    assert.ok(layout.body);
    assert.equal(layout.scroll, 'auto');
    assert.ok(layout.video <= 400.1);
    assert.ok(layout.panelWidths[1] > layout.panelWidths[0]);
    await page.screenshot({
      path: resolve(`.tmp/m10/artifacts/a13-${size.width}x${size.height}.png`),
      animations: 'disabled',
    });
  }
  const saved = await portfolioView(page),
    workspace = await workspaceView(page),
    prompt = await promptView(page);
  await page.getByRole('button', { name: 'Database Entries', exact: true }).click();
  await page.getByRole('button', { name: '作品集', exact: true }).click();
  await portfolioReady(page);
  assert.deepEqual((await portfolioView(page)).production, saved.production);
  assert.equal(
    (await workspaceView(page)).state.selectedSegmentId,
    workspace.state.selectedSegmentId,
  );
  const calls = transport.requests.length;
  await application.close();
  application = null;
  await launch();
  await openPrompt();
  assert.deepEqual((await promptView(page)).state, JSON.parse(JSON.stringify(prompt.state)));
  await page.getByRole('button', { name: '作品集', exact: true }).click();
  await portfolioReady(page);
  assert.deepEqual((await portfolioView(page)).production, saved.production);
  assert.deepEqual((await workspaceView(page)).state, workspace.state);
  assert.equal(transport.requests.length, calls);
  step(
    'three actual window layouts, U1 leave-return and complete Electron exit/restart restore business and Workspace without new planning',
  );
  const security = await exerciseSecurity(page, config);
  await application.close();
  application = null;
  const proof = {
    pass: true,
    ...errors.assertClean(),
    steps,
    productions,
    manualRestore,
    security,
    projectId: config.project.id,
    business: saved.production,
    workspace,
    canonicalPrompt: prompt.state,
    video: media,
    transportRequests: transport.requests.length,
    liveProviderExecution: config.liveProviderExecution,
  };
  writeFileSync(
    resolve('.tmp/m10/artifacts/a13-electron-runtime-proof.json'),
    JSON.stringify(proof, null, 2),
  );
  writeFileSync(
    resolve('.tmp/m10/artifacts/a13-runtime-config.json'),
    JSON.stringify(config, null, 2),
  );
  console.log(JSON.stringify({ pass: true, ...errors.assertClean(), productions }));
} catch (error) {
  if (page) {
    await page
      .screenshot({ path: resolve('.tmp/m10/artifacts/a13-failure.png'), fullPage: true })
      .catch(() => {});
    writeFileSync(
      resolve('.tmp/m10/artifacts/a13-failure.txt'),
      `${error.stack}\n${await page
        .locator('body')
        .innerText()
        .catch(() => '')}`,
    );
  }
  throw error;
} finally {
  if (application) await application.close();
  await transport.close();
}
