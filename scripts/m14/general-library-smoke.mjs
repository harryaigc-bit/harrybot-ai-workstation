// M14 通用角色库 (general character library) — real Electron on the BUILT app, isolated data.
//   - the 通用角色库 entrance is a third row on the 角色库 page;
//   - 复制为独立副本 on a 作品's character saves an independent copy (with its 基础资料) into the general library,
//     which is a separate store beside the Global database (not a 作品, not in the 作品 list);
//   - the general library shows the character page in the same form: the five tabs, 复制为独立副本 / 一键同步;
//   - a general character is managed independently (editing it never changes the 作品's original) and can be
//     imported into a 作品 合集 as another independent copy;
//   - the general library is still there after a restart, and the 作品's own characters behave as before.
// Screenshots: .tmp/m14/screenshots/general-*.png
// Usage (repository root, Electron ABI provisioned, after prepare-shell-runtime.mjs):
//   node scripts/m14/general-library-smoke.mjs
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchApp, readRuntimeConfig, root } from './launch-app.mjs';
import { assertNoWorkspaceUi, openWork } from './open-work.mjs';

const G = 'general-character-library';
const config = readRuntimeConfig();
const shots = resolve(root, '.tmp/m14/screenshots');
mkdirSync(shots, { recursive: true });
const report = { run: config.root, startedAt: new Date().toISOString(), steps: [] };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const step = (name, detail = {}) => {
  report.steps.push({ name, ...detail });
  console.log(JSON.stringify({ step: name, ...detail }));
};
const project = config.projects[0];

let { application, page, monitor } = await launchApp(config);
const api = (method, request) =>
  page.evaluate(([name, body]) => window.hairuiboAPI[name](body), [method, request]);
const goto = async (mod) => {
  await page.click(`#u1 a[data-mod="${mod}"]`);
  await page.waitForSelector(`#view-${mod}`, { state: 'visible' });
  await sleep(500);
};
const toFirstLevel = async () => {
  await goto('characters');
  const back = page.locator('#view-characters .u2-back');
  while (await back.count()) await back.first().click();
};
const openGeneral = async () => {
  await toFirstLevel();
  await page.click('#view-characters [data-od-id="plat-general"]');
  await page.waitForSelector('#view-characters [data-od-id="add-character"]');
  await sleep(500);
};
const rowNames = () =>
  page
    .locator('#view-characters .u2 [data-od-id^="character-"] .grow')
    .allTextContents()
    .then((list) => list.map((text) => text.trim()));
const generalCharacters = async () =>
  (await api('listCharactersByProject', { projectId: G })).characters;

