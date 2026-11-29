// M14 right-click unification (2026-11-01) — real Electron on the BUILT app, isolated data.
//   1. 写作台, 角色库 and 作品集: right-clicking a work (a 合集 bound to one) opens the SAME menu: 打开 · 重命名 · 删除作品…
//      (the 写作台 work row did nothing before);
//   2. 删除作品… always warns first and deletes only after the confirmation: Cancel keeps the work in all three modules,
//      confirm removes the Story, the 作品集 entry and the 角色库合集 together (gone from all three lists, the stored work
//      count drops by exactly one) — also for a work that has no category yet;
//   3. a work whose collection still has characters is refused with the reason, nothing is deleted;
//   4. 重命名 through the same dialog: the 写作台 row and the 角色库合集 carry the new name.
// Screenshots: .tmp/m14/screenshots/work-menu-*.png
// Usage (repository root, Electron ABI provisioned, after prepare-shell-runtime.mjs):
//   node scripts/m14/work-menu-smoke.mjs
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { launchApp, readRuntimeConfig, root } from './launch-app.mjs';
import { assertNoWorkspaceUi, openWork } from './open-work.mjs';

const config = readRuntimeConfig();
const shots = resolve(root, '.tmp/m14/screenshots');
mkdirSync(shots, { recursive: true });
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const step = (name, detail = {}) => console.log(JSON.stringify({ step: name, ...detail }));
const project = config.projects[0];

const { application, page, monitor } = await launchApp(config);
const api = (method, request) =>
  page.evaluate(([name, body]) => window.hairuiboAPI[name](body), [method, request]);
const goto = async (mod) => {
  await page.click(`#u1 a[data-mod="${mod}"]`);
  await page.waitForSelector(`#view-${mod}`, { state: 'visible' });
  await sleep(500);
};
const toFirstLevel = async (mod) => {
  await goto(mod);
  const back = page.locator(`#view-${mod} .u2-back`);
  while (await back.count()) await back.first().click();
};
const inCharacters = async () => {
  await toFirstLevel('characters');
  await page.click('#view-characters [data-od-id="plat-film"]');
  await sleep(400);
};
const inPortfolio = async () => {
  await toFirstLevel('portfolio');
  await page.click('#view-portfolio [data-od-id="plat-film"]');
  await page.waitForSelector('#view-portfolio [data-od-id="add-work"]');
  await sleep(400);
};
const writingRow = (id) => `#view-writing .u2 [data-od-id="work-${id}"]`;
const collectionRow = (id) => `#view-characters .u2 [data-od-id="collection-${id}"]`;
const portfolioRow = (id) => `#view-portfolio .u2 [data-od-id="work-${id}"]`;
const menuLabels = () =>
  page.locator('.menu button').evaluateAll((els) => els.map((el) => el.innerText.trim()));
const closeMenu = async () => {
  await page.keyboard.press('Escape');
  await sleep(200);
};
const storedWorks = async () => (await api('listWorks', { projectId: project.id })).records.length;

