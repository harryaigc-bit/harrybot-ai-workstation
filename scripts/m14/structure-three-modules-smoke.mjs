// M14 shared acts / episodes — real Electron on the BUILT app, isolated data.
// Acts (幕 / 集) are managed in the WORK, from the 写作台 and the 作品集 only. The 角色库 manages characters:
//   - entering a bound work's 合集 or an unbound 合集 in the 角色库 lands on the character page (添加角色 + list)
//     with NO 幕 / 集 section and no affordance to create, rename, move or remove one — at every visit;
//   - create / rename / remove an act from the 写作台 and from the 作品集 is visible in the other at once (no
//     reload), no duplicates, and the 角色库 shows no act UI before, during and after (and after a restart);
//   - removal with dependent content (角色库 appearances + 作品集 production): the impact warning names it, Cancel
//     keeps everything, from the 写作台 AND from the 作品集;
//   - confirmed removal takes the unit out of every active navigation, the 作品集 production history stays as an
//     archived, labelled, READ-ONLY unit (still openable); an empty unit leaves everywhere;
//   - everything is the same after a restart.
// Screenshots: .tmp/m14/screenshots/structure-*.png
// Usage (repository root, Electron ABI provisioned, after prepare-shell-runtime.mjs):
//   node scripts/m14/structure-three-modules-smoke.mjs
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launchApp, readRuntimeConfig, root } from './launch-app.mjs';
import { assertNoWorkspaceUi, openWork } from './open-work.mjs';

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
const dialogFill = async (value, { replace = false, field = 0 } = {}) => {
  const input = page.locator('.dialog input[type="text"], .dialog input:not([type])').nth(field);
  if (replace) await input.fill('');
  await input.fill(value);
  await page.click('.dialog .foot .btn-primary');
  await sleep(900);
};
const texts = async (selector) =>
  (await page.locator(selector).allTextContents()).map((t) => t.trim());
const portfolioActive = () =>
  texts('#view-portfolio .u2 [data-od-id^="division-"]:not([data-archived]) .grow');
const portfolioArchived = () =>
  texts('#view-portfolio .u2 [data-od-id^="division-"][data-archived]');
const writingUnits = async () =>
  page.evaluate(() => document.querySelector('#view-writing')?.textContent ?? '');
const storedActs = async (storyId) =>
  ((await api('listActs', { projectId: project.id, storyId })).records ?? []).map((a) => a.title);

/** Everything the 角色库 could offer for acts, counted in its whole view (U2 + U3). Must always be zero. */
const charactersActUi = () =>
  page.evaluate(() => {
    const view = document.querySelector('#view-characters');
    if (!view) return { missing: true };
    const labelled = [...view.querySelectorAll('[aria-label],[title],button')].filter((el) =>
      /(添加|新增|重命名|移除|删除|上移|下移)[幕集]/u.test(
        `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('title') ?? ''} ${el.textContent ?? ''}`,
      ),
    );
    return {
      addUnit: view.querySelectorAll('[data-od-id="add-unit"]').length,
      unitRows: view.querySelectorAll('[data-od-id^="unit-"]').length,
      actAffordances: labelled.length,
      sectionLabel: [...view.querySelectorAll('.u2-label, h2, h3')].filter((el) =>
        /^[幕集]$|幕 \/ 集|^幕|^集$/u.test((el.textContent ?? '').trim()),
      ).length,
    };
  });
