// M14 作品简介 unification — real Electron on the BUILT app, isolated data (2026-10-28 batch 3).
//   - 作品集 › 作品总览 › 作品简介: no lock notice row; 在写作台修改 at the far right of the 完整简介 row, above the
//     中文 / English switch; every story module sits to the right of the poster and carries the stored content;
//   - 写作台's tab is 作品简介 and shows the SAME page: same fields and content; a field saved in either entrance
//     (and a rename) shows in the other with no reload; 在写作台修改 opens that page in the 写作台;
//   - the uploaded poster is the work's thumbnail in the 写作台 list and header; a work without one keeps the
//     centred letter; it persists after a restart.
// Screenshots: .tmp/m14/screenshots/intro-*.png
// Usage (repository root, Electron ABI provisioned, after prepare-shell-runtime.mjs):
//   node scripts/m14/work-intro-smoke.mjs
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
const openPortfolioIntro = async (title) => {
  await goto('portfolio');
  const back = page.locator('#view-portfolio .u2-back');
  while (await back.count()) await back.first().click();
  await page.click('#view-portfolio [data-od-id="plat-film"]');
  await page.locator('#view-portfolio .u2 .nav-row', { hasText: title }).first().click();
  await page.click('#view-portfolio [data-od-id="work-overview"]');
  await page.locator('#view-portfolio [data-v="intro"]').click();
  await page.waitForSelector('#view-portfolio [data-od-id="work-intro"] [data-bind="tone"]');
  await sleep(600);
};
const openWritingIntro = async (storyId) => {
  await goto('writing');
  await page.click(`#view-writing [data-od-id="work-${storyId}"]`);
  await page.click('#view-writing [data-od-id="tab-story"]');
  await page.waitForSelector('#view-writing [data-od-id="work-intro"] [data-bind="tone"]');
  await sleep(600);
};
const val = (view, name) => page.inputValue(`#view-${view} [data-bind="${name}"]`);
const setField = async (view, name, text) => {
  await page.fill(`#view-${view} [data-bind="${name}"]`, text);
  await page.keyboard.press('Tab');
  await sleep(1300);
};
const rect = (selector) =>
  page.evaluate((sel) => {
    const b = document.querySelector(sel).getBoundingClientRect();
    return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom };
  }, selector);

