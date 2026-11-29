// M14 merged UI fixes (2026-10-29) — real Electron on the BUILT app, isolated data.
//   1. 角色库 first screen: 通用角色库, 电影台, 短剧台 — no 创意广告;
//   2. 作品集 work list: right-click 删除作品 — warning, Cancel keeps everything, confirm removes the Story, the 作品集
//      entry and the 角色库合集 together (gone from all three modules); a work with characters or production content is
//      refused with the reasons;
//   3. 作品简介 proportions: no Logline (both entrances), larger poster, shorter right-hand cells, 在写作台修改's bottom edge
//      on the poster's bottom edge;
//   4. 作品集 and 角色库 work rows: thumbnail square (poster or letter) + name, no count / arrow / type label;
//   5. U1: long-press drag reorders the modules, 总设置 stays at the bottom, a bare long press starts no native drag
//      and counts as a click.
// Screenshots: .tmp/m14/screenshots/merged-*.png
// Usage (repository root, Electron ABI provisioned, after prepare-shell-runtime.mjs):
//   node scripts/m14/merged-fixes-smoke.mjs
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launchApp, readRuntimeConfig, root } from './launch-app.mjs';
import { assertNoWorkspaceUi, openWork } from './open-work.mjs';
import { writePoster } from './png-fixture.mjs';

const config = readRuntimeConfig();
const shots = resolve(root, '.tmp/m14/screenshots');
const scratch = resolve(root, '.tmp/m14/artifacts');
mkdirSync(shots, { recursive: true });
mkdirSync(scratch, { recursive: true });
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
const toFirstLevel = async (mod) => {
  await goto(mod);
  const back = page.locator(`#view-${mod} .u2-back`);
  while (await back.count()) await back.first().click();
};
const openPortfolioList = async () => {
  await toFirstLevel('portfolio');
  await page.click('#view-portfolio [data-od-id="plat-film"]');
  await page.waitForSelector('#view-portfolio [data-od-id="add-work"]');
  await sleep(500);
};
const rect = (selector) =>
  page.evaluate((sel) => {
    const b = document.querySelector(sel).getBoundingClientRect();
    return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom };
  }, selector);
const portfolioRow = (storyId) => `#view-portfolio .u2 [data-od-id="work-${storyId}"]`;
const deleteViaMenu = async (storyId) => {
  await page.locator(portfolioRow(storyId)).click({ button: 'right' });
  await sleep(300);
  await page.locator('.menu button', { hasText: '删除作品…' }).click();
  await page.waitForSelector('.dialog');
  await sleep(500);
};

