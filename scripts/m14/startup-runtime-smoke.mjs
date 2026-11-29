// M14 startup-correction Electron smoke: the BUILT app opens straight into the last workspace.
// Real Main / Preload / renderer, real project SQLite, real registry; several launches in a row on
// the same isolated user data: first launch, direct entry, module / work / tab restoration after a
// restart, read-only reopening, a workspace that went missing (recovery, no data touched), legacy
// projects, and the absence of any project-selection UI. No project step is clicked to enter.
// Usage (repository root, Electron ABI provisioned, after prepare-shell-runtime.mjs):
//   node scripts/m14/startup-runtime-smoke.mjs
import { assertNoWorkspaceUi, currentWork, openWork, workDescription } from './open-work.mjs';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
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
const [movie, shortDrama] = config.projects;

let session = null;
const launch = async (userData) => {
  session = await launchApp({ ...config, userData });
  await session.page.waitForSelector('#u1 a[data-mod]');
  await sleep(600);
  return session;
};
const quit = async () => {
  const counts = session.monitor.assertClean();
  await session.application.close();
  return counts;
};
const noSelectionUi = async (page) => {
  assert.equal(await page.locator('.dialog, .backdrop, .projmenu').count(), 0);
  const text = await page.locator('body').textContent();
  for (const label of ['新建项目', '打开项目']) assert.ok(!text.includes(label), label);
};
const activeModule = (page) => page.locator('#u1 [aria-current="page"]').getAttribute('data-mod');