const assertNoActUi = async (where) => {
  const ui = await charactersActUi();
  assert.deepEqual(
    ui,
    { addUnit: 0, unitRows: 0, actAffordances: 0, sectionLabel: 0 },
    `角色库 must show no act UI (${where})`,
  );
};
/** 角色库 → 电影台 → the collection; lands on the character page. */
const openCharactersCollection = async (collectionId) => {
  await goto('characters');
  const back = page.locator('#view-characters .u2-back');
  while (await back.count()) await back.first().click();
  await page.click('#view-characters [data-od-id="plat-film"]');
  await page.click(`#view-characters [data-od-id="collection-${collectionId}"]`);
  await page.waitForSelector('#view-characters [data-od-id="add-character"]');
  await sleep(400);
};
const characterNames = () => texts('#view-characters .u2 [data-od-id^="character-"] .grow');
const openWritingOutline = async (storyId) => {
  await goto('writing');
  await page.click(`#view-writing [data-od-id="work-${storyId}"]`);
  await page.click('#view-writing [data-od-id="tab-outline"]');
  await page.waitForSelector('#view-writing [data-od-id="add-act"]');
  await sleep(500);
};
const openPortfolioWork = async (title) => {
  await goto('portfolio');
  const back = page.locator('#view-portfolio .u2-back');
  while (await back.count()) await back.first().click();
  await page.click('#view-portfolio [data-od-id="plat-film"]');
  await page.locator('#view-portfolio .u2 .nav-row', { hasText: title }).first().click();
  await page.waitForSelector('#view-portfolio [data-od-id="add-division"]');
  await sleep(500);
};
const portfolioMenu = async (unitText, entry) => {
  await page
    .locator('#view-portfolio .u2 [data-od-id^="division-"]', { hasText: unitText })
    .first()
    .click({ button: 'right' });
  await sleep(300);
  await page.locator('.menu button', { hasText: entry }).first().click();
  await sleep(700);
};
const writingMenu = async (unitText, entry) => {
  await page
    .locator('#view-writing .ob-unit', { hasText: unitText })
    .locator('[data-ob="more"]')
    .first()
    .click();
  await page.locator('.menu button', { hasText: entry }).first().click();
  await sleep(700);
};

