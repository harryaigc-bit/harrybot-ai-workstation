// M14: the user-facing workspace system is GONE — no selector, identity strip, genre or editability badge in the
// title bar, the 作品集 sidebar, the 数据库 sidebar or any other module — while the app still opens straight into
// a working workstation and the open project stays internal identity (ownership, permissions, database).
// Screenshots: .tmp/m14/screenshots/no-workspace-ui-<module>.png
// Usage (repository root, Electron ABI provisioned, after prepare-shell-runtime.mjs):
//   node scripts/m14/no-workspace-ui-smoke.mjs
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launchApp, readRuntimeConfig, root } from './launch-app.mjs';
import { assertNoWorkspaceUi, currentWork } from './open-work.mjs';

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
try {
  await page.setViewportSize({ width: 1440, height: 900 }).catch(() => undefined);
  await page.waitForSelector('#u1 a[data-mod]');
  await sleep(800);

  // internal identity is intact: a real project is open, with its permission state, and the database answers
  const work = await currentWork(page);
  assert.ok(work?.projectId && work.name, 'a project session is open (internal state)');
  assert.equal(work.readOnly, false);
  const works = await page.evaluate(async () => {
    const context = await window.hairuiboAPI.getCurrentProjectContext();
    return (await window.hairuiboAPI.listWorks({ projectId: context.projectId })).records.length;
  });
  assert.ok(works >= 0, 'the project database answers');
  step('internal-identity-intact', { projectOpen: true, readOnly: work.readOnly });

  // every module: no workspace UI, and the module itself is usable (not blocked)
  for (const [mod, label] of [
    ['prompts', '提示词'],
    ['writing', '写作台'],
    ['characters', '角色库'],
    ['portfolio', '作品集'],
    ['database', '数据库'],
    ['workflow', '工作流'],
    ['settings', '总设置'],
  ]) {
    await page.click(`#u1 a[data-mod="${mod}"]`);
    await page.waitForSelector(`#view-${mod}`, { state: 'visible' });
    await sleep(700);
    await assertNoWorkspaceUi(page, assert);
    assert.equal(
      await page.locator(`#view-${mod} [data-od-id$="-no-project"]`).count(),
      0,
      `${label} usable`,
    );
    await page.screenshot({ path: resolve(shots, `no-workspace-ui-${mod}.png`) });
    step('module-without-workspace-ui', { module: mod });
  }

  // 作品集 manages real works: its sidebar offers 作品 (works) navigation, nothing about workspaces
  await page.click('#u1 a[data-mod="portfolio"]');
  await sleep(500);
  const u2 = (await page.locator('#view-portfolio aside.u2').innerText()).replace(/\s+/g, ' ');
  assert.ok(u2.includes('作品'), u2);
  for (const word of ['工作区', '切换', '可编辑', '只读'])
    assert.ok(!u2.includes(word), `${word} in ${u2}`);
  step('portfolio-sidebar-works-only', { sidebar: u2.slice(0, 80) });

  report.errors = monitor.assertClean();
  step('runtime-errors', report.errors);
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL';
  report.failure = String(error?.stack ?? error);
  console.error(report.failure);
  await page
    .screenshot({ path: resolve(shots, 'no-workspace-ui-failure.png') })
    .catch(() => undefined);
  process.exitCode = 1;
} finally {
  writeFileSync(
    resolve(root, '.tmp/m14/artifacts/no-workspace-ui-report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  await application.close().catch(() => undefined);
  process.exit(process.exitCode ?? 0);
}
