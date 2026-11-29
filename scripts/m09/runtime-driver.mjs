import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { _electron } from 'playwright-core';
import { startRuntimeTransport } from './runtime-transport.mjs';
import { createRuntimeErrorMonitor, assertRendererSandbox } from './runtime-error-monitor.mjs';
import {
  ready,
  view,
  action,
  chooseSources,
  generate,
  adoptAndExecute,
  rejectRuntimeRequest,
} from './runtime-ui.mjs';

const config = JSON.parse(
  readFileSync(resolve('.tmp/m09/artifacts/a14-runtime-config.json'), 'utf8'),
);
const requireDesktop = createRequire(resolve('apps/desktop/package.json'));
const executablePath = requireDesktop('electron');
const transport = await startRuntimeTransport(config);
let application;
let page;
let mainDiagnostics = '';
const runtimeErrors = createRuntimeErrorMonitor();
const steps = [];
const step = (name) => {
  steps.push(name);
  console.log(JSON.stringify({ step: name }));
};
const launch = async () => {
  application = await _electron.launch({
    executablePath,
    args: [resolve('scripts/m09/electron-bootstrap.cjs')],
    env: {
      ...process.env,
      HAIRUIBO_ELECTRON_DEV_SERVER_URL: '',
      M09_SMOKE_USER_DATA: config.userData,
    },
  });
  runtimeErrors.watch(application);
  application.process().stderr.on('data', (chunk) => {
    mainDiagnostics += chunk.toString();
    console.log(`[electron] ${chunk.toString().trim()}`);
  });
  page = await application.firstWindow();
  await page.waitForSelector('h1');
  assert.equal(await page.locator('h1').textContent(), 'Hairuibo AI Workstation');
  assert.equal(page.url().startsWith('file://'), true);
  await assertRendererSandbox(page);
  await page.getByRole('button', { name: '提示词工作区', exact: true }).click();
  await page.getByLabel('项目', { exact: true }).selectOption(config.project.id);
  await page.getByLabel('规划模型', { exact: true }).waitFor();
  await ready(page);
};
const failedRequest = (method, extra) => rejectRuntimeRequest(page, method, extra);