try {
  await page.setViewportSize({ width: 1440, height: 900 }).catch(() => undefined);
  await page.evaluate(() => window.hairuiboAPI.closeProject());
  await openWork(page, project.id);
  await assertNoWorkspaceUi(page, assert);

  const tag = Date.now().toString(36);
  const title = `简介作品 ${tag}`;
  const plain = `无海报作品 ${tag}`;
  const made = await api('createWork', { projectId: project.id, title, category: 'MOVIE' });
  const bare = await api('createWork', { projectId: project.id, title: plain, category: 'MOVIE' });
  const storyId = made.storyId;
  await api('updateStory', {
    projectId: project.id,
    storyId,
    logline: '观测员追寻失踪的父亲',
    genre: '悬疑',
    tone: '冷峻',
    synopsis: '她循着线索回到故乡。',
  });
  await api('setStoryProfile', {
    projectId: project.id,
    storyId,
    theme: '真相',
    coreConflict: '身世',
    targetDurationMinutes: 95,
    targetEpisodeCount: 3,
    targetAudience: '成年观众',
  });
  await page.reload();
  await page.waitForSelector('#u1 a[data-mod]');

  // ============ 1. the 作品集 entrance: notice gone, button moved, modules right of the poster ============
  await openPortfolioIntro(title);
  const text = await page.locator('#view-portfolio [data-od-id="work-intro"]').innerText();
  assert.ok(!text.includes('作品简介来自写作台'), 'the lock notice text is gone');
  assert.equal(await page.locator('#view-portfolio [data-od-id="work-intro"] .note').count(), 0);
  const button = await rect('#view-portfolio [data-od-id="open-in-writing"]');
  const seg = await rect('#view-portfolio [data-od-id="work-intro"] .intro-tools .seg');
  const headRow = await rect('#view-portfolio [data-od-id="work-intro"] .sect-head');
  assert.ok(button.b <= seg.y + 1, 'the button is above the 中文 / English switch');
  assert.ok(Math.abs(button.r - seg.r) <= 2, 'both are at the far right of the row');
  assert.ok(Math.abs(headRow.r - button.r) <= 2, 'the far right of the 完整简介 row');
  const poster = await rect('#view-portfolio [data-od-id="work-poster"]');
  for (const name of [
    'story|title',
    'genre',
    'tone',
    'episodes',
    'minutes',
    'audience',
    'logline',
    'theme',
    'conflict',
  ]) {
    const box = await rect(`#view-portfolio [data-bind="${name}"]`);
    assert.ok(box.x >= poster.r, `${name} is to the right of the poster`);
  }
  const expected = {
    'story|title': title,
    'genre': '悬疑',
    'tone': '冷峻',
    'episodes': '3',
    'minutes': '95',
    'audience': '成年观众',
    'logline': '观测员追寻失踪的父亲',
    'theme': '真相',
    'conflict': '身世',
    'synopsis': '她循着线索回到故乡。',
  };
  for (const [name, value] of Object.entries(expected)) {
    assert.equal(await val('portfolio', name), value, `portfolio ${name}`);
  }
  await page.screenshot({ path: resolve(shots, 'intro-portfolio.png') });
  step('portfolio-intro-layout');

  // ============ 2. the 写作台 entrance: the same page ============
  await openWritingIntro(storyId);
  assert.equal(
    await page.locator('#view-writing [data-od-id="tab-story"]').innerText(),
    '作品简介',
  );
  assert.equal(
    await page.locator('#view-writing [data-od-id="work-intro"] h1').count(),
    0,
    'no separate 故事 page',
  );
  assert.equal(await page.locator('#view-writing [data-od-id="open-in-writing"]').count(), 0);
  assert.equal(await page.locator('#view-writing [data-od-id="work-intro"] .poster').count(), 1);
  for (const [name, value] of Object.entries(expected)) {
    assert.equal(await val('writing', name), value, `writing ${name}`);
  }
  const labels = (view) =>
    page.locator(`#view-${view} [data-od-id="work-intro"] .field label`).allTextContents();
  assert.deepEqual(await labels('writing'), await labels('portfolio'), 'same fields, same order');
  await page.screenshot({ path: resolve(shots, 'intro-writing.png') });
  step('writing-intro-same-page');

  // ============ 3. one stored copy: saved in either entrance shows in the other ============
  await setField('writing', 'tone', '温柔');
  assert.equal((await api('getStory', { projectId: project.id, storyId })).story.tone, '温柔');
  assert.equal(await val('portfolio', 'tone'), '温柔', 'portfolio re-read it, no reload');
  await goto('portfolio');
  await setField('portfolio', 'theme', '救赎');
  assert.equal(await val('writing', 'theme'), '救赎', 'writing re-read it, no reload');
  const profile = await api('getStoryProfile', { projectId: project.id, storyId });
  assert.equal(profile.theme, '救赎');
  assert.equal(profile.targetAudience, '成年观众', 'nothing else was touched');
  await goto('writing');
  await setField('writing', 'story|title', `${title}（修订）`);
  assert.equal(await val('portfolio', 'story|title'), `${title}（修订）`);
  assert.ok(
    (await page.locator('#view-writing .u2').innerText()).includes(`${title}（修订）`),
    'the work list follows the rename',
  );
  step('one-source-of-truth');

  // ============ 4. 在写作台修改 opens the same page in the 写作台 ============
  await openPortfolioIntro(`${title}（修订）`);
  await page.click('#view-portfolio [data-od-id="open-in-writing"]');
  await page.waitForSelector('#view-writing [data-od-id="work-intro"]', { state: 'visible' });
  await sleep(800);
  assert.equal(
    await page.locator('#view-writing [data-od-id="tab-story"]').getAttribute('aria-selected'),
    'true',
  );
  assert.equal(
    await page
      .locator(`#view-writing [data-od-id="work-${storyId}"]`)
      .getAttribute('aria-selected'),
    'true',
  );
  step('jump-to-writing-opens-the-same-page');

  // ============ 5. poster → writing desk thumbnail + header ============
  const posterFile = resolve(scratch, 'smoke-poster.png');
  writePoster(posterFile);
  await application.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, posterFile);
  await openPortfolioIntro(`${title}（修订）`);
  await page.click('#view-portfolio [data-od-id="work-poster"]');
  await page.waitForSelector('#view-portfolio .poster img', { timeout: 15000 });
  await sleep(500);
  await goto('writing');
  const listCover = `#view-writing [data-od-id="work-${storyId}"] .cover`;
  await page.waitForSelector(`${listCover} img`, { timeout: 15000 });
  const sizeOf = (selector) =>
    page.evaluate((sel) => {
      const img = document.querySelector(sel);
      return [img.naturalWidth, img.naturalHeight];
    }, selector);
  assert.deepEqual(await sizeOf(`${listCover} img`), [60, 90], 'the list thumbnail is the poster');
  await page.click(`#view-writing [data-od-id="work-${storyId}"]`);
  await page.waitForSelector('#view-writing .whead .cover img');
  assert.deepEqual(
    await sizeOf('#view-writing .whead .cover img'),
    [60, 90],
    'the header avatar too',
  );
  await page.screenshot({ path: resolve(shots, 'intro-writing-poster.png') });
  // a work without a poster keeps the letter, centred in its thumbnail
  const bareCover = `#view-writing [data-od-id="work-${bare.storyId}"] .cover`;
  assert.equal(await page.locator(`${bareCover} img`).count(), 0);
  assert.equal(await page.locator(bareCover).innerText(), '无');
  const offset = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    const range = document.createRange();
    range.selectNodeContents(el);
    const glyph = range.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return {
      dx: glyph.x + glyph.width / 2 - (box.x + box.width / 2),
      dy: glyph.y + glyph.height / 2 - (box.y + box.height / 2),
    };
  }, bareCover);
  assert.ok(
    Math.abs(offset.dx) < 1.5 && Math.abs(offset.dy) < 2.5,
    `letter centred ${JSON.stringify(offset)}`,
  );
  await page.click(`#view-writing [data-od-id="work-${bare.storyId}"]`);
  await sleep(500);
  assert.equal(await page.locator('#view-writing .whead .cover img').count(), 0);
  step('poster-thumbnail-in-writing-desk', offset);

  // ============ 6. restart ============
  await application.close();
  ({ application, page, monitor } = await launchApp(config));
  await page.waitForSelector('#u1 a[data-mod]');
  await sleep(1000);
  await goto('writing');
  await page.waitForSelector(`${listCover} img`, { timeout: 15000 });
  assert.deepEqual(await sizeOf(`${listCover} img`), [60, 90]);
  await openWritingIntro(storyId);
  assert.equal(await val('writing', 'tone'), '温柔');
  assert.equal(await val('writing', 'theme'), '救赎');
  await page.screenshot({ path: resolve(shots, 'intro-after-restart.png') });
  step('after-restart');

  const counts = monitor.assertClean();
  step('runtime-clean', counts);
  writeFileSync(resolve(scratch, 'work-intro-report.json'), JSON.stringify(report, null, 2) + '\n');
} finally {
  await application.close().catch(() => undefined);
}
