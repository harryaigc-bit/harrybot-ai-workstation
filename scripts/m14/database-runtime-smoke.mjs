// M14 数据库 Electron runtime smoke: the BUILT app (real Main / Preload / sandboxed Renderer, real
// Global and Project SQLite with the production migrations) drives the 数据库 page against the real
// Library Catalog and the real Global → Project binding / explicit sync.
// Usage (repository root, Electron ABI provisioned, after prepare-shell-runtime.mjs):
//   node scripts/m14/database-runtime-smoke.mjs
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
const view = '#view-database';
const api = (method, request) =>
  page.evaluate(([name, body]) => window.hairuiboAPI[name](body), [method, request]);
const rejection = (method, request) =>
  page.evaluate(
    async ([name, body]) => {
      try {
        await window.hairuiboAPI[name](body);
        return null;
      } catch (error) {
        return String(error?.message ?? error);
      }
    },
    [method, request],
  );
const row = (text) => page.locator(`${view} .u2 .nav-row`, { hasText: text }).first();
const crumbs = () =>
  page.evaluate(
    (selector) =>
      [...document.querySelectorAll(`${selector} .crumbs b, ${selector} .crumbs button`)].map(
        (el) => el.textContent,
      ),
    view,
  );
const openDatabase = async () => {
  await page.waitForSelector('#u1 a[data-mod]');
  await page.click('#u1 a[data-mod="database"]');
  await page.waitForSelector(`${view} .u2 .nav-row`);
};
const submitDialog = async () => {
  await page.click('.dialog .foot .btn-primary');
  await sleep(500);
};

