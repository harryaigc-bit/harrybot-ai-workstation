// M14 UI fixes — real Electron on the BUILT app, isolated data (2026-10-28 batch).
//   - 作品简介: the poster uploads through the main process' own (image-only) file dialog, is attached to the work as its
//     POSTER and shown; it is still there after a restart;
//   - 数据库 › 表情库 › 2D 资料: the designed AU cards (count in the header, Chinese names, region tags, reference-image
//     placeholders), search and 全部 AU / 按面部分区, the detail dialog;
//   - 数据库 › 表情库 › 表情合集: 默认合集 · 系统表情 and 用户表情 are listed with their real counts and open as card pages;
//   - 角色库 U3: the header above the tabs is compact (design: 22 + 64 + 14 = 100px) and the avatar letter is centred.
// Screenshots: .tmp/m14/screenshots/uifix-*.png
// Usage (repository root, Electron ABI provisioned, after prepare-shell-runtime.mjs):
//   node scripts/m14/ui-fixes-smoke.mjs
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
const openPosterPage = async (title) => {
  await goto('portfolio');
  const back = page.locator('#view-portfolio .u2-back');
  while (await back.count()) await back.first().click();
  await page.click('#view-portfolio [data-od-id="plat-film"]');
  await page.locator('#view-portfolio .u2 .nav-row', { hasText: title }).first().click();
  await page.click('#view-portfolio [data-od-id="work-overview"]');
  await page.waitForSelector('#view-portfolio [data-od-id="work-poster"]');
  await sleep(700);
};