try {
  // ---- 1. First launch: an empty application data folder gets exactly one default workspace
  const fresh = mkdtempSync(join(root, '.tmp/m14/electron-runtime/first-launch-'));
  const freshData = join(fresh, 'user-data');
  mkdirSync(freshData, { recursive: true });
  let { page } = await launch(freshData);
  let button = await workDescription(page);
  assert.ok(button.includes('我的工作区') && button.includes('可编辑'), button);
  assert.equal(await activeModule(page), 'prompts', 'the visible starting module is 提示词');
  assert.equal(await page.locator('[data-od-id="prompts-no-project"]').count(), 0);
  await assertNoWorkspaceUi(page, assert);
  await noSelectionUi(page);
  const listed = await page.evaluate(() => window.hairuiboAPI.listProjects({ limit: 50 }));
  assert.equal(listed.projects.length, 1);
  assert.equal(listed.projects[0].name, '我的工作区');
  assert.ok(!JSON.stringify(listed).includes(':\\'), 'no filesystem path reaches the renderer');
  const workspaces = join(freshData, 'workspaces');
  assert.equal(readdirSync(workspaces).length, 1, 'inside the application data folder');
  await page.screenshot({ path: resolve(shots, 'startup-first-launch.png') });
  step('first-launch', { button, folder: readdirSync(workspaces)[0].slice(0, 20) });
  await quit();

  // ---- 2. Second launch of the same data: restored, still exactly one workspace
  ({ page } = await launch(freshData));
  button = await workDescription(page);
  assert.ok(button.includes('我的工作区'));
  assert.equal(
    (await page.evaluate(() => window.hairuiboAPI.listProjects({ limit: 50 }))).projects.length,
    1,
  );
  assert.equal(readdirSync(workspaces).length, 1, 'no duplicate default workspace');
  step('second-launch-no-duplicate');
  await quit();

  // ---- 3. Existing user data: the most recent project opens by itself
  ({ page } = await launch(config.userData));
  button = await workDescription(page);
  assert.ok(button.includes(shortDrama.name), `most recent project: ${button}`);
  assert.equal(await activeModule(page), 'prompts');
  await noSelectionUi(page);
  await assertNoWorkspaceUi(page, assert); // also with several registered projects: no selector
  step('direct-entry-existing-data', { button });

  // another registered project is reached through the project IPC (there is no selector in the UI)
  await openWork(page, movie.id);
  assert.ok((await workDescription(page)).includes(movie.name));
  step('legacy-switch');

  // ---- 4. Work and context: two works, the second selected on its outline tab, module 写作台
  await page.click('#u1 a[data-mod="writing"]');
  await page.waitForSelector('#view-writing [data-od-id="add-work"]');
  for (const title of ['第一部作品', '第二部作品']) {
    await page.click('#view-writing [data-od-id="add-work"]');
    await page.fill('#text-prompt-input', title);
    await page.click('.dialog .foot .btn-primary');
    await page.waitForSelector(`#view-writing .whead h1:has-text("${title}")`);
    if (await page.locator('#view-writing .catbox [data-cat="MOVIE"]').count()) {
      await page.click('#view-writing [data-cat="MOVIE"]');
      await page.click('.dialog .foot .btn-primary');
      await page.waitForSelector('#view-writing .catbox:has-text("已锁定")');
    }
  }
  await page.click('#view-writing .tab[data-v="outline"]');
  await sleep(500);
  step('context-prepared');
  await quit();

  // ---- 5. Restart: the same project, module, work and tab, with the data
  ({ page } = await launch(config.userData));
  assert.ok((await workDescription(page)).includes(movie.name));
  assert.equal(await activeModule(page), 'writing', 'the last module is restored');
  await page.waitForSelector('#view-writing .whead h1:has-text("第二部作品")');
  await page.waitForSelector('#view-writing .tab[aria-selected="true"]:has-text("大纲")');
  const works = await page.evaluate(async () => {
    const context = await window.hairuiboAPI.getCurrentProjectContext();
    return window.hairuiboAPI.listWorks({ projectId: context.projectId });
  });
  assert.deepEqual(
    works.records.map((record) => record.title).sort(),
    ['第一部作品', '第二部作品'],
    'previously created content is still there',
  );
  await noSelectionUi(page);
  await page.screenshot({ path: resolve(shots, 'startup-restored.png') });
  step('restart-restores-module-work-tab', { works: works.records.length });

  // ---- 6. Read-only: reopen the workspace read-only, restart, still read-only
  await openWork(page, movie.id, { readOnly: true });
  assert.ok((await workDescription(page)).includes('只读'));
  await quit();
  ({ page } = await launch(config.userData));
  button = await workDescription(page);
  assert.ok(
    button.includes(movie.name) && button.includes('只读'),
    `read-only restored: ${button}`,
  );
  await page.click('#u1 a[data-mod="writing"]');
  await page.waitForSelector('#view-writing [data-od-id="add-work"]');
  assert.equal(await page.locator('#view-writing [data-od-id="add-work"]').isDisabled(), true);
  step('read-only-restored', { button });
  await quit();

  // ---- 7. The last work went missing: the workstation still opens (the next work), says which one failed and why
  const moved = `${movie.root}-moved`;
  renameSync(movie.root, moved);
  try {
    ({ page } = await launch(config.userData));
    // the missing work is never claimed as open: the next available work is open and the shell is complete
    const opened = await workDescription(page);
    assert.ok(opened.includes(shortDrama.name), `the next work opened: ${opened}`);
    assert.ok(!opened.includes(movie.name), 'the missing work is not shown as open');
    assert.equal(await page.locator('[data-od-id="prompts-no-project"]').count(), 0);
    const notice = await page.evaluate(() => document.body.innerText);
    assert.ok(
      notice.includes('上次使用的数据无法打开：项目文件夹不存在或已被移动'),
      notice.slice(0, 200),
    );
    assert.ok(notice.includes('原数据没有被改动'), notice.slice(0, 200));
    await assertNoWorkspaceUi(page, assert);
    await page.click('#u1 a[data-mod="portfolio"]');
    await assertNoWorkspaceUi(page, assert);
    const afterList = await page.evaluate(() => window.hairuiboAPI.listProjects({ limit: 50 }));
    assert.equal(afterList.projects.length, 2, 'no project was added or removed');
    assert.ok(
      existsSync(moved) && !existsSync(movie.root),
      'the folder was neither deleted nor recreated',
    );
    await page.screenshot({ path: resolve(shots, 'startup-fallback-notice.png') });
    step('missing-last-work-falls-back-with-notice', {
      toast: notice.slice(notice.indexOf('上次使用'), notice.indexOf('上次使用') + 70),
    });
    await quit();

    // ---- 7b. No work can be opened at all: the shell, 数据库 and the FACS editor stay usable, the reason is stated
    const movedDrama = `${shortDrama.root}-moved`;
    renameSync(shortDrama.root, movedDrama);
    try {
      ({ page } = await launch(config.userData));
      const state = await page.locator('[data-od-id="prompts-no-project"]').textContent();
      assert.ok(state.includes('上次使用的') && state.includes('无法打开'), state);
      assert.ok(state.includes('项目文件夹不存在或已被移动'), state);
      assert.ok(state.includes('你的数据没有被改动'), state);
      assert.equal(await currentWork(page), null, 'nothing is claimed as open');
      await assertNoWorkspaceUi(page, assert);
      await page.screenshot({ path: resolve(shots, 'startup-recovery.png') });
      // the application-wide setting and the project-free libraries / FACS editor are still reachable
      await page.click('#u1 a[data-mod="settings"]');
      await page.waitForSelector('#s-pf [data-v="bottom"]');
      await page.click('#u1 a[data-mod="database"]');
      await page.waitForSelector('#view-database .u2 .nav-row');
      if (!(await page.locator('#view-database .u2 [data-od-id="facs-3d"]').count()))
        await page.locator('#view-database .u2 .nav-row', { hasText: '表情库' }).first().click();
      await page.locator('#view-database .u2 [data-od-id="facs-3d"]').click();
      await page.waitForSelector('#view-database [data-testid="authoring-workspace"]');
      // the real head loads inside the editor (without any project) before the next step touches anything
      await page.waitForSelector('#view-database .head-preview-viewport[data-status="loaded"]', {
        timeout: 90000,
      });
      step('no-work-opens-shell-and-facs-usable');
      // and another existing work can still be chosen once its folder is back
      renameSync(movedDrama, shortDrama.root);
      await openWork(page, shortDrama.id);
      assert.ok((await workDescription(page)).includes(shortDrama.name));
      step('missing-workspace-recovery', { reason: state.slice(0, 70) });
      await quit();
    } finally {
      if (existsSync(movedDrama)) renameSync(movedDrama, shortDrama.root);
    }
  } finally {
    renameSync(moved, movie.root);
  }

  // ---- 8. Historical data is intact: the moved-back project opens with its works
  ({ page } = await launch(config.userData));
  await page.evaluate(() => window.hairuiboAPI.closeProject());
  await page.evaluate(
    (project) =>
      window.hairuiboAPI.openProject({ projectId: project.id, projectRoot: project.root }),
    movie,
  );
  const kept = await page.evaluate(async () => {
    const context = await window.hairuiboAPI.getCurrentProjectContext();
    return window.hairuiboAPI.listWorks({ projectId: context.projectId });
  });
  assert.equal(kept.records.length, 2);
  step('historical-data-preserved', { works: kept.records.length });

  report.errors = await quit();
  step('runtime-errors', report.errors);
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL';
  report.failure = String(error?.stack ?? error);
  console.error(report.failure);
  await session?.page
    .screenshot({ path: resolve(shots, 'startup-failure.png') })
    .catch(() => undefined);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  writeFileSync(
    resolve(root, '.tmp/m14/artifacts/startup-runtime-report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  await session?.application.close().catch(() => undefined);
  process.exit(process.exitCode ?? 0);
}