try {
  await page.setViewportSize({ width: 1440, height: 900 }).catch(() => undefined);
  await page.evaluate(() => window.hairuiboAPI.closeProject());
  await openWork(page, project.id);
  await assertNoWorkspaceUi(page, assert);
  await page.evaluate(() => window.localStorage.removeItem('hairuibo.shell.u1Order'));

  // ============ 1. 角色库 first screen ============
  await toFirstLevel('characters');
  const rows = await page
    .locator('#view-characters .u2 .nav-row')
    .evaluateAll((els) => els.map((el) => el.innerText.replace(/\s+/g, ' ').trim()));
  assert.equal(rows.length, 3, 'exactly three entrances');
  assert.match(rows[0], /^通用角色库 全局/);
  assert.match(rows[1], /^电影台/);
  assert.match(rows[2], /^短剧台/);
  assert.ok(!(await page.locator('#view-characters .u2').innerText()).includes('创意广告'));
  await page.screenshot({ path: resolve(shots, 'merged-characters-first-screen.png') });
  step('characters-first-screen', { rows });

  // ============ data: three works ============
  const tag = Date.now().toString(36);
  const plainTitle = `可删作品 ${tag}`;
  const plain = await api('createWork', {
    projectId: project.id,
    title: plainTitle,
    category: 'MOVIE',
  });
  const withChar = await api('createWork', {
    projectId: project.id,
    title: `有角色作品 ${tag}`,
    category: 'MOVIE',
  });
  await api('createCharacter', {
    projectId: project.id,
    collectionId: withChar.collectionId,
    name: '沈昭',
  });
  const withProduction = await api('createWork', {
    projectId: project.id,
    title: `有制作作品 ${tag}`,
    category: 'MOVIE',
  });
  await page.evaluate(
    async ([projectId, workId]) => {
      const context = await window.hairuiboAPI.getCurrentProjectContext();
      const scope = (revision) => ({
        projectId,
        sessionId: context.sessionId,
        requestId: crypto.randomUUID(),
        revision,
      });
      let loaded = await window.hairuiboAPI.portfolio.LOAD(scope(0));
      const made = await window.hairuiboAPI.portfolio.MUTATE({
        ...scope(loaded.production.revision),
        command: { action: 'create-division', workId, title: '第一幕' },
      });
      const division = made.state.divisions.find((item) => item.workId === workId);
      await window.hairuiboAPI.portfolio.MUTATE({
        ...scope(made.revision),
        command: {
          action: 'create-segment',
          workId,
          actOrEpisodeId: division.id,
          durationSeconds: 6,
        },
      });
    },
    [project.id, withProduction.storyId],
  );
  // a poster for one of them
  const posterFile = resolve(scratch, 'smoke-poster.png');
  writePoster(posterFile);
  await application.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, posterFile);
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');

  // ============ 4. work rows ============
  await openPortfolioList();
  const rowOf = page.locator(portfolioRow(plain.storyId));
  assert.equal(await rowOf.locator('.cover').count(), 1, 'a thumbnail square');
  assert.equal(await rowOf.locator('.sub').count(), 0, 'no count / type label');
  assert.equal(await rowOf.locator('svg').count(), 0, 'no folder icon or arrow');
  assert.ok(!/电影|短剧/u.test(await rowOf.innerText()));
  assert.equal((await rowOf.locator('.grow').innerText()).trim(), plainTitle);
  assert.equal((await rowOf.locator('.cover').innerText()).trim(), '可');
  await page.screenshot({ path: resolve(shots, 'merged-portfolio-rows.png') });
  // the same form in the 角色库
  await toFirstLevel('characters');
  await page.click('#view-characters [data-od-id="plat-film"]');
  const colRow = page.locator(
    `#view-characters .u2 [data-od-id="collection-${plain.collectionId}"]`,
  );
  assert.equal(await colRow.locator('.cover').count(), 1);
  assert.equal(await colRow.locator('.sub').count(), 0);
  assert.equal(await colRow.locator('svg').count(), 0);
  assert.ok(!/电影|短剧/u.test(await colRow.innerText()));
  assert.equal((await colRow.locator('.grow').innerText()).trim(), plainTitle);
  await page.screenshot({ path: resolve(shots, 'merged-characters-rows.png') });
  step('work-rows-match-writing-desk-form');

  // ============ 2. delete ============
  // (b) characters in the collection → refused with the reason, nothing deleted
  await openPortfolioList();
  await deleteViaMenu(withChar.storyId);
  const blockedText = await page.locator('.dialog').innerText();
  assert.match(blockedText, /暂时不能删除/);
  assert.match(blockedText, /1 个角色/);
  await page.screenshot({ path: resolve(shots, 'merged-delete-blocked.png') });
  await page.locator('.dialog .foot button', { hasText: '知道了' }).click();
  // (c) production content → refused
  await deleteViaMenu(withProduction.storyId);
  const blockedProduction = await page.locator('.dialog').innerText();
  assert.match(blockedProduction, /制作内容/);
  await page.locator('.dialog .foot button', { hasText: '知道了' }).click();
  const stillThere = (await api('listWorks', { projectId: project.id })).records.map(
    (w) => w.storyId,
  );
  assert.ok(stillThere.includes(withChar.storyId) && stillThere.includes(withProduction.storyId));
  // (a) the plain work: warning → Cancel keeps it → confirm removes all three
  await deleteViaMenu(plain.storyId);
  const warning = await page.locator('.dialog').innerText();
  assert.match(warning, /一起删除/);
  assert.match(warning, /无法恢复/);
  await page.screenshot({ path: resolve(shots, 'merged-delete-warning.png') });
  await page.locator('.dialog .foot button', { hasText: '取消' }).click();
  await sleep(400);
  assert.ok(
    (await api('listWorks', { projectId: project.id })).records.some(
      (w) => w.storyId === plain.storyId,
    ),
    'Cancel deleted nothing',
  );
  await deleteViaMenu(plain.storyId);
  await page.locator('.dialog .foot button', { hasText: '删除作品' }).click();
  await sleep(1500);
  assert.equal(
    await page.locator(portfolioRow(plain.storyId)).count(),
    0,
    'gone from the 作品集 list',
  );
  assert.ok(
    !(await api('listWorks', { projectId: project.id })).records.some(
      (w) => w.storyId === plain.storyId,
    ),
    'the Story is gone',
  );
  const collections = (await api('listCharacterCollections', { projectId: project.id }))
    .collections;
  assert.ok(!collections.some((c) => c.id === plain.collectionId), 'the bound collection is gone');
  const prod = await page.evaluate(
    async ([projectId]) => {
      const context = await window.hairuiboAPI.getCurrentProjectContext();
      const loaded = await window.hairuiboAPI.portfolio.LOAD({
        projectId,
        sessionId: context.sessionId,
        requestId: crypto.randomUUID(),
        revision: 0,
      });
      return loaded.production.state.works.map((w) => w.id);
    },
    [project.id],
  );
  assert.ok(!prod.includes(plain.storyId), 'the 作品集 entry is gone');
  await goto('writing');
  assert.equal(await page.locator(`#view-writing [data-od-id="work-${plain.storyId}"]`).count(), 0);
  await toFirstLevel('characters');
  await page.click('#view-characters [data-od-id="plat-film"]');
  assert.equal(
    await page.locator(`#view-characters [data-od-id="collection-${plain.collectionId}"]`).count(),
    0,
  );
  step('bound-delete');

  // ============ 3. 作品简介 proportions ============
  await openPortfolioList();
  await page.locator(portfolioRow(withChar.storyId)).click();
  await page.click('#view-portfolio [data-od-id="work-overview"]');
  await page.locator('#view-portfolio [data-v="intro"]').click();
  await page.waitForSelector('#view-portfolio [data-od-id="work-intro"] [data-bind="tone"]');
  await sleep(600);
  assert.equal(
    await page.locator('#view-portfolio [data-bind="logline"]').count(),
    0,
    'no Logline (作品集)',
  );
  assert.ok(
    !(await page.locator('#view-portfolio [data-od-id="work-intro"]').innerText()).includes(
      'Logline',
    ),
  );
  const poster = await rect('#view-portfolio [data-od-id="work-poster"]');
  assert.ok(poster.w >= 300, `the poster is larger (${poster.w}px; was 240)`);
  const button = await rect('#view-portfolio [data-od-id="open-in-writing"]');
  assert.ok(
    Math.abs(button.b - poster.b) <= 1.5,
    `button bottom ${button.b} = poster bottom ${poster.b}`,
  );
  const sectionHead = page.locator('#view-portfolio [data-od-id="work-intro"] .sect-head');
  assert.equal(await sectionHead.locator('button.btn').count(), 0, 'not in the 完整简介 row');
  for (const name of [
    'story|title',
    'genre',
    'tone',
    'episodes',
    'minutes',
    'audience',
    'theme',
    'conflict',
  ]) {
    const box = await rect(`#view-portfolio [data-bind="${name}"]`);
    assert.ok(box.w <= 240, `${name} cell is short (${box.w}px)`);
    assert.ok(box.x >= poster.r, `${name} is right of the poster`);
  }
  await page.screenshot({ path: resolve(shots, 'merged-intro-portfolio.png') });
  await goto('writing');
  await page.click(`#view-writing [data-od-id="work-${withChar.storyId}"]`);
  await page.click('#view-writing [data-od-id="tab-story"]');
  await page.waitForSelector('#view-writing [data-od-id="work-intro"] [data-bind="tone"]');
  await sleep(500);
  assert.equal(
    await page.locator('#view-writing [data-bind="logline"]').count(),
    0,
    'no Logline (写作台)',
  );
  assert.equal(await page.locator('#view-writing [data-od-id="open-in-writing"]').count(), 0);
  const writingPoster = await rect('#view-writing [data-od-id="work-poster"]');
  assert.ok(writingPoster.w >= 300);
  await page.screenshot({ path: resolve(shots, 'merged-intro-writing.png') });
  step('intro-proportions', { poster: poster.w, buttonBottom: button.b, posterBottom: poster.b });

  // a poster uploaded here is the work's thumbnail in the 作品集 and 角色库 rows
  await goto('portfolio');
  await page.click('#view-portfolio [data-od-id="work-poster"]');
  await page.waitForSelector('#view-portfolio .poster img', { timeout: 15000 });
  await sleep(600);
  await openPortfolioList();
  await page.waitForSelector(`${portfolioRow(withChar.storyId)} .cover img`, { timeout: 15000 });
  assert.equal(await page.locator(`${portfolioRow(withChar.storyId)} .cover`).innerText(), '');
  await toFirstLevel('characters');
  await page.click('#view-characters [data-od-id="plat-film"]');
  await page.waitForSelector(
    `#view-characters [data-od-id="collection-${withChar.collectionId}"] .cover img`,
    { timeout: 15000 },
  );
  await page.screenshot({ path: resolve(shots, 'merged-rows-with-poster.png') });
  step('poster-thumbnails-in-rows');

  // ============ 5. U1 reorder ============
  await page.evaluate(() => {
    window.__dragstarts = 0;
    document.addEventListener('dragstart', () => (window.__dragstarts += 1), true);
  });
  const u1Order = () =>
    page.locator('#u1 .u1-group a[data-mod]').evaluateAll((els) => els.map((el) => el.dataset.mod));
  const before = await u1Order();
  assert.equal(
    await page.locator('#u1 a[data-mod="settings"]').evaluate((el) => !el.closest('.u1-group')),
    true,
    '总设置 is outside the reorderable group',
  );
  const centre = async (mod) => {
    const b = await rect(`#u1 a[data-mod="${mod}"]`);
    return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  };
  // a bare long press: no native drag, no reorder, counts as one click
  const target = before[before.length - 1];
  const t = await centre(target);
  await page.mouse.move(t.x, t.y);
  await page.mouse.down();
  await sleep(700);
  await page.mouse.up();
  await sleep(400);
  assert.equal(await page.evaluate(() => window.__dragstarts), 0, 'no native drag started');
  assert.deepEqual(await u1Order(), before, 'a bare long press reorders nothing');
  assert.equal(
    await page.locator(`#u1 a[data-mod="${target}"]`).getAttribute('aria-current'),
    'page',
    'it counted as a click on that module',
  );
  // long press + drag: the last module goes to the top
  const last = await centre(before[before.length - 1]);
  const first = await centre(before[0]);
  await page.mouse.move(last.x, last.y);
  await page.mouse.down();
  await sleep(600);
  await page.screenshot({ path: resolve(shots, 'merged-u1-dragging.png') });
  await page.mouse.move(last.x, (last.y + first.y) / 2, { steps: 6 });
  await page.mouse.move(first.x, first.y - 20, { steps: 8 });
  await sleep(200);
  await page.screenshot({ path: resolve(shots, 'merged-u1-dragging-over.png') });
  await page.mouse.up();
  await sleep(500);
  const after = await u1Order();
  assert.deepEqual(after, [before[before.length - 1], ...before.slice(0, -1)], 'moved to the top');
  assert.equal(await page.evaluate(() => window.__dragstarts), 0, 'no native drag at any point');
  assert.equal(
    await page.locator('#u1 a[data-mod="settings"]').evaluate((el) => !el.closest('.u1-group')),
    true,
  );
  const bottomMost = await page.evaluate(() => {
    const items = [...document.querySelectorAll('#u1 a[data-mod]')];
    return items[items.length - 1].dataset.mod;
  });
  assert.equal(bottomMost, 'settings', '总设置 is still the last, at the bottom');
  await page.screenshot({ path: resolve(shots, 'merged-u1-reordered.png') });
  step('u1-reorder', { before, after });

  // ============ restart: the order is kept ============
  await application.close();
  ({ application, page, monitor } = await launchApp(config));
  await page.waitForSelector('#u1 a[data-mod]');
  await sleep(800);
  assert.deepEqual(await u1Order(), after, 'the order survives a restart');
  // put the default order back (a device preference: leave the runtime as found)
  await page.evaluate(() => window.localStorage.removeItem('hairuibo.shell.u1Order'));
  step('u1-order-persists');

  const counts = monitor.assertClean();
  step('runtime-clean', counts);
  writeFileSync(
    resolve(scratch, 'merged-fixes-report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
} finally {
  await application.close().catch(() => undefined);
}