try {
  await page.setViewportSize({ width: 1440, height: 900 }).catch(() => undefined);
  await page.evaluate(() => window.hairuiboAPI.closeProject());
  await openWork(page, project.id);
  await assertNoWorkspaceUi(page, assert);

  // a 作品 with its own 合集 and one character with 基础资料
  const title = `通用库作品 ${Date.now().toString(36)}`;
  const work = await api('createWork', { projectId: project.id, title, category: 'MOVIE' });
  const hero = (
    await api('createCharacter', {
      projectId: project.id,
      collectionId: work.collectionId,
      name: '林夏',
      roleLabel: '女主',
    })
  ).character;
  await api('updateCharacterState', {
    projectId: project.id,
    stateId: hero.defaultStateId,
    profileFields: { gender: '女', height: '168cm' },
    coreBiographyOverride: '雾港的观测员',
  });
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');

  // ============ 1. the entrance ============
  await toFirstLevel();
  const entrances = await page
    .locator('#view-characters .u2 .nav-row')
    .evaluateAll((els) => els.map((el) => el.innerText.replace(/\s+/g, ' ').trim()));
  assert.equal(entrances.length, 4);
  assert.match(entrances[0], /电影台/);
  assert.match(entrances[1], /短剧台/);
  assert.match(entrances[2], /通用角色库 全局/);
  assert.match(entrances[3], /创意广告/);
  await page.screenshot({ path: resolve(shots, 'general-entrance.png') });
  step('entrance-visible', { entrances });

  // ============ 2. 复制为独立副本 from the 作品 lands in the general library ============
  const before = (await generalCharacters()).length;
  await toFirstLevel();
  await page.click('#view-characters [data-od-id="plat-film"]');
  await page.click(`#view-characters [data-od-id="collection-${work.collectionId}"]`);
  await page.click(`#view-characters [data-od-id="character-${hero.id}"]`);
  await page.waitForSelector('#view-characters .chead [data-act="copy"]');
  assert.equal(await page.locator('#view-characters [data-act="import"]').count(), 0);
  await page.click('#view-characters .chead [data-act="copy"]');
  await sleep(1500);
  const afterCopy = await generalCharacters();
  assert.equal(
    afterCopy.length,
    before + 1,
    'exactly one character was added to the general library',
  );
  const copy = afterCopy.find((item) => item.name.startsWith('林夏'));
  assert.ok(copy, 'the copy is in the general library');
  assert.equal(copy.roleLabel, '女主');
  const copyState = await api('getCharacterState', { projectId: G, stateId: copy.defaultStateId });
  assert.equal((copyState.state ?? copyState).profileFields?.gender, '女', '基础资料 came along');
  assert.equal((copyState.state ?? copyState).coreBiographyOverride, '雾港的观测员');
  // the 作品 is untouched: still exactly its one character, still selected
  const own = (await api('listCharactersByProject', { projectId: project.id })).characters.filter(
    (item) => item.collectionId === work.collectionId,
  );
  assert.equal(own.length, 1);
  assert.equal(await page.locator('#view-characters .chead h1').innerText(), '林夏');
  await page.screenshot({ path: resolve(shots, 'general-after-copy.png') });
  step('copy-lands-in-general-library', { name: copy.name });

  // it is a separate store beside the Global database, never a 作品
  const listed = await api('listProjects', { limit: 200 });
  assert.ok(!JSON.stringify(listed).includes(G), 'not in the 作品 list');
  const userData = config.userData;
  assert.ok(existsSync(join(userData, 'general-library', 'project.db')), 'its own database file');
  assert.ok(existsSync(join(userData, 'data', 'database.db')), 'beside the Global database');
  step('separate-global-store');

  // ============ 3. the general library page: same form ============
  await openGeneral();
  assert.equal(await page.locator('#view-characters .u2-title').innerText(), '通用角色库');
  assert.ok((await rowNames()).some((name) => name.startsWith('林夏')));
  assert.equal(await page.locator('#view-characters [data-od-id="add-unit"]').count(), 0);
  await page.locator('#view-characters .u2 [data-od-id^="character-"]').first().click();
  await page.waitForSelector('#view-characters .chead h1');
  assert.equal(
    await page
      .locator('#view-characters .ctabs .tab')
      .allTextContents()
      .then((t) => t.join('|')),
    '基础资料|角色资产|表情联动|动作联动|角色时间线',
  );
  assert.equal(await page.inputValue('#view-characters [data-bind="c-gender"]'), '女');
  await page.screenshot({ path: resolve(shots, 'general-character-page.png') });
  for (const label of ['角色资产', '表情联动', '动作联动', '角色时间线', '基础资料']) {
    await page.locator('#view-characters .ctabs .tab', { hasText: label }).click();
    await sleep(600);
    assert.equal(
      await page.locator('#view-characters [role="alert"]').count(),
      0,
      `no error on the ${label} tab of a general character`,
    );
  }
  assert.equal(await page.locator('#view-characters .chead [data-act="copy"]').isVisible(), true);
  assert.equal(await page.locator('#view-characters .chead [data-act="sync"]').isVisible(), true);
  assert.equal(await page.locator('#view-characters [data-act="import"]').isVisible(), true);
  step('general-page-same-form');

  // ============ 4. managed independently ============
  await page.fill('#view-characters [data-bind="c-height"]', '170cm');
  await page.keyboard.press('Tab');
  await sleep(1200);
  const editedCopy = await api('getCharacterState', { projectId: G, stateId: copy.defaultStateId });
  assert.equal((editedCopy.state ?? editedCopy).profileFields.height, '170cm');
  const originalState = await api('getCharacterState', {
    projectId: project.id,
    stateId: hero.defaultStateId,
  });
  assert.equal(
    (originalState.state ?? originalState).profileFields.height,
    '168cm',
    'original unchanged',
  );
  // 一键同步 works for a general character
  await page.click('#view-characters .chead [data-act="sync"]');
  await sleep(800);
  assert.equal(await page.locator('#view-characters [role="alert"]').count(), 0);
  step('independent-management');

  // ============ 5. import into the 作品 ============
  await page.click('#view-characters [data-act="import"]');
  await page.waitForSelector('[data-od-id="import-to-work-dialog"]');
  const dialogText = await page.locator('[data-od-id="import-to-work-dialog"]').innerText();
  assert.ok(dialogText.includes(title.split(' ')[0]) || dialogText.includes('合集'));
  await page.screenshot({ path: resolve(shots, 'general-import-dialog.png') });
  await page.locator(`[data-od-id="import-target-${work.collectionId}"] input`).check();
  await page.locator('.dialog .foot button', { hasText: '导入' }).click();
  await sleep(1500);
  const imported = (
    await api('listCharactersByProject', { projectId: project.id })
  ).characters.filter((item) => item.collectionId === work.collectionId);
  assert.equal(imported.length, 2, 'the 作品 now also has the imported copy');
  const importedCopy = imported.find((item) => item.id !== hero.id);
  assert.ok(importedCopy.name.startsWith('林夏'));
  const importedState = await api('getCharacterState', {
    projectId: project.id,
    stateId: importedCopy.defaultStateId,
  });
  assert.equal(
    (importedState.state ?? importedState).profileFields.height,
    '170cm',
    'the general edit came along',
  );
  assert.equal(
    (await generalCharacters()).length,
    before + 1,
    'the general library keeps its character',
  );
  step('import-into-work', { name: importedCopy.name });

  // the 作品's own page shows both and behaves as before
  await toFirstLevel();
  await page.click('#view-characters [data-od-id="plat-film"]');
  await page.click(`#view-characters [data-od-id="collection-${work.collectionId}"]`);
  await page.waitForSelector('#view-characters [data-od-id="add-character"]');
  assert.equal((await rowNames()).length, 2);
  assert.equal(await page.locator('#view-characters [data-od-id="add-unit"]').count(), 0);

  // ============ 6. restart ============
  await application.close();
  ({ application, page, monitor } = await launchApp(config));
  await page.waitForSelector('#u1 a[data-mod]');
  await sleep(1000);
  assert.equal((await generalCharacters()).length, before + 1, 'still there after a restart');
  await openGeneral();
  assert.ok((await rowNames()).some((name) => name.startsWith('林夏')));
  await page.screenshot({ path: resolve(shots, 'general-after-restart.png') });
  step('after-restart');

  const counts = monitor.assertClean();
  step('runtime-clean', counts);
  writeFileSync(
    resolve(root, '.tmp/m14/artifacts/general-library-report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
} finally {
  await application.close().catch(() => undefined);
}
