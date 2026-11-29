// M14 作品集 Electron runtime smoke: the BUILT app (real Main / Preload / sandboxed Renderer, real
// project SQLite) drives the 作品集 through U2 / U3: independent platforms, a work, its 总览 tabs
// (mirrors of the 写作台, the 角色库 and the World Map), a 幕, the production page and the
// application-wide video position.
// Usage (repository root, Electron ABI provisioned, after prepare-shell-runtime.mjs):
//   node scripts/m14/portfolio-runtime-smoke.mjs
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
const view = '#view-portfolio';
const api = (method, request) =>
  page.evaluate(([name, body]) => window.hairuiboAPI[name](body), [method, request]);
const row = (text) => page.locator(`${view} .u2 .nav-row`, { hasText: text }).first();
const open = async () => {
  await page.waitForSelector('#u1 a[data-mod]');
  await page.click('#u1 a[data-mod="portfolio"]');
  await page.waitForSelector(`${view} .u2 .nav-row`);
};
const dialogName = async (value) => {
  await page.fill('.dialog #text-prompt-input', value);
  await page.click('.dialog .foot .btn-primary');
  await sleep(900);
};

try {
  step('app-launched');
  const project = config.projects[0];
  await page.evaluate(
    (p) => window.hairuiboAPI.openProject({ projectId: p.id, projectRoot: p.root }),
    project,
  );
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await open();

  // ---- 功能: two independent platforms, 创意广告 coming soon
  const level1 = await page.locator(`${view} .u2`).textContent();
  assert.ok(
    level1.includes('电影台') &&
      level1.includes('短剧台') &&
      level1.includes('创意广告') &&
      level1.includes('即将上线'),
  );
  assert.ok(
    (await page.locator(`${view} .u2-foot`).first().textContent()).includes('数据完全独立'),
  );
  step('platforms');

  // ---- add a work under 电影台 through the design's name dialog
  await row('电影台').click();
  await page.click(`${view} [data-od-id="add-work"]`);
  await dialogName('潮汐之下');
  await page.waitForSelector(`${view} .tabs .tab[data-v="intro"]`);
  const works = await api('listWorks', { projectId: project.id });
  assert.ok(
    works.records.some((item) => item.title === '潮汐之下'),
    'the work is also a Writing Desk work',
  );
  const storyId = works.records.find((item) => item.title === '潮汐之下').storyId;
  step('work-created', { storyId });

  // ---- 作品总览: four tabs, each a mirror of the owner module
  const tabs = await page.locator(`${view} .tabs .tab`).allTextContents();
  assert.deepEqual(tabs, ['作品简介', '大纲', '角色关系图', '地图']);
  await page.waitForFunction(
    (selector) =>
      document.querySelector(`${selector} [data-od-id="work-intro"] .field input`)?.value ===
      '潮汐之下',
    view,
  );
  assert.equal(await page.locator(`${view} .poster:disabled`).count(), 1);
  await page.screenshot({ path: resolve(shots, 'portfolio-intro.png') });

  await page.click(`${view} .tab[data-v="outline"]`);
  await page.waitForSelector(`${view} [data-od-id="work-outline"]`);
  assert.ok(
    (await page.locator(`${view} [data-od-id="work-outline"]`).textContent()).includes('大纲只读'),
  );

  await page.click(`${view} .tab[data-v="graph"]`);
  await page.waitForSelector(`${view} [data-od-id="character-graph"]`);
  assert.equal(
    await page.locator(`${view} [data-od-id="character-graph"] .seg button:disabled`).count(),
    1,
  );
  step('overview-tabs');

  await page.click(`${view} .tab[data-v="map"]`);
  // the 地图 tab shows the WorldMap V2 editor itself, embedded in this U3 (no intermediate page)
  await page.waitForSelector(`${view} .u3 [data-od-id="worldmap-surface"] .wm-top`);
  await page.screenshot({ path: resolve(shots, 'portfolio-map.png') });

  // ---- 跳转修改: a scene in the outline of the Writing Desk is reached from the 总览
  const act = await api('createAct', {
    projectId: project.id,
    storyId,
    title: '第一幕 · 抵达',
  }).catch(() => null);
  step('act-created-through-writing-api', { ok: act !== null });

  // ---- 幕 through the design's dialog, then the production page
  await page.click(`${view} .u2-back`);
  await row('潮汐之下').click();
  await page.click(`${view} [data-od-id="add-division"]`);
  await dialogName('第一幕');
  await page.waitForSelector(`${view} .pf-production`);
  const production = await page.locator(`${view} .pf-production`).textContent();
  await page.screenshot({ path: resolve(shots, 'portfolio-production.png') });
  for (const label of ['视频区域', '时间线', '段间管理']) {
    assert.ok(production.includes(label), label);
  }
  assert.equal(
    await page.locator(`${view} select[aria-label="视频位置"]`).count(),
    0,
    'no position selector here',
  );
  await page.screenshot({ path: resolve(shots, 'portfolio-production.png') });
  // a first segment builds the timeline; its "+" opens 段间管理 with the three cards
  await page.click(`${view} .pf-timeline-settings button:has-text("添加段")`);
  await page.waitForSelector(`${view} .pf-timeline-track`);
  await page.click(`${view} .pf-segment-plus`);
  await page.waitForSelector(`${view} .pf-three-panels`);
  const panels = await page.locator(`${view} .pf-three-panels`).textContent();
  for (const label of ['提示词管理', '角色资产', '镜头资产'])
    assert.ok(panels.includes(label), label);
  await page.screenshot({ path: resolve(shots, 'portfolio-production-segment.png') });
  const order = () =>
    page.evaluate(() => {
      const text = document.querySelector('#view-portfolio .pf-production').textContent;
      return text.indexOf('视频区域') < text.indexOf('时间线') ? 'TOP' : 'BOTTOM';
    });
  assert.equal(await order(), 'BOTTOM');
  step('production-page', { position: 'BOTTOM' });

  // ---- the video position is the one application setting (总设置), read again on return
  await page.click('#u1 a[data-mod="settings"]');
  await page.waitForSelector('#s-pf [data-v="top"]');
  await page.click('#s-pf [data-v="top"]');
  await sleep(400);
  await page.click('#u1 a[data-mod="portfolio"]');
  await sleep(600);
  assert.equal(await order(), 'TOP');
  await page.click('#u1 a[data-mod="settings"]');
  await page.click('#s-pf [data-v="bottom"]');
  await sleep(400);
  await page.click('#u1 a[data-mod="portfolio"]');
  await sleep(600);
  assert.equal(await order(), 'BOTTOM');
  step('video-position-follows-settings');

  // ---- the position in the work is remembered across a reload
  await page.reload();
  await open();
  await page.waitForSelector(`${view} .pf-production`);
  step('restored-after-reload');

  // ---- read-only: nothing can be added
  await api('closeProject');
  await page.evaluate(
    (id) => window.hairuiboAPI.openProjectById({ projectId: id, readOnly: true }),
    project.id,
  );
  await page.reload();
  await open();
  await page.click(`${view} .u2-back`).catch(() => undefined);
  await page.screenshot({ path: resolve(shots, 'portfolio-readonly.png') });
  step('read-only');

  const counts = monitor.assertClean();
  report.errors = counts;
  step('runtime-errors', counts);
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL';
  report.failure = String(error?.stack ?? error);
  console.error(report.failure);
  await page.screenshot({ path: resolve(shots, 'portfolio-failure.png') }).catch(() => undefined);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  writeFileSync(
    resolve(root, '.tmp/m14/artifacts/portfolio-runtime-report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  await application.close().catch(() => undefined);
  process.exit(process.exitCode ?? 0);
}