try {
  step('app-launched');
  const shortDrama = config.projects[1];
  await page.evaluate(
    (project) =>
      window.hairuiboAPI.openProject({ projectId: project.id, projectRoot: project.root }),
    shortDrama,
  );
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  const projectId = shortDrama.id;
  await openDatabase();

  // ---- home: the ten libraries in the approved order, with the real counts
  const names = await page.evaluate(
    (selector) =>
      [...document.querySelectorAll(`${selector} .u2 .nav-row .grow`)].map((el) => el.textContent),
    view,
  );
  assert.deepEqual(names, [
    '动作库',
    '表情库',
    '场景库',
    '镜头库',
    '光影库',
    '服装库',
    '道具库',
    '声音库',
    '俗语库',
    '对话库',
  ]);
  const overview = (await api('getLibraryOverview', {})).libraries;
  assert.equal(overview.length, 10);
  assert.equal(await page.locator(`${view} .dcard`).count(), 10);
  assert.equal(await page.locator(`${view} [data-act="imp"]:disabled`).count(), 1);
  assert.equal(await page.locator(`${view} [data-act="exp"]:disabled`).count(), 1);
  await page.screenshot({ path: resolve(shots, 'database-home.png') });
  step('home', { counts: Object.fromEntries(overview.map((item) => [item.key, item.entryCount])) });

  // ---- a library with system categories: 镜头库 (the approved first level)
  await row('镜头库').click();
  const shotTree = (await api('getLibraryCategoryTree', { libraryKey: 'SHOT' })).categories;
  const shotRows = await page.evaluate(
    (selector) =>
      [...document.querySelectorAll(`${selector} .u2 .nav-row .grow`)].map((el) => el.textContent),
    view,
  );
  for (const category of shotTree) assert.ok(shotRows.includes(category.name), category.name);
  step('shot-categories', { categories: shotTree.map((item) => item.name) });

  // ---- authoring in a generic library: create, edit, autosave, read back from the engine
  const firstCategory = shotTree[0];
  if (firstCategory) await row(firstCategory.name).click();
  await page.click(`${view} [data-od-id="add-entry"]`);
  await page.fill('.dialog #text-prompt-input', '过肩镜头');
  await submitDialog();
  await page.waitForSelector(`${view} [data-od-id="library-entry-editor"]`);
  await page.fill(`${view} [data-bind="db-definition"]`, '越过前景人物肩部拍摄对手');
  await page.fill(`${view} [data-bind="db-relatedShotSizes"]`, '中景\n近景');
  await page.click(`${view} .dsec, ${view} h1`).catch(() => undefined);
  await page.click(`${view} h1`);
  await page.waitForFunction(
    (selector) =>
      document.querySelector(`${selector} [data-od-id="library-entry-editor"] .save-state`)
        ?.textContent === '已自动保存',
    view,
  );
  await sleep(500);
  const mine = (await api('listLibraryEntries', { libraryKey: 'SHOT', limit: 200 })).entries.find(
    (entry) => entry.name === '过肩镜头',
  );
  assert.ok(mine, 'the new entry exists');
  const stored = await api('getLibraryEntry', { entryId: mine.id });
  assert.equal(stored.sourceIdentity, 'USER_CREATED');
  assert.equal(stored.fields.definition, '越过前景人物肩部拍摄对手');
  assert.deepEqual(stored.fields.relatedShotSizes, ['中景', '近景']);
  step('generic-entry-saved', { fields: Object.keys(stored.fields) });

  // ---- an over-long value is refused by the engine in Chinese and reported on the save indicator
  await page.fill(`${view} [data-bind="db-definition"]`, '长'.repeat(2001));
  await page.click(`${view} h1`);
  await page.waitForFunction(
    (selector) =>
      document.querySelector(`${selector} [data-od-id="library-entry-editor"] .save-state`)
        ?.textContent === '保存失败，请重试',
    view,
  );
  assert.equal(
    (await api('getLibraryEntry', { entryId: mine.id })).fields.definition,
    '越过前景人物肩部拍摄对手',
  );
  await page.fill(`${view} [data-bind="db-definition"]`, '越过前景人物肩部拍摄对手');
  await page.click(`${view} h1`);
  step('invalid-value-refused');

  // ---- 通用库 + 项目事实: create a costume, use it in the project, change it, compare and sync
  await page.click(`${view} .crumbs button:has-text("数据库")`);
  await row('服装库').click();
  await page.click(`${view} [data-od-id="group-global"]`);
  await page.click(`${view} [data-od-id="add-entry"]`);
  await page.fill('.dialog #text-prompt-input', '旧毛衣');
  await submitDialog();
  await page.waitForSelector(`${view} [data-od-id="library-entry-editor"]`);
  await page.fill(`${view} [data-bind="db-promptDescription"]`, '洗旧的深灰色羊毛毛衣');
  await page.fill(`${view} [data-bind="db-parts"]`, '毛衣 | 深灰\n围巾');
  await page.click(`${view} h1`);
  await sleep(1500);
  const costume = (
    await api('listLibraryEntries', { libraryKey: 'COSTUME', limit: 200 })
  ).entries.find((entry) => entry.name === '旧毛衣');
  assert.ok(costume);
  const costumeStored = await api('getLibraryEntry', { entryId: costume.id });
  assert.deepEqual(costumeStored.fields.parts, [{ name: '毛衣', note: '深灰' }, { name: '围巾' }]);

  await page.click(`${view} [data-act="use"]`);
  await page.waitForSelector('.dialog');
  assert.ok((await page.locator('.dialog').textContent()).includes('不会自动覆盖'));
  await page.click('.dialog .foot .btn-primary');
  await sleep(700);
  const bindings = await api('workScopeListBindings', { scopeType: 'PROJECT', scopeId: projectId });
  assert.equal(bindings.records.length, 1);
  step('used-in-project', { status: bindings.records[0].status });

  await page.click(`${view} .crumbs button:has-text("服装库")`);
  await page.click(`${view} [data-od-id="group-project"]`);
  await page.waitForSelector(`${view} .u2 .nav-row:has-text("旧毛衣")`);
  await row('旧毛衣').click();
  await page.waitForSelector(`${view} [data-od-id="project-fact"] .prov`);
  assert.ok((await page.locator(`${view} .prov`).textContent()).includes('来自通用库'));
  assert.ok(
    (await page.locator(`${view} [data-od-id="project-fact"]`).textContent()).includes(
      '洗旧的深灰色羊毛毛衣',
    ),
  );
  await page.screenshot({ path: resolve(shots, 'database-project-fact.png') });

  // the library entry changes: the project fact must stay as it was until the author decides
  await api('updateLibraryEntry', {
    entryId: costume.id,
    fields: { ...costumeStored.fields, promptDescription: '改过的描述' },
  });
  await page.reload();
  await openDatabase();
  await page.waitForSelector(`${view} [data-od-id="project-fact"]`);
  assert.ok(
    (await page.locator(`${view} [data-od-id="project-fact"]`).textContent()).includes(
      '洗旧的深灰色羊毛毛衣',
    ),
  );
  await page.click(`${view} [data-act="diff"]`);
  await page.waitForSelector('.dialog');
  const diffText = await page.locator('.dialog').textContent();
  step('diff', { text: diffText.slice(0, 60) });
  await page.click('.dialog .foot button:has-text("关闭")');
  const updateButton = page.locator(`${view} [data-act="UPDATE"]`);
  if (!(await updateButton.isDisabled())) {
    await updateButton.click();
    await page.click('.dialog .foot .btn-primary');
    await sleep(800);
    assert.ok(
      (await page.locator(`${view} [data-od-id="project-fact"]`).textContent()).includes(
        '改过的描述',
      ),
    );
    step('synced');
  } else {
    step('sync-not-offered', { status: await page.locator(`${view} .prov .tag`).textContent() });
  }

  // ---- 表情库: FACS 2D reference from the real FACS units; 3D 编辑 is an enabled entry (facs-runtime-smoke covers it)
  await page.click(`${view} .crumbs button:has-text("数据库")`);
  await row('表情库').click();
  assert.equal(await page.locator(`${view} [data-od-id="facs-3d"]`).count(), 1);
  assert.equal(await page.locator(`${view} [data-od-id="facs-3d"]:disabled`).count(), 0);
  await page.click(`${view} [data-od-id="facs-2d"]`);
  await page.waitForSelector(`${view} [data-od-id="facs-2d-page"]`);
  const facsUnits = await api('listFacsUnits', {});
  assert.equal(
    await page.locator(`${view} [data-od-id="facs-2d-page"] .group .item .tag.solid`).count(),
    facsUnits.length,
  );
  step('facs-2d', { units: facsUnits.length });

  // ---- remembered position after a reload
  await page.reload();
  await openDatabase();
  assert.deepEqual(await crumbs(), ['数据库', '表情库', '2D 资料']);
  step('restored-after-reload');

  // ---- read-only project: using an entry and sync decisions are refused by the page and by Main
  await api('closeProject');
  await page.evaluate(
    (id) => window.hairuiboAPI.openProjectById({ projectId: id, readOnly: true }),
    projectId,
  );
  await page.reload();
  await openDatabase();
  await page.click(`${view} .crumbs button:has-text("数据库")`);
  await row('服装库').click();
  await page.click(`${view} [data-od-id="group-global"]`);
  await row('旧毛衣').click();
  assert.equal(await page.locator(`${view} [data-act="use"]:disabled`).count(), 1);
  const refused = await rejection('workScopeCopy', {
    sourceEntryId: costume.id,
    scopeType: 'PROJECT',
    scopeId: projectId,
  });
  assert.ok(refused !== null, 'a read-only project refuses the copy');
  step('read-only', { refused: refused.slice(0, 50) });

  const counts = monitor.assertClean();
  report.errors = counts;
  step('runtime-errors', counts);
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL';
  report.failure = String(error?.stack ?? error);
  console.error(report.failure);
  await page.screenshot({ path: resolve(shots, 'database-failure.png') }).catch(() => undefined);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  writeFileSync(
    resolve(root, '.tmp/m14/artifacts/database-runtime-report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  await application.close().catch(() => undefined);
  process.exit(process.exitCode ?? 0);
}