try {
  await page.setViewportSize({ width: 1440, height: 900 }).catch(() => undefined);
  await page.evaluate(() => window.hairuiboAPI.closeProject());
  await openWork(page, project.id);
  await assertNoWorkspaceUi(page, assert);

  const tag = Date.now().toString(36);
  const plain = await api('createWork', {
    projectId: project.id,
    title: `菜单作品 ${tag}`,
    category: 'MOVIE',
  });
  const bare = await api('createWork', { projectId: project.id, title: `未选类别 ${tag}` });
  const withChar = await api('createWork', {
    projectId: project.id,
    title: `有角色 ${tag}`,
    category: 'MOVIE',
  });
  await api('createCharacter', {
    projectId: project.id,
    collectionId: withChar.collectionId,
    name: '沈昭',
  });
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');
  const base = await storedWorks();

  // ============ 1. the same menu in the three modules ============
  await goto('writing');
  await page.locator(writingRow(plain.storyId)).click({ button: 'right' });
  await sleep(300);
  const writingMenu = await menuLabels();
  await page.screenshot({ path: resolve(shots, 'work-menu-writing.png') });
  await closeMenu();
  await inCharacters();
  await page.locator(collectionRow(plain.collectionId)).click({ button: 'right' });
  await sleep(300);
  const charactersMenu = await menuLabels();
  await page.screenshot({ path: resolve(shots, 'work-menu-characters.png') });
  await closeMenu();
  await inPortfolio();
  await page.locator(portfolioRow(plain.storyId)).click({ button: 'right' });
  await sleep(300);
  const portfolioMenu = await menuLabels();
  await page.screenshot({ path: resolve(shots, 'work-menu-portfolio.png') });
  await closeMenu();
  const expected = ['打开', '重命名', '删除作品…'];
  assert.deepEqual(writingMenu, expected, '写作台');
  assert.deepEqual(charactersMenu, expected, '角色库');
  assert.deepEqual(portfolioMenu, expected, '作品集');
  step('same-menu-in-three-modules', { writingMenu, charactersMenu, portfolioMenu });

  // ============ 2. 写作台 delete: warning, cancel keeps, confirm deletes everywhere ============
  await goto('writing');
  await page.locator(writingRow(plain.storyId)).click({ button: 'right' });
  await sleep(300);
  await page.locator('.menu button', { hasText: '删除作品…' }).click();
  await page.waitForSelector('.dialog');
  await sleep(500);
  const warning = (await page.locator('.dialog').innerText()).replace(/\s+/g, ' ');
  assert.ok(warning.includes('一起删除') && warning.includes('无法恢复'), 'the warning');
  assert.equal(await storedWorks(), base, 'nothing deleted while the warning is open');
  await page.screenshot({ path: resolve(shots, 'work-menu-delete-warning.png') });
  await page.locator('.dialog .foot button', { hasText: '取消' }).click();
  await sleep(400);
  assert.equal(await storedWorks(), base, 'cancel keeps the work');
  assert.equal(await page.locator(writingRow(plain.storyId)).count(), 1);
  await page.locator(writingRow(plain.storyId)).click({ button: 'right' });
  await sleep(300);
  await page.locator('.menu button', { hasText: '删除作品…' }).click();
  await page.waitForSelector('.dialog');
  await sleep(400);
  await page.locator('.dialog .foot button', { hasText: '删除作品' }).click();
  await sleep(1200);
  assert.equal(await storedWorks(), base - 1, 'exactly one work is gone');
  assert.equal(await page.locator(writingRow(plain.storyId)).count(), 0, '写作台 list');
  await inCharacters();
  assert.equal(await page.locator(collectionRow(plain.collectionId)).count(), 0, '角色库 list');
  await inPortfolio();
  assert.equal(await page.locator(portfolioRow(plain.storyId)).count(), 0, '作品集 list');
  step('delete-from-writing-desk', { storedBefore: base, storedAfter: await storedWorks() });

  // a work without a category (only the 写作台 knows it)
  await goto('writing');
  await page.locator(writingRow(bare.storyId)).click({ button: 'right' });
  await sleep(300);
  await page.locator('.menu button', { hasText: '删除作品…' }).click();
  await page.waitForSelector('.dialog');
  await sleep(400);
  await page.locator('.dialog .foot button', { hasText: '删除作品' }).click();
  await sleep(1200);
  assert.equal(await page.locator(writingRow(bare.storyId)).count(), 0);
  assert.equal(await storedWorks(), base - 2);
  step('delete-work-without-category', { stored: await storedWorks() });

  // ============ 3. protected: the collection still has characters ============
  await goto('writing');
  await page.locator(writingRow(withChar.storyId)).click({ button: 'right' });
  await sleep(300);
  await page.locator('.menu button', { hasText: '删除作品…' }).click();
  await page.waitForSelector('.dialog');
  await sleep(500);
  const refused = (await page.locator('.dialog').innerText()).replace(/\s+/g, ' ');
  assert.ok(refused.includes('暂时不能删除') && refused.includes('1 个角色'), refused);
  await page.screenshot({ path: resolve(shots, 'work-menu-delete-refused.png') });
  await page.locator('.dialog .foot button', { hasText: '知道了' }).click();
  await sleep(300);
  assert.equal(await storedWorks(), base - 2, 'nothing deleted');
  step('delete-refused-with-reason');

  // ============ 4. rename through the same dialog ============
  const renamed = `改名后 ${tag}`;
  await page.locator(writingRow(withChar.storyId)).click({ button: 'right' });
  await sleep(300);
  await page.locator('.menu button', { hasText: '重命名' }).click();
  await page.waitForSelector('.dialog input');
  await page.fill('.dialog input', renamed);
  await page.locator('.dialog .foot button', { hasText: '保存' }).click();
  await sleep(1200);
  assert.ok((await page.locator(writingRow(withChar.storyId)).innerText()).includes(renamed));
  await inCharacters();
  assert.ok(
    (await page.locator(collectionRow(withChar.collectionId)).innerText()).includes(renamed),
    '角色库合集 follows',
  );
  step('rename-follows-everywhere', { renamed });

  const counts = monitor.assertClean();
  step('runtime-clean', counts);
} finally {
  await application.close().catch(() => undefined);
}