try {
  await page.setViewportSize({ width: 1440, height: 900 }).catch(() => undefined);
  await page.evaluate(() => window.hairuiboAPI.closeProject());
  await openWork(page, project.id);
  await assertNoWorkspaceUi(page, assert);

  // ============ 1. work poster ============
  const title = `海报作品 ${Date.now().toString(36)}`;
  const made = await api('createWork', { projectId: project.id, title, category: 'MOVIE' });
  const posterFile = resolve(scratch, 'smoke-poster.png');
  writePoster(posterFile);
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');
  await openPosterPage(title);
  assert.equal(await page.locator('#view-portfolio .poster img').count(), 0, 'no poster yet');
  assert.match(await page.locator('#view-portfolio .poster').innerText(), /尚未提供，点击上传/);
  assert.equal(await page.locator('#view-portfolio .poster').isEnabled(), true, 'the box is live');
  await page.screenshot({ path: resolve(shots, 'uifix-poster-empty.png') });

  // the native dialog's RESULT is injected (as in the other smokes); its options are recorded to prove it is pictures-only
  await application.evaluate(({ dialog }, file) => {
    globalThis.__posterDialogOptions = null;
    dialog.showOpenDialog = async (...args) => {
      globalThis.__posterDialogOptions = args[args.length - 1];
      return { canceled: false, filePaths: [file] };
    };
  }, posterFile);
  await page.click('#view-portfolio [data-od-id="work-poster"]');
  await page.waitForSelector('#view-portfolio .poster img', { timeout: 15000 });
  await sleep(500);
  const options = await application.evaluate(() => globalThis.__posterDialogOptions);
  assert.deepEqual(
    options.filters,
    [{ name: '图片', extensions: options.filters[0].extensions }],
    'the dialog offers one filter: pictures',
  );
  assert.ok(options.filters[0].extensions.includes('png'));
  assert.ok(!options.filters[0].extensions.includes('mp4'), 'no video in the poster dialog');
  const shown = await page.evaluate(() => {
    const img = document.querySelector('#view-portfolio .poster img');
    return { src: img.src.slice(0, 5), width: img.naturalWidth, height: img.naturalHeight };
  });
  assert.equal(shown.src, 'blob:');
  assert.deepEqual([shown.width, shown.height], [60, 90], 'the picture decoded at its real size');
  await page.screenshot({ path: resolve(shots, 'uifix-poster-uploaded.png') });
  const refs = await api('listAssetReferences', {
    projectId: project.id,
    targetType: 'STORY',
    targetId: made.storyId,
    role: 'POSTER',
  });
  assert.equal(refs.references.length, 1, 'exactly one POSTER reference on the work');
  step('poster-uploaded', { assetId: refs.references[0].assetId });

  // restart: the poster is still there
  await application.close();
  ({ application, page, monitor } = await launchApp(config));
  await page.waitForSelector('#u1 a[data-mod]');
  await sleep(800);
  await openPosterPage(title);
  await page.waitForSelector('#view-portfolio .poster img', { timeout: 15000 });
  const after = await page.evaluate(
    () => document.querySelector('#view-portfolio .poster img').naturalWidth,
  );
  assert.equal(after, 60);
  await page.screenshot({ path: resolve(shots, 'uifix-poster-after-restart.png') });
  step('poster-persists-after-restart');

  // ============ 2. 数据库 › 表情库 › 2D 资料 ============
  await goto('database');
  const dbBack = page.locator('#view-database .u2-back');
  while (await dbBack.count()) await dbBack.first().click();
  await page.locator('#view-database .u2 .nav-row', { hasText: '表情库' }).first().click();
  await page.waitForSelector('#view-database [data-od-id="facs-2d"]');
  await page.click('#view-database [data-od-id="facs-2d"]');
  await page.waitForSelector('#view-database [data-od-id="facs-2d-page"] .auc');
  await sleep(500);
  const total = await page.locator('#view-database .auc').count();
  const header = await page.locator('#view-database .auhint').innerText();
  assert.equal(header, `${total} 个动作单元`);
  assert.ok(total >= 14, 'the real Global database holds the AU units');
  const au1 = page.locator('#view-database [data-od-id="au-card-1"]');
  assert.equal(await au1.locator('strong').innerText(), '内眉上扬');
  assert.equal(await au1.locator('.badge').innerText(), '眉 / 额头');
  assert.equal(await au1.locator('.refslot .cap').innerText(), '参考图待接入');
  assert.match(await au1.locator('.brief').innerText(), /内侧眉梢向上提起/);
  await page.screenshot({ path: resolve(shots, 'uifix-au-cards.png') });
  // search + filter
  await page.fill('#view-database input[aria-label="搜索 AU"]', '12');
  await page.waitForFunction(() => document.querySelectorAll('#view-database .auc').length === 1);
  assert.deepEqual(
    await page
      .locator('#view-database .auc')
      .evaluateAll((els) => els.map((el) => el.dataset.odId)),
    ['au-card-12'],
  );
  await page.fill('#view-database input[aria-label="搜索 AU"]', '');
  await page.click('#view-database .seg button:has-text("按面部分区")');
  await page.waitForSelector('#view-database .sec-h');
  const regions = await page.locator('#view-database .sec-h h2').allTextContents();
  assert.deepEqual(regions.slice(0, 4), ['眉 / 额头', '眼 / 眼睑', '鼻 / 脸颊', '口 / 唇 / 下颌']);
  await page.screenshot({ path: resolve(shots, 'uifix-au-regions.png') });
  await page.click('#view-database [data-od-id="au-card-4"]');
  await page.waitForSelector('[data-od-id="au-card-expanded"]');
  assert.match(await page.locator('[data-od-id="au-card-expanded"]').innerText(), /皱眉/);
  await page.screenshot({ path: resolve(shots, 'uifix-au-detail.png') });
  await page.click('[data-od-id="au-card-expanded"] >> xpath=.. >> .foot button');
  step('au-reference-page', { units: total });

  // ============ 3. 表情合集 ============
  const rows = await page
    .locator('#view-database [data-od-id^="expr-collection-"]')
    .evaluateAll((els) => els.map((el) => el.innerText.replace(/\s+/g, ' ').trim()));
  assert.equal(rows.length, 2);
  assert.match(rows[0], /默认合集 · 系统表情 \d+/);
  assert.match(rows[1], /用户表情 \d+/);
  assert.ok(
    !(await page.locator('#view-database .u2').innerText()).includes('此分类下暂无条目'),
    'the empty-category message is gone',
  );
  await page.click('#view-database [data-od-id="expr-collection-system"]');
  await page.waitForSelector('#view-database [data-od-id="expr-system-page"] .auc');
  const systemCards = await page
    .locator('#view-database [data-od-id="expr-system-page"] .auc')
    .count();
  assert.ok(systemCards >= 6, 'the knowledge pack’s system expressions are listed');
  await page.screenshot({ path: resolve(shots, 'uifix-expression-system.png') });
  await page.click('#view-database [data-od-id="expr-collection-user"]');
  await page.waitForSelector('#view-database [data-od-id="expr-user-page"]');
  await page.screenshot({ path: resolve(shots, 'uifix-expression-user.png') });
  step('expression-collections', { system: systemCards, rows });

  // ============ 4. 角色库 U3 header + avatar ============
  const collection = (
    await api('listCharacterCollections', { projectId: project.id })
  ).collections.find((item) => item.platform === 'MOVIE');
  assert.ok(collection, 'a film collection exists');
  const hero = (
    await api('createCharacter', {
      projectId: project.id,
      collectionId: collection.id,
      name: '沈昭',
    })
  ).character;
  await goto('characters');
  const charBack = page.locator('#view-characters .u2-back');
  while (await charBack.count()) await charBack.first().click();
  await page.click('#view-characters [data-od-id="plat-film"]');
  await page.click(`#view-characters [data-od-id="collection-${collection.id}"]`);
  await page.click(`#view-characters [data-od-id="character-${hero.id}"]`);
  await page.waitForSelector('#view-characters .chead .av.lg');
  await sleep(500);
  const m = await page.evaluate(() => {
    const box = (el) => el.getBoundingClientRect();
    const head = document.querySelector('#view-characters .chead');
    const av = document.querySelector('#view-characters .chead .av.lg');
    const range = document.createRange();
    range.selectNodeContents(av);
    const glyph = range.getBoundingClientRect();
    const a = box(av);
    return {
      head: box(head).height,
      avatar: [a.width, a.height],
      display: getComputedStyle(av).display,
      dx: glyph.x + glyph.width / 2 - (a.x + a.width / 2),
      dy: glyph.y + glyph.height / 2 - (a.y + a.height / 2),
    };
  });
  assert.ok(m.head <= 110, `the header above the tabs is compact (${m.head}px)`);
  assert.deepEqual(m.avatar, [64, 64]);
  assert.equal(m.display, 'grid', 'the avatar centres its letter with grid');
  assert.ok(Math.abs(m.dx) < 1.5 && Math.abs(m.dy) < 2.5, `letter centred (${m.dx}, ${m.dy})`);
  await page.screenshot({ path: resolve(shots, 'uifix-character-header.png') });
  step('character-header-compact', m);

  const counts = monitor.assertClean();
  step('runtime-clean', counts);
  writeFileSync(resolve(scratch, 'ui-fixes-report.json'), JSON.stringify(report, null, 2) + '\n');
} finally {
  await application.close().catch(() => undefined);
}