try {
  await page.setViewportSize({ width: 1440, height: 900 }).catch(() => undefined);
  await page.evaluate(() => window.hairuiboAPI.closeProject());
  await openWork(page, project.id);
  await assertNoWorkspaceUi(page, assert);

  // a film work, created complete through the one creation entry: Story + 作品集 work + its own 角色库 合集
  const locked = await api('createWork', {
    projectId: project.id,
    title: '雾港纪事',
    category: 'MOVIE',
  });
  const storyId = locked.storyId;
  assert.ok(locked.collectionId, 'the work has its own 合集');
  const hero = (
    await api('createCharacter', {
      projectId: project.id,
      collectionId: locked.collectionId,
      name: '林夏',
    })
  ).character;
  // an unbound (stand-alone) 合集 next to it
  const bare = (
    await api('createCharacterCollection', {
      projectId: project.id,
      name: '预备合集',
      platform: 'MOVIE',
    })
  ).collection;
  await api('createCharacter', { projectId: project.id, collectionId: bare.id, name: '路人甲' });
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');

  // ============ 1. 角色库: character-first, bound and unbound, no act UI ============
  await openCharactersCollection(locked.collectionId);
  assert.deepEqual(await characterNames(), ['林夏'], 'the bound 合集 lands on its characters');
  assert.ok(
    await page.locator('#view-characters [data-od-id="add-character"]').isVisible(),
    '添加角色 is the page’s primary action',
  );
  await assertNoActUi('bound work, before any act exists');
  await page.screenshot({ path: resolve(shots, 'structure-characters-bound.png') });
  await openCharactersCollection(bare.id);
  assert.deepEqual(await characterNames(), ['路人甲']);
  await assertNoActUi('unbound 合集');
  assert.ok(
    !(await page.locator('#view-characters').innerText()).includes('在作品里管理'),
    'no "managed in the work" remark either',
  );
  await page.screenshot({ path: resolve(shots, 'structure-characters-unbound.png') });
  step('characters-character-first-no-act-ui');

  // ============ 2. create from the 作品集 → 写作台 ============
  await goto('writing');
  await openPortfolioWork('雾港纪事');
  await page.click('#view-portfolio [data-od-id="add-division"]');
  await dialogFill('第一幕 · 启程', { replace: true });
  assert.deepEqual(await portfolioActive(), ['第一幕 · 启程']);
  await openWritingOutline(storyId);
  assert.ok((await writingUnits()).includes('第一幕 · 启程'), '写作台 outline follows the 作品集');
  assert.deepEqual(await storedActs(storyId), ['第一幕 · 启程'], 'one Story act, no duplicate');
  await openCharactersCollection(locked.collectionId);
  await assertNoActUi('after an act was created in the 作品集');
  step('create-from-portfolio');

  // ============ 3. create from the 写作台 → 作品集 ============
  await openWritingOutline(storyId);
  await page.click('#view-writing [data-od-id="add-act"]');
  await dialogFill('第二幕 · 风暴', { replace: true });
  await openPortfolioWork('雾港纪事');
  assert.deepEqual(
    await portfolioActive(),
    ['第一幕 · 启程', '第二幕 · 风暴'],
    '作品集 follows the 写作台',
  );
  assert.equal((await storedActs(storyId)).length, 2, 'still exactly two acts');
  await openWritingOutline(storyId);
  await page.click('#view-writing [data-od-id="add-act"]');
  await dialogFill('第三幕 · 余波', { replace: true });
  step('create-from-writing');

  // ============ 4. rename from the 写作台 and from the 作品集 ============
  await writingMenu('余波', '重命名幕');
  await dialogFill('归途', { replace: true, field: 1 });
  await openPortfolioWork('雾港纪事');
  assert.ok((await portfolioActive()).includes('第三幕 · 归途'), '作品集 shows the rename at once');
  await portfolioMenu('启程', '重命名幕');
  await dialogFill('启航', { replace: true, field: 1 });
  assert.ok((await portfolioActive()).includes('第一幕 · 启航'));
  await openWritingOutline(storyId);
  const named = await writingUnits();
  assert.ok(named.includes('第三幕 · 归途') && named.includes('第一幕 · 启航'));
  assert.deepEqual(await storedActs(storyId), ['第一幕 · 启航', '第二幕 · 风暴', '第三幕 · 归途']);
  await openCharactersCollection(locked.collectionId);
  await assertNoActUi('after renames in the 写作台 and the 作品集');
  step('rename-from-writing-and-portfolio');

  // ============ 5. dependent content on 第二幕: 角色库 appearance + 作品集 production ============
  const second = (await api('listActs', { projectId: project.id, storyId })).records.find((a) =>
    a.title.includes('风暴'),
  );
  const sequence = (
    await api('createSequence', {
      projectId: project.id,
      actId: second.id,
      title: '序列',
      sortOrder: 0,
    })
  ).sequence;
  const scene = (
    await api('createScene', {
      projectId: project.id,
      sequenceId: sequence.id,
      title: '码头',
      sortOrder: 0,
    })
  ).scene;
  await api('addCharacterToScene', {
    projectId: project.id,
    sceneId: scene.id,
    characterId: hero.id,
  });
  await page.evaluate(
    async ([projectId, workId, actId]) => {
      const context = await window.hairuiboAPI.getCurrentProjectContext();
      const scope = (revision) => ({
        projectId,
        sessionId: context.sessionId,
        requestId: crypto.randomUUID(),
        revision,
      });
      const loaded = await window.hairuiboAPI.portfolio.LOAD(scope(0));
      await window.hairuiboAPI.portfolio.MUTATE({
        ...scope(loaded.production.revision),
        command: { action: 'create-segment', workId, actOrEpisodeId: actId, durationSeconds: 6 },
      });
    },
    [project.id, storyId, second.id],
  );
  step('dependent-content-seeded');

  // ============ 6. Cancel with dependents, from the 作品集 and from the 写作台 ============
  await openPortfolioWork('雾港纪事');
  await portfolioMenu('风暴', '移除幕');
  await sleep(500);
  const warning = await page.locator('.dialog').innerText();
  await page.screenshot({ path: resolve(shots, 'structure-remove-warning-portfolio.png') });
  assert.match(warning, /角色库：\d+ 条角色出场关联/);
  assert.match(warning, /作品集：这个幕已有制作内容/);
  assert.match(warning, /已归档/);
  await page.locator('.dialog .foot button', { hasText: '取消' }).click();
  await sleep(500);
  assert.equal((await storedActs(storyId)).length, 3, 'Cancel from the 作品集 kept every act');
  await openWritingOutline(storyId);
  await writingMenu('风暴', '移除幕');
  await sleep(300);
  assert.match(await page.locator('.dialog').innerText(), /角色库：\d+ 条角色出场关联/);
  await page.locator('.dialog .foot button', { hasText: '取消' }).click();
  await sleep(500);
  await openPortfolioWork('雾港纪事');
  assert.equal((await portfolioActive()).length, 3, 'Cancel kept the 作品集 navigation');
  assert.deepEqual(await portfolioArchived(), [], 'nothing was archived');
  step('cancel-keeps-everything');

  // ============ 7. confirmed removal from the 作品集 ============
  await portfolioMenu('风暴', '移除幕');
  await sleep(400);
  await page.locator('.dialog input[type="checkbox"]').check();
  await page.locator('.dialog .foot button', { hasText: '移除幕' }).click();
  await sleep(1200);
  assert.deepEqual(await storedActs(storyId), ['第一幕 · 启航', '第三幕 · 归途']);
  assert.deepEqual(
    await portfolioActive(),
    ['第一幕 · 启航', '第三幕 · 归途'],
    'gone from the active 作品集 navigation',
  );
  const archived = await portfolioArchived();
  assert.equal(archived.length, 1);
  assert.match(archived[0], /第二幕 · 风暴/);
  assert.match(archived[0], /已归档/);
  await page.screenshot({ path: resolve(shots, 'structure-portfolio-archived.png') });
  await openWritingOutline(storyId);
  assert.ok(!(await writingUnits()).includes('风暴'), 'gone from the 写作台 outline');
  await openCharactersCollection(locked.collectionId);
  await assertNoActUi('after a confirmed removal');
  assert.deepEqual(await characterNames(), ['林夏'], 'the characters are untouched by the removal');
  // the history is still reachable — read-only and explained
  await goto('portfolio');
  await page.locator('#view-portfolio [data-archived]').first().click();
  await page.waitForSelector('#view-portfolio .pf-production');
  assert.ok(
    (
      await page.locator('#view-portfolio [data-od-id="archived-unit-notice"]').innerText()
    ).includes('已归档'),
  );
  await page.screenshot({ path: resolve(shots, 'structure-archived-readonly.png') });
  const refused = await page.evaluate(
    async ([projectId, workId, actId]) => {
      const context = await window.hairuiboAPI.getCurrentProjectContext();
      const scope = (revision) => ({
        projectId,
        sessionId: context.sessionId,
        requestId: crypto.randomUUID(),
        revision,
      });
      const loaded = await window.hairuiboAPI.portfolio.LOAD(scope(0));
      try {
        await window.hairuiboAPI.portfolio.MUTATE({
          ...scope(loaded.production.revision),
          command: { action: 'create-segment', workId, actOrEpisodeId: actId, durationSeconds: 3 },
        });
        return false;
      } catch {
        return true;
      }
    },
    [project.id, storyId, second.id],
  );
  assert.equal(refused, true, 'the archived unit accepts no production write');
  step('confirmed-removal-archives-history');

  // ============ 8. an empty unit removed from the 写作台 leaves everywhere ============
  await openWritingOutline(storyId);
  await page.click('#view-writing [data-od-id="add-act"]');
  await dialogFill('第四幕 · 尾声', { replace: true });
  await writingMenu('尾声', '移除幕');
  await sleep(300);
  await page.locator('.dialog input[type="checkbox"]').check();
  await page.locator('.dialog .foot button', { hasText: '移除幕' }).click();
  await sleep(1200);
  await openPortfolioWork('雾港纪事');
  assert.ok(!(await portfolioActive()).some((t) => t.includes('尾声')));
  assert.equal((await portfolioArchived()).length, 1, 'an empty unit leaves no archive entry');
  await openCharactersCollection(locked.collectionId);
  await assertNoActUi('after the empty unit was removed');
  step('empty-unit-removed-everywhere');

  // ============ 9. restart: the same everywhere, still no act UI in the 角色库 ============
  await application.close();
  ({ application, page, monitor } = await launchApp(config));
  await page.waitForSelector('#u1 a[data-mod]');
  await sleep(1000);
  await openCharactersCollection(locked.collectionId);
  assert.deepEqual(await characterNames(), ['林夏']);
  await assertNoActUi('after a restart');
  await openCharactersCollection(bare.id);
  await assertNoActUi('unbound 合集, after a restart');
  await openPortfolioWork('雾港纪事');
  assert.deepEqual(await portfolioActive(), ['第一幕 · 启航', '第三幕 · 归途']);
  assert.equal((await portfolioArchived()).length, 1);
  await openWritingOutline(storyId);
  const body = await writingUnits();
  assert.ok(
    body.includes('第一幕 · 启航') && body.includes('第三幕 · 归途') && !body.includes('风暴'),
  );
  await page.screenshot({ path: resolve(shots, 'structure-after-restart.png') });
  step('after-restart');

  const counts = monitor.assertClean();
  step('runtime-clean', counts);
  writeFileSync(
    resolve(root, '.tmp/m14/artifacts/structure-three-modules-report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
} finally {
  await application.close().catch(() => undefined);
}