try {
  await launch();
  step('production Electron opens the seeded project and loads the real typed workspace');
  const initial = await view(page);
  assert.equal(initial.state.configuration.creativeProfile, undefined);
  assert.equal(initial.revision, 0);
  await chooseSources(page, config, false);
  const legacyNatural = await generate(
    page,
    undefined,
    'NATURAL_LANGUAGE',
    config.execution.minimax_h3,
    config,
  );
  assert.equal(legacyNatural.state.director.planning.creativeStrategy, undefined);
  await adoptAndExecute(page);
  await action(page, '保存工作区');
  step(
    'legacy natural-language PRIMARY and neutral planning compile adopt execute and save through production UI',
  );
  await chooseSources(page, config, true);
  const movie = await generate(page, 'MOVIE', 'SCRIPT', config.execution.minimax_h3, config);
  assert.ok(movie.state.context.script.directorSource.scenes[0].actions.length);
  await adoptAndExecute(page);
  await action(page, '保存工作区');
  step('MOVIE Script and real PNG reach H3 i2v Version and execution package');
  const editedText =
    (await page.getByLabel('最终提示词', { exact: true }).inputValue()) +
    '\n人工保留：等候动作结束再切换。';
  await page.getByLabel('最终提示词', { exact: true }).fill(editedText);
  await action(page, '保存人工编辑为新版本');
  const edited = (await view(page)).state.history.core.versions.at(-1);
  assert.equal(edited.legacyVersion.creation.userEdited, true);
  assert.equal(edited.prompt, editedText);
  await action(page, '采用当前版本');
  await action(page, '保存工作区');
  step('manual edit appends a protected Version and becomes adopted without new planning');
  const calls = transport.requests.length;
  await page.getByLabel('目标模型', { exact: true }).selectOption('seedance_2_0');
  assert.equal(await page.getByLabel('模型版本', { exact: true }).inputValue(), '2.0');
  await page
    .getByLabel('执行能力来源', { exact: true })
    .selectOption(config.execution.seedance_2_0);
  await action(page, '从导演结果重新编译');
  const seedanceFirst = (await view(page)).state.history.core.versions.at(-1);
  await action(page, '从导演结果重新编译');
  const seedanceSecond = (await view(page)).state.history.core.versions.at(-1);
  assert.equal(seedanceFirst.version, 1);
  assert.equal(seedanceSecond.version, 2);
  assert.equal(transport.requests.length, calls);
  assert.deepEqual((await view(page)).state.director, movie.state.director);
  const historyButtons = page
    .locator('.prompt-history > div')
    .filter({ hasText: 'seedance_2_0' })
    .getByRole('button');
  await historyButtons.filter({ hasText: /^V1/ }).click();
  await action(page, '采用当前版本');
  assert.equal(
    await historyButtons.filter({ hasText: /^V1/ }).getAttribute('aria-pressed'),
    'true',
    'Adopting an older Version must keep that Version selected',
  );
  const adopted = await view(page);
  assert.ok(
    adopted.state.history.core.descriptors.some(
      (entry) => entry.activeVersionId === seedanceFirst.id,
    ),
  );
  await adoptAndExecute(page);
  await action(page, '保存工作区');
  step(
    'non-H3 recompilation keeps facts and Director fixed with no model calls; active switches to older Version',
  );
  await page.getByLabel('模型版本', { exact: true }).fill('unknown-runtime-version');
  assert.equal(await page.getByRole('button', { name: '生成', exact: true }).isDisabled(), true);
  assert.ok(
    (await page.locator('.warning').allTextContents()).some((text) =>
      text.includes('所选版本未注册'),
    ),
  );
  await page.getByLabel('模型版本', { exact: true }).fill('2.0');
  await page.getByLabel('输出格式', { exact: true }).selectOption('official_compatible');
  await action(page, '从导演结果重新编译');
  assert.equal(transport.requests.length, calls);
  const outputVersion = (await view(page)).state.history.core.versions.at(-1);
  assert.equal(outputVersion.legacyVersion.target.outputMode, 'official_compatible');
  assert.notEqual(outputVersion.legacyVersion.variantKey, seedanceSecond.legacyVersion.variantKey);
  await action(page, '采用当前版本');
  await action(page, '保存工作区');
  step(
    'modelVersion mismatch is disabled with a reason; outputMode creates an independent Variant',
  );
  const short = await generate(page, 'SHORT_DRAMA', 'SCRIPT', config.execution.minimax_h3, config);
  assert.equal(short.state.context.sourceFingerprint, movie.state.context.sourceFingerprint);
  assert.deepEqual(short.state.context.assetContext, movie.state.context.assetContext);
  assert.notDeepEqual(
    short.state.director.generationPlanning[0].directorDecision,
    movie.state.director.generationPlanning[0].directorDecision,
  );
  assert.ok(short.state.history.core.versions.find((version) => version.id === edited.id).stale);
  assert.equal(
    short.state.history.core.versions.find((version) => version.id === edited.id).prompt,
    editedText,
  );
  await adoptAndExecute(page);
  await action(page, '保存工作区');
  step(
    'same Script and asset facts reach SHORT_DRAMA Core strategy; stale edited history is preserved',
  );
  await generate(page, undefined, 'SCRIPT', config.execution.minimax_h3, config);
  await adoptAndExecute(page);
  await action(page, '检查来源变化');
  await action(page, '保存工作区');
  const saved = await view(page);
  assert.ok(saved.revision > 1);
  assert.equal(saved.state.configuration.creativeProfile, undefined);
  const crossProject = await failedRequest('LOAD', { projectId: config.other.id });
  const malformed = await failedRequest('LOAD', { requestId: 'not-a-uuid' });
  assert.equal(crossProject.rejected, true);
  assert.equal(malformed.rejected, true);
  assert.ok(!crossProject.message.includes(config.root));
  assert.ok(!malformed.message.includes('SELECT'));
  const disabled = await page
    .getByLabel('执行能力来源', { exact: true })
    .locator(`option[value="${config.unknownModelId}"]`)
    .evaluate((option) => option.disabled);
  assert.equal(disabled, true);
  await page.screenshot({
    path: resolve('.tmp/m09/artifacts/a14-electron-before-restart.png'),
    fullPage: true,
    animations: 'disabled',
    timeout: 60000,
  });
  step(
    'legacy Script omission save and sanitized cross-project/invalid-ID and unknown-capability rejection',
  );
  const requestsBeforeRestart = transport.requests.length;
  await application.close();
  application = null;
  await launch();
  const restored = await view(page);
  assert.equal(restored.revision, saved.revision);
  assert.deepEqual(restored.state, JSON.parse(JSON.stringify(saved.state)));
  assert.equal(transport.requests.length, requestsBeforeRestart);
  assert.equal(await page.getByLabel('创作类型', { exact: true }).inputValue(), '');
  assert.ok(
    (await page.locator('.prompt-history').getByRole('button').count()) >=
      saved.state.history.core.versions.length,
  );
  await page.screenshot({
    path: resolve('.tmp/m09/artifacts/a14-electron-restored.png'),
    fullPage: true,
    animations: 'disabled',
    timeout: 60000,
  });
  step(
    'actual application exit restart and native persisted workspace restore preserve complete history and packages',
  );
  await page.evaluate(async () => window.hairuiboAPI.closeProject());
  const closed = await failedRequest('SAVE', {
    projectId: config.project.id,
    sessionId: 'closed-runtime-session',
  });
  assert.equal(closed.rejected, true);
  await page.evaluate(
    async (project) =>
      window.hairuiboAPI.openProject({
        projectId: project.id,
        projectRoot: project.root,
        readOnly: true,
      }),
    config.project,
  );
  await action(page, '恢复工作区');
  assert.equal(
    await page.getByRole('button', { name: '保存工作区', exact: true }).isDisabled(),
    true,
  );
  const readOnly = await failedRequest('SAVE', { revision: restored.revision });
  assert.equal(readOnly.rejected, true);
  await page.waitForTimeout(100);
  assert.match(mainDiagnostics, /HAIRUIBO_PRM_E_0008/);
  step('closed-session and real read-only Project reject mutations through production preload');
  writeFileSync(
    resolve('.tmp/m09/artifacts/a14-electron-runtime-proof.json'),
    JSON.stringify(
      {
        pass: true,
        ...runtimeErrors.assertClean(),
        steps,
        projectId: config.project.id,
        revision: saved.revision,
        variants: saved.state.history.core.descriptors.length,
        versions: saved.state.history.core.versions.map((version) => ({
          id: version.id,
          model: version.modelId,
          number: version.version,
          stale: version.stale,
          edited: version.legacyVersion.creation.userEdited,
        })),
        executionPackages: saved.state.executionPackages.map((pkg) => ({
          id: pkg.id,
          model: pkg.targetModel,
          capabilitySource: pkg.capabilitySource,
        })),
        transportRequests: transport.requests,
        externalProviderExecution: 'NOT_EXECUTED_CREDENTIALS_UNAVAILABLE',
        productionFileUrl: true,
        isolatedUserData: config.userData,
        restartRestoreEqual: true,
        restartComparison: 'complete persisted JSON contract',
        crossProjectRejected: true,
        malformedRejected: true,
        readOnlyRejected: true,
        closedRejected: true,
      },
      null,
      2,
    ),
  );
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(-12000));
    await page
      .screenshot({ path: resolve('.tmp/m09/artifacts/a14-electron-failure.png'), fullPage: true })
      .catch(() => {});
  }
  console.error(error);
  process.exitCode = 1;
} finally {
  if (application) await application.close();
  await transport.close();
  runtimeErrors.assertClean();
}
